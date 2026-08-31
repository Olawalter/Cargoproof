"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import type { ProtocolInfo } from "@/lib/contracts/CargoProof";
import { getContractAddress } from "@/lib/genlayer/client";
import { shortHash } from "@/lib/format";

export default function HomePage() {
  const { contract, ready } = useContract();
  const [info, setInfo] = useState<ProtocolInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const contractAddress = getContractAddress();

  useEffect(() => {
    if (!ready || !contract) return;
    let cancelled = false;
    contract.getProtocolInfo()
      .then((i) => { if (!cancelled) setInfo(i); })
      .catch((e) => { if (!cancelled) setErr(e.message); });
    return () => { cancelled = true; };
  }, [contract, ready]);

  return (
    <div className="space-y-12">
      <section className="text-center py-12">
        <div className="inline-block px-3 py-1 mb-4 rounded-full bg-sky-100 text-sky-800 text-xs font-medium tracking-wider uppercase">
          Trustless cargo insurance
        </div>
        <h1 className="text-5xl font-black text-navy-900 tracking-tight">
          Proof <span className="text-accent">→</span> Adjudication <span className="text-accent">→</span> Finality <span className="text-accent">→</span> Payment
        </h1>
        <p className="mt-4 max-w-2xl mx-auto text-lg text-navy-600">
          Money moves only after a GenLayer adjudication reaches the finalized state
          and the contract deterministically authorizes settlement from escrow.
          No AI is trusted to send money.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/claims/new" className="btn-accent">File a claim</Link>
          <Link href="/claims" className="btn-ghost">Browse register</Link>
        </div>
      </section>

      <section className="grid md:grid-cols-3 gap-6">
        <Feature title="Committed evidence" body="Every claim binds to a cryptographic evidence root. A challenge appends a new version — history is never overwritten." />
        <Feature title="GenLayer adjudication" body="An intelligent contract reads the evidence, applies the policy, and returns a structured JSON verdict validators must agree on." />
        <Feature title="Deterministic settlement" body="The verdict yields a payout basis in bps. The contract does the arithmetic and emits from escrow. No LLM ever specifies an amount." />
      </section>

      <section className="card">
        <div className="card-header flex items-center justify-between">
          <div className="font-semibold text-navy-900">Protocol</div>
          {contractAddress ? (
            <span className="font-mono text-xs text-navy-500">{shortHash(contractAddress, 8)}</span>
          ) : (
            <span className="chip border-red-200 bg-red-50 text-red-800">
              NEXT_PUBLIC_CONTRACT_ADDRESS not set
            </span>
          )}
        </div>
        <div className="card-body">
          {err && <div className="text-red-700 text-sm mb-2">{err}</div>}
          {info ? (
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-6">
              <Metric label="Version" value={info.protocol_version} />
              <Metric label="Claims" value={String(info.claim_count)} />
              <Metric label="Finality window (ticks)" value={String(info.finality_window_ticks)} />
              <Metric label="Current tick" value={String(info.current_tick)} />
              <Metric label="Challenge bond" value={`${info.challenge_bond_bps / 100}%`} />
              <Metric label="Schema" value={`v${info.schema_version}`} />
              <Metric label="Chain" value="StudioNet" />
            </dl>
          ) : contractAddress ? (
            <div className="text-navy-500 text-sm">Loading…</div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Feature({ title, body }: { title: string; body: string }) {
  return (
    <div className="card">
      <div className="card-body">
        <div className="text-navy-900 font-semibold mb-2">{title}</div>
        <div className="text-sm text-navy-600 leading-relaxed">{body}</div>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="field-label">{label}</div>
      <div className="field-value mt-1">{value}</div>
    </div>
  );
}
