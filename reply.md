# reply — deductible integrity

thanks for the flag. done. the stored claim deductible is now the only
deductible that moves money. two independent guards on the contract, six
regression tests, mutation-checked, redeployed to studionet. every line
below points to a symbol you can read.

---

## the invariant, in one line

> money is subtracted with `claim.deductible_atto`. never with
> `adjudication.deductible_atto`. never with anything the model returned.

`claim.deductible_atto` is set in `create_claim` from a caller argument
and never mutated anywhere on the contract. the model's echoed
`deductible` is stored on the adjudication record purely for audit and
for the frontend to compare against — it is not read by settlement.

---

## guard 1 — adjudicate() refuses mismatches, fail-closed

symbol: [`CargoProof.adjudicate`](contracts/CargoProof.py) → the
"AUTHORITATIVE-CLAIM GUARD" block, immediately after the nondet call
returns.

```python
stored_claim_amount = int(c.claim_amount_atto)
stored_deductible   = int(c.deductible_atto)
model_claimed       = int(norm["claimed"])
model_deductible    = int(norm["deductible"])

if model_claimed != stored_claim_amount:
    self._set_state(c, prior_state)
    raise gl.vm.UserError(
        f"{ERROR_EXPECTED} claim_amount mismatch: adjudication returned "
        f"{model_claimed}, stored claim has {stored_claim_amount}"
    )
if model_deductible != stored_deductible:
    self._set_state(c, prior_state)
    raise gl.vm.UserError(
        f"{ERROR_EXPECTED} deductible mismatch: adjudication returned "
        f"{model_deductible}, stored claim has {stored_deductible}"
    )
```

what "fail-closed" means, precisely: the state marker rolls back to
`SUBMITTED`, no adjudication is stored, no escrow moves. a mismatching
adjudication cannot become the `latest_adjudication_id`, so
`prepare_settlement` finds nothing to settle. the panel is free to
retry — but only with a matching echo.

## guard 2 — _compute_settlement uses stored state, belt-and-suspenders

symbol: [`CargoProof._compute_settlement`](contracts/CargoProof.py).

```python
supported            = int(a.supported_loss_atto)
bps                  = int(a.payout_basis_bps)
stored_claim_amount  = int(c.claim_amount_atto)       # ← authoritative
stored_deductible    = int(c.deductible_atto)         # ← authoritative
escrow               = int(c.escrow_deposited_atto) - int(c.escrow_released_atto)

if int(a.deductible_atto)   != stored_deductible: raise …
if int(a.claimed_loss_atto) != stored_claim_amount: raise …

expected = (stored_claim_amount * bps) // BPS_DENOM
if abs(supported - expected) > 1: raise …

payable = supported - stored_deductible               # ← never a.deductible_atto
...
```

so even if a hostile future adjudication somehow slipped past guard 1,
guard 2 refuses to release GEN. the `supported == claim_amount * bps / 10_000`
cross-check compares the model's arithmetic against the stored claim
amount — not against the model's own echoed `claimed_amount`, which
guard 1 has already pinned but this line no longer depends on.

the settlement formula:

```
payable         = supported_loss − claim.deductible
claimant_amount = min(payable, escrow_available)
insurer_refund  = escrow_available − claimant_amount
```

no other path in the contract touches deductible for money:
`cancel_before_submit` and `refund_escrow` release the full escrow to
the insurer without any deductible math, `challenge` posts a bond as a
percentage of `claim_amount` (not related to deductible).

---

## regression tests — 6 cases, mutation-checked

file: [`tests/direct/test_deductible_integrity.py`](tests/direct/test_deductible_integrity.py).
stored claim: `amount = 10_000, deductible = 1_000`. correct settlement
should always pay `9_000` to claimant and refund `1_000` to insurer.

| case | model returns | expected | proven by |
|---|---|---|---|
| **A** | deductible = 1000 (matches) | adjudication accepted, claimant 9000 / insurer 1000, escrow 0 | `test_A_matching_deductible_succeeds` |
| **B** | deductible = 500 (lower) | revert `[EXPECTED] deductible mismatch`, no adjudication stored, escrow untouched | `test_B_model_lowballs_deductible_is_rejected` |
| **C** | deductible = 2000 (higher) | revert `[EXPECTED] deductible mismatch`, no adjudication stored, escrow untouched | `test_C_model_highballs_deductible_is_rejected` |
| **D** | 500 → 2000 → 1000 on same claim | only the matching attempt passes; settlement is the same 9000/1000 the honest run produces | `test_D_only_matching_deductible_passes_validation` |
| **E** | claim_amount = 2× stored | revert `[EXPECTED] claim_amount mismatch` — the sibling invariant | `test_E_model_cannot_spoof_claim_amount` |
| **F** | honest run | `claimant_amount ≤ claim − stored_deductible`, `claimant + insurer_refund == claim`, escrow after == 0 | `test_F_no_model_can_inflate_payout_beyond_stored_claim` |

