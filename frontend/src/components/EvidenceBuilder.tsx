"use client";

import { useState } from "react";
import { fileToEvidenceHash } from "@/lib/hash";

type Row = {
  id: string;
  type: string;
  content_hash: string;
  source: string;
  event: string;
  filename?: string;
};

const DEFAULTS: Row[] = [
  { id: "EV-001", type: "bill_of_lading",   content_hash: "", source: "carrier",   event: "shipment_departure" },
  { id: "EV-002", type: "packing_list",     content_hash: "", source: "shipper",   event: "packing" },
  { id: "EV-003", type: "damage_photos",    content_hash: "", source: "consignee", event: "delivery" },
];

export function EvidenceBuilder({ onReady }: { onReady: (json: string) => void }) {
  const [rows, setRows] = useState<Row[]>(DEFAULTS);
  const [busy, setBusy] = useState(false);

  function update(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  function add() {
    const idx = rows.length + 1;
    setRows((prev) => [...prev, {
      id: `EV-${String(idx).padStart(3, "0")}`, type: "", content_hash: "", source: "", event: "",
    }]);
  }
  function remove(i: number) {
    setRows((prev) => prev.filter((_, j) => j !== i));
  }
  async function onFile(i: number, f: File) {
    setBusy(true);
    try {
      const h = await fileToEvidenceHash(f);
      update(i, { content_hash: h, filename: f.name });
    } finally { setBusy(false); }
  }

  const complete = rows.every((r) => r.id && r.type && r.content_hash);
  const json = JSON.stringify(rows.map(({ id, type, content_hash, source, event }) => ({ id, type, content_hash, source, event })), null, 2);

  return (
    <div className="space-y-3">
      <div className="text-xs text-navy-600">
        Drop any file to hash it locally (sha256). Only the hash reaches the contract; the file never leaves your browser.
      </div>
      {rows.map((r, i) => (
        <div key={i} className="border border-surface-edge rounded p-3 space-y-2">
          <div className="grid grid-cols-6 gap-2 text-xs">
            <input className="input col-span-1" placeholder="id" value={r.id} onChange={(e) => update(i, { id: e.target.value })} />
            <input className="input col-span-2" placeholder="type" value={r.type} onChange={(e) => update(i, { type: e.target.value })} />
            <input className="input col-span-1" placeholder="source" value={r.source} onChange={(e) => update(i, { source: e.target.value })} />
            <input className="input col-span-2" placeholder="event" value={r.event} onChange={(e) => update(i, { event: e.target.value })} />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              type="file"
              className="text-xs"
              onChange={(e) => e.target.files?.[0] && onFile(i, e.target.files[0])}
              disabled={busy}
            />
            <input
              className="input flex-1 font-mono text-[11px]"
              placeholder="sha256:… (or drop a file)"
              value={r.content_hash}
              onChange={(e) => update(i, { content_hash: e.target.value })}
            />
            <button className="btn-ghost" onClick={() => remove(i)}>×</button>
          </div>
          {r.filename && <div className="text-[11px] text-navy-500">from: <span className="font-mono">{r.filename}</span></div>}
        </div>
      ))}
      <div className="flex justify-between">
        <button className="btn-ghost" onClick={add}>+ add item</button>
        <button className="btn-primary" onClick={() => onReady(json)} disabled={!complete || busy}>
          Use this manifest
        </button>
      </div>
    </div>
  );
}
