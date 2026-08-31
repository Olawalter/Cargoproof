"""Evidence commitment: canonicalization, versioning, duplicate + shape rejection."""
import json

from .conftest import DEMO_EVIDENCE_V1, DEMO_EVIDENCE_V2_APPEND, canonical_root


def _open_claim(direct_vm, deployed, alice, bob):
    direct_vm.sender = alice
    return deployed.create_claim(str(bob), "CP-DEMO-001", "POL", 42_000, 2_500, "GEN")


def test_commit_evidence_creates_v1_and_root_is_deterministic(
    direct_vm, deployed, direct_alice, direct_bob
):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    v = deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    assert v == 1
    ev = deployed.get_evidence(cid, 1)
    assert ev["version"] == 1
    assert ev["evidence_root"] == canonical_root("CP-DEMO-001", 1, DEMO_EVIDENCE_V1)
    c = deployed.get_claim(cid)
    assert c["latest_evidence_version"] == 1
    assert c["latest_evidence_root"] == ev["evidence_root"]
    assert c["status"] == "EVIDENCE_COMMITTED"


def test_commit_evidence_second_version_preserves_first(
    direct_vm, deployed, direct_alice, direct_bob
):
    """We only get to v2 via challenge, but the versioning ledger is testable
    directly: commit twice from DRAFT then EVIDENCE_COMMITTED."""
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))

    # rewinding into CHALLENGED needs adjudication flow; test the ledger itself
    # by re-committing while still in EVIDENCE_COMMITTED (contract permits it).
    v2 = deployed.commit_evidence(
        cid,
        json.dumps(DEMO_EVIDENCE_V1 + [DEMO_EVIDENCE_V2_APPEND]),
    )
    assert v2 == 2

    ev1 = deployed.get_evidence(cid, 1)
    ev2 = deployed.get_evidence(cid, 2)
    assert ev1["version"] == 1
    assert ev2["version"] == 2
    assert ev1["evidence_root"] != ev2["evidence_root"]
    assert len(ev2["items"]) == len(DEMO_EVIDENCE_V1) + 1

    versions = deployed.get_evidence_versions(cid)
    assert list(versions) == [1, 2]


def test_commit_rejects_duplicate_ids(direct_vm, deployed, direct_alice, direct_bob):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    dup = DEMO_EVIDENCE_V1 + [dict(DEMO_EVIDENCE_V1[0])]
    with direct_vm.expect_revert("duplicate evidence id"):
        deployed.commit_evidence(cid, json.dumps(dup))


def test_commit_requires_at_least_one_item(direct_vm, deployed, direct_alice, direct_bob):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    with direct_vm.expect_revert("at least one evidence item required"):
        deployed.commit_evidence(cid, "[]")


def test_commit_rejects_missing_fields(direct_vm, deployed, direct_alice, direct_bob):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    bad = [{"id": "", "type": "x", "content_hash": "sha256:x"}]
    with direct_vm.expect_revert("evidence item requires id, type and content_hash"):
        deployed.commit_evidence(cid, json.dumps(bad))


def test_commit_rejects_non_list_json(direct_vm, deployed, direct_alice, direct_bob):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    with direct_vm.expect_revert("evidence items must be a list"):
        deployed.commit_evidence(cid, json.dumps({"foo": "bar"}))


def test_commit_rejects_malformed_json(direct_vm, deployed, direct_alice, direct_bob):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    with direct_vm.expect_revert("evidence items not valid JSON"):
        deployed.commit_evidence(cid, "{{not json")


def test_third_party_cannot_commit(direct_vm, deployed, direct_alice, direct_bob, direct_charlie):
    cid = _open_claim(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_charlie
    with direct_vm.expect_revert("not a claim participant"):
        deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
