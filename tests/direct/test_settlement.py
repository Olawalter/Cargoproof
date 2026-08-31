"""Finality, settlement preparation and execution."""
import json

from .conftest import DEMO_EVIDENCE_V1, DEMO_EVIDENCE_V2_APPEND, make_llm_result


def _to_finality(direct_vm, deployed, alice, bob, decision, supported=31_500):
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
        make_llm_result(cid, 1, decision,
                        claimed=42_000, supported=supported, deductible=2_500,
                        committed=10, examined=10),
    )
    deployed.adjudicate(cid)
    return cid


def _finalize(direct_vm, deployed, cid, alice):
    # advance the deterministic tick clock past the challenge window,
    # then finalize
    direct_vm.sender = alice
    for _ in range(3):
        deployed.tick()
    deployed.finalize_claim(cid)


def test_prepare_settlement_arithmetic_partial(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "PARTIALLY_COVERED", supported=31_500)
    _finalize(direct_vm, deployed, cid, direct_alice)
    deployed.prepare_settlement(cid)
    s = deployed.get_settlement(cid)
    # supported_loss=31500 (already after coverage), deductible 2500 → 29000
    assert s["claimant_amount"] == 29_000
    assert s["insurer_refund"] == 42_000 - 29_000
    assert s["escrow_before"] == 42_000
    assert s["status"] == "PREPARED"


def test_execute_settlement_zeroes_escrow_and_moves_state(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "PARTIALLY_COVERED", supported=31_500)
    _finalize(direct_vm, deployed, cid, direct_alice)
    deployed.prepare_settlement(cid)
    deployed.execute_settlement(cid)
    c = deployed.get_claim(cid)
    assert c["status"] == "SETTLED"
    assert c["escrow_available"] == 0
    assert c["escrow_released"] == 42_000

    s = deployed.get_settlement(cid)
    assert s["status"] == "EXECUTED"
    assert s["escrow_after"] == 0


def test_double_settle_is_impossible(direct_vm, deployed, direct_alice, direct_bob):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "PARTIALLY_COVERED", supported=31_500)
    _finalize(direct_vm, deployed, cid, direct_alice)
    deployed.prepare_settlement(cid)
    deployed.execute_settlement(cid)
    with direct_vm.expect_revert("illegal transition from SETTLED"):
        deployed.execute_settlement(cid)


def test_rejected_returns_full_escrow_to_insurer(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "REJECTED", supported=0)
    _finalize(direct_vm, deployed, cid, direct_alice)
    deployed.prepare_settlement(cid)
    s = deployed.get_settlement(cid)
    assert s["claimant_amount"] == 0
    assert s["insurer_refund"] == 42_000


def test_fully_covered_pays_full_minus_deductible(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "FULLY_COVERED", supported=42_000)
    _finalize(direct_vm, deployed, cid, direct_alice)
    deployed.prepare_settlement(cid)
    s = deployed.get_settlement(cid)
    # supported=42000 (100% coverage), deductible 2500 → 39500
    assert s["claimant_amount"] == 39_500
    assert s["insurer_refund"] == 42_000 - 39_500


def test_finalize_blocked_within_window(direct_vm, deployed, direct_alice, direct_bob):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "PARTIALLY_COVERED", supported=31_500)
    # do NOT tick past the window - it should still be open
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("finality window still open"):
        deployed.finalize_claim(cid)


def test_prepare_settlement_blocked_pre_finality(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "PARTIALLY_COVERED", supported=31_500)
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("illegal transition from FINALITY_WINDOW"):
        deployed.prepare_settlement(cid)


def test_execute_before_prepare_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _to_finality(direct_vm, deployed, direct_alice, direct_bob,
                       "PARTIALLY_COVERED", supported=31_500)
    _finalize(direct_vm, deployed, cid, direct_alice)
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("illegal transition from FINALIZED"):
        deployed.execute_settlement(cid)
