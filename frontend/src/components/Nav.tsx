"use client";

import Link from "next/link";
import { useWallet, formatAddress } from "@/lib/wallet";

const links = [
  { href: "/", label: "Home" },
  { href: "/claims", label: "Claims" },
  { href: "/claims/new", label: "Create Claim" },
  { href: "/activity", label: "Activity" },
  { href: "/docs", label: "Docs" },
];

export function Nav() {
  const w = useWallet();
  return (
    <header className="border-b border-surface-edge bg-white/80 backdrop-blur">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-md bg-sky-600 grid place-items-center text-white font-black text-lg">C</div>
            <div className="leading-tight">
              <div className="font-bold text-navy-900 text-base">CargoProof</div>
              <div className="text-[10px] uppercase tracking-widest text-navy-500">Proof-to-Payment</div>
            </div>
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="text-navy-700 hover:text-navy-900">{l.label}</Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {w.isConnected ? (
            <>
              <span className={`chip ${w.isOnCorrectNetwork ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                {w.isOnCorrectNetwork ? w.chainName : "Wrong network"}
              </span>
              {!w.isOnCorrectNetwork && (
                <button onClick={w.switchNetwork} className="btn-ghost">Switch</button>
              )}
              <span className="font-mono text-xs text-navy-700">{formatAddress(w.address, 14)}</span>
              <button onClick={w.disconnect} className="btn-ghost">Disconnect</button>
            </>
          ) : (
            <button
              onClick={() => w.connect()}
              disabled={w.connecting || !w.hasWallet}
              className="btn-primary"
              title={w.hasWallet ? "" : "No injected wallet detected"}
            >
              {w.connecting ? "Connecting…" : w.hasWallet ? "Connect wallet" : "No wallet"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
