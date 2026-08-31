export default function DocsPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-6 text-navy-800">
      <h1 className="text-2xl font-bold text-navy-900">Protocol overview</h1>

      <section>
        <h2 className="text-lg font-semibold text-navy-900 mt-6">The claim lifecycle</h2>
        <pre className="text-xs bg-surface-muted rounded p-4 mt-2 overflow-auto">{`DRAFT
  ↓ commit_evidence
EVIDENCE_COMMITTED
  ↓ fund_escrow (insurer, exact required amount)
ESCROW_FUNDED
  ↓ submit_for_adjudication (claimant)
SUBMITTED
  ↓ adjudicate (GenLayer panel writes structured verdict)
ACCEPTED → FINALITY_WINDOW
  ↓ finalize_claim (after window closes)                   ↓ challenge (either party posts bond)
FINALIZED                                                   CHALLENGED → commit v2 → start_readjudication → adjudicate → ACCEPTED
  ↓ prepare_settlement (deterministic arithmetic)
SETTLEMENT_READY
  ↓ execute_settlement (state zeroed BEFORE transfer)
SETTLED`}</pre>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-navy-900 mt-6">Separation of concerns</h2>
        <p className="mt-2">The intelligent contract splits meaning from money:</p>
        <ul className="list-disc pl-6 mt-2 text-sm space-y-1">
          <li><b>GenLayer decides meaning</b>: did the damage happen during insured custody? does the policy cover it? which evidence was examined? what supported loss?</li>
          <li><b>The contract decides money</b>: multiplies supported_loss by payout_basis_bps, subtracts deductible, clamps to escrow, moves the money.</li>
          <li>An LLM never specifies an amount; validators only agree on the enumerated decision fields.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-navy-900 mt-6">Evidence commitment</h2>
        <p className="mt-2 text-sm">
          Every evidence version is canonicalised (sorted by id) and hashed into an evidence_root. A challenge
          appends v2 — v1 stays readable forever. Adjudication is bound to an exact (claim_id, evidence_version).
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-navy-900 mt-6">Adjudicator schema</h2>
        <pre className="text-xs bg-surface-muted rounded p-4 mt-2 overflow-auto">{`{
  "schema_version": "1",
  "claim_id": "CP-000001",
  "evidence_version": 1,
  "decision": "PARTIALLY_COVERED",
  "covered": true,
  "causation": { "finding": "DAMAGE_OCCURRED_DURING_INSURED_TRANSIT", "supported": true },
  "coverage":  { "finding": "WITHIN_POLICY_SCOPE",                      "supported": true },
  "loss":       { "claimed_amount": 42000, "supported_amount": 31500 },
  "deductible": { "amount": 2500 },
  "settlement": { "payout_basis_bps": 7500 },
  "evidence":   { "committed_count": 10, "examined_count": 10, "excluded_count": 0 },
  "conflicts":  [],
  "reason_codes": [ "DAMAGE_CONFIRMED", "POLICY_COVERAGE_CONFIRMED" ]
}`}</pre>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-navy-900 mt-6">Authoritative external sources</h2>
        <p className="mt-2 text-sm">
          Some claims turn on facts that live outside the committed evidence — a vessel arrival
          time, a port record, a carrier update. The insurer can register a bounded list of
          authoritative URLs on the claim via <code>set_authoritative_sources</code>; each URL
          is fetched inside the nondet block during adjudication (independently by leader and
          every validator) and appended to the panel prompt as EXTERNAL CONTEXT. The URL set
          is frozen at submission — a party cannot swap sources mid-adjudication. Only the
          normalised decision fields need to agree across validators, so small prose
          variations between fetched pages don&apos;t break consensus.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-navy-900 mt-6">Escrow rules</h2>
        <ul className="list-disc pl-6 mt-2 text-sm space-y-1">
          <li>fund_escrow is <code>@gl.public.write.payable</code>; the deposited amount comes from <code>gl.message.value</code>, not from a caller-supplied field.</li>
          <li>All value emissions pass through one internal helper. Zero-before-transfer: state moves first.</li>
          <li>A settled claim has <code>escrow_deposited == escrow_released</code>. A second settlement is impossible.</li>
        </ul>
      </section>
    </div>
  );
}
