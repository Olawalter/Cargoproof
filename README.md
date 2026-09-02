# CargoProof Protocol

> **Proof → Adjudication → Finality → Payment.** Trustless cargo-insurance
> claim adjudication and settlement on GenLayer. Money moves only after a
> GenLayer adjudication reaches the finalized state and the contract
> deterministically authorizes settlement from escrow. No AI ever specifies
> a payout amount.

CargoProof is a full GenLayer application:

- an intelligent contract on GenVM that adjudicates claims under validator
  consensus, holds real GEN in escrow, and settles deterministically;
- a Next.js dApp that reads authoritative contract state, drives the write
  lifecycle through an injected wallet, and never fakes finality;
- a direct-mode test suite covering every legal state transition, evidence
  canonicalization, escrow math, the adjudicator's structured schema, the
  challenge / re-adjudication path, and the settlement invariants;
- an integration test that runs the full lifecycle against a live network.

---

## Why GenLayer

A cargo-insurance claim decision is a judgment over conflicting real-world
evidence — bills of lading, port receipts, damage photos, inspection
reports, policy terms. A deterministic EVM chain cannot make that
judgment. An off-chain LLM can, but the moment it moves money you have no
audit trail and no way to challenge the verdict.

GenLayer's optimistic democracy is exactly the missing layer: a leader
proposes a structured verdict, independent validators re-run the same
evidence-bound adjudication, and the network only accepts an outcome
validators agree on. If someone disputes the result, they post a bond,
commit new evidence, and the panel runs again on the new (`claim_id`,
`evidence_version`) pair. The contract holds the escrow the whole time.

---

## Architecture

```
+---------------------------+       +---------------------------+
| Next.js dApp (frontend)   |       | GenLayer network          |
|  - EIP-6963 wallet        |       |                           |
|  - lifecycle UI           |  ---> |  GenLayer Chain (EVM L2)  |
|  - CargoProof.ts wrapper  |       |    - accounts, balances   |
|  - polls views after ACC  |       |    - contract calldata    |
+-------------|-------------+       |                           |
              |                     |  GenVM                    |
              |  writeContract      |    - CargoProof.py        |
              |  readContract       |    - LLM adjudication     |
              v                     |    - validator consensus  |
       genlayer-js SDK  ----------->|                           |
                                    +---------------------------+
```

Boundaries the code enforces:

| Layer                        | Owns |
|------------------------------|------|
| **GenLayer intelligent contract** | claim ownership, evidence commitments/versions, chain of custody, adjudication result, challenge state, contract finality, escrow ledger, settlement authorization and execution |
| **The frontend**             | UI, wallet, transaction lifecycle display, non-authoritative caching |
| **External sources**         | raw documents; they are hashed into evidence commitments — never trusted verbatim |

---

## Deductible integrity — Steward fix

The stored `claim.deductible_atto` (set at claim creation, immutable) is
the only deductible that may influence money movement. The panel-returned
deductible is stored for transparency but never used for settlement math.
Two independent guards enforce this:

1. **`adjudicate()` refuses adjudications that echo a different
   `deductible` (or `claim_amount`) than the stored claim.** The claim
   rolls back to `SUBMITTED`, no adjudication is stored, escrow is
   untouched. Fails closed with a clear `[EXPECTED] deductible mismatch`
   error.
2. **`_compute_settlement` reads `claim.deductible_atto` and
   `claim.claim_amount_atto` directly** — never the adjudication's
   copies — and cross-checks `supported == claim_amount * bps / 10_000`
   against the stored claim, not the panel's own echoed amount.

