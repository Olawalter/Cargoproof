"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import type { ClaimDetail, CustodyEventView } from "@/lib/contracts/CargoProof";
import { CopyButton } from "@/components/CopyButton";
import { shortHash } from "@/lib/format";

export default function CustodyPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const { contract, ready } = useContract();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [chain, setChain] = useState<CustodyEventView[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!contract || !ready) return;
    let cancelled = false;
    (async () => {
      try {
        const c = await contract.getClaim(id);
        if (cancelled) return;
        setClaim(c);
        const list = await contract.getCustody(c.shipment_id);
        if (cancelled) return;
        setChain(list);
      } catch (e: unknown) { setErr(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { cancelled = true; };
  }, [contract, ready, id]);

  if (!claim) return <div className="text-navy-500">Loading custody chain for {id}…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-navy-500 uppercase tracking-wider">Chain of custody</div>
          <h1 className="text-2xl font-bold text-navy-900 font-mono">{claim.shipment_id}</h1>
          <p className="text-sm text-navy-600 mt-1">Claim {claim.claim_id}</p>
        </div>
        <Link href={`/claims/${id}`} className="btn-ghost">← Claim Room</Link>
      </div>

      {err && <div className="p-3 rounded border border-red-200 bg-red-50 text-red-800 text-sm">{err}</div>}

      <div className="card">
        <div className="card-body">
          {chain.length === 0 ? (
            <div className="text-navy-500 text-sm">No custody events recorded for this shipment.</div>
          ) : (
            <ol className="space-y-4">
              {chain.map((e, i) => (
                <li key={e.event_id} className="flex gap-4 items-start">
                  <div className="flex flex-col items-center">
                    <div className="w-10 h-10 rounded-full bg-sky-600 text-white grid place-items-center text-sm font-bold">{i + 1}</div>
                    {i < chain.length - 1 && <div className="w-px flex-1 bg-surface-edge my-1" style={{ minHeight: 40 }} />}
                  </div>
                  <div className="flex-1 border border-surface-edge rounded p-3">
                    <div className="flex items-center justify-between">
                      <div className="font-semibold text-navy-900 text-sm">{e.event_type}</div>
                      <div className="font-mono text-[11px] text-navy-500">t={e.timestamp}</div>
                    </div>
                    <div className="text-xs text-navy-600 mt-1">{e.actor} at {e.location}</div>
                    {e.evidence_ids.length > 0 && (
                      <div className="text-[11px] text-navy-500 font-mono mt-1">
                        supporting: {e.evidence_ids.join(", ")}
                      </div>
                    )}
                    <div className="text-[11px] text-navy-500 font-mono mt-2 flex items-center gap-2">
                      hash <span className="text-navy-700">{shortHash(e.event_hash, 8)}</span> <CopyButton text={e.event_hash} label="event hash" />
                    </div>
                    {e.previous_event && (
                      <div className="text-[11px] text-navy-400 font-mono">
                        prev {shortHash(e.previous_event, 8)}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
