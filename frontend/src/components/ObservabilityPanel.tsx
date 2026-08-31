"use client";

import type { ClaimDetail } from "@/lib/contracts/CargoProof";
import { CopyButton } from "./CopyButton";
import { StatusChip } from "./StatusChip";
import { shortHash } from "@/lib/format";
import { getContractAddress } from "@/lib/genlayer/client";

export function ObservabilityPanel({ claim, lastTxHash }: { claim: ClaimDetail; lastTxHash?: string | null }) {
  const contract = getContractAddress();
  const escrowAvailable = BigInt(String(claim.escrow_deposited)) - BigInt(String(claim.escrow_released));
  const rows: Array<{ label: string; value: string; copy?: string }> = [
    { label: "Contract",            value: shortHash(contract, 8), copy: contract },
    { label: "Claim id",            value: claim.claim_id, copy: claim.claim_id },
    { label: "Shipment id",         value: claim.shipment_id, copy: claim.shipment_id },
    { label: "Policy reference",    value: claim.policy_reference, copy: claim.policy_reference },
    { label: "Protocol state",      value: claim.status },
    { label: "Evidence version",    value: String(claim.latest_evidence_version) },
    { label: "Evidence root",       value: shortHash(claim.latest_evidence_root, 8),
      copy: claim.latest_evidence_root },
    { label: "Adjudication id",     value: String(claim.latest_adjudication_id) },
    { label: "Challenge count",     value: String(claim.challenge_count) },
    { label: "Finality deadline",   value: `tick ${claim.finality_deadline || "—"}` },
    { label: "Settlement id",       value: String(claim.settlement_id) },
    { label: "Escrow available",    value: `${escrowAvailable} atto` },
    { label: "Escrow deposited",    value: `${claim.escrow_deposited} atto` },
    { label: "Escrow released",     value: `${claim.escrow_released} atto` },
  ];
  if (lastTxHash) rows.unshift({ label: "Last tx hash", value: shortHash(lastTxHash, 8), copy: lastTxHash });

  return (
    <div className="card">
      <div className="card-header flex items-center justify-between">
        <span className="font-semibold text-navy-900">Observability</span>
        <StatusChip status={claim.status} />
      </div>
      <div className="card-body">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-2 border-b border-surface-edge pb-2">
              <dt className="text-xs uppercase tracking-wider text-navy-500">{r.label}</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono text-xs text-navy-900">{r.value}</span>
                {r.copy ? <CopyButton text={r.copy} label={r.label} /> : null}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
