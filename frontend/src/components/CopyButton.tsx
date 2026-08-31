"use client";

import { useState } from "react";

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch { /* clipboard denied */ }
  }
  return (
    <button
      onClick={copy}
      className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-surface-edge text-navy-600 hover:bg-surface-muted"
      title={`Copy ${label ?? "value"}`}
    >
      {copied ? "✓ copied" : "copy"}
    </button>
  );
}
