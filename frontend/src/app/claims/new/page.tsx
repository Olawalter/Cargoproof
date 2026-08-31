"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useContract } from "@/lib/useContract";
import { useWallet } from "@/lib/wallet";
import { genToAtto } from "@/lib/format";

export default function NewClaimPage() {
  const { contract, ready } = useContract();
  const wallet = useWallet();
  const router = useRouter();

  const [insurer, setInsurer] = useState("");
  const [shipmentId, setShipmentId] = useState("CP-DEMO-001");
  const [policyRef, setPolicyRef] = useState("POL-DEMO");
  const [claimAmount, setClaimAmount] = useState("0.042");
  const [deductible, setDeductible] = useState("0.0025");
  const [currency, setCurrency] = useState("GEN");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!contract || !ready) return;
    if (!wallet.isConnected) { setErr("Connect a wallet first."); return; }
    setBusy(true); setErr(null); setStatus("Signing…");
    try {
      contract.onSubmitted = (h) => setStatus(`Submitted (${h.slice(0, 10)}…) — waiting for consensus`);
      await contract.createClaim(
        insurer.trim(),
        shipmentId.trim(),
        policyRef.trim(),
        genToAtto(claimAmount),
        genToAtto(deductible),
        currency.trim(),
      );
      setStatus("Accepted — locating claim id…");
      // pull the newest claim from the register
      const list = await contract.listClaims(0, 500);
      const mine = [...list.rows].reverse().find((r) =>
        r.claimant.toLowerCase() === wallet.address.toLowerCase() &&
        r.insurer.toLowerCase() === insurer.trim().toLowerCase() &&
        r.shipment_id === shipmentId.trim()
      );
      if (mine) router.push(`/claims/${mine.claim_id}`);
      else router.push("/claims");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy-900">File a new claim</h1>
        <p className="text-sm text-navy-600 mt-1">
          You are the claimant. The insurer address will fund escrow after you commit evidence.
        </p>
      </div>

      <form onSubmit={onSubmit} className="card">
        <div className="card-body space-y-4">
          <Field label="Insurer address">
            <input required className="input" placeholder="0x…" value={insurer} onChange={(e) => setInsurer(e.target.value)} />
          </Field>
          <Field label="Shipment id">
            <input required className="input" value={shipmentId} onChange={(e) => setShipmentId(e.target.value)} />
          </Field>
          <Field label="Policy reference">
            <input required className="input" value={policyRef} onChange={(e) => setPolicyRef(e.target.value)} />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Claim amount (GEN)">
              <input required className="input font-mono" value={claimAmount} onChange={(e) => setClaimAmount(e.target.value)} />
            </Field>
            <Field label="Deductible (GEN)">
              <input required className="input font-mono" value={deductible} onChange={(e) => setDeductible(e.target.value)} />
            </Field>
            <Field label="Currency">
              <input required className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} />
            </Field>
          </div>
          {status && <div className="text-xs text-sky-800 bg-sky-50 border border-sky-200 rounded p-2">{status}</div>}
          {err && <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded p-2">{err}</div>}
          <div className="flex justify-end">
            <button disabled={busy || !ready || !wallet.isConnected} className="btn-accent">
              {busy ? "Working…" : "Create claim"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="field-label block mb-1">{label}</label>
      {children}
    </div>
  );
}
