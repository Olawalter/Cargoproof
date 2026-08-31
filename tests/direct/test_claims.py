"""Claim registry: create, validate inputs, ownership, view."""
import json

from .conftest import DEMO_EVIDENCE_V1


def test_owner_and_protocol_info(direct_vm, deployed, direct_owner):
    info = deployed.get_protocol_info()
    # Owner is the deployer (direct_owner).
    assert info["owner"].lower() == str(direct_owner).lower()
    assert info["protocol_version"] == "CargoProof-1.0.0"
    assert info["schema_version"] == "1"
    assert info["challenge_bond_bps"] == 500
    assert info["bps_denom"] == 10_000


def test_create_claim_happy_path(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice  # claimant
    cid = deployed.create_claim(
        insurer=str(direct_bob),
        shipment_id="CP-DEMO-001",
        policy_reference="POL-1",
        claim_amount_atto=42_000,
        deductible_atto=2_500,
        currency="GEN",
    )
    assert cid == "CP-000001"
    c = deployed.get_claim(cid)
    assert c["status"] == "DRAFT"
    assert c["claimant"].lower() == str(direct_alice).lower()
    assert c["insurer"].lower() == str(direct_bob).lower()
    assert c["claim_amount"] == 42_000
    assert c["deductible"] == 2_500
    assert c["required_escrow"] == 42_000
    assert c["escrow_deposited"] == 0
    assert c["escrow_released"] == 0
    assert c["escrow_available"] == 0
    assert c["latest_evidence_version"] == 0
    assert c["latest_adjudication_id"] == 0


def test_create_claim_rejects_zero_amount(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("claim_amount must be > 0"):
        deployed.create_claim(str(direct_bob), "S1", "POL", 0, 0, "GEN")


def test_create_claim_rejects_negative_deductible(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("deductible must be >= 0"):
        deployed.create_claim(str(direct_bob), "S1", "POL", 100, -1, "GEN")


def test_create_claim_rejects_deductible_ge_amount(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("deductible must be < claim_amount"):
        deployed.create_claim(str(direct_bob), "S1", "POL", 100, 100, "GEN")


def test_create_claim_rejects_self_insurer(direct_vm, deployed, direct_alice):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("claimant and insurer cannot be equal"):
        deployed.create_claim(str(direct_alice), "S1", "POL", 100, 5, "GEN")


def test_create_claim_missing_shipment_rejected(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("shipment_id required"):
        deployed.create_claim(str(direct_bob), "", "POL", 100, 5, "GEN")


def test_list_claims_paginates(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    for i in range(3):
        deployed.create_claim(str(direct_bob), f"S{i}", "POL", 100 + i, 1, "GEN")
    page = deployed.list_claims(0, 10)
    assert page["total"] == 3
    assert page["count"] == 3
    assert [r["claim_id"] for r in page["rows"]] == ["CP-000001", "CP-000002", "CP-000003"]
    page2 = deployed.list_claims(1, 1)
    assert page2["count"] == 1
    assert page2["rows"][0]["claim_id"] == "CP-000002"


def test_get_claim_unknown_id_reverts(direct_vm, deployed, direct_alice):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("unknown claim"):
        deployed.get_claim("CP-XXXXXX")


def test_cancel_before_submit_refunds_insurer_and_locks_state(
    direct_vm, deployed, direct_alice, direct_bob
):
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "SS", "POL", 1_000, 100, "GEN")

    # commit some evidence so we can fund
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))

    # insurer funds
    direct_vm.sender = direct_bob
    direct_vm.value = 1_000
    deployed.fund_escrow(cid)
    direct_vm.value = 0

    # claimant cancels
    direct_vm.sender = direct_alice
    deployed.cancel_before_submit(cid)
    c = deployed.get_claim(cid)
    assert c["status"] == "CANCELLED"
    # released == deposited
    assert c["escrow_released"] == c["escrow_deposited"]

    # cannot cancel twice
    with direct_vm.expect_revert("illegal transition from CANCELLED"):
        deployed.cancel_before_submit(cid)


def test_only_claimant_may_cancel(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "SS", "POL", 100, 1, "GEN")
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("claimant only"):
        deployed.cancel_before_submit(cid)
