/**
 * Hashes of texts and JSON values.
 *
 * Change detection never relies on a hash when both texts are in memory: views carry the
 * full text and are compared as text (`./diff.ts`). A hash is used only where the other side
 * is not available any more: the "last acknowledged" text of a pending value in the row
 * (`PendingEntry.fromHash`), and the agent value a device looked at when it resolves a
 * conflict (`theirsHash` in the RPC). Those are 128 bits of SHA-256 (`digestText`).
 *
 * `hashText` is the 32-bit hash rows were written with before; it is kept only to read
 * those rows (`matchesHash`) and must not be used for new values: two different texts with
 * the same 32-bit hash are easy to construct.
 *
 * No platform APIs (runs in the daemon, the browser and React Native).
 */

/** Legacy: FNV-1a (32 bit) of the UTF-16 code units, as base-36 text. Read-only use. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(36)}.${text.length.toString(36)}`;
}

const DIGEST_PREFIX = "s1:";

// prettier-ignore
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 of the UTF-16 code units of `text` (two bytes each, big-endian), as 8 words. */
function sha256(text: string): Uint32Array {
  const byteLength = text.length * 2;
  const paddedLength = (((byteLength + 9 + 63) >>> 6) << 6) >>> 0;
  const bytes = new Uint8Array(paddedLength);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes[i * 2] = code >>> 8;
    bytes[i * 2 + 1] = code & 0xff;
  }
  bytes[byteLength] = 0x80;
  const bitLength = byteLength * 8;
  bytes[paddedLength - 4] = (bitLength >>> 24) & 0xff;
  bytes[paddedLength - 3] = (bitLength >>> 16) & 0xff;
  bytes[paddedLength - 2] = (bitLength >>> 8) & 0xff;
  bytes[paddedLength - 1] = bitLength & 0xff;
  // Texts above 512 MiB would need the high length word; rows are limited to 64 KiB.
  bytes[paddedLength - 5] = Math.floor(bitLength / 0x100000000) & 0xff;

  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const at = offset + i * 4;
      w[i] = ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i += 1) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + K[i]! + w[i]!) >>> 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  return h;
}

/** Digests of short texts, so a component that redraws often does not hash the same text again. */
const recent = new Map<string, string>();
const RECENT_MAX_ENTRIES = 256;
const RECENT_MAX_CHARS = 200;

/** Hash for values that are stored or sent: the first 128 bits of SHA-256, `s1:<32 hex>`. */
export function digestText(text: string): string {
  const known = recent.get(text);
  if (known !== undefined) return known;
  const words = sha256(text);
  let out = DIGEST_PREFIX;
  for (let i = 0; i < 4; i += 1) out += words[i]!.toString(16).padStart(8, "0");
  if (text.length <= RECENT_MAX_CHARS) {
    if (recent.size >= RECENT_MAX_ENTRIES) recent.delete(recent.keys().next().value!);
    recent.set(text, out);
  }
  return out;
}

/** Whether `text` is the text `hash` was made from; reads both the current and the legacy format. */
export function matchesHash(text: string, hash: string): boolean {
  return hash.startsWith(DIGEST_PREFIX) ? digestText(text) === hash : hashText(text) === hash;
}

/** JSON text with object keys sorted, so equal values always read the same. */
export function stableJson(value: unknown): string {
  if (value === undefined) return "~";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "~";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const keys = Object.keys(value as object).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
}

/** Hash of a JSON value; `undefined` (absent) has its own hash. */
export function hashJson(value: unknown): string {
  return digestText(stableJson(value));
}

/** Whether `value` is the value `hash` was made from (current or legacy format). */
export function matchesJsonHash(value: unknown, hash: string): boolean {
  return matchesHash(stableJson(value), hash);
}
