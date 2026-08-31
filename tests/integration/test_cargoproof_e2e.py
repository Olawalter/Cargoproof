"""End-to-end integration test against a live GenLayer network.

Run with `gltest tests/integration/ -v -s` and a `.env` pointing at a
StudioNet or localnet endpoint. This test exercises the full lifecycle:

    create claim → commit evidence → fund escrow → submit
      → GenLayer adjudication → challenge → commit v2
      → re-adjudication → finalize → prepare settlement → execute

It also asserts that (a) the first result binds to evidence v1, (b) the
second result binds to v2, and (c) settlement mathematics come from the
contract, not from any LLM string.
"""
import json
import os
import pathlib

import pytest


ROOT = pathlib.Path(__file__).resolve().parents[2]
CONTRACT = ROOT / "contracts" / "CargoProof.py"

CLAIM_AMOUNT = 42_000
DEDUCTIBLE = 2_500

DEMO_EVIDENCE_V1 = [
    {"id": "EV-001", "type": "bill_of_lading",    "content_hash": "sha256:aa", "source": "carrier",   "event": "shipment_departure"},
    {"id": "EV-002", "type": "packing_list",      "content_hash": "sha256:bb", "source": "shipper",   "event": "packing"},
    {"id": "EV-003", "type": "warehouse_photos",  "content_hash": "sha256:cc", "source": "shipper",   "event": "packing"},
    {"id": "EV-004", "type": "pickup_record",     "content_hash": "sha256:dd", "source": "carrier",   "event": "pickup"},
    {"id": "EV-005", "type": "vessel_record",     "content_hash": "sha256:ee", "source": "port",      "event": "loading"},
    {"id": "EV-006", "type": "port_receipt",      "content_hash": "sha256:ff", "source": "port",      "event": "arrival"},
    {"id": "EV-007", "type": "inspection_report", "content_hash": "sha256:11", "source": "inspector", "event": "inspection"},
    {"id": "EV-008", "type": "delivery_receipt",  "content_hash": "sha256:22", "source": "consignee", "event": "delivery"},
    {"id": "EV-009", "type": "damage_photos",     "content_hash": "sha256:33", "source": "consignee", "event": "delivery"},
    {"id": "EV-010", "type": "insurance_policy",  "content_hash": "sha256:44", "source": "insurer",   "event": "issuance"},
]

DEMO_EVIDENCE_V2 = DEMO_EVIDENCE_V1 + [
    {"id": "EV-011", "type": "independent_terminal_inspection",
     "content_hash": "sha256:55", "source": "port", "event": "pre_pickup_inspection"},
]


@pytest.fixture
def deployed(gltest_deploy):
    """Deploy CargoProof to the target network."""
    return gltest_deploy(str(CONTRACT))


@pytest.mark.skipif(
    os.environ.get("GENLAYER_NETWORK", "").lower() in {"", "localnet"} and
    os.environ.get("SKIP_INTEGRATION", "1") == "1",
    reason="set SKIP_INTEGRATION=0 (or point at a live network) to run",
)
def test_full_lifecycle(deployed, gltest_alice, gltest_bob):
    """Alice files, Bob insures. Panel returns partial, Bob challenges,
    v2 evidence overturns to rejected, insurer keeps escrow."""
    # 1. create claim
    claim_id = deployed.connect(gltest_alice).create_claim(
        insurer=str(gltest_bob),
        shipment_id="CP-E2E-001",
        policy_reference="POL-E2E",
        claim_amount_atto=CLAIM_AMOUNT,
        deductible_atto=DEDUCTIBLE,
        currency="GEN",
    )
    assert claim_id.startswith("CP-")

    # 2. commit v1 evidence
    v1 = deployed.connect(gltest_alice).commit_evidence(
        claim_id, json.dumps(DEMO_EVIDENCE_V1))
    assert v1 == 1

    # 3. attach policy text
    deployed.connect(gltest_bob).set_policy_text(
        claim_id,
        "Marine Cargo — All Risks. Deductible: 2500 GEN. Territorial: Lagos to "
        "Rotterdam. Excludes: damage predating insured custody.")

    # 4. fund escrow
    deployed.connect(gltest_bob).fund_escrow(claim_id, value=CLAIM_AMOUNT)
    assert deployed.get_claim(claim_id)["status"] == "ESCROW_FUNDED"

    # 5. submit
    deployed.connect(gltest_alice).submit_for_adjudication(claim_id)

    # 6. FIRST adjudication - the panel decides
    aid1 = deployed.connect(gltest_alice).adjudicate(claim_id)
    a1 = deployed.get_adjudication(claim_id, aid1)
    assert a1["evidence_version"] == 1
    assert a1["decision"] in {"FULLY_COVERED", "PARTIALLY_COVERED", "REJECTED"}
    # examined_count + excluded_count == committed_count
    ev = a1["evidence"]
    assert ev["examined_count"] + ev["excluded_count"] == ev["committed_count"]

    # 7. challenge before finalization
    bond = (CLAIM_AMOUNT * 500) // 10_000
    deployed.connect(gltest_bob).challenge(
        claim_id, "New terminal inspection contradicts the causation finding.",
        value=bond,
    )
    assert deployed.get_claim(claim_id)["status"] == "CHALLENGED"

    # 8. commit v2 evidence and re-adjudicate
    v2 = deployed.connect(gltest_bob).commit_evidence(
        claim_id, json.dumps(DEMO_EVIDENCE_V2))
    assert v2 == 2
    deployed.connect(gltest_bob).start_readjudication(claim_id)
    aid2 = deployed.connect(gltest_bob).adjudicate(claim_id)
    a2 = deployed.get_adjudication(claim_id, aid2)
    assert a2["evidence_version"] == 2
    assert a2["evidence"]["committed_count"] == len(DEMO_EVIDENCE_V2)

    # 9. tick past finality window, then finalize
    for _ in range(3):
        deployed.connect(gltest_alice).tick()
    deployed.connect(gltest_alice).finalize_claim(claim_id)

    # 10. prepare + execute settlement
    deployed.connect(gltest_alice).prepare_settlement(claim_id)
    settlement = deployed.get_settlement(claim_id)
    assert settlement["status"] == "PREPARED"
    assert int(settlement["claimant_amount"]) + int(settlement["insurer_refund"]) == int(settlement["escrow_before"])

    # 11. balance assertions (spec section 44). Only meaningful on an
    # integration harness where GEN transfers are observable; direct mode
    # cannot see `emit_transfer` recipients.
    try:
        claimant_before = int(deployed.get_balance(str(gltest_alice)))
        insurer_before = int(deployed.get_balance(str(gltest_bob)))
        contract_before = int(deployed.get_balance(deployed.address))
    except Exception:
        claimant_before = insurer_before = contract_before = None

    deployed.connect(gltest_alice).execute_settlement(claim_id)
    final = deployed.get_claim(claim_id)
    assert final["status"] == "SETTLED"
    assert int(final["escrow_deposited"]) - int(final["escrow_released"]) == 0

    if claimant_before is not None:
        settlement = deployed.get_settlement(claim_id)
        payout = int(settlement["claimant_amount"])
        refund = int(settlement["insurer_refund"])
        assert int(deployed.get_balance(str(gltest_alice))) == claimant_before + payout, \
            "claimant wallet did not receive the settlement payout"
        assert int(deployed.get_balance(str(gltest_bob))) == insurer_before + refund, \
            "insurer wallet did not receive the settlement refund"
        assert int(deployed.get_balance(deployed.address)) == contract_before - payout - refund, \
            "contract escrow did not release the full amount"
