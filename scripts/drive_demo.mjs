// End-to-end lifecycle demo driver, resumable and state-machine aware.
//
//   node scripts/drive_demo.mjs <contract_address> [--challenge]
//
// Runs the CargoProof lifecycle against a live contract using two raw keys
// (same path the frontend takes — no CLI keystore prompts). Prints every
// write hash and every state transition. `--challenge` also exercises the
// challenge → v2 → re-adjudicate flow.
//
// StudioNet is gasless but escrow value is real GEN; the insurer key must
// hold at least (claim_amount + optional challenge_bond).

import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { privateKeyToAccount } from "viem/accounts";

const CONTRACT = process.argv[2];
const DO_CHALLENGE = process.argv.includes("--challenge");
const SHIPMENT_ID = process.env.CARGOPROOF_SHIPMENT_ID || "CP-LIVE-002";

if (!CONTRACT || !CONTRACT.startsWith("0x")) {
  console.error("usage: node scripts/drive_demo.mjs <contract_address> [--challenge]");
  process.exit(2);
}

const CLAIMANT_KEY = process.env.CARGOPROOF_CLAIMANT_KEY;
const INSURER_KEY  = process.env.CARGOPROOF_INSURER_KEY;
if (!CLAIMANT_KEY || !INSURER_KEY) {
  console.error("set CARGOPROOF_CLAIMANT_KEY and CARGOPROOF_INSURER_KEY");
  process.exit(2);
}

const claimant = privateKeyToAccount(CLAIMANT_KEY);
const insurer  = privateKeyToAccount(INSURER_KEY);
console.log(`CLAIMANT ${claimant.address}`);
console.log(`INSURER  ${insurer.address}`);
console.log(`CONTRACT ${CONTRACT}`);
console.log(`SHIPMENT ${SHIPMENT_ID}`);
console.log(`CHALLENGE ${DO_CHALLENGE ? "yes" : "no (happy path only)"}\n`);

function client(pk) { return createClient({ chain: studionet, account: pk }); }
async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function isRateLimit(err) {
  const m = String(err?.message || err?.details || err || "");
  return m.includes("Rate limit") || m.includes("-32429") || m.includes("429");
}
async function withRateLimitRetry(fn, label) {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); }
    catch (e) {
      if (!isRateLimit(e) || attempt >= 8) throw e;
      const wait = 60_000 + attempt * 30_000;
      console.log(`\n    ${label}: rate-limited, sleeping ${Math.round(wait / 1000)}s…`);
      await sleep(wait);
    }
  }
}

async function read(fn, args = [], { raw = false } = {}) {
  const c = client(claimant.address);
  const out = await withRateLimitRetry(() => c.readContract({
    address: CONTRACT, functionName: fn, args,
  }), `read ${fn}`);
  if (raw) return typeof out === "string" ? out : String(out ?? "");
  if (typeof out === "string") {
    try { return JSON.parse(out); } catch { return out; }
  }
  return out;
}

function leaderReceipts(r) {
  const d = r?.consensus_data?.leader_receipt;
  if (Array.isArray(d)) return d;
  const n = r?.result?.leader_receipt ?? r?.leader_receipt;
  return Array.isArray(n) ? n : [];
}
function revertReason(r) {
  for (const lr of leaderReceipts(r)) {
    const res = lr?.result;
    if (String(res?.status ?? "") === "rollback" && typeof res?.payload === "string") return res.payload;
  }
  return null;
}

async function write(pk, fn, args = [], opts = {}) {
  const c = createClient({ chain: studionet, account: pk });
  const params = { address: CONTRACT, functionName: fn, args };
  if (opts.value !== undefined) params.value = opts.value;
  const hash = await withRateLimitRetry(() => c.writeContract(params), `write ${fn}`);
  process.stdout.write(`    ${fn.padEnd(24)} → ${hash} `);
  let receipt;
  try {
    receipt = await withRateLimitRetry(() => c.waitForTransactionReceipt({
      hash, status: opts.wait ?? "ACCEPTED",
      retries: opts.wait === "FINALIZED" ? 80 : 60,
      interval: 10_000,
    }), `wait ${fn}`);
  } catch (e) {
    console.log("PENDING");
    throw e;
  }
  const reason = revertReason(receipt);
  if (reason) {
    console.log("REVERTED");
    for (const lr of leaderReceipts(receipt)) {
      const res = lr?.result;
      const err = res?.error_message || res?.payload || "";
      if (err) console.log(`      leader: ${String(err).slice(0, 500)}`);
    }
    throw new Error(`${fn}: ${reason}`);
  }
  console.log("ok");
  return receipt;
}

