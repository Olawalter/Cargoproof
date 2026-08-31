"use client";

// A per-viewer transaction log kept in localStorage. Not authoritative -
// authoritative state always comes from the contract. This is UX: a place
// to look up what write you signed, when, and against which claim.

export type TxRecord = {
  hash: string;
  fn: string;
  claim_id: string | null;
  submitted_at: number;   // epoch ms
  status: "SUBMITTED" | "ACCEPTED" | "FINALIZED" | "FAILED";
  sender: string;
  note?: string;
};

const KEY = "cargoproof_tx_log_v1";
const MAX = 200;

function _load(): TxRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as TxRecord[] : [];
  } catch { return []; }
}

function _save(list: TxRecord[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch { /* private mode, quota, whatever - log stays in-memory */ }
}

export function record(entry: Omit<TxRecord, "submitted_at"> & { submitted_at?: number }): void {
  const now = entry.submitted_at ?? Date.now();
  const list = _load();
  const dup = list.findIndex((r) => r.hash === entry.hash);
  const rec: TxRecord = { ...entry, submitted_at: now };
  if (dup >= 0) list[dup] = { ...list[dup], ...rec };
  else list.unshift(rec);
  _save(list);
  try { window.dispatchEvent(new Event("cargoproof:tx")); } catch {}
}

export function updateStatus(hash: string, status: TxRecord["status"]): void {
  const list = _load();
  const i = list.findIndex((r) => r.hash === hash);
  if (i < 0) return;
  list[i] = { ...list[i], status };
  _save(list);
  try { window.dispatchEvent(new Event("cargoproof:tx")); } catch {}
}

export function all(): TxRecord[] { return _load(); }
export function clear(): void { _save([]); try { window.dispatchEvent(new Event("cargoproof:tx")); } catch {} }
