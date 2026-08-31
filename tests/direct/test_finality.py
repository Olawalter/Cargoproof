"""Finality window + refund/recovery pathways."""
import json

from .conftest import DEMO_EVIDENCE_V1, make_llm_result


def _funded(direct_vm, deployed, alice, bob):
    direct_vm.sender = alice
    cid = deployed.create_claim(str(bob), "S", "POL", 42_000, 2_500, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    direct_vm.sender = bob
    direct_vm.value = 42_000
    deployed.fund_escrow(cid)
    direct_vm.value = 0
    return cid


def test_owner_can_mark_refundable_and_insurer_gets_full_refund(
    direct_vm, deployed, direct_alice, direct_bob, direct_owner
):
    cid = _funded(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_alice
    deployed.submit_for_adjudication(cid)

    # owner marks refundable
    direct_vm.sender = direct_owner
    deployed.mark_refundable(cid)
    c = deployed.get_claim(cid)
    assert c["status"] == "REFUNDABLE"

    deployed.refund_escrow(cid)
    c = deployed.get_claim(cid)
    assert c["status"] == "REFUNDED"
    assert c["escrow_available"] == 0


def test_only_owner_marks_refundable(direct_vm, deployed, direct_alice, direct_bob):
    cid = _funded(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_alice
    deployed.submit_for_adjudication(cid)
    # alice is a claim participant but NOT the deployer/owner
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("only owner"):
        deployed.mark_refundable(cid)


def test_settlement_pipeline_blocked_pre_finality(
    direct_vm, deployed, direct_alice, direct_bob
):
    """ACCEPTED alone is NOT FINALIZED - finality is contract-verified."""
    cid = _funded(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_alice
    deployed.submit_for_adjudication(cid)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    deployed.adjudicate(cid)
    # Now in FINALITY_WINDOW
    with direct_vm.expect_revert("illegal transition from FINALITY_WINDOW"):
        deployed.prepare_settlement(cid)
