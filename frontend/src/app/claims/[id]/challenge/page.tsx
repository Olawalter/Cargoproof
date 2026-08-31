"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import { useWallet } from "@/lib/wallet";
import type { ClaimDetail } from "@/lib/contracts/CargoProof";
import { formatGen, shortHash } from "@/lib/format";
import { StatusChip } from "@/components/StatusChip";

type ChallengeRow = {
  challenge_id: number;
  claim_id: string;
  challenger: string;
  bond_atto: string | number;
  reason: string;
  prior_adjudication_id: number;
  new_evidence_version: number;
  created_at: number;
};

export default function ChallengePage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const { contract, ready } = useContract();
  const wallet = useWallet();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [challenges, setChallenges] = useState<ChallengeRow[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");

  async function refresh() {
    if (!contract || !ready) return;
    try {
      setClaim(await contract.getClaim(id));
      const list = (await contract.listChallenges(id)) as ChallengeRow[];
      setChallenges(list);
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : String(e)); }
  }

  useEffect(() => { refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [contract, ready, id]);

  if (!claim) return <div className="text-navy-500">Loading challenge status for {id}…</div>;

  const bond = (BigInt(String(claim.claim_amount)) * BigInt(500)) / BigInt(10000);
  const isParty = wallet.address && (
    wallet.address.toLowerCase() === claim.claimant.toLowerCase() ||
    wallet.address.toLowerCase() === claim.insurer.toLowerCase()
  );
  const canChallenge = isParty && (claim.status === "ACCEPTED" || claim.status === "FINALITY_WINDOW");

  async function submit() {
    if (!contract || !reason.trim()) return;
    setBusy(true); setErr(null); setStatus("Signing…");
    try {
      contract.onSubmitted = (h) => setStatus(`Submitted (${h.slice(0, 10)}…)`);
      await contract.challenge(claim.claim_id, reason.trim(), bond);
      setStatus("Accepted");
      await refresh();
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-navy-500 uppercase tracking-wider">Challenge</div>
          <h1 className="text-2xl font-bold text-navy-900 font-mono">{claim.claim_id}</h1>
        </div>
        <Link href={`/claims/${id}`} className="btn-ghost">← Claim Room</Link>
      </div>

      <div className="card">
        <div className="card-header flex items-center justify-between">
          <span className="font-semibold">Current state</span>
          <StatusChip status={claim.status} />
        </div>
        <div className="card-body grid md:grid-cols-3 gap-6">
          <M label="Evidence version" value={String(claim.latest_evidence_version)} />
          <M label="Latest adjudication" value={`#${claim.latest_adjudication_id || "—"}`} />
          <M label="Required bond" value={formatGen(bond)} />
        </div>
      </div>

      {canChallenge && (
        <div className="card">
          <div className="card-header font-semibold">Open a challenge</div>
          <div className="card-body space-y-3">
            <label className="field-label">Reason (bound into the record)</label>
            <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Why is the verdict wrong? What new evidence will you commit?" />
            {status && <div className="text-xs text-sky-800 bg-sky-50 border border-sky-200 rounded p-2">{status}</div>}
            {err && <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded p-2">{err}</div>}
            <div className="text-xs text-navy-500">
              Posts a bond of <b>{formatGen(bond)}</b> (5% of claim). Next step:
              commit v2 evidence, then start re-adjudication.
            </div>
            <button className="btn-accent" disabled={busy || !reason.trim()} onClick={submit}>
              {busy ? "Working…" : "Post bond & challenge"}
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header font-semibold">Challenge history</div>
        <div className="card-body">
          {challenges.length === 0 ? (
            <div className="text-sm text-navy-500">No challenges yet.</div>
          ) : (
            <ol className="space-y-3">
              {challenges.map((c) => (
                <li key={c.challenge_id} className="border border-surface-edge rounded p-3">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-navy-900">Challenge #{c.challenge_id}</div>
                    <div className="text-xs text-navy-500 font-mono">{shortHash(c.challenger, 8)}</div>
                  </div>
                  <div className="text-xs text-navy-600 mt-1">
                    Prior adjudication #{c.prior_adjudication_id} · new evidence v{c.new_evidence_version || "pending"} · bond {formatGen(c.bond_atto)}
                  </div>
                  <div className="text-sm text-navy-800 mt-2 italic">"{c.reason}"</div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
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
