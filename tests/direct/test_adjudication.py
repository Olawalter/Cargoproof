"""Adjudication: prompt/return handling with mocked LLM."""
import json

from .conftest import DEMO_EVIDENCE_V1, make_llm_result


def _prime(direct_vm, deployed, alice, bob, claim=42_000, ded=2_500):
    direct_vm.sender = alice
    cid = deployed.create_claim(str(bob), "CP-DEMO-001", "POL", claim, ded, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    direct_vm.sender = bob
    direct_vm.value = claim
    deployed.fund_escrow(cid)
    direct_vm.value = 0
    direct_vm.sender = alice
    deployed.submit_for_adjudication(cid)
    return cid


def test_partial_coverage_end_to_end(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    aid = deployed.adjudicate(cid)
    assert aid == 1

    c = deployed.get_claim(cid)
    assert c["status"] == "FINALITY_WINDOW"
    assert c["latest_adjudication_id"] == 1

    a = deployed.get_adjudication(cid, 1)
    assert a["decision"] == "PARTIALLY_COVERED"
    assert a["loss"]["supported_amount"] == 31_500
    assert a["settlement"]["payout_basis_bps"] == 7_500
    assert a["evidence"]["examined_count"] == 10
    assert a["evidence"]["excluded_count"] == 0
    assert a["evidence"]["committed_count"] == 10


def test_full_coverage(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "FULLY_COVERED",
                        claimed=42_000, supported=42_000, deductible=2_500,
                        committed=10, examined=10),
    )
    deployed.adjudicate(cid)
    a = deployed.get_adjudication(cid, 1)
    assert a["decision"] == "FULLY_COVERED"
    assert a["loss"]["supported_amount"] == 42_000
    assert a["settlement"]["payout_basis_bps"] == 10_000


def test_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "REJECTED",
                        claimed=42_000, supported=0, deductible=2_500,
                        committed=10, examined=10),
    )
    deployed.adjudicate(cid)
    a = deployed.get_adjudication(cid, 1)
    assert a["decision"] == "REJECTED"
    assert a["covered"] is False
    assert a["loss"]["supported_amount"] == 0
    assert a["settlement"]["payout_basis_bps"] == 0


def test_bad_claim_id_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result("CP-999999", 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    with direct_vm.expect_revert("claim_id mismatch"):
        deployed.adjudicate(cid)


def test_bad_evidence_version_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 2, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    with direct_vm.expect_revert("evidence_version mismatch"):
        deployed.adjudicate(cid)


def test_committed_count_mismatch_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=9, examined=9),  # off by one vs committed=10
    )
    with direct_vm.expect_revert("committed_count mismatch"):
        deployed.adjudicate(cid)


def test_examined_plus_excluded_must_equal_committed(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    raw = json.loads(make_llm_result(
        cid, 1, "PARTIALLY_COVERED",
        claimed=42_000, supported=31_500, deductible=2_500,
        committed=10, examined=10,
    ))
    raw["evidence"]["examined_count"] = 8
    raw["evidence"]["excluded_count"] = 1  # 8+1 != 10
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        json.dumps(raw),
    )
    with direct_vm.expect_revert("evidence accounting mismatch"):
        deployed.adjudicate(cid)


def test_partial_bps_must_be_strictly_between(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    raw = json.loads(make_llm_result(
        cid, 1, "PARTIALLY_COVERED",
        claimed=42_000, supported=42_000, deductible=2_500,
        committed=10, examined=10,
    ))
    # forcibly declare partial with 100% support
    raw["settlement"]["payout_basis_bps"] = 10_000
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        json.dumps(raw),
    )
    with direct_vm.expect_revert("PARTIALLY_COVERED"):
        deployed.adjudicate(cid)


def test_rejected_coerces_nonzero_supported_to_zero(direct_vm, deployed, direct_alice, direct_bob):
    """A tampered `supported_amount` on a REJECTED verdict is DERIVED away.
    supported = claimed * bps / 10000; bps is 0 for REJECTED so supported
    lands at 0 regardless of what the LLM said. The `covered iff !=REJECTED`
    check still guards against a REJECTED verdict being mislabeled covered."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    raw = json.loads(make_llm_result(
        cid, 1, "REJECTED",
        claimed=42_000, supported=0, deductible=2_500,
        committed=10, examined=10,
    ))
    raw["loss"]["supported_amount"] = 100  # tamper
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        json.dumps(raw),
    )
    deployed.adjudicate(cid)
    a = deployed.get_adjudication(cid, 1)
    assert a["decision"] == "REJECTED"
    assert a["loss"]["supported_amount"] == 0, "supported must be derived to 0"
    assert a["settlement"]["payout_basis_bps"] == 0


def test_adjudicate_before_submit_rejected(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "S", "POL", 100, 10, "GEN")
    with direct_vm.expect_revert("illegal transition from DRAFT"):
        deployed.adjudicate(cid)
