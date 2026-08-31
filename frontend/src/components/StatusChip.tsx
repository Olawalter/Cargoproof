const PALETTES: Record<string, string> = {
  DRAFT: "border-navy-200 bg-navy-50 text-navy-800",
  EVIDENCE_COMMITTED: "border-sky-200 bg-sky-50 text-sky-800",
  ESCROW_FUNDED: "border-sky-300 bg-sky-100 text-sky-900",
  SUBMITTED: "border-accent-light bg-orange-50 text-accent-dark",
  ADJUDICATING: "border-accent bg-orange-100 text-accent-dark",
  ACCEPTED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  FINALITY_WINDOW: "border-amber-200 bg-amber-50 text-amber-800",
  FINALIZED: "border-emerald-300 bg-emerald-100 text-emerald-900",
  SETTLEMENT_READY: "border-sky-400 bg-sky-100 text-sky-900",
  SETTLED: "border-emerald-400 bg-emerald-100 text-emerald-900",
  CHALLENGED: "border-red-200 bg-red-50 text-red-800",
  RE_ADJUDICATING: "border-red-300 bg-red-100 text-red-900",
  CANCELLED: "border-navy-300 bg-navy-100 text-navy-800",
  REFUNDABLE: "border-amber-300 bg-amber-100 text-amber-900",
  REFUNDED: "border-navy-300 bg-navy-100 text-navy-900",
};

export function StatusChip({ status }: { status: string }) {
  const c = PALETTES[status] || "border-navy-200 bg-navy-50 text-navy-800";
  return <span className={`chip ${c}`}>{status}</span>;
}

export function DecisionChip({ decision }: { decision: string }) {
  const map: Record<string, string> = {
    FULLY_COVERED: "border-emerald-300 bg-emerald-100 text-emerald-900",
    PARTIALLY_COVERED: "border-amber-300 bg-amber-100 text-amber-900",
    REJECTED: "border-red-300 bg-red-100 text-red-900",
  };
  return <span className={`chip ${map[decision] || ""}`}>{decision}</span>;
}