const V1 = [
  { id: "EV-001", type: "bill_of_lading",   content_hash: "sha256:aa", source: "carrier",   event: "shipment_departure" },
  { id: "EV-002", type: "packing_list",     content_hash: "sha256:bb", source: "shipper",   event: "packing" },
  { id: "EV-003", type: "warehouse_photos", content_hash: "sha256:cc", source: "shipper",   event: "packing" },
  { id: "EV-004", type: "pickup_record",    content_hash: "sha256:dd", source: "carrier",   event: "pickup" },
  { id: "EV-005", type: "vessel_record",    content_hash: "sha256:ee", source: "port",      event: "loading" },
  { id: "EV-006", type: "port_receipt",     content_hash: "sha256:ff", source: "port",      event: "arrival" },
  { id: "EV-007", type: "inspection_report",content_hash: "sha256:11", source: "inspector", event: "inspection" },
  { id: "EV-008", type: "delivery_receipt", content_hash: "sha256:22", source: "consignee", event: "delivery" },
  { id: "EV-009", type: "damage_photos",    content_hash: "sha256:33", source: "consignee", event: "delivery" },
  { id: "EV-010", type: "insurance_policy", content_hash: "sha256:44", source: "insurer",   event: "issuance" },
];
const V2 = [...V1, {
  id: "EV-011", type: "independent_terminal_inspection",
  content_hash: "sha256:55", source: "port", event: "pre_pickup_inspection",
}];

const CLAIM_ATTO   = 20_000_000_000_000_000n;
const DEDUCT_ATTO  =  1_000_000_000_000_000n;
const BOND_ATTO    = (CLAIM_ATTO * 500n) / 10_000n;

async function findOrCreateClaim() {
  const list = await read("list_claims", [0, 500]);
  const mine = [...list.rows].reverse().find((r) =>
    r.claimant.toLowerCase() === claimant.address.toLowerCase() &&
    r.insurer.toLowerCase() === insurer.address.toLowerCase() &&
    r.shipment_id === SHIPMENT_ID);
  if (mine) {
    console.log(`STEP • claim already exists: ${mine.claim_id}\n`);
    return mine.claim_id;
  }
  console.log(`STEP • create claim (shipment ${SHIPMENT_ID})`);
  await write(claimant, "create_claim",
    [insurer.address, SHIPMENT_ID, "POL-LIVE",
     CLAIM_ATTO.toString(), DEDUCT_ATTO.toString(), "GEN"]);
  const list2 = await read("list_claims", [0, 500]);
  const now = [...list2.rows].reverse().find((r) =>
    r.claimant.toLowerCase() === claimant.address.toLowerCase() &&
    r.shipment_id === SHIPMENT_ID);
  console.log(`    → claim_id = ${now.claim_id}\n`);
  return now.claim_id;
}

// State-transition driven runner. Reads current status before every action.
async function step(cid, targetStatus, doIt) {
  const c = await read("get_claim", [cid]);
  if (c.status === targetStatus) {
    console.log(`STEP • already at ${targetStatus}\n`);
    return c;
  }
  await doIt(c);
  return await read("get_claim", [cid]);
}

