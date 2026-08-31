"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import * as txlog from "@/lib/txlog";
import { CopyButton } from "@/components/CopyButton";
import { shortHash } from "@/lib/format";

export default function ActivityPage() {
  const [rows, setRows] = useState<txlog.TxRecord[]>([]);

  useEffect(() => {
    const refresh = () => setRows(txlog.all());
    refresh();
    window.addEventListener("cargoproof:tx", refresh);
    return () => window.removeEventListener("cargoproof:tx", refresh);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Transaction activity</h1>
          <p className="text-sm text-navy-600 mt-1">
            Every write you signed from this browser. This log lives in your
            own storage - authoritative state is always the contract.
          </p>
        </div>
        <button className="btn-ghost" onClick={() => { txlog.clear(); setRows([]); }}>
          Clear log
        </button>
      </div>

      <div className="card">
        {rows.length === 0 ? (
          <div className="p-6 text-navy-500 text-sm">
            Nothing recorded yet. Send a write from any page and it will appear here.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-navy-600 text-xs uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-3">When</th>
                <th className="text-left px-4 py-3">Function</th>
                <th className="text-left px-4 py-3">Claim</th>
                <th className="text-left px-4 py-3">Sender</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-left px-4 py-3">Hash</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const when = new Date(r.submitted_at).toISOString().replace("T", " ").slice(0, 19);
                return (
                  <tr key={r.hash} className="border-t border-surface-edge">
                    <td className="px-4 py-3 font-mono text-xs text-navy-600">{when}</td>
                    <td className="px-4 py-3 font-semibold text-navy-900">{r.fn}</td>
                    <td className="px-4 py-3">
                      {r.claim_id ? (
                        <Link href={`/claims/${r.claim_id}`} className="link font-mono text-xs">{r.claim_id}</Link>
                      ) : (
                        <span className="text-navy-400 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-navy-500">{shortHash(r.sender, 6)}</td>
                    <td className="px-4 py-3">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-4 py-3 flex items-center gap-2">
                      <span className="font-mono text-xs text-navy-500">{shortHash(r.hash, 8)}</span>
                      <CopyButton text={r.hash} label="tx hash" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: txlog.TxRecord["status"] }) {
  const p: Record<txlog.TxRecord["status"], string> = {
    SUBMITTED: "border-sky-200 bg-sky-50 text-sky-800",
    ACCEPTED:  "border-emerald-200 bg-emerald-50 text-emerald-800",
    FINALIZED: "border-emerald-300 bg-emerald-100 text-emerald-900",
    FAILED:    "border-red-300 bg-red-50 text-red-800",
  };
  return <span className={`chip ${p[status]}`}>{status}</span>;
}
