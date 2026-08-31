"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import type { ClaimRow } from "@/lib/contracts/CargoProof";
import { formatGen, shortHash } from "@/lib/format";
import { StatusChip } from "@/components/StatusChip";

export default function ClaimsPage() {
  const { contract, ready } = useContract();
  const [rows, setRows] = useState<ClaimRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || !contract) return;
    let cancelled = false;
    contract.listClaims(0, 200)
      .then((res) => { if (!cancelled) setRows(res.rows); })
      .catch((e) => { if (!cancelled) setErr(e.message); });
    return () => { cancelled = true; };
  }, [contract, ready]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Claims register</h1>
          <p className="text-sm text-navy-600 mt-1">Every claim on the contract. Public, ordered oldest first.</p>
        </div>
        <Link href="/claims/new" className="btn-accent">New claim</Link>
      </div>

      <div className="card">
        {err && <div className="p-4 text-red-700 text-sm">{err}</div>}
        {!rows ? (
          <div className="p-6 text-navy-500 text-sm">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-navy-500 text-sm">No claims yet.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-navy-600 text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-3">Claim</th>
                <th className="text-left px-4 py-3">Shipment</th>
                <th className="text-left px-4 py-3">Amount</th>
                <th className="text-left px-4 py-3">Escrow</th>
                <th className="text-left px-4 py-3">v</th>
                <th className="text-left px-4 py-3">Adj</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-left px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.claim_id} className="border-t border-surface-edge">
                  <td className="px-4 py-3 font-mono">{r.claim_id}</td>
                  <td className="px-4 py-3">{r.shipment_id}</td>
                  <td className="px-4 py-3">{formatGen(r.claim_amount)}</td>
                  <td className="px-4 py-3 text-navy-600">
                    {formatGen(BigInt(String(r.escrow_deposited)) - BigInt(String(r.escrow_released)))}
                  </td>
                  <td className="px-4 py-3">{r.latest_evidence_version}</td>
                  <td className="px-4 py-3">{r.latest_adjudication_id}</td>
                  <td className="px-4 py-3"><StatusChip status={r.status} /></td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/claims/${r.claim_id}`} className="link">Open →</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
