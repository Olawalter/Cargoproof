"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import type { ClaimDetail, EvidenceView } from "@/lib/contracts/CargoProof";
import { CopyButton } from "@/components/CopyButton";
import { shortHash } from "@/lib/format";

export default function EvidencePage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const { contract, ready } = useContract();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [versions, setVersions] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [ev, setEv] = useState<EvidenceView | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!contract || !ready) return;
    let cancelled = false;
    (async () => {
      try {
        const c = await contract.getClaim(id);
        if (cancelled) return;
        setClaim(c);
        const vs = await contract.getEvidenceVersions(id);
        if (cancelled) return;
        setVersions(vs);
        if (vs.length > 0) setSelected(vs[vs.length - 1]);
      } catch (e: unknown) { setErr(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { cancelled = true; };
  }, [contract, ready, id]);

  useEffect(() => {
    if (!contract || !ready || selected === null) return;
    let cancelled = false;
    contract.getEvidence(id, selected)
      .then((e) => { if (!cancelled) setEv(e); })
      .catch((e) => { if (!cancelled) setErr(e.message); });
    return () => { cancelled = true; };
  }, [contract, ready, id, selected]);

  if (!claim) return <div className="text-navy-500">Loading evidence for {id}…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-navy-500 uppercase tracking-wider">Evidence</div>
          <h1 className="text-2xl font-bold text-navy-900 font-mono">{claim.claim_id}</h1>
          <p className="text-sm text-navy-600 mt-1">{claim.shipment_id} · {claim.policy_reference}</p>
        </div>
        <Link href={`/claims/${id}`} className="btn-ghost">← Claim Room</Link>
      </div>

      <div className="card">
        <div className="card-header font-semibold">Version history — immutable, append-only</div>
        <div className="card-body">
          {versions.length === 0 ? (
            <div className="text-sm text-navy-500">No versions committed.</div>
          ) : (
            <div className="flex gap-2 flex-wrap">
              {versions.map((v) => (
                <button
                  key={v}
                  onClick={() => setSelected(v)}
                  className={`chip ${selected === v ? "border-sky-400 bg-sky-100 text-sky-900" : "border-surface-edge bg-surface-muted text-navy-700"}`}
                >
                  v{v}{v === versions[versions.length - 1] ? " · latest" : ""}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {ev ? (
        <div className="card">
          <div className="card-header flex items-center justify-between">
            <span className="font-semibold">Version {ev.version}</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-navy-500">{shortHash(ev.evidence_root, 10)}</span>
              <CopyButton text={ev.evidence_root} label="evidence root" />
            </div>
          </div>
          <div className="card-body">
            <table className="w-full text-xs border border-surface-edge">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="text-left px-2 py-2">ID</th>
                  <th className="text-left px-2 py-2">Type</th>
                  <th className="text-left px-2 py-2">Source</th>
                  <th className="text-left px-2 py-2">Event</th>
                  <th className="text-left px-2 py-2">Content hash</th>
                  <th className="text-left px-2 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {ev.items.map((it) => (
                  <tr key={it.id} className="border-t border-surface-edge">
                    <td className="px-2 py-2 font-mono">{it.id}</td>
                    <td className="px-2 py-2">{it.type}</td>
                    <td className="px-2 py-2">{it.source}</td>
                    <td className="px-2 py-2">{it.event}</td>
                    <td className="px-2 py-2 font-mono text-navy-500">{shortHash(it.content_hash, 8)}</td>
                    <td className="px-2 py-2"><CopyButton text={it.content_hash} label={it.id} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details className="mt-4">
              <summary className="text-xs text-navy-500 cursor-pointer">Canonical manifest JSON</summary>
              <pre className="mt-2 text-[11px] bg-surface-muted p-3 rounded overflow-auto max-h-64">{ev.manifest_json}</pre>
            </details>
          </div>
        </div>
      ) : (
        <div className="text-navy-500 text-sm">Loading version…</div>
      )}

      {err && <div className="p-3 rounded border border-red-200 bg-red-50 text-red-800 text-sm">{err}</div>}
    </div>
  );
}
