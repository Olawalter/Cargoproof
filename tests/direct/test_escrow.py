"""Escrow: deposit accounting, exact-amount rule, state gating."""
import json

from .conftest import DEMO_EVIDENCE_V1


def _prep(direct_vm, deployed, alice, bob):
    direct_vm.sender = alice
    cid = deployed.create_claim(str(bob), "S1", "POL", 42_000, 2_500, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    return cid


def test_fund_exact_moves_to_escrow_funded(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _prep(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_bob
    direct_vm.value = 42_000
    deployed.fund_escrow(cid)
    direct_vm.value = 0
    c = deployed.get_claim(cid)
    assert c["status"] == "ESCROW_FUNDED"
    assert c["escrow_deposited"] == 42_000
    assert c["escrow_released"] == 0
    assert c["escrow_available"] == 42_000


def test_fund_zero_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prep(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_bob
    direct_vm.value = 0
    with direct_vm.expect_revert("escrow deposit must be > 0"):
        deployed.fund_escrow(cid)


def test_fund_wrong_amount_rejected(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prep(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_bob
    direct_vm.value = 41_999
    with direct_vm.expect_revert("escrow must equal required"):
        deployed.fund_escrow(cid)
    direct_vm.value = 42_001
    with direct_vm.expect_revert("escrow must equal required"):
        deployed.fund_escrow(cid)
    direct_vm.value = 0


def test_only_insurer_can_fund(direct_vm, deployed, direct_alice, direct_bob, direct_charlie):
    cid = _prep(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_charlie
    direct_vm.value = 42_000
    with direct_vm.expect_revert("insurer only"):
        deployed.fund_escrow(cid)
    direct_vm.value = 0


def test_fund_only_from_evidence_committed(direct_vm, deployed, direct_alice, direct_bob):
    """Cannot fund before evidence has been committed, and not twice."""
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "S1", "POL", 42_000, 2_500, "GEN")

    direct_vm.sender = direct_bob
    direct_vm.value = 42_000
    with direct_vm.expect_revert("illegal transition from DRAFT"):
        deployed.fund_escrow(cid)

    # commit evidence, fund, then try again
    direct_vm.sender = direct_alice
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    direct_vm.sender = direct_bob
    deployed.fund_escrow(cid)
    with direct_vm.expect_revert("illegal transition from ESCROW_FUNDED"):
        deployed.fund_escrow(cid)
    direct_vm.value = 0


def test_submit_requires_escrow_funded(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "S1", "POL", 42_000, 2_500, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    with direct_vm.expect_revert("illegal transition from EVIDENCE_COMMITTED"):
        deployed.submit_for_adjudication(cid)