test **D** is the direct answer to your letter — "a different
model-returned deductible cannot change either party's amount". three
attempts, one succeeds, and the successful settlement is identical to
the honest test A's numbers.

### mutation-check

per this project's practice, tests are proven to catch the vulnerability
before being trusted to prevent regressions.

```
$ sed -i 's|if model_deductible != stored_deductible:|if False and model_deductible != stored_deductible:|' contracts/CargoProof.py
$ pytest tests/direct/test_deductible_integrity.py
tests/direct/test_deductible_integrity.py .FFF..

FAILED test_B_model_lowballs_deductible_is_rejected
    AssertionError: Expected revert with message: deductible mismatch, but call succeeded
FAILED test_C_model_highballs_deductible_is_rejected
    AssertionError: Expected revert with message: deductible mismatch, but call succeeded
FAILED test_D_only_matching_deductible_passes_validation
    AssertionError: Expected revert with message: deductible mismatch, but call succeeded
3 failed, 3 passed
```

restore the guard, all 80 direct tests pass:

```
$ pytest tests/direct/
80 passed in 20.11s
```

---

## on-chain evidence

new deployment on studionet, with the fix:

- contract: [`0xbaeB5144f315f2F90f31bA564D443E47b2440F31`](https://genlayer-explorer.vercel.app/address/0xbaeB5144f315f2F90f31bA564D443E47b2440F31) (v0.4)
- deploy tx: `0x49d27a2c53bad18cef7004f61d1bbf6853209bf75cfb3368f338b159df70012b`
- runner: `py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6`
- lint: `genvm-lint check contracts/CargoProof.py` — passes
- schema: `genlayer schema 0xbaeB5144f315f2F90f31bA564D443E47b2440F31` — matches source

the previous v0.3 (`0x402ad2C37Ac296f7b059406eD8E500C29748b09D`) still
carries its own lifecycle proofs in the readme, but the frontend and
`NEXT_PUBLIC_CONTRACT_ADDRESS` point at v0.4.

---

## frontend, for audit

symbol: [`frontend/src/app/claims/[id]/adjudication/page.tsx`](frontend/src/app/claims/[id]/adjudication/page.tsx).

the adjudication page relabels the panel's number as
`Deductible (panel echo)` and adds a "Deductible integrity" banner that
reads live from the deployed contract:

- `✓ Panel matches stored claim.` when they agree
- `✗ Mismatch present — this adjudication would have been refused.` when
  they don't (should never happen on the deployed contract now, since
  guard 1 blocks the mismatch from ever being stored — the banner is
  there for a future contract-side bug, and for viewers auditing an
  older record)

no frontend or backend computes settlement locally. every displayed
number comes from `contract.getSettlement(id)`, i.e. straight from the
authoritative record.

---

## what did NOT change

- the existing genlayer flow: `gl.nondet.exec_prompt` with a custom
  validator via `gl.vm.run_nondet_unsafe`. equivalence still compares
  the normalised decision-critical fields
  (`decision, covered, evidence_version, committed, examined, excluded,
  supported, payout_bps, causation/coverage supported + findings,
  reason_codes set`).
- the claim state machine, escrow rules, `_send_gen` payout
  choke-point, zero-before-transfer ordering, or the two-step
  `prepare_settlement` → `execute_settlement` split.
- the challenge → new evidence version → re-adjudication → finality
  path. the fix cross-cuts the money-facing paths only.
- immutability of `claim.deductible_atto`. it is written once in
  `create_claim` and no other function on the contract writes it — the
  fix does not need to touch that, but i verified.

---

## acceptance criteria, mapped to files

- **source of truth**: `claim.deductible_atto` — set once in
  `create_claim`, read by `_compute_settlement`. no writer anywhere else
  in [`contracts/CargoProof.py`](contracts/CargoProof.py).
- **adjudication validation**: `adjudicate()` compares `norm["deductible"]`
  and `norm["claimed"]` to the stored claim; mismatch reverts with a
  clear `[EXPECTED]` error and rolls state back.
- **settlement math**: `_compute_settlement` reads
  `c.deductible_atto` and `c.claim_amount_atto` directly; the
  adjudication values are only allowed through if they already match.
- **actual balance effects**: tests A/D drive the full flow
  create → commit → fund → submit → adjudicate → tick → finalize →
  prepare → execute and assert `escrow_available == 0` plus exact
  `claimant_amount` and `insurer_refund` values, i.e. the split of the
  full escrow.
- **genlayer integrity preserved**: nondet path, equivalence rule,
  challenge/appeal path, escrow custody — none touched.

---

if you'd like a second cross-check, run:

```
node scripts/drive_demo.mjs 0xbaeB5144f315f2F90f31bA564D443E47b2440F31
```

with `CARGOPROOF_CLAIMANT_KEY` and `CARGOPROOF_INSURER_KEY` set. the
happy path drives the same 10_000/1_000 flow live and prints every tx
hash, then asserts the final state matches. add `--challenge` to also
prove the challenge → v2 → re-adjudication path still works on the
fixed contract.
