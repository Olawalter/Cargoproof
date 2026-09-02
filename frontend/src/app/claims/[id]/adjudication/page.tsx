"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import type { ClaimDetail, Adjudication } from "@/lib/contracts/CargoProof";
import { DecisionChip } from "@/components/StatusChip";
import { formatGen } from "@/lib/format";

export default function AdjudicationPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const { contract, ready } = useContract();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [ids, setIds] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [a, setA] = useState<Adjudication | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!contract || !ready) return;
    let cancelled = false;
    (async () => {
      try {
        const c = await contract.getClaim(id);
        if (cancelled) return;
        setClaim(c);
        const list = await contract.listAdjudications(id);
        if (cancelled) return;
        setIds(list);
        if (list.length > 0) setSelected(list[list.length - 1]);
      } catch (e: unknown) { setErr(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { cancelled = true; };
  }, [contract, ready, id]);

  useEffect(() => {
    if (!contract || !ready || selected === null) return;
    let cancelled = false;
    contract.getAdjudication(id, selected)
      .then((x) => { if (!cancelled) setA(x); })
      .catch((e) => { if (!cancelled) setErr(e.message); });
    return () => { cancelled = true; };
  }, [contract, ready, id, selected]);

  if (!claim) return <div className="text-navy-500">Loading adjudication for {id}…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-navy-500 uppercase tracking-wider">Adjudication history</div>
          <h1 className="text-2xl font-bold text-navy-900 font-mono">{claim.claim_id}</h1>
        </div>
        <Link href={`/claims/${id}`} className="btn-ghost">← Claim Room</Link>
      </div>

      {err && <div className="p-3 rounded border border-red-200 bg-red-50 text-red-800 text-sm">{err}</div>}

      <div className="card">
        <div className="card-header font-semibold">Rounds — each bound to an evidence version</div>
        <div className="card-body">
          {ids.length === 0 ? (
            <div className="text-sm text-navy-500">No adjudication rounds yet.</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {ids.map((n) => (
                <button
                  key={n}
                  onClick={() => setSelected(n)}
                  className={`chip ${selected === n ? "border-sky-400 bg-sky-100 text-sky-900" : "border-surface-edge bg-surface-muted text-navy-700"}`}
                >
                  #{n}{n === ids[ids.length - 1] ? " · latest" : ""}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {a && (
        <div className="card">
          <div className="card-header flex items-center gap-3">
            <span className="font-semibold">Adjudication #{a.adjudication_id}</span>
            <DecisionChip decision={a.decision} />
            <span className="text-xs text-navy-500">v{a.evidence_version}</span>
          </div>
          <div className="card-body space-y-5">
            <div className="grid md:grid-cols-4 gap-6">
              <M label="Payout basis" value={`${a.settlement.payout_basis_bps / 100}%`} />
              <M label="Claimed" value={formatGen(a.loss.claimed_amount)} />
              <M label="Supported" value={formatGen(a.loss.supported_amount)} />
              <M label="Deductible (panel echo)" value={formatGen(a.deductible.amount)} />
            </div>

            {/* Deductible integrity — the money-facing invariant. */}
            <div className="border border-emerald-200 bg-emerald-50 rounded p-3 text-xs text-emerald-900">
              <div className="font-semibold mb-1">Deductible integrity</div>
              <div>
                Settlement always subtracts the <b>stored claim deductible</b>
                (<span className="font-mono">{formatGen(claim.deductible)}</span>), not the
                panel-returned value shown above. The contract refuses any
                adjudication whose echoed deductible or claim amount differs
                from the stored claim — the model cannot shift either
                party's amount by a single atto.
                {(BigInt(String(a.deductible.amount)) === BigInt(String(claim.deductible))) ? (
                  <span className="ml-1 text-emerald-800">✓ Panel matches stored claim.</span>
                ) : (
                  <span className="ml-1 text-red-800 font-semibold">
                    ✗ Mismatch present — this adjudication would have been refused.
                  </span>
                )}
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-6">
              <M label="Committed" value={String(a.evidence.committed_count)} />
              <M label="Examined" value={String(a.evidence.examined_count)} />
              <M label="Excluded" value={String(a.evidence.excluded_count)} />
            </div>
            <div>
              <div className="field-label mb-1">Causation</div>
              <div className="text-sm">{a.causation.finding} · <span className={a.causation.supported ? "text-emerald-700" : "text-red-700"}>{a.causation.supported ? "supported" : "not supported"}</span></div>
            </div>
            <div>
              <div className="field-label mb-1">Coverage</div>
              <div className="text-sm">{a.coverage.finding} · <span className={a.coverage.supported ? "text-emerald-700" : "text-red-700"}>{a.coverage.supported ? "supported" : "not supported"}</span></div>
            </div>
            <div>
              <div className="field-label mb-1">Reason codes</div>
              <div className="flex flex-wrap gap-2">
                {a.reason_codes.map((r) => <span key={r} className="chip border-sky-200 bg-sky-50 text-sky-800">{r}</span>)}
              </div>
            </div>
            <details>
              <summary className="text-xs text-navy-500 cursor-pointer">Raw panel JSON (what validators agreed on)</summary>
              <pre className="mt-2 text-[11px] bg-surface-muted p-3 rounded overflow-auto max-h-72">{a.raw_result_json}</pre>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}

function M({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="field-label">{label}</div>
      <div className="field-value mt-1">{value}</div>
    </div>
  );
}
