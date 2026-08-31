"""Challenge → new evidence → re-adjudication produces a NEW result bound to v2."""
import json

from .conftest import DEMO_EVIDENCE_V1, DEMO_EVIDENCE_V2_APPEND, make_llm_result


def _to_accepted_partial(direct_vm, deployed, alice, bob):
    direct_vm.sender = alice
    cid = deployed.create_claim(str(bob), "CP-DEMO-001", "POL", 42_000, 2_500, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    direct_vm.sender = bob
    direct_vm.value = 42_000
    deployed.fund_escrow(cid)
    direct_vm.value = 0
    direct_vm.sender = alice
    deployed.submit_for_adjudication(cid)

    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    deployed.adjudicate(cid)
    return cid


def test_challenge_requires_bond(direct_vm, deployed, direct_alice, direct_bob):
    cid = _to_accepted_partial(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_bob
    direct_vm.value = 0
    with direct_vm.expect_revert("challenge bond must equal"):
        deployed.challenge(cid, "we dispute causation")


def test_challenge_moves_to_challenged_and_records_bond(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_accepted_partial(direct_vm, deployed, direct_alice, direct_bob)
    bond = 42_000 * 500 // 10_000
    direct_vm.sender = direct_bob
    direct_vm.value = bond
    ch_id = deployed.challenge(cid, "damage predates our custody window")
    direct_vm.value = 0
    assert ch_id == 1

    c = deployed.get_claim(cid)
    assert c["status"] == "CHALLENGED"
    assert c["challenge_count"] == 1
    assert c["escrow_deposited"] == 42_000 + bond


def test_readjudication_requires_new_evidence_version(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_accepted_partial(direct_vm, deployed, direct_alice, direct_bob)
    bond = 42_000 * 500 // 10_000
    direct_vm.sender = direct_bob
    direct_vm.value = bond
    deployed.challenge(cid, "reason")
    direct_vm.value = 0

    # No new evidence yet
    with direct_vm.expect_revert("new evidence version required"):
        deployed.start_readjudication(cid)


def test_challenge_then_readjudicate_flips_to_rejected(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_accepted_partial(direct_vm, deployed, direct_alice, direct_bob)
    bond = 42_000 * 500 // 10_000
    direct_vm.sender = direct_bob
    direct_vm.value = bond
    deployed.challenge(cid, "new terminal inspection contradicts claim")
    direct_vm.value = 0

    # Insurer commits v2 with the extra rebuttal evidence
    v2_items = DEMO_EVIDENCE_V1 + [DEMO_EVIDENCE_V2_APPEND]
    deployed.commit_evidence(cid, json.dumps(v2_items))

    deployed.start_readjudication(cid)

    # v2 result: everything examined but now REJECTED (11 items).
    # LLM mocks are first-registered-wins in direct mode; clear before
    # registering the v2 response or the v1 mock would still fire.
    direct_vm.clear_mocks()
    direct_vm.sender = direct_alice
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 2, "REJECTED",
                        claimed=42_000, supported=0, deductible=2_500,
                        committed=11, examined=11),
    )
    aid2 = deployed.adjudicate(cid)
    assert aid2 == 2

    # both records exist and are version-bound
    ids = list(deployed.list_adjudications(cid))
    assert ids == [1, 2]
    a1 = deployed.get_adjudication(cid, 1)
    a2 = deployed.get_adjudication(cid, 2)
    assert a1["evidence_version"] == 1 and a1["decision"] == "PARTIALLY_COVERED"
    assert a2["evidence_version"] == 2 and a2["decision"] == "REJECTED"
    assert a2["evidence"]["committed_count"] == 11


def test_readjudication_examined_the_new_evidence(
    direct_vm, deployed, direct_alice, direct_bob
):
    """A v2 adjudication that ignores the new item is refused: examined_count
    must equal the v2 committed_count (11) unless explicitly excluded."""
    cid = _to_accepted_partial(direct_vm, deployed, direct_alice, direct_bob)
    bond = 42_000 * 500 // 10_000
    direct_vm.sender = direct_bob
    direct_vm.value = bond
    deployed.challenge(cid, "reason")
    direct_vm.value = 0
    v2_items = DEMO_EVIDENCE_V1 + [DEMO_EVIDENCE_V2_APPEND]
    deployed.commit_evidence(cid, json.dumps(v2_items))
    deployed.start_readjudication(cid)

    # Force examined+excluded != committed. The helper would auto-balance,
    # so parse-and-mutate the JSON directly.
    import json as _json
    bad = _json.loads(make_llm_result(
        cid, 2, "REJECTED",
        claimed=42_000, supported=0, deductible=2_500,
        committed=11, examined=11,
    ))
    bad["evidence"]["examined_count"] = 10
    bad["evidence"]["excluded_count"] = 0  # 10 + 0 != 11
    direct_vm.clear_mocks()
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        _json.dumps(bad),
    )
    with direct_vm.expect_revert("evidence accounting mismatch"):
        deployed.adjudicate(cid)


def test_settlement_blocked_while_challenged(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_accepted_partial(direct_vm, deployed, direct_alice, direct_bob)
    bond = 42_000 * 500 // 10_000
    direct_vm.sender = direct_bob
    direct_vm.value = bond
    deployed.challenge(cid, "reason")
    direct_vm.value = 0
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("illegal transition from CHALLENGED"):
        deployed.prepare_settlement(cid)
