"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import type { ClaimDetail, SettlementView } from "@/lib/contracts/CargoProof";
import { formatGen, shortHash } from "@/lib/format";
import { StatusChip } from "@/components/StatusChip";

export default function SettlementVault() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const { contract, ready } = useContract();

  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [s, setS] = useState<SettlementView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>("");

  const refresh = useCallback(async () => {
    if (!contract || !ready) return;
    try {
      const c = await contract.getClaim(id);
      setClaim(c);
      try {
        const set = await contract.getSettlement(id);
        setS(set);
      } catch { setS(null); }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [contract, ready, id]);

  useEffect(() => { refresh(); }, [refresh]);

  async function execute() {
    if (!contract) return;
    setBusy(true); setStatus("Signing…"); setErr(null);
    try {
      contract.onSubmitted = (h) => setStatus(`Submitted (${h.slice(0, 10)}…) — waiting`);
      await contract.executeSettlement(id);
      setStatus("Executed");
      await refresh();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!claim) return <div className="text-navy-500">Loading settlement for {id}…</div>;

  const finalityVerified = claim.status === "FINALIZED" || claim.status === "SETTLEMENT_READY" || claim.status === "SETTLED";
  const canExecute = claim.status === "SETTLEMENT_READY" && !!s && s.status === "PREPARED";
  const escrowAvailable = BigInt(String(claim.escrow_deposited)) - BigInt(String(claim.escrow_released));

  return (
    <div className="space-y-6">
      <div>
        <div className="text-xs text-navy-500 uppercase tracking-wider">Settlement Vault</div>
        <div className="text-3xl font-black text-navy-900 font-mono">{claim.claim_id}</div>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <Panel label="Escrow (contract custody)" primary={formatGen(escrowAvailable)} sub={`Deposited ${formatGen(claim.escrow_deposited)} · Released ${formatGen(claim.escrow_released)}`} />
        <Panel label="Final decision" primary={s ? (Number(BigInt(String(s.claimant_amount))) > 0 ? "COVERED" : "REJECTED") : "—"} sub={s ? `Adjudication #${s.adjudication_id} · Evidence v${s.evidence_version}` : ""} />
        <Panel
          label="Finality"
          primary={finalityVerified ? "✓ VERIFIED" : "not yet"}
          sub={finalityVerified ? "Contract state == FINALIZED" : `Claim state ${claim.status}`}
          accent={finalityVerified}
        />
      </div>

      {s ? (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="card">
            <div className="card-header font-semibold">Claimant payout</div>
            <div className="card-body">
              <div className="text-3xl font-black text-emerald-800 font-mono">{formatGen(s.claimant_amount)}</div>
              <div className="text-xs text-navy-500 font-mono mt-2">→ {shortHash(s.claimant, 8)}</div>
            </div>
          </div>
          <div className="card">
            <div className="card-header font-semibold">Insurer refund</div>
            <div className="card-body">
              <div className="text-3xl font-black text-navy-800 font-mono">{formatGen(s.insurer_refund)}</div>
              <div className="text-xs text-navy-500 font-mono mt-2">→ {shortHash(s.insurer, 8)}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="text-sm text-navy-500">Settlement not yet prepared. Return to the claim room and finalize first.</div>
      )}

      <div className="card">
        <div className="card-header font-semibold flex items-center justify-between">
          <span>Settlement status</span>
          <StatusChip status={claim.status} />
        </div>
        <div className="card-body space-y-3">
          {status && <div className="p-2 bg-sky-50 border border-sky-200 rounded text-sky-800 text-xs">{status}</div>}
          {err && <div className="p-2 bg-red-50 border border-red-200 rounded text-red-800 text-xs">{err}</div>}
          {claim.status === "SETTLED" && s ? (
            <div>
              <div className="text-2xl font-black text-emerald-800">SETTLED ✓</div>
              <div className="mt-2 text-sm text-navy-700">
                Escrow after: <b>{formatGen(s.escrow_after)}</b>. Escrow was zeroed BEFORE transfers were emitted.
              </div>
            </div>
          ) : canExecute ? (
            <button disabled={busy} onClick={execute} className="btn-accent">
              {busy ? "Working…" : "Execute settlement"}
            </button>
          ) : (
            <div className="text-sm text-navy-600">
              Not yet authorized. Go back to the <Link className="link" href={`/claims/${claim.claim_id}`}>claim room</Link> and complete finalize → prepare_settlement.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Panel({ label, primary, sub, accent = false }: { label: string; primary: string; sub: string; accent?: boolean }) {
  return (
    <div className="card">
      <div className="card-body">
        <div className="field-label">{label}</div>
        <div className={`text-3xl font-black mt-1 ${accent ? "text-emerald-800" : "text-navy-900"} font-mono`}>{primary}</div>
        <div className="text-xs text-navy-500 mt-2">{sub}</div>
      </div>
    </div>
  );
}
