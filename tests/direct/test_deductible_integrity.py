"""
Steward fix: the model-returned deductible cannot shift either party's amount.

The stored `claim.deductible_atto` is the ONLY deductible that may affect
settlement. A model that echoes a different value must fail closed at
adjudicate() time; and even if a rogue adjudication were somehow stored,
_compute_settlement re-checks and refuses.

Tests use a claim with:
    claim_amount = 10_000
    deductible   =  1_000
so the correct settlement pays 9_000 to the claimant and refunds 1_000 to
the insurer.
"""
import json

from .conftest import DEMO_EVIDENCE_V1, make_llm_result


CLAIM_AMOUNT = 10_000
STORED_DEDUCTIBLE = 1_000
COMMITTED = len(DEMO_EVIDENCE_V1)


def _prime(direct_vm, deployed, alice, bob):
    """Create + commit + fund + submit a claim with the fixed amounts."""
    direct_vm.sender = alice
    cid = deployed.create_claim(
        insurer=str(bob),
        shipment_id="CP-DEDUCTIBLE",
        policy_reference="POL",
        claim_amount_atto=CLAIM_AMOUNT,
        deductible_atto=STORED_DEDUCTIBLE,
        currency="GEN",
    )
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    direct_vm.sender = bob
    direct_vm.value = CLAIM_AMOUNT
    deployed.fund_escrow(cid)
    direct_vm.value = 0
    direct_vm.sender = alice
    deployed.submit_for_adjudication(cid)
    return cid


def _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible):
    """Panel returns FULLY_COVERED for the stored 10 000 claim amount, but
    with an arbitrary deductible value the test controls."""
    raw = json.loads(make_llm_result(
        cid, 1, "FULLY_COVERED",
        claimed=CLAIM_AMOUNT,
        supported=CLAIM_AMOUNT,   # FULLY_COVERED
        deductible=STORED_DEDUCTIBLE,
        committed=COMMITTED, examined=COMMITTED,
    ))
    raw["deductible"]["amount"] = int(model_deductible)
    direct_vm.clear_mocks()
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        json.dumps(raw),
    )


# ── Test A ──────────────────────────────────────────────────────────────────

def test_A_matching_deductible_succeeds(
    direct_vm, deployed, direct_alice, direct_bob
):
    """The honest path. Model deductible == stored → settlement 9 000."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible=STORED_DEDUCTIBLE)
    deployed.adjudicate(cid)

    # walk finality + settlement
    for _ in range(3):
        deployed.tick()
    deployed.finalize_claim(cid)
    deployed.prepare_settlement(cid)
    s = deployed.get_settlement(cid)
    assert s["claimant_amount"] == CLAIM_AMOUNT - STORED_DEDUCTIBLE, \
        f"expected {CLAIM_AMOUNT - STORED_DEDUCTIBLE} to claimant, got {s['claimant_amount']}"
    assert s["insurer_refund"] == STORED_DEDUCTIBLE, \
        f"expected {STORED_DEDUCTIBLE} refund, got {s['insurer_refund']}"
    assert s["escrow_before"] == CLAIM_AMOUNT
    assert int(s["claimant_amount"]) + int(s["insurer_refund"]) == CLAIM_AMOUNT

    # execute and confirm zero-after
    deployed.execute_settlement(cid)
    c = deployed.get_claim(cid)
    assert c["status"] == "SETTLED"
    assert c["escrow_available"] == 0


# ── Test B ──────────────────────────────────────────────────────────────────

def test_B_model_lowballs_deductible_is_rejected(
    direct_vm, deployed, direct_alice, direct_bob
):
    """Model returns 500 (lower). Adjudicate must fail closed."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible=500)
    with direct_vm.expect_revert("deductible mismatch"):
        deployed.adjudicate(cid)

    # no adjudication stored, claim back to SUBMITTED, escrow untouched
    c = deployed.get_claim(cid)
    assert c["status"] == "SUBMITTED", f"expected SUBMITTED, got {c['status']}"
    assert c["latest_adjudication_id"] == 0
    assert c["escrow_available"] == CLAIM_AMOUNT
    # A second attempt to settle without an adjudication must also fail.
    with direct_vm.expect_revert("illegal transition from SUBMITTED"):
        deployed.prepare_settlement(cid)


