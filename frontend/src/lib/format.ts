/**
 * Monetary formatting helpers. All amounts on-chain are atto (10^18-scaled).
 * These convert to/from a human-readable "1.5 GEN" for display and forms.
 */

const ATTO = BigInt(10) ** BigInt(18);

export function attoToGen(atto: bigint | string | number): string {
  const n = typeof atto === "bigint" ? atto : BigInt(String(atto));
  const whole = n / ATTO;
  const frac = n % ATTO;
  if (frac === BigInt(0)) return whole.toString();
  const fracStr = frac.toString().padStart(18, "0").replace(/0+$/, "");
  return `${whole}.${fracStr}`;
}

export function genToAtto(input: string | number): bigint {
  const s = String(input).trim();
  if (!s) return BigInt(0);
  const [whole, frac = ""] = s.split(".");
  const cleanWhole = whole.replace(/^0+(\d)/, "$1") || "0";
  const cleanFrac = (frac + "000000000000000000").slice(0, 18);
  return BigInt(cleanWhole) * ATTO + BigInt(cleanFrac || "0");
}

export function formatGen(atto: bigint | string | number, decimals = 4): string {
  const s = attoToGen(atto);
  if (!s.includes(".")) return `${s} GEN`;
  const [w, f] = s.split(".");
  return `${w}.${f.slice(0, decimals).padEnd(decimals, "0")} GEN`;
}

export function shortHash(h?: string, chars = 6): string {
  if (!h) return "";
  return h.length <= chars * 2 + 2 ? h : `${h.slice(0, chars + 2)}…${h.slice(-chars)}`;
}
