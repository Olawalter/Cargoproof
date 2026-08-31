"use client";

import { useEffect, useMemo, useState } from "react";
import { CargoProof } from "./contracts/CargoProof";
import { getContractAddress, getStudioUrl } from "./genlayer/client";
import { useWallet } from "./wallet";

export function useContract(): { contract: CargoProof | null; address: string; ready: boolean } {
  const wallet = useWallet();
  const addr = getContractAddress();
  const [contract, setContract] = useState<CargoProof | null>(null);
  useEffect(() => {
    if (!addr) { setContract(null); return; }
    const c = new CargoProof(addr, wallet.address || null, getStudioUrl(), wallet.provider || undefined);
    setContract(c);
  }, [addr, wallet.address, wallet.provider]);
  return useMemo(() => ({ contract, address: addr, ready: !!contract && !!addr }), [contract, addr]);
}