async function main() {
  const cid = await findOrCreateClaim();
  let c = await read("get_claim", [cid]);

  // 1. commit v1 evidence
  if (c.latest_evidence_version < 1) {
    console.log("STEP • commit v1 evidence (10 items)");
    await write(claimant, "commit_evidence", [cid, JSON.stringify(V1)]);
    c = await read("get_claim", [cid]);
  } else console.log(`STEP • v${c.latest_evidence_version} evidence already committed\n`);

  // 2. attach policy (idempotent by content)
  const policy = await read("get_policy_text", [cid], { raw: true });
  if (!policy) {
    console.log("STEP • attach policy text");
    await write(insurer, "set_policy_text", [cid,
      "Marine Cargo - All Risks. Deductible 0.001 GEN. Route Lagos -> Rotterdam. " +
      "Excludes: damage predating the insured custody window."]);
  } else console.log("STEP • policy already attached\n");

  // 3. fund escrow
  c = await read("get_claim", [cid]);
  if (c.status === "EVIDENCE_COMMITTED") {
    console.log("STEP • fund escrow (payable)");
    await write(insurer, "fund_escrow", [cid], { value: CLAIM_ATTO });
    c = await read("get_claim", [cid]);
  } else console.log(`STEP • escrow already funded (status ${c.status})\n`);

  // 4. submit
  if (c.status === "ESCROW_FUNDED") {
    console.log("STEP • submit for adjudication");
    await write(claimant, "submit_for_adjudication", [cid]);
    c = await read("get_claim", [cid]);
  } else console.log(`STEP • already submitted (status ${c.status})\n`);

  // 5. adjudicate (may need retries if the panel disagrees)
  if (c.status === "SUBMITTED") {
    await liveAdjudicate(cid, "first");
    c = await read("get_claim", [cid]);
  }

  // 6. optional challenge → v2 → re-adjudicate
  if (DO_CHALLENGE && c.status === "FINALITY_WINDOW" && c.challenge_count === 0) {
    console.log("STEP • challenge the verdict (insurer)");
    await write(insurer, "challenge",
      [cid, "Independent terminal inspection contradicts causation finding."],
      { value: BOND_ATTO });
    c = await read("get_claim", [cid]);
  }
  if (DO_CHALLENGE && c.status === "CHALLENGED" && c.latest_evidence_version < 2) {
    console.log("STEP • commit v2 evidence (adds EV-011)");
    await write(insurer, "commit_evidence", [cid, JSON.stringify(V2)]);
    console.log("STEP • start re-adjudication");
    await write(insurer, "start_readjudication", [cid]);
    c = await read("get_claim", [cid]);
  }
  if (DO_CHALLENGE && c.status === "RE_ADJUDICATING") {
    await liveAdjudicate(cid, "second (v2)");
    c = await read("get_claim", [cid]);
  }

  // 7. tick + finalize
  if (c.status === "FINALITY_WINDOW") {
    const need = Math.max(0, Number(c.finality_deadline) - Number(await read("get_protocol_info", []).then(x => x.current_tick)));
    console.log(`STEP • tick × ${need + 1} to close the challenge window`);
    for (let i = 0; i < need + 1; i++) await write(insurer, "tick", []);
    console.log("STEP • finalize claim (waits for FINALIZED)");
    await write(insurer, "finalize_claim", [cid], { wait: "FINALIZED" });
    c = await read("get_claim", [cid]);
  }

  // 8. prepare + execute settlement
  if (c.status === "FINALIZED") {
    console.log("STEP • prepare settlement");
    await write(insurer, "prepare_settlement", [cid], { wait: "FINALIZED" });
    c = await read("get_claim", [cid]);
  }
  if (c.status === "SETTLEMENT_READY") {
    console.log("STEP • execute settlement");
    await write(insurer, "execute_settlement", [cid], { wait: "FINALIZED" });
  }

  const cfinal = await read("get_claim", [cid]);
  const sfinal = await read("get_settlement", [cid]).catch(() => null);
  console.log("\n────────────── DONE ──────────────");
  console.log(`  claim_id           ${cfinal.claim_id}`);
  console.log(`  status             ${cfinal.status}`);
  console.log(`  escrow_deposited   ${cfinal.escrow_deposited}`);
  console.log(`  escrow_released    ${cfinal.escrow_released}`);
  console.log(`  escrow_available   ${BigInt(cfinal.escrow_deposited) - BigInt(cfinal.escrow_released)}`);
  console.log(`  latest ev_version  ${cfinal.latest_evidence_version}`);
  console.log(`  challenge_count    ${cfinal.challenge_count}`);
  if (sfinal) {
    console.log(`  settlement.status  ${sfinal.status}`);
    console.log(`  claimant_amount    ${sfinal.claimant_amount}`);
    console.log(`  insurer_refund     ${sfinal.insurer_refund}`);
  }
}

async function liveAdjudicate(cid, label) {
  console.log(`STEP • GenLayer adjudication (${label}, LIVE VALIDATOR CONSENSUS)`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await write(insurer, "adjudicate", [cid]);
      const c = await read("get_claim", [cid]);
      if (c.latest_adjudication_id > 0) {
        const a = await read("get_adjudication", [cid, c.latest_adjudication_id]);
        console.log(`    → adj #${a.adjudication_id} · ${a.decision} · supported ${a.loss.supported_amount} · bps ${a.settlement.payout_basis_bps}`);
        return;
      }
      console.log(`    → attempt ${attempt}: tx accepted but state unchanged (panel disagreement); retrying`);
    } catch (e) {
      console.log(`    → attempt ${attempt} failed: ${e.message}`);
    }
    if (attempt < 3) await sleep(15_000);
  }
  throw new Error(`adjudicate failed 3 times — panel could not converge`);
}

main().catch((e) => {
  console.error("\n!!! demo failed:", e.message || e);
  process.exit(1);
});
