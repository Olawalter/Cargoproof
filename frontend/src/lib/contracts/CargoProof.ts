import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

export type ProtocolInfo = {
  protocol_version: string;
  schema_version: string;
  owner: string;
  claim_count: number;
  finality_window_ticks: number;
  current_tick: number;
  challenge_bond_bps: number;
  bps_denom: number;
};

export type ClaimRow = {
  claim_id: string;
  status: string;
  claimant: string;
  insurer: string;
  shipment_id: string;
  claim_amount: number | string;
  escrow_deposited: number | string;
  escrow_released: number | string;
  latest_evidence_version: number;
  latest_adjudication_id: number;
  settlement_amount: number | string;
  created_at: number;
};

export type ClaimDetail = {
  claim_id: string;
  claimant: string;
  insurer: string;
  shipment_id: string;
  policy_reference: string;
  claim_amount: number | string;
  deductible: number | string;
  currency: string;
  status: string;
  latest_evidence_version: number;
  latest_evidence_root: string;
  latest_adjudication_id: number;
  challenge_count: number;
  settlement_id: number;
  settlement_amount: number | string;
  escrow_deposited: number | string;
  escrow_released: number | string;
  escrow_available: number | string;
  required_escrow: number | string;
  finality_deadline: number;
  created_at: number;
  finalized_at: number;
};

export type EvidenceItem = {
  id: string; type: string; content_hash: string; source: string; event: string;
};

export type EvidenceView = {
  version: number;
  evidence_root: string;
  committed_at: number;
  manifest_json: string;
  items_count: number;
  items: EvidenceItem[];
};

export type CustodyEventView = {
  event_id: string;
  shipment_id: string;
  event_type: string;
  actor: string;
  timestamp: number;
  location: string;
  evidence_ids: string[];
  previous_event: string;
  event_hash: string;
};

export type Adjudication = {
  adjudication_id: number;
  claim_id: string;
  evidence_version: number;
  schema_version: string;
  decision: "FULLY_COVERED" | "PARTIALLY_COVERED" | "REJECTED";
  covered: boolean;
  causation: { finding: string; supported: boolean };
  coverage: { finding: string; supported: boolean };
  loss: { claimed_amount: number | string; supported_amount: number | string };
  deductible: { amount: number | string };
  settlement: { payout_basis_bps: number };
  evidence: { committed_count: number; examined_count: number; excluded_count: number };
  conflicts_json: string;
  reason_codes: string[];
  raw_result_json: string;
  created_at: number;
};

export type SettlementView = {
  settlement_id: number;
  claim_id: string;
  adjudication_id: number;
  evidence_version: number;
  claimant: string;
  insurer: string;
  claimant_amount: number | string;
  insurer_refund: number | string;
  escrow_before: number | string;
  escrow_after: number | string;
  status: "PREPARED" | "EXECUTED";
  prepared_at: number;
  executed_at: number;
};

type ReceiptShape = {
  consensus_data?: { leader_receipt?: unknown };
  result?: { leader_receipt?: unknown };
  leader_receipt?: unknown;
};

function leaderReceipts(receipt: unknown): Array<Record<string, unknown>> {
  const r = receipt as ReceiptShape | null;
  const direct = r?.consensus_data?.leader_receipt;
  if (Array.isArray(direct)) return direct;
  const nested = r?.result?.leader_receipt ?? r?.leader_receipt;
  if (Array.isArray(nested)) return nested;
  return [];
}

function revertReason(receipt: unknown): string | null {
  for (const lr of leaderReceipts(receipt)) {
    const result = lr?.result as Record<string, unknown> | undefined;
    const status = String(result?.status ?? "");
    const payload = result?.payload;
    if (status === "rollback" && typeof payload === "string" && payload) return payload;
  }
  return null;
}

export class PendingReceipt extends Error {
  readonly hash: string;
  constructor(hash: string, detail: string) {
    super(`submitted, but the receipt could not be read: ${detail}`);
    this.name = "PendingReceipt";
    this.hash = hash;
  }
}

export function humanError(message: string): string {
  return message.replace(/^\[(EXPECTED|EXTERNAL|TRANSIENT|LLM_ERROR)\]\s*/, "");
}

export class CargoProof {
  private contractAddress: `0x${string}`;
  private client: ReturnType<typeof createClient>;
  private studioUrl?: string;
  private provider?: Eip1193Provider;
  onSubmitted?: (hash: string) => void;

  constructor(contractAddress: string, address?: string | null, studioUrl?: string, provider?: Eip1193Provider) {
    this.contractAddress = contractAddress as `0x${string}`;
    this.studioUrl = studioUrl;
    this.provider = provider;
    this.client = this.build(address);
  }

  private build(address?: string | null) {
    const config: Record<string, unknown> = { chain: studionet };
    if (address) config.account = address as `0x${string}`;
    if (this.studioUrl) config.endpoint = this.studioUrl;
    if (this.provider) config.provider = this.provider;
    return createClient(config as never);
  }

  updateAccount(address: string, provider?: Eip1193Provider): void {
    if (provider) this.provider = provider;
    this.client = this.build(address);
  }

  private async read<T>(functionName: string, args: unknown[] = []): Promise<T> {
    const raw = await this.client.readContract({
      address: this.contractAddress,
      functionName,
      args: args as never,
    } as never);
    return (typeof raw === "string" ? JSON.parse(raw) : raw) as T;
  }

