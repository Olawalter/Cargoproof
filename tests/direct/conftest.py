"""Shared helpers for the CargoProof direct-mode suite.

Direct mode runs the contract inside a real GenVM runner but only the leader
function; validators are not exercised. That's fine for state-transition,
access-control, arithmetic and canonicalization tests; the validator is
covered in the integration suite.
"""
import hashlib
import json
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
CONTRACT = ROOT / "contracts" / "CargoProof.py"


DEMO_EVIDENCE_V1 = [
    {"id": "EV-001", "type": "bill_of_lading",       "content_hash": "sha256:aa", "source": "carrier",    "event": "shipment_departure"},
    {"id": "EV-002", "type": "packing_list",         "content_hash": "sha256:bb", "source": "shipper",    "event": "packing"},
    {"id": "EV-003", "type": "warehouse_photos",     "content_hash": "sha256:cc", "source": "shipper",    "event": "packing"},
    {"id": "EV-004", "type": "pickup_record",        "content_hash": "sha256:dd", "source": "carrier",    "event": "pickup"},
    {"id": "EV-005", "type": "vessel_record",        "content_hash": "sha256:ee", "source": "port",       "event": "loading"},
    {"id": "EV-006", "type": "port_receipt",         "content_hash": "sha256:ff", "source": "port",       "event": "arrival"},
    {"id": "EV-007", "type": "inspection_report",    "content_hash": "sha256:11", "source": "inspector",  "event": "inspection"},
    {"id": "EV-008", "type": "delivery_receipt",     "content_hash": "sha256:22", "source": "consignee",  "event": "delivery"},
    {"id": "EV-009", "type": "damage_photos",        "content_hash": "sha256:33", "source": "consignee",  "event": "delivery"},
    {"id": "EV-010", "type": "insurance_policy",     "content_hash": "sha256:44", "source": "insurer",    "event": "issuance"},
]

DEMO_EVIDENCE_V2_APPEND = {
    "id": "EV-011",
    "type": "independent_terminal_inspection",
    "content_hash": "sha256:55",
    "source": "port",
    "event": "pre_pickup_inspection",
}


def canonical_root(shipment_id: str, version: int, items: list) -> str:
    norm = sorted(
        [
            {
                "id": it["id"], "type": it["type"], "content_hash": it["content_hash"],
                "source": it.get("source", ""), "event": it.get("event", ""),
            }
            for it in items
        ],
        key=lambda it: it["id"],
    )
    manifest = {"version": int(version), "shipment_id": shipment_id, "items": norm}
    canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":"))
    return "sha256:" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@pytest.fixture
def contract_path():
    return str(CONTRACT)


@pytest.fixture
def deployed(direct_deploy, contract_path):
    return direct_deploy(contract_path)


def make_llm_result(claim_id: str, evidence_version: int, decision: str,
                    claimed: int, supported: int, deductible: int,
                    committed: int, examined: int,
                    causation: str = "DAMAGE_OCCURRED_DURING_INSURED_TRANSIT",
                    coverage: str = "WITHIN_POLICY_SCOPE") -> str:
    if decision == "REJECTED":
        supported = 0
        bps = 0
        covered = False
        causation_supp = False
        coverage_supp = False
        reason_codes = ["EVIDENCE_INSUFFICIENT"]
    elif decision == "FULLY_COVERED":
        supported = claimed
        bps = 10000
        covered = True
        causation_supp = True
        coverage_supp = True
        reason_codes = ["DAMAGE_CONFIRMED", "POLICY_COVERAGE_CONFIRMED"]
    else:  # PARTIALLY_COVERED
        # derive bps from ratio; caller sets supported explicitly
        bps = int(round((supported / claimed) * 10000)) if claimed else 0
        if bps <= 0:
            bps = 1
        if bps >= 10000:
            bps = 9999
        covered = True
        causation_supp = True
        coverage_supp = True
        reason_codes = ["DAMAGE_CONFIRMED", "TRANSIT_CUSTODY_ESTABLISHED", "POLICY_COVERAGE_CONFIRMED"]

    excluded = committed - examined
    result = {
        "schema_version": "1",
        "claim_id": claim_id,
        "evidence_version": int(evidence_version),
        "decision": decision,
        "covered": covered,
        "causation": {"finding": causation, "supported": causation_supp},
        "coverage": {"finding": coverage, "supported": coverage_supp},
        "loss": {"claimed_amount": int(claimed), "supported_amount": int(supported)},
        "deductible": {"amount": int(deductible)},
        "settlement": {"payout_basis_bps": int(bps)},
        "evidence": {"committed_count": int(committed),
                     "examined_count": int(examined),
                     "excluded_count": int(excluded)},
        "conflicts": [],
        "reason_codes": reason_codes,
    }
    return json.dumps(result)