# ── Test C ──────────────────────────────────────────────────────────────────

def test_C_model_highballs_deductible_is_rejected(
    direct_vm, deployed, direct_alice, direct_bob
):
    """Model returns 2 000 (higher). Adjudicate must fail closed."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible=2_000)
    with direct_vm.expect_revert("deductible mismatch"):
        deployed.adjudicate(cid)
    c = deployed.get_claim(cid)
    assert c["status"] == "SUBMITTED"
    assert c["latest_adjudication_id"] == 0
    assert c["escrow_available"] == CLAIM_AMOUNT


# ── Test D ──────────────────────────────────────────────────────────────────

def test_D_only_matching_deductible_passes_validation(
    direct_vm, deployed, direct_alice, direct_bob
):
    """Same stored claim (deductible=1 000). Try three model deductibles.
    Only the matching one may pass; the other two must fail closed."""
    for model_ded in (500, 2_000):
        cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
        _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible=model_ded)
        with direct_vm.expect_revert("deductible mismatch"):
            deployed.adjudicate(cid)

    # matching one passes
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible=STORED_DEDUCTIBLE)
    deployed.adjudicate(cid)
    for _ in range(3):
        deployed.tick()
    deployed.finalize_claim(cid)
    deployed.prepare_settlement(cid)
    s = deployed.get_settlement(cid)
    # SAME payout as Test A, regardless of the failed earlier attempts.
    assert s["claimant_amount"] == CLAIM_AMOUNT - STORED_DEDUCTIBLE
    assert s["insurer_refund"] == STORED_DEDUCTIBLE


# ── Also check claim_amount cannot be spoofed either ────────────────────────

def test_E_model_cannot_spoof_claim_amount(
    direct_vm, deployed, direct_alice, direct_bob
):
    """Sibling invariant: the model cannot inflate `claimed_amount` and steer
    settlement even if the deductible echoes correctly."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    raw = json.loads(make_llm_result(
        cid, 1, "FULLY_COVERED",
        claimed=CLAIM_AMOUNT,
        supported=CLAIM_AMOUNT,
        deductible=STORED_DEDUCTIBLE,
        committed=COMMITTED, examined=COMMITTED,
    ))
    raw["loss"]["claimed_amount"] = CLAIM_AMOUNT * 2
    raw["loss"]["supported_amount"] = CLAIM_AMOUNT * 2  # keep model self-consistent
    direct_vm.clear_mocks()
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        json.dumps(raw),
    )
    with direct_vm.expect_revert("claim_amount mismatch"):
        deployed.adjudicate(cid)
    assert deployed.get_claim(cid)["status"] == "SUBMITTED"


# ── Balance-flavored regression: escrow can never exceed original ───────────

def test_F_no_model_can_inflate_payout_beyond_stored_claim(
    direct_vm, deployed, direct_alice, direct_bob
):
    """Even if the honest path runs, the claimant cannot receive more than
    (claim_amount - stored_deductible), and the escrow cannot leak more
    than what was deposited."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    _mock_full_coverage_with_deductible(direct_vm, cid, model_deductible=STORED_DEDUCTIBLE)
    deployed.adjudicate(cid)
    for _ in range(3):
        deployed.tick()
    deployed.finalize_claim(cid)
    deployed.prepare_settlement(cid)
    deployed.execute_settlement(cid)

    c = deployed.get_claim(cid)
    s = deployed.get_settlement(cid)
    assert int(s["claimant_amount"]) <= CLAIM_AMOUNT - STORED_DEDUCTIBLE
    assert int(s["claimant_amount"]) + int(s["insurer_refund"]) == CLAIM_AMOUNT
    assert int(c["escrow_released"]) == int(c["escrow_deposited"])
    assert c["escrow_available"] == 0
