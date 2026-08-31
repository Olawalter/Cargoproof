"""Section 12: authoritative external data.

Insurer registers URLs the panel is allowed to consult. During adjudication
the URLs are fetched INSIDE the nondet block (both leader and validator),
appended to the prompt as EXTERNAL CONTEXT, and the LLM's structured
verdict still passes the same schema checks.
"""
import json

from .conftest import DEMO_EVIDENCE_V1, make_llm_result


def _prime(direct_vm, deployed, alice, bob):
    direct_vm.sender = alice
    cid = deployed.create_claim(str(bob), "CP-AUTH-001", "POL", 42_000, 2_500, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))
    direct_vm.sender = bob
    direct_vm.value = 42_000
    deployed.fund_escrow(cid)
    direct_vm.value = 0
    direct_vm.sender = alice
    deployed.submit_for_adjudication(cid)
    return cid


def test_set_authoritative_sources_validates(direct_vm, deployed, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "CP-AUTH-1", "POL", 100, 1, "GEN")

    # only insurer can set
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("insurer only"):
        deployed.set_authoritative_sources(cid, json.dumps(["https://example.com/a"]))

    # http(s) enforced
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("authoritative url must be http"):
        deployed.set_authoritative_sources(cid, json.dumps(["ftp://x/y"]))

    # must be a list
    with direct_vm.expect_revert("sources must be a JSON list"):
        deployed.set_authoritative_sources(cid, json.dumps({"a": 1}))

    # too many
    urls = [f"https://example.com/{i}" for i in range(20)]
    with direct_vm.expect_revert("at most 8"):
        deployed.set_authoritative_sources(cid, json.dumps(urls))

    # happy path: dedup + sort
    deployed.set_authoritative_sources(
        cid, json.dumps(["https://b.example/1", "https://a.example/x", "https://a.example/x"])
    )
    stored = deployed.get_authoritative_sources(cid)
    assert json.loads(stored) == ["https://a.example/x", "https://b.example/1"]


def test_sources_frozen_after_submit(direct_vm, deployed, direct_alice, direct_bob):
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("illegal transition from SUBMITTED"):
        deployed.set_authoritative_sources(cid, json.dumps(["https://x.example"]))


def test_adjudication_with_authoritative_source(direct_vm, deployed, direct_alice, direct_bob):
    """A registered URL is fetched inside the nondet block; the LLM sees it
    as EXTERNAL CONTEXT but the verdict schema still passes."""
    direct_vm.sender = direct_alice
    cid = deployed.create_claim(str(direct_bob), "CP-AUTH-2", "POL", 42_000, 2_500, "GEN")
    deployed.commit_evidence(cid, json.dumps(DEMO_EVIDENCE_V1))

    direct_vm.sender = direct_bob
    deployed.set_authoritative_sources(cid, json.dumps([
        "https://port.example/manifest",
    ]))
    direct_vm.value = 42_000
    deployed.fund_escrow(cid)
    direct_vm.value = 0

    direct_vm.sender = direct_alice
    deployed.submit_for_adjudication(cid)

    # Mock the URL fetch and the LLM response
    direct_vm.mock_web(
        r".*port\.example/manifest.*",
        {"status": 200, "body": '{"vessel_arrived": true, "damage_noted": "on delivery"}'},
    )
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    aid = deployed.adjudicate(cid)
    a = deployed.get_adjudication(cid, aid)
    assert a["decision"] == "PARTIALLY_COVERED"
    # the authoritative source is preserved on-chain
    stored = deployed.get_authoritative_sources(cid)
    assert "port.example/manifest" in stored


def test_adjudication_without_sources_still_works(direct_vm, deployed, direct_alice, direct_bob):
    """No sources registered → EXTERNAL CONTEXT block is omitted; adjudication
    behaves exactly as before."""
    cid = _prime(direct_vm, deployed, direct_alice, direct_bob)
    direct_vm.mock_llm(
        r".*independent cargo insurance adjudicator.*",
        make_llm_result(cid, 1, "PARTIALLY_COVERED",
                        claimed=42_000, supported=31_500, deductible=2_500,
                        committed=10, examined=10),
    )
    aid = deployed.adjudicate(cid)
    assert aid == 1
    stored = deployed.get_authoritative_sources(cid)
    assert stored == "[]"
