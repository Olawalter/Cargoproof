/**
 * Client-side content hashing for evidence files.
 *
 * The contract binds evidence to sha256(content). Never trust filename or
 * user-supplied description as proof of identity - hash the bytes.
 */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  if (typeof window === "undefined" || !("crypto" in window) || !window.crypto.subtle) {
    throw new Error("SubtleCrypto not available");
  }
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  const arr = Array.from(new Uint8Array(digest));
  return arr.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function fileToEvidenceHash(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hex = await sha256Hex(buf);
  return `sha256:${hex}`;
}

export async function stringToEvidenceHash(s: string): Promise<string> {
  const bytes = new TextEncoder().encode(s).buffer;
  const hex = await sha256Hex(bytes);
  return `sha256:${hex}`;
}