  getProtocolInfo() { return this.read<ProtocolInfo>("get_protocol_info"); }
  listClaims(offset = 0, limit = 100) {
    return this.read<{ total: number; offset: number; count: number; rows: ClaimRow[] }>("list_claims", [offset, limit]);
  }
  getClaim(id: string) { return this.read<ClaimDetail>("get_claim", [id]); }
  getEvidenceVersions(id: string) { return this.read<number[]>("get_evidence_versions", [id]); }
  getEvidence(id: string, version: number) { return this.read<EvidenceView>("get_evidence", [id, version]); }
  getCustody(shipmentId: string) { return this.read<CustodyEventView[]>("get_custody", [shipmentId]); }
  getPolicyText(id: string) { return this.read<string>("get_policy_text", [id]); }
  /** Returns the JSON list of authoritative URLs; empty array if unset or if
   *  the deployed contract predates the section-12 addition. */
  async getAuthoritativeSources(id: string): Promise<string[]> {
    try {
      const raw = await this.read<string | string[]>("get_authoritative_sources", [id]);
      if (Array.isArray(raw)) return raw as string[];
      try { const j = JSON.parse(String(raw ?? "[]")); return Array.isArray(j) ? j : []; }
      catch { return []; }
    } catch { return []; }
  }
  listAdjudications(id: string) { return this.read<number[]>("list_adjudications", [id]); }
  getAdjudication(id: string, aid: number) { return this.read<Adjudication>("get_adjudication", [id, aid]); }
  listChallenges(id: string) { return this.read<unknown[]>("list_challenges", [id]); }
  getSettlement(id: string) { return this.read<SettlementView>("get_settlement", [id]); }

  /**
   * `waitForStatus` defaults to ACCEPTED (fast UX). Money-moving writes -
   * `finalize_claim`, `prepare_settlement`, `execute_settlement`,
   * `refund_escrow` - override to "FINALIZED" so the frontend never treats
   * an accepted-but-not-finalized transaction as settled. See spec 27/37.
   */
  private async write(
    functionName: string,
    args: unknown[],
    opts: { value?: bigint; waitForStatus?: "ACCEPTED" | "FINALIZED" } = {},
  ): Promise<unknown> {
    const { value, waitForStatus = "ACCEPTED" } = opts;
    let hash: `0x${string}`;
    try {
      hash = await this.client.writeContract({
        address: this.contractAddress,
        functionName,
        args: args as never,
        ...(value ? { value } : {}),
      } as never);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(humanError(message));
    }
    if (this.onSubmitted) this.onSubmitted(hash);
    let receipt: unknown;
    try {
      receipt = await this.client.waitForTransactionReceipt({
        hash, status: waitForStatus as never,
        retries: waitForStatus === "FINALIZED" ? 120 : 60,
        interval: 3000,
      } as never);
    } catch (err) {
      throw new PendingReceipt(hash, err instanceof Error ? err.message : String(err));
    }
    const reason = revertReason(receipt);
    if (reason) throw new Error(humanError(reason));
    return receipt;
  }

  createClaim(insurer: string, shipmentId: string, policyRef: string,
              claimAmountAtto: bigint, deductibleAtto: bigint, currency: string) {
    return this.write("create_claim",
      [insurer, shipmentId, policyRef, claimAmountAtto.toString(), deductibleAtto.toString(), currency]);
  }
  setPolicyText(claimId: string, text: string) { return this.write("set_policy_text", [claimId, text]); }
  setAuthoritativeSources(claimId: string, urls: string[]) {
    return this.write("set_authoritative_sources", [claimId, JSON.stringify(urls)]);
  }
  commitEvidence(claimId: string, itemsJson: string) { return this.write("commit_evidence", [claimId, itemsJson]); }
  addCustodyEvent(shipmentId: string, eventType: string, actor: string, timestamp: number, location: string, evidenceIdsJson: string) {
    return this.write("add_custody_event", [shipmentId, eventType, actor, timestamp, location, evidenceIdsJson]);
  }
  fundEscrow(claimId: string, amountAtto: bigint) {
    return this.write("fund_escrow", [claimId], { value: amountAtto });
  }
  cancelBeforeSubmit(claimId: string) {
    return this.write("cancel_before_submit", [claimId], { waitForStatus: "FINALIZED" });
  }
  submitForAdjudication(claimId: string) { return this.write("submit_for_adjudication", [claimId]); }
  adjudicate(claimId: string) { return this.write("adjudicate", [claimId]); }
  challenge(claimId: string, reason: string, bondAtto: bigint) {
    return this.write("challenge", [claimId, reason], { value: bondAtto });
  }
  startReadjudication(claimId: string) { return this.write("start_readjudication", [claimId]); }
  tick() { return this.write("tick", []); }
  /** Money-facing writes: wait for FINALIZED so the frontend never treats
   *  ACCEPTED as final. Section 27/37. */
  finalizeClaim(claimId: string) {
    return this.write("finalize_claim", [claimId], { waitForStatus: "FINALIZED" });
  }
  prepareSettlement(claimId: string) {
    return this.write("prepare_settlement", [claimId], { waitForStatus: "FINALIZED" });
  }
  executeSettlement(claimId: string) {
    return this.write("execute_settlement", [claimId], { waitForStatus: "FINALIZED" });
  }
  markRefundable(claimId: string) { return this.write("mark_refundable", [claimId]); }
  refundEscrow(claimId: string) {
    return this.write("refund_escrow", [claimId], { waitForStatus: "FINALIZED" });
  }
}
