"""
Deploy CargoProof.py to a GenLayer network.

    python scripts/deploy.py                 # uses default network from .env
    GENLAYER_NETWORK=studionet python scripts/deploy.py

Uses the same genlayer-py client library as the frontend, so the address
this prints is deployable-verifiable with:

    genlayer schema <address>
"""
from __future__ import annotations

import os
import pathlib
import sys

from dotenv import load_dotenv

load_dotenv()

ROOT = pathlib.Path(__file__).resolve().parents[1]
CONTRACT = ROOT / "contracts" / "CargoProof.py"


def main() -> int:
    if not CONTRACT.exists():
        print(f"contract not found: {CONTRACT}", file=sys.stderr)
        return 2

    try:
        from genlayer_py import create_client  # type: ignore
        from genlayer_py.chains import studionet  # type: ignore
    except ImportError:
        print(
            "genlayer_py is not installed. `pip install genlayer-py` or use the "
            "TypeScript deployer in frontend/scripts if you prefer.",
            file=sys.stderr,
        )
        return 3

    private_key = os.environ.get("DEPLOYER_PRIVATE_KEY", "").strip()
    if not private_key:
        print(
            "set DEPLOYER_PRIVATE_KEY in .env (StudioNet is gasless; still needs "
            "a key for authorship).",
            file=sys.stderr,
        )
        return 4

    client = create_client(chain=studionet, account=private_key)
    src = CONTRACT.read_bytes()
    receipt = client.deploy_contract(code=src, args=[], wait_status="ACCEPTED")
    address = receipt["contract_address"] if isinstance(receipt, dict) else receipt.contract_address
    print(f"DEPLOYED: {address}")
    print(
        "\nNext:\n"
        f"  echo NEXT_PUBLIC_CONTRACT_ADDRESS={address} >> frontend/.env.local\n"
        f"  genlayer schema {address}\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
