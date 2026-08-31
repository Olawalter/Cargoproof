"""Chain of custody: append-only chaining, timestamp ordering, event hash."""
import json


def _open(direct_vm, deployed, alice, bob):
    direct_vm.sender = alice
    return deployed.create_claim(str(bob), "CP-DEMO-CUST", "POL", 100, 1, "GEN")


def test_first_custody_event_has_empty_previous(
    direct_vm, deployed, direct_alice, direct_bob
):
    _open(direct_vm, deployed, direct_alice, direct_bob)
    ev_id = deployed.add_custody_event(
        "CP-DEMO-CUST", "PACKED", "shipper", 1000, "Lagos-WHS", json.dumps([])
    )
    assert ev_id == "CP-DEMO-CUST-EV0001"

    chain = list(deployed.get_custody("CP-DEMO-CUST"))
    assert len(chain) == 1
    assert chain[0]["previous_event"] == ""
    assert chain[0]["event_hash"].startswith("sha256:")


def test_second_event_chains_previous_hash(direct_vm, deployed, direct_alice, direct_bob):
    _open(direct_vm, deployed, direct_alice, direct_bob)
    e1 = deployed.add_custody_event(
        "CP-DEMO-CUST", "PACKED", "shipper", 1000, "Lagos", json.dumps([])
    )
    deployed.add_custody_event(
        "CP-DEMO-CUST", "PICKUP", "carrier", 1500, "Lagos", json.dumps(["EV-004"])
    )
    chain = list(deployed.get_custody("CP-DEMO-CUST"))
    assert len(chain) == 2
    assert chain[1]["previous_event"] == chain[0]["event_hash"]
    assert chain[1]["event_id"] == "CP-DEMO-CUST-EV0002"


def test_out_of_order_timestamp_rejected(direct_vm, deployed, direct_alice, direct_bob):
    _open(direct_vm, deployed, direct_alice, direct_bob)
    deployed.add_custody_event(
        "CP-DEMO-CUST", "PACKED", "shipper", 2000, "Lagos", json.dumps([])
    )
    with direct_vm.expect_revert("event timestamp cannot precede prior event"):
        deployed.add_custody_event(
            "CP-DEMO-CUST", "PICKUP", "carrier", 1500, "Lagos", json.dumps([])
        )


def test_missing_shipment_rejected(direct_vm, deployed, direct_alice):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("shipment_id required"):
        deployed.add_custody_event("", "PACKED", "x", 1, "here", json.dumps([]))


def test_zero_timestamp_rejected(direct_vm, deployed, direct_alice):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("timestamp must be > 0"):
        deployed.add_custody_event(
            "SHIP-X", "PACKED", "x", 0, "here", json.dumps([])
        )


def test_evidence_ids_must_be_json_list(direct_vm, deployed, direct_alice):
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("evidence_ids must be JSON list"):
        deployed.add_custody_event("SHIP-X", "PACKED", "x", 1, "here", "notjson")


def test_get_custody_unknown_ship_returns_empty(direct_vm, deployed, direct_alice):
    direct_vm.sender = direct_alice
    chain = list(deployed.get_custody("does-not-exist"))
    assert chain == []
