"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getAddress } from "viem";
import { ADD_CHAIN_PARAMS, CHAIN_HEX, CHAIN_NAME } from "./genlayer/client";

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: never[]) => void) => void;
  removeListener?: (event: string, handler: (...args: never[]) => void) => void;
}

export type WalletInfo = { uuid: string; name: string; icon: string; rdns: string };
export type Discovered = { info: WalletInfo; provider: Eip1193Provider };

interface WalletState {
  address: string;
  isConnected: boolean;
  connecting: boolean;
  wallets: Discovered[];
  hasWallet: boolean;
  provider: Eip1193Provider | null;
  chainId: string | null;
  chainName: string;
  isOnCorrectNetwork: boolean;
  connect: (w?: Discovered) => Promise<void>;
  disconnect: () => void;
  switchNetwork: () => Promise<void>;
}

const Ctx = createContext<WalletState | null>(null);
const CONNECTED_KEY = "cargoproof_connected_rdns";

async function requestChain(provider: Eip1193Provider): Promise<void> {
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await provider.request({ method: "wallet_addEthereumChain", params: [ADD_CHAIN_PARAMS] });
      return;
    }
    throw err;
  }
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [wallets, setWallets] = useState<Discovered[]>([]);
  const [chainId, setChainId] = useState<string | null>(null);
  const providerRef = useRef<Eip1193Provider | null>(null);
  const [provider, setProvider] = useState<Eip1193Provider | null>(null);

  const disconnect = useCallback(() => {
    setAddress("");
    setChainId(null);
    providerRef.current = null;
    setProvider(null);
    if (typeof window !== "undefined") localStorage.removeItem(CONNECTED_KEY);
  }, []);

  const bind = useCallback(async (raw: string, p: Eip1193Provider) => {
    providerRef.current = p;
    setProvider(p);
    setAddress(getAddress(raw));
    try {
      setChainId((await p.request({ method: "eth_chainId" })) as string);
    } catch {
      setChainId(null);
    }
    const onAccounts = (...args: never[]) => {
      const accs = args[0] as unknown as string[];
      if (accs?.[0]) setAddress(getAddress(accs[0]));
      else disconnect();
    };
    const onChain = (...args: never[]) => setChainId(args[0] as unknown as string);
    p.removeListener?.("accountsChanged", onAccounts);
    p.removeListener?.("chainChanged", onChain);
    p.on?.("accountsChanged", onAccounts);
    p.on?.("chainChanged", onChain);
  }, [disconnect]);

  useEffect(() => {
    function onAnnounce(e: Event) {
      const d = (e as CustomEvent).detail as Discovered;
      if (!d?.info?.uuid) return;
      setWallets((prev) => prev.some((p) => p.info.uuid === d.info.uuid) ? prev : [...prev, d]);
    }
    window.addEventListener("eip6963:announceProvider", onAnnounce as EventListener);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const t = setTimeout(() => {
      const legacy = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
      if (legacy) {
        setWallets((prev) => prev.length === 0 ? [{
          info: { uuid: "legacy", name: "Browser wallet", icon: "", rdns: "legacy" },
          provider: legacy,
        }] : prev);
      }
    }, 500);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce as EventListener);
      clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (address || typeof window === "undefined") return;
    const rdns = localStorage.getItem(CONNECTED_KEY);
    if (!rdns) return;
    const w = wallets.find((x) => x.info.rdns === rdns);
    if (!w) return;
    w.provider.request({ method: "eth_accounts" }).then((accs) => {
      const list = accs as string[];
      if (list?.[0]) return bind(list[0], w.provider);
    }).catch(() => {});
  }, [wallets, address, bind]);

  const connect = useCallback(async (w?: Discovered) => {
    const pick = w ?? wallets[0];
    if (!pick) throw new Error("No wallet detected. Install MetaMask, Rabby, or another EIP-1193 wallet.");
    setConnecting(true);
    try {
      const accs = (await pick.provider.request({ method: "eth_requestAccounts" })) as string[];
      if (!accs?.[0]) throw new Error("No account selected.");
      try { await requestChain(pick.provider); } catch {}
      await bind(accs[0], pick.provider);
      localStorage.setItem(CONNECTED_KEY, pick.info.rdns);
    } finally {
      setConnecting(false);
    }
  }, [wallets, bind]);

  const switchNetwork = useCallback(async () => {
    const p = providerRef.current;
    if (!p) return;
    await requestChain(p);
    try { setChainId((await p.request({ method: "eth_chainId" })) as string); } catch {}
  }, []);

  const isOnCorrectNetwork = chainId != null && parseInt(chainId, 16) === parseInt(CHAIN_HEX, 16);

  return (
    <Ctx.Provider value={{
      address, isConnected: Boolean(address), connecting,
      wallets, hasWallet: wallets.length > 0, provider,
      chainId, chainName: CHAIN_NAME, isOnCorrectNetwork,
      connect, disconnect, switchNetwork,
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used within a WalletProvider");
  return v;
}

export function formatAddress(address: string | null, maxLength = 12): string {
  if (!address) return "";
  if (address.length <= maxLength) return address;
  const head = Math.floor((maxLength - 3) / 2);
  const tail = Math.ceil((maxLength - 3) / 2);
  return `${address.slice(0, head)}...${address.slice(-tail)}`;
}
