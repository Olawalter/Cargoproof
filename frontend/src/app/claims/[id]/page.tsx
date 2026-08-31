"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useContract } from "@/lib/useContract";
import { useWallet } from "@/lib/wallet";
import { StatusChip, DecisionChip } from "@/components/StatusChip";
import { ObservabilityPanel } from "@/components/ObservabilityPanel";
import { formatGen, genToAtto, shortHash } from "@/lib/format";
import * as txlog from "@/lib/txlog";
import type {
  ClaimDetail, EvidenceView, CustodyEventView, Adjudication,
} from "@/lib/contracts/CargoProof";

type Tab = "shipment" | "evidence" | "decision" | "escrow";

export default function ClaimRoom() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const { contract, ready } = useContract();
  const wallet = useWallet();

  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [evidence, setEvidence] = useState<EvidenceView | null>(null);
  const [evidenceVersions, setEvidenceVersions] = useState<number[]>([]);
  const [custody, setCustody] = useState<CustodyEventView[]>([]);
  const [adj, setAdj] = useState<Adjudication | null>(null);
  const [adjIds, setAdjIds] = useState<number[]>([]);
  const [tab, setTab] = useState<Tab>("shipment");
  const [banner, setBanner] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!contract || !ready || !id) return;
    try {
      const c = await contract.getClaim(id);
      setClaim(c);
      const ev = await contract.getEvidenceVersions(id);
      setEvidenceVersions(ev);
      if (ev.length > 0) {
        const e = await contract.getEvidence(id, ev[ev.length - 1]);
        setEvidence(e);
      }
      const cust = await contract.getCustody(c.shipment_id).catch(() => []);
      setCustody(cust);
      const ids = await contract.listAdjudications(id);
      setAdjIds(ids);
      if (ids.length > 0) {
        const a = await contract.getAdjudication(id, ids[ids.length - 1]);
        setAdj(a);
      } else setAdj(null);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [contract, ready, id]);

  useEffect(() => { refresh(); }, [refresh]);

  async function withBusy(label: string, fn: () => Promise<unknown>) {
    setBusy(label); setBanner(null); setErr(null);
    if (!contract) return;
    contract.onSubmitted = (h) => {
      setLastTxHash(h);
      txlog.record({
        hash: h,
        fn: label,
        claim_id: id || null,
        status: "SUBMITTED",
        sender: wallet.address || "",
      });
      setBanner(`${label} — submitted (${h.slice(0, 10)}…)`);
    };
    try {
      await fn();
      if (lastTxHash) txlog.updateStatus(lastTxHash, "FINALIZED");
      setBanner(`${label} — finalized`);
      await refresh();
    } catch (e: unknown) {
      if (lastTxHash) txlog.updateStatus(lastTxHash, "FAILED");
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const isClaimant = claim && wallet.address && wallet.address.toLowerCase() === claim.claimant.toLowerCase();
  const isInsurer = claim && wallet.address && wallet.address.toLowerCase() === claim.insurer.toLowerCase();
  const isParty = isClaimant || isInsurer;

  if (!claim) return <div className="text-navy-500">Loading claim {id}…</div>;

  const escrowAvailable = BigInt(String(claim.escrow_deposited)) - BigInt(String(claim.escrow_released));

  return (
    <div className="space-y-6">
      {/* Header banner */}
      <div className="card">
        <div className="card-body flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs text-navy-500 uppercase tracking-wider">Claim</div>
            <div className="text-3xl font-black text-navy-900 font-mono">{claim.claim_id}</div>
            <div className="text-sm text-navy-600 mt-1">Shipment {claim.shipment_id} · Policy {claim.policy_reference}</div>
          </div>
          <div className="text-right">
            <div className="text-xs text-navy-500 uppercase tracking-wider">Claim amount</div>
            <div className="text-3xl font-black text-navy-900 font-mono">{formatGen(claim.claim_amount)}</div>
            <div className="mt-2"><StatusChip status={claim.status} /></div>
          </div>
        </div>
      </div>

      {(banner || err) && (
        <div className={`p-3 rounded border text-sm ${err ? "border-red-200 bg-red-50 text-red-800" : "border-sky-200 bg-sky-50 text-sky-800"}`}>
          {err || banner}
        </div>
      )}

      {/* Deep-links to the standalone views */}
      <div className="flex flex-wrap gap-2 text-xs">
        <Link href={`/claims/${claim.claim_id}/evidence`} className="chip border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100">Evidence page →</Link>
        <Link href={`/claims/${claim.claim_id}/custody`} className="chip border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100">Chain of custody →</Link>
        <Link href={`/claims/${claim.claim_id}/adjudication`} className="chip border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100">Adjudication rounds →</Link>
        <Link href={`/claims/${claim.claim_id}/challenge`} className="chip border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100">Challenge →</Link>
        {(claim.status === "SETTLEMENT_READY" || claim.status === "SETTLED" || claim.status === "FINALIZED") && (
          <Link href={`/settlement/${claim.claim_id}`} className="chip border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100">Settlement Vault →</Link>
        )}
      </div>

      {/* Tabs (same content, inline for the quick view) */}
      <div className="flex gap-1">
        {(["shipment", "evidence", "decision", "escrow"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm rounded-t-md ${tab === t ? "bg-white border border-b-white border-surface-edge font-semibold text-navy-900" : "text-navy-600 hover:text-navy-900"}`}
          >{t.toUpperCase()}</button>
        ))}
      </div>

      <div className="card -mt-[1px]">
        <div className="card-body">
          {tab === "shipment" && <ShipmentPanel claim={claim} custody={custody} />}
          {tab === "evidence" && <EvidencePanel evidence={evidence} versions={evidenceVersions} />}
          {tab === "decision" && <DecisionPanel adj={adj} adjIds={adjIds} claim={claim} />}
          {tab === "escrow" && <EscrowPanel claim={claim} available={escrowAvailable} />}
        </div>
      </div>

      {/* Actions */}
      <div className="card">
        <div className="card-header font-semibold text-navy-900">Actions</div>
        <div className="card-body grid md:grid-cols-2 gap-4">
          <Actions
            claim={claim}
            isClaimant={!!isClaimant}
            isInsurer={!!isInsurer}
            isParty={!!isParty}
            busy={busy}
            onCommit={(items) => withBusy("Commit evidence", () => contract!.commitEvidence(claim.claim_id, items))}
            onFund={() => withBusy("Fund escrow", () => contract!.fundEscrow(claim.claim_id, BigInt(String(claim.required_escrow))))}
            onSubmit={() => withBusy("Submit for adjudication", () => contract!.submitForAdjudication(claim.claim_id))}
            onAdjudicate={() => withBusy("Adjudicate", () => contract!.adjudicate(claim.claim_id))}
            onTick={() => withBusy("Tick", () => contract!.tick())}
            onFinalize={() => withBusy("Finalize claim", () => contract!.finalizeClaim(claim.claim_id))}
            onChallenge={(reason) => {
              const bond = (BigInt(String(claim.claim_amount)) * BigInt(500)) / BigInt(10000);
              return withBusy("Challenge", () => contract!.challenge(claim.claim_id, reason, bond));
            }}
            onStartReadj={() => withBusy("Start re-adjudication", () => contract!.startReadjudication(claim.claim_id))}
            onPrepare={() => withBusy("Prepare settlement", () => contract!.prepareSettlement(claim.claim_id))}
            onExecute={() => withBusy("Execute settlement", () => contract!.executeSettlement(claim.claim_id))}
            onCancel={() => withBusy("Cancel", () => contract!.cancelBeforeSubmit(claim.claim_id))}
            onSetPolicy={(text) => withBusy("Attach policy", () => contract!.setPolicyText(claim.claim_id, text))}
            onCustody={(t, actor, ts, loc, evids) => withBusy("Add custody event", () =>
              contract!.addCustodyEvent(claim.shipment_id, t, actor, ts, loc, evids))}
          />
          <div className="text-sm text-navy-600 space-y-2">
            <div className="text-xs uppercase tracking-wider text-navy-500 font-semibold">Party</div>
            <div>You are: <b>{isClaimant ? "the claimant" : isInsurer ? "the insurer" : "a visitor"}</b></div>
            <div className="text-xs text-navy-500 mt-4">Claimant: <span className="font-mono">{shortHash(claim.claimant, 8)}</span></div>
            <div className="text-xs text-navy-500">Insurer: <span className="font-mono">{shortHash(claim.insurer, 8)}</span></div>
            {claim.status === "SETTLEMENT_READY" || claim.status === "SETTLED" ? (
              <Link href={`/settlement/${claim.claim_id}`} className="btn-primary mt-4">
                Open Settlement Vault →
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      <ObservabilityPanel claim={claim} lastTxHash={lastTxHash} />
    </div>
  );
}

// ── panels ─────────────────────────────────────────────────────────────────

function ShipmentPanel({ claim, custody }: { claim: ClaimDetail; custody: CustodyEventView[] }) {
  return (
    <div className="space-y-4">
      <div className="grid md:grid-cols-4 gap-6">
        <Metric label="Claim amount" value={formatGen(claim.claim_amount)} />
        <Metric label="Deductible" value={formatGen(claim.deductible)} />
        <Metric label="Required escrow" value={formatGen(claim.required_escrow)} />
        <Metric label="Currency" value={claim.currency} />
      </div>

      <div>
        <div className="field-label mb-2">Chain of custody</div>
        {custody.length === 0 ? (
          <div className="text-navy-500 text-sm">No custody events recorded.</div>
        ) : (
          <ol className="space-y-2">
            {custody.map((c, i) => (
              <li key={c.event_id} className="flex gap-4 items-start p-3 border border-surface-edge rounded-md">
                <div className="w-8 h-8 rounded-full bg-sky-100 text-sky-800 grid place-items-center text-xs font-bold">{i + 1}</div>
                <div className="flex-1">
                  <div className="font-semibold text-navy-900 text-sm">{c.event_type}</div>
                  <div className="text-xs text-navy-600">{c.actor} · {c.location} · t={c.timestamp}</div>
                  {c.evidence_ids.length > 0 && (
                    <div className="text-[11px] text-navy-500 font-mono">refs: {c.evidence_ids.join(", ")}</div>
                  )}
                  <div className="text-[11px] text-navy-400 font-mono mt-1">{shortHash(c.event_hash, 10)}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function EvidencePanel({ evidence, versions }: { evidence: EvidenceView | null; versions: number[] }) {
  if (!evidence) return <div className="text-navy-500 text-sm">No evidence committed yet.</div>;
  return (
    <div className="space-y-4">
      <div className="grid md:grid-cols-3 gap-6">
        <Metric label="Current version" value={String(evidence.version)} />
        <Metric label="Items committed" value={String(evidence.items_count)} />
        <Metric label="Evidence root" value={shortHash(evidence.evidence_root, 10)} />
      </div>
      <div className="text-xs text-navy-600">Versions in history: <span className="font-mono">{versions.join(", ") || "—"}</span></div>
      <div>
        <table className="w-full text-xs border border-surface-edge">
          <thead className="bg-surface-muted">
            <tr>
              <th className="text-left px-2 py-2">ID</th>
              <th className="text-left px-2 py-2">Type</th>
              <th className="text-left px-2 py-2">Source</th>
              <th className="text-left px-2 py-2">Event</th>
              <th className="text-left px-2 py-2">Content hash</th>
            </tr>
          </thead>
          <tbody>
            {evidence.items.map((it) => (
              <tr key={it.id} className="border-t border-surface-edge">
                <td className="px-2 py-2 font-mono">{it.id}</td>
                <td className="px-2 py-2">{it.type}</td>
                <td className="px-2 py-2">{it.source}</td>
                <td className="px-2 py-2">{it.event}</td>
                <td className="px-2 py-2 font-mono text-navy-500">{shortHash(it.content_hash, 8)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DecisionPanel({ adj, adjIds, claim }: { adj: Adjudication | null; adjIds: number[]; claim: ClaimDetail }) {
  if (!adj) return <div className="text-navy-500 text-sm">No adjudication yet.</div>;
  const bps = adj.settlement.payout_basis_bps;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <DecisionChip decision={adj.decision} />
        <div className="text-xs text-navy-500">Version <b>{adj.evidence_version}</b> · Adjudication #{adj.adjudication_id} of {adjIds.length}</div>
      </div>
      <div className="grid md:grid-cols-4 gap-6">
        <Metric label="Payout basis" value={`${bps / 100}%`} />
        <Metric label="Claimed" value={formatGen(adj.loss.claimed_amount)} />
        <Metric label="Supported" value={formatGen(adj.loss.supported_amount)} />
        <Metric label="Deductible" value={formatGen(adj.deductible.amount)} />
      </div>
      <div className="grid md:grid-cols-3 gap-6">
        <Metric label="Committed" value={String(adj.evidence.committed_count)} />
        <Metric label="Examined" value={String(adj.evidence.examined_count)} />
        <Metric label="Excluded" value={String(adj.evidence.excluded_count)} />
      </div>
      <div>
        <div className="field-label mb-1">Causation</div>
        <div className="text-sm">{adj.causation.finding} · <span className={adj.causation.supported ? "text-emerald-700" : "text-red-700"}>{adj.causation.supported ? "supported" : "not supported"}</span></div>
      </div>
      <div>
        <div className="field-label mb-1">Coverage</div>
        <div className="text-sm">{adj.coverage.finding} · <span className={adj.coverage.supported ? "text-emerald-700" : "text-red-700"}>{adj.coverage.supported ? "supported" : "not supported"}</span></div>
      </div>
      <div>
        <div className="field-label mb-1">Reason codes</div>
        <div className="flex flex-wrap gap-2">
          {adj.reason_codes.map((r) => <span key={r} className="chip border-sky-200 bg-sky-50 text-sky-800">{r}</span>)}
        </div>
      </div>
      <details className="mt-4">
        <summary className="text-xs text-navy-500 cursor-pointer">Raw JSON</summary>
        <pre className="mt-2 text-[11px] bg-surface-muted p-3 rounded overflow-auto max-h-64">{adj.raw_result_json}</pre>
      </details>
      <div className="text-xs text-navy-500">Claim state · <StatusChip status={claim.status} /></div>
    </div>
  );
}

function EscrowPanel({ claim, available }: { claim: ClaimDetail; available: bigint }) {
  return (
    <div className="grid md:grid-cols-4 gap-6">
      <Metric label="Required" value={formatGen(claim.required_escrow)} />
      <Metric label="Deposited" value={formatGen(claim.escrow_deposited)} />
      <Metric label="Released" value={formatGen(claim.escrow_released)} />
      <Metric label="Available" value={formatGen(available)} />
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

// ── inline action bar ─────────────────────────────────────────────────────

function Actions(props: {
  claim: ClaimDetail;
  isClaimant: boolean;
  isInsurer: boolean;
  isParty: boolean;
  busy: string | null;
  onCommit: (items: string) => Promise<void>;
  onFund: () => Promise<void>;
  onSubmit: () => Promise<void>;
  onAdjudicate: () => Promise<void>;
  onTick: () => Promise<void>;
  onFinalize: () => Promise<void>;
  onChallenge: (reason: string) => Promise<void>;
  onStartReadj: () => Promise<void>;
  onPrepare: () => Promise<void>;
  onExecute: () => Promise<void>;
  onCancel: () => Promise<void>;
  onSetPolicy: (text: string) => Promise<void>;
  onCustody: (type: string, actor: string, ts: number, loc: string, evidsJson: string) => Promise<void>;
}) {
  const [items, setItems] = useState<string>(DEMO_ITEMS_JSON);
  const [reason, setReason] = useState<string>("");
  const [policy, setPolicy] = useState<string>("");
  const [cType, setCType] = useState("PACKED");
  const [cActor, setCActor] = useState("shipper");
  const [cLoc, setCLoc] = useState("Lagos");
  const [cTs, setCTs] = useState<number>(1);
  const s = props.claim.status;
  return (
    <div className="space-y-3 text-sm">
      {/* Commit evidence */}
      {(s === "DRAFT" || s === "EVIDENCE_COMMITTED" || s === "ESCROW_FUNDED" || s === "CHALLENGED") && props.isParty && (
        <details className="border border-surface-edge rounded p-3">
          <summary className="font-semibold text-navy-900 cursor-pointer">Commit evidence</summary>
          <textarea className="textarea mt-2 text-xs font-mono" value={items} onChange={(e) => setItems(e.target.value)} />
          <button disabled={!!props.busy} onClick={() => props.onCommit(items)} className="btn-primary mt-2">Commit</button>
        </details>
      )}
      {/* Policy */}
      {(s === "DRAFT" || s === "EVIDENCE_COMMITTED" || s === "ESCROW_FUNDED") && props.isInsurer && (
        <details className="border border-surface-edge rounded p-3">
          <summary className="font-semibold text-navy-900 cursor-pointer">Attach policy text</summary>
          <textarea className="textarea mt-2 text-xs" value={policy} onChange={(e) => setPolicy(e.target.value)} placeholder="Marine cargo, All Risks, deductible 2500 GEN…" />
          <button disabled={!!props.busy} onClick={() => props.onSetPolicy(policy)} className="btn-primary mt-2">Attach</button>
        </details>
      )}
      {/* Custody */}
      {props.isParty && (
        <details className="border border-surface-edge rounded p-3">
          <summary className="font-semibold text-navy-900 cursor-pointer">Add custody event</summary>
          <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
            <input className="input" value={cType} onChange={(e) => setCType(e.target.value)} placeholder="event_type" />
            <input className="input" value={cActor} onChange={(e) => setCActor(e.target.value)} placeholder="actor" />
            <input className="input" value={cLoc} onChange={(e) => setCLoc(e.target.value)} placeholder="location" />
            <input className="input" type="number" value={cTs} onChange={(e) => setCTs(Number(e.target.value))} placeholder="timestamp" />
          </div>
          <button disabled={!!props.busy} onClick={() => props.onCustody(cType, cActor, cTs, cLoc, "[]")} className="btn-primary mt-2">Append</button>
        </details>
      )}
      {/* Fund escrow */}
      {s === "EVIDENCE_COMMITTED" && props.isInsurer && (
        <button disabled={!!props.busy} onClick={props.onFund} className="btn-accent w-full">Fund escrow ({formatGen(props.claim.required_escrow)})</button>
      )}
      {/* Submit */}
      {s === "ESCROW_FUNDED" && props.isClaimant && (
        <button disabled={!!props.busy} onClick={props.onSubmit} className="btn-accent w-full">Submit for adjudication</button>
      )}
      {/* Adjudicate */}
      {(s === "SUBMITTED" || s === "RE_ADJUDICATING") && props.isParty && (
        <button disabled={!!props.busy} onClick={props.onAdjudicate} className="btn-accent w-full">Run GenLayer adjudication</button>
      )}
      {/* Challenge */}
      {(s === "ACCEPTED" || s === "FINALITY_WINDOW") && props.isParty && (
        <details className="border border-surface-edge rounded p-3">
          <summary className="font-semibold text-navy-900 cursor-pointer">Challenge decision</summary>
          <textarea className="textarea mt-2 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is the verdict wrong?" />
          <button disabled={!!props.busy || !reason.trim()} onClick={() => props.onChallenge(reason.trim())} className="btn-primary mt-2">
            Post bond ({formatGen((BigInt(String(props.claim.claim_amount)) * BigInt(500)) / BigInt(10000))}) &amp; challenge
          </button>
        </details>
      )}
      {/* Ticks + finalize */}
      {s === "FINALITY_WINDOW" && (
        <div className="flex gap-2">
          <button disabled={!!props.busy} onClick={props.onTick} className="btn-ghost">Tick</button>
          <button disabled={!!props.busy} onClick={props.onFinalize} className="btn-primary">Finalize</button>
        </div>
      )}
      {/* Start re-adjudication */}
      {s === "CHALLENGED" && props.isParty && (
        <button disabled={!!props.busy} onClick={props.onStartReadj} className="btn-primary w-full">Start re-adjudication</button>
      )}
      {/* Prepare / execute settlement */}
      {s === "FINALIZED" && props.isParty && (
        <button disabled={!!props.busy} onClick={props.onPrepare} className="btn-accent w-full">Prepare settlement</button>
      )}
      {s === "SETTLEMENT_READY" && props.isParty && (
        <button disabled={!!props.busy} onClick={props.onExecute} className="btn-accent w-full">Execute settlement</button>
      )}
      {/* Cancel */}
      {(s === "DRAFT" || s === "EVIDENCE_COMMITTED" || s === "ESCROW_FUNDED") && props.isClaimant && (
        <button disabled={!!props.busy} onClick={props.onCancel} className="btn-ghost w-full">Cancel claim</button>
      )}
    </div>
  );
}

const DEMO_ITEMS_JSON = JSON.stringify(
  [
    { id: "EV-001", type: "bill_of_lading",    content_hash: "sha256:aa", source: "carrier",   event: "departure" },
    { id: "EV-002", type: "packing_list",      content_hash: "sha256:bb", source: "shipper",   event: "packing" },
    { id: "EV-003", type: "damage_photos",     content_hash: "sha256:cc", source: "consignee", event: "delivery" },
  ],
  null,
  2,
);