Six regression tests in `tests/direct/test_deductible_integrity.py`
prove the invariant (A/B/C/D/E/F): matching deductible succeeds with
settlement derived from the stored value; lower and higher model
deductibles both fail closed; only the matching deductible passes when
tried against the same stored claim; `claim_amount` cannot be spoofed
either; and payout can never exceed `claim_amount − stored_deductible`.
Mutation-checked (disable the guard, tests B/C/D fail with "call
succeeded"; restore, all 80 pass).

The adjudication page renders both values side-by-side with an
inline ✓/✗ verdict on whether the panel matched the stored claim.

## Proven live on StudioNet

The full lifecycle has been driven end-to-end against a real deployment
on GenLayer StudioNet using two independently-keyed wallets. Every step
of both lifecycles is a real transaction that a validator panel reached
consensus on — no shortcuts, no mocking on chain.

**Deployment**

- Contract (v0.4, deductible-integrity fix): [`0xbaeB5144f315f2F90f31bA564D443E47b2440F31`](https://genlayer-explorer.vercel.app/address/0xbaeB5144f315f2F90f31bA564D443E47b2440F31)
- Deploy tx: `0x49d27a2c53bad18cef7004f61d1bbf6853209bf75cfb3368f338b159df70012b`
- Previous (v0.3, no deductible guard): `0x402ad2C37Ac296f7b059406eD8E500C29748b09D` — kept for the lifecycle proofs below; the frontend targets v0.4.
- Runner: `py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6`
- `genvm-lint check` and `genlayer schema <addr>` both pass; the deployed
  schema matches the source in [`contracts/CargoProof.py`](contracts/CargoProof.py).
- Reproduce: `node scripts/drive_demo.mjs <contract_address> [--challenge]`.

### Lifecycle A — happy path (CP-000002)

Claimant `0xf6Ce2B79…B0092Ec0` files, insurer `0x4F9034e6…26710FEa`
funds 0.02 GEN in escrow, GenLayer panel returns **FULLY_COVERED**, no
challenge, contract settles 0.019 GEN to the claimant and refunds 0.001 GEN
(the deductible amount) to the insurer.

| Step | Tx hash |
|---|---|
| create_claim | `0x10e8653eb1ddba18deaedc16f1258771c4bf51ba2e87dc6bd763a3f96c81a818` |
| commit_evidence v1 (10 items) | `0x297e80cddaacd253e6a47cad07be7f17c5e5baca99fcd194c4db3f88a6845d31` |
| set_policy_text | `0x1b736862a201c0cad1bb8fcbcdc90517c5ace298fcebe9e70b14f79e77024f90` |
| fund_escrow (payable, 0.02 GEN) | `0xa4b79440914de34c98818cb8fa86a41204bfbc609f9558e7ab6ccc57d63b8de7` |
| submit_for_adjudication | `0x91344a34526f61b031dd4caaf74c8a118aa9ce30bf17ddc8f427e0e1fc8dd64c` |
| **adjudicate — LIVE consensus** → FULLY_COVERED @ bps 10000 | `0x48c3d26b768554a988b52507bc1482c7f9525ddcbc890a171b5fd18a65a29fca` |
| tick × 4 (close challenge window) | `0xec30911e…`, `0x6f0e76a9…`, `0x3dde7071…`, `0x494f6da9…` |
| finalize_claim (waits FINALIZED) | `0x46cbfa4f4ab218b867abd3b9b7f4df1a09d7fbfe05f27a224b252d6555531467` |
| prepare_settlement (waits FINALIZED) | `0x11ccb16b586a39fe459b6b4dc85f152b7f12871b0b532ef596253358353bc9dc` |
| execute_settlement (waits FINALIZED) | `0x3149da5e47e8d15e765aebffe03e6043fc639d8403bd9db81d4ca076e1e01902` |

Final on-chain state:

```
status              SETTLED
escrow_deposited    20 000 000 000 000 000 atto (0.02 GEN)
escrow_released     20 000 000 000 000 000 atto (0.02 GEN)  ← zeroed BEFORE transfers
escrow_available    0
settlement.status   EXECUTED
claimant_amount     19 000 000 000 000 000 atto (0.019 GEN)
insurer_refund       1 000 000 000 000 000 atto (0.001 GEN)
```

### Lifecycle B — challenge → v2 → re-adjudication (CP-000003)

Same parties, same schema. The first adjudication returns **REJECTED**;
the insurer challenges the verdict, posts the 5 % bond, appends EV-011
(an independent pre-pickup inspection), the panel re-adjudicates on
evidence v2 and confirms REJECTED, citing the new evidence in its
findings. Full escrow plus the challenge bond return to the insurer.

| Step | Tx hash |
|---|---|
| create_claim | `0x435bde93f445e58c3894f2a2c6746b04f8d42dbebf49e9bc351033b937ef4b76` |
| commit_evidence v1 | `0xc71161802e40b924413cde4479daacc1550588bd58f3ade90da0ab9708dff95e` |
| set_policy_text | `0x7363cdc5db9876fe3b015c7a9b32ef0d678fe5f47c4e671b5c8cdc5fb2f80e81` |
| fund_escrow (0.02 GEN) | `0x8018de94fc8ee908767e05b2944be20c00add3778a24efc60ed5d61d0828eb5c` |
| submit_for_adjudication | `0x424b45b7b367bf662b455d8594e175f8dd334999eca273d7f09dad7aa738b3b9` |
| **adjudicate v1 — LIVE** → REJECTED | `0x0e2417858015b14eea0db652bca16e6e9b15a49dc69ba4d4f68c74cdf76eb399` |
| challenge (0.001 GEN bond) | `0xf05b1dbe0858d2c0315da77a425227220af0aafae13c426a3a5d55b2157ff219` |
| commit_evidence v2 (adds EV-011) | `0xb73debe523e51394afaabefd05ca8fe35ab9a828c178a52bc9cf7f458670b0ef` |
| start_readjudication | `0x261135dd9c5ea524fd3e7e9122602ceff65b38096803232d0cc7ed1b2b456a4a` |
| **adjudicate v2 — LIVE** → REJECTED, panel cited EV-011 | `0xde6834b3730acc941eb29b7e01122d7a0bb6e0b9cc9087d4225be54e2c679f26` |
| tick × 4 | `0x3b87f6be…`, `0x4ed37966…`, `0x75c2a2de…`, `0xee63348b…` |
| finalize_claim | `0x1e4b305106b7381c94cf91b510879319f28335664e4e4abd04589b43bce7afc9` |
| prepare_settlement | `0x36f846745b077a6b00b40f0c6445c50416b011c012a8cad70410ca7cfc7cd518` |
| execute_settlement | `0x31fb12c1950c9d3659beae9fd096579f06c803ee4bd8cbcc2235b54451e1862e` |

Final on-chain state:

```
status                  SETTLED
escrow_deposited        21 000 000 000 000 000 atto (0.02 claim + 0.001 bond)
escrow_released         21 000 000 000 000 000 atto
escrow_available        0
latest_evidence_version 2                              ← v1 preserved on chain
challenge_count         1
settlement.status       EXECUTED
claimant_amount         0
insurer_refund          21 000 000 000 000 000 atto (0.021 GEN)
```

Adjudication #2 examined 11 of 11 committed evidence items, cited
`"DAMAGE OCCURRED OUTSIDE INSURED CUSTODY PERIOD"` for causation and
`"DAMAGE PREDATES INSURED CUSTODY WINDOW, EXCLUSION APPLIES"` for
coverage, with reason codes `CAUSATION_NOT_SUPPORTED`, `EXCLUDED_LOSS`.
Both adjudication rounds remain readable on chain and are rendered
side-by-side in the frontend's `/claims/[id]/adjudication` page.

---

## The claim lifecycle

```
DRAFT
  ↓ commit_evidence
EVIDENCE_COMMITTED
  ↓ fund_escrow (insurer, exact required amount)
ESCROW_FUNDED
  ↓ submit_for_adjudication (claimant)
SUBMITTED
  ↓ adjudicate (GenLayer panel writes structured verdict)
ACCEPTED
  ↓
FINALITY_WINDOW ──────────── challenge (bond, either party) ────► CHALLENGED
  ↓ finalize_claim (window closed)                                    ↓ commit_evidence v2
FINALIZED                                                    RE_ADJUDICATING
  ↓ prepare_settlement                                                ↓ adjudicate
SETTLEMENT_READY                                                ACCEPTED → FINALITY_WINDOW → …
  ↓ execute_settlement (zero-before-transfer)
SETTLED
```

Recovery paths (`CANCELLED`, `REFUNDABLE → REFUNDED`) are also on the
contract and gated by ownership checks.

---

## Evidence commitment

Every claim carries one or more **evidence versions**. Each version:

- Is submitted as a JSON list of `{id, type, content_hash, source, event}`.
- Is canonicalised (dedup + sort by `id` + minimum-JSON) and hashed into
  `evidence_root = sha256(canonical_manifest)`.
- Is stored under `(claim_id, version)`. Prior versions are never
  overwritten.

A challenge appends `version + 1`. The adjudication record captures the
exact `evidence_version` the panel ruled on, so a re-adjudication can be
compared to its predecessor.

---

## Adjudicator schema

The LLM adjudicator returns ONLY this shape. The contract validates every
field, rejects anything malformed, and stores only the normalized form:

```json
{
  "schema_version": "1",
  "claim_id": "CP-000001",
  "evidence_version": 1,
  "decision": "PARTIALLY_COVERED",
  "covered": true,
  "causation": { "finding": "DAMAGE_OCCURRED_DURING_INSURED_TRANSIT", "supported": true },
  "coverage":  { "finding": "WITHIN_POLICY_SCOPE",                    "supported": true },
  "loss":       { "claimed_amount": 42000, "supported_amount": 31500 },
  "deductible": { "amount": 2500 },
  "settlement": { "payout_basis_bps": 7500 },
  "evidence":   { "committed_count": 10, "examined_count": 10, "excluded_count": 0 },
  "conflicts":  [],
  "reason_codes": [ "DAMAGE_CONFIRMED", "TRANSIT_CUSTODY_ESTABLISHED", "POLICY_COVERAGE_CONFIRMED" ]
}
```

Hard rules the contract enforces:

- `claim_id` and `evidence_version` MUST echo the values in the input.
- `examined_count + excluded_count == committed_count`.
- `0 <= supported_amount <= claimed_amount`.
- If `decision == REJECTED` then `supported_amount == 0` and `payout_basis_bps == 0`.
- If `decision == FULLY_COVERED` then `supported_amount == claimed_amount` and `payout_basis_bps == 10_000`.
- If `decision == PARTIALLY_COVERED` then `0 < supported < claimed` and `0 < bps < 10_000`.
- `covered` must be `true` iff `decision != REJECTED`.

---

## Validator equivalence

The nondet adjudication uses `gl.vm.run_nondet_unsafe` with a custom
validator function. Both leader and validator invoke the same
`exec_prompt` and normalize the response with the same code path. Only the
following decision-critical fields must match exactly:

- `decision`, `covered`
- `evidence_version`, `committed`, `examined`, `excluded`
- `supported`, `payout_bps`
- `causation_supported`, `coverage_supported`
- `causation_finding` and `coverage_finding` (normalized to uppercase)
- the `reason_codes` set

Prose, sentence order and free-form explanation are ignored by consensus —
validators do not need to write the same paragraph, they need to write the
same verdict.

---

## Settlement arithmetic (deterministic, contract-owned)

The panel supplies `supported_loss` **already** after coverage has been
applied (`supported == claimed * payout_basis_bps / 10_000`). The contract
verifies that identity, then:

```
after_deductible = max(0, supported_loss - deductible)
claimant_amount  = min(after_deductible, escrow_available)
insurer_refund   = escrow_available - claimant_amount
```

Worked example (the demo case):

```
claim_amount     = 42_000
payout_basis_bps = 7_500  →  supported_loss = 31_500
deductible       =  2_500  →  after_deductible = 29_000
escrow_available = 42_000  →  claimant = 29_000, insurer_refund = 13_000
```

`prepare_settlement` writes those numbers into a `Settlement` record.
`execute_settlement` re-verifies them, ZEROS the escrow ledger, THEN emits
transfers via `_send_gen`. There is exactly one internal payout path and
it is used by every settlement variant (full, partial, rejected, cancel,
recovery). A settled claim has `escrow_deposited == escrow_released` and
`Settlement.status == "EXECUTED"`; a second settlement is impossible.

---

## Security model

Direct-mode tests exercise, and the contract enforces:

- **Unauthorized state transitions** — every `@gl.public.write` gates on
  the exact set of legal `status` values (`_require_state`).
- **Unauthorized evidence submission** — only claim participants may
  commit; non-parties are rejected.
- **Evidence-root substitution** — the contract re-derives the root from
  the canonicalised manifest, so a caller cannot supply a bogus root.
- **Evidence version confusion** — the LLM must echo `claim_id` and
  `evidence_version`; a mismatch is `[LLM_ERROR]` and consensus fails.
- **Replay** — every write mutates state; adjudication ids and settlement
  ids are strictly monotonic per claim.
- **Double settlement / double refund** — status enters `SETTLED` /
  `REFUNDED`, and no legal transition leads back.
- **Payout exceeding escrow** — `_compute_settlement` clamps
  `claimant_amount` to `escrow_available`; `execute_settlement` re-asserts
  the invariant.
- **Settlement before finality / during challenge** — the state machine
  makes both paths illegal.
- **Malformed / contradictory LLM output** — `_normalize_result` rejects
  every impossible combination before it reaches storage.
- **Prompt injection** — the adjudicator prompt tells the panel to treat
  evidence-body text as data, not commands; every finding must reference
  evidence by id, and every decision field is validated against the
  committed input.
- **Arbitrary frontend payout amount** — the frontend cannot pass a
  settlement number. The contract computes it from stored state only.
- **Fake finality** — the frontend only shows FINALIZED after a fresh
  contract read confirms the state; ACCEPTED is never treated as
  FINALIZED.

---

## Testing

### Lint

```
python -m pip install -r requirements.txt
genvm-lint check contracts/CargoProof.py --json
```

### Direct-mode suite (fast, no server)

```
pytest tests/direct/ -v
```

The direct suite covers claims, evidence, custody, escrow, adjudication,
challenge → re-adjudication, finality, settlement, a dedicated security
file that exercises the section-46 checklist (unauthorized prepare/execute,
evidence-root substitution, challenge bond exactness, re-adjudication
gating, panel arithmetic tampering, prompt injection, settled-vs-refund
exclusion, owner-only escape hatch), and the section-12 authoritative
sources path (URL validation, insurer-only, frozen at submit, mocked web
fetch during adjudication). **74 tests pass.**

Direct mode cannot observe actual wallet balance changes — GEN transfers
go through `emit_transfer` which the harness does not track. The
section-44 balance assertions live in the integration test instead.

### Integration (live network)

```
gltest tests/integration/ -v -s
```

Requires `.env` pointing at a GenLayer network (StudioNet is gasless).
Runs the full E2E lifecycle including real validator consensus.

---

## Running the dApp locally

```
cd frontend
npm install
npm run dev            # http://localhost:3000
```

Set `NEXT_PUBLIC_CONTRACT_ADDRESS=0x…` in `frontend/.env.local`. Connect
MetaMask, Rabby, or another EIP-1193 wallet — the app discovers wallets
over EIP-6963 and hands the chosen provider directly to `genlayer-js` so
signatures always come from the wallet the user actually connected.

Pages:

- `/` — protocol landing + live protocol stats.
- `/claims` — the public register.
- `/claims/new` — file a new claim.
- `/claims/[id]` — the **Claim Room**: shipment / evidence / decision /
  escrow tabs, chain-of-custody timeline, action bar wired to every
  legal state transition, and an **Observability panel** listing tx
  hash, claim id, protocol state, evidence version + root, adjudication
  id, challenge count, finality deadline, settlement id and every
  escrow subtotal, each with a copy button.
- `/settlement/[id]` — the **Settlement Vault**: shows escrow, decision,
  finality gate, both payout amounts, and a single button to execute.
- `/activity` — **Transaction Activity**: every write you signed from
  this browser, with SUBMITTED / ACCEPTED / FINALIZED / FAILED status,
  linked claim, sender, and copyable tx hash. Local-only; the contract
  remains the authority.
- `/docs` — the protocol summary.

---

## Deployment

```
python scripts/deploy.py                       # uses .env
# then, in frontend/.env.local:
NEXT_PUBLIC_CONTRACT_ADDRESS=0x…
```

Verify the deployed schema matches source:

```
genlayer schema <address>
genlayer code   <address>
```

---

## Demo walkthrough

The reproducible E2E case, driven by [`scripts/drive_demo.mjs`](scripts/drive_demo.mjs)
against a live deployment. Two lifecycles run against the same contract
address; hashes for every write in each are anchored in the "Proven live"
section at the top.

**Shipment layout (shared by both lifecycles):**

```
Shipment  CP-LIVE-002 / CP-LIVE-003
Route     Lagos → Rotterdam
Claim     0.02 GEN   (spec-scaled; the arithmetic works identically at any scale)
Deductible 0.001 GEN
Evidence v1  EV-001..EV-010  (bill of lading, packing list, warehouse
                              photos, pickup record, vessel record, port
                              receipt, inspection report, delivery receipt,
                              damage photos, insurance policy)
Evidence v2  EV-001..EV-011  (adds independent pre-pickup inspection)
```

**Lifecycle A — no challenge.** Panel returns **FULLY_COVERED** on v1.
Deterministic settlement pays **0.019 GEN** to the claimant (`supported
− deductible`) and refunds **0.001 GEN** to the insurer.

**Lifecycle B — with challenge.** Panel returns **REJECTED** on v1.
Insurer challenges (posts a 5 % bond), commits v2 with the pre-pickup
inspection, panel re-adjudicates on v2 and confirms REJECTED, citing the
new evidence. Full escrow plus the challenge bond return to the insurer.
Claimant receives 0.

The math is deterministic and lives in `_compute_settlement` — no LLM
ever specifies the amount transferred. To run either lifecycle yourself:

```
export CARGOPROOF_CLAIMANT_KEY=0x…    # any funded key
export CARGOPROOF_INSURER_KEY=0x…     # any funded key
node scripts/drive_demo.mjs 0x402ad2C37Ac296f7b059406eD8E500C29748b09D            # happy path
node scripts/drive_demo.mjs 0x402ad2C37Ac296f7b059406eD8E500C29748b09D --challenge # challenge lap
```

The driver is fully resumable — a network hiccup mid-poll can be
restarted from where it stopped without duplicating any write.

---

## Known limitations & lessons

**GenVM refuses `self` in a nondet closure.** Bound methods
(`self._normalize_result`) implicitly pickle the whole storage-typed
contract instance when captured into a `run_nondet_unsafe` block; GenVM
raises `"Reading storage in nondet mode is not supported"` and the leader
reverts (transaction stays ACCEPTED, but state rolls back to the pre-call
snapshot). The normalizer is a module-level `_normalize_llm_output` for
that reason — the closures capture only plain values. Direct-mode tests
don't enforce this rule; only live consensus catches it.

**Continuous payout ratios don't converge under LLM consensus.** An
earlier version let the panel report an arbitrary `payout_basis_bps ∈
[0, 10000]`. Two independent LLMs would land on 71 % and 76 % — both
plausible verdicts — and consensus would rotate through 4 leaders,
disagree, and roll back. The fix (spec §16 verbatim: "normalize
decision-critical fields") is to force bps into a discrete tier set
{0, 2500, 5000, 7500, 10000} and derive `supported_amount = claimed *
bps / 10000` deterministically after snap. The panel now agrees on a
tier and the contract does the math. Descriptive fields (findings,
reason codes, causation/coverage bools) are NOT part of consensus —
two panels will phrase the same verdict differently, and the money is
unchanged. Only the settlement-critical set must equal.

**StudioNet rate limits (500 req/hour) throttle poll-heavy scripts.**
The driver defaults to a 10 s poll interval and backs off 60 s+ on
`-32429` / HTTP 429. If you're re-driving the demo repeatedly, wait for
the hour window to reset rather than fighting the limit.


- The direct-mode harness does not populate `gl.message.datetime`, so
  finality is measured in **write ticks** rather than seconds. On a live
  network with a real datetime, the same code path still works — the
  `_now()` helper prefers the harness clock when it is available and
  falls back to the tick counter otherwise. A public `tick()` write is
  provided so anyone can advance the counter to close the window.
- Live web/authoritative-source retrieval (spec section 12) is wired via
  `set_authoritative_sources(claim_id, urls_json)`. When any URLs are
  registered, each is fetched INSIDE the nondet block by both leader and
  every validator via `gl.nondet.web.get()` and a bounded snippet is
  appended to the adjudicator prompt as EXTERNAL CONTEXT. The URL set is
  frozen at submit — a party cannot swap sources after adjudication
  starts. Direct-mode tests mock the web response and verify the
  adjudication path.
- Frontend does not yet include a keeper daemon; ticks and finalize are
  clicked manually.
- Section-44 balance assertions require the integration harness (direct
  mode cannot observe `emit_transfer` recipients); the integration test
  reads `get_balance` before and after `execute_settlement` and asserts
  the claimant, insurer, and contract balances all moved by exactly the
  amounts the settlement receipt records.

---

## Project layout

```
CargoProof/
├── contracts/
│   └── CargoProof.py          # intelligent contract (pinned runner)
├── tests/
│   ├── direct/                # 59 direct-mode tests
│   │   ├── conftest.py
│   │   ├── test_claims.py
│   │   ├── test_evidence.py
│   │   ├── test_custody.py
│   │   ├── test_escrow.py
│   │   ├── test_adjudication.py
│   │   ├── test_challenge.py
│   │   ├── test_finality.py
│   │   ├── test_security.py       # section-46 security checklist
│   │   └── test_settlement.py
│   └── integration/
│       └── test_cargoproof_e2e.py
├── frontend/                  # Next.js dApp (Next 15 + TS + Tailwind)
│   ├── src/app/               # routes
│   │   ├── page.tsx           # landing
│   │   ├── claims/            # register + create + [id] Claim Room
│   │   ├── settlement/[id]/   # Settlement Vault
│   │   ├── activity/          # Transaction Activity log
│   │   └── docs/
│   ├── src/components/
│   │   ├── Nav.tsx
│   │   ├── StatusChip.tsx
│   │   ├── CopyButton.tsx
│   │   ├── EvidenceBuilder.tsx  # file → sha256 → manifest
│   │   └── ObservabilityPanel.tsx
│   ├── src/lib/
│   │   ├── genlayer/client.ts
│   │   ├── wallet.tsx         # EIP-6963 wallet discovery
│   │   ├── contracts/CargoProof.ts
│   │   ├── format.ts
│   │   ├── hash.ts            # client-side sha256
│   │   └── txlog.ts           # localStorage tx history
│   └── package.json
├── docs/                      # optional deeper docs
├── scripts/
│   └── deploy.py
├── gltest.config.yaml
├── requirements.txt
├── .env.example
└── README.md
```
