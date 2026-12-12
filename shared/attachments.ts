/**
 * Attachments of `AttachmentInput` and `VoiceInput` (the plugin's mix-in catalog): the plain
 * JSON reference a form holds, the limits, the upload framing and the arithmetic both sides
 * share. The bytes never enter the data model (A2UI data is plain JSON); they live on the
 * daemon (`server/attachments/`), and the data model holds references to them:
 *
 *   {"id":"3f1c...","name":"photo.jpg","mimeType":"image/jpeg","size":123456,"kind":"image"}
 *
 * A voice recording adds `durationMs`. A recording made with voice typing adds `transcript`, the
 * words Paseo's speech recognition heard (optional: a reader ignores keys it does not know and
 * reads `transcript` when it is a string, so it breaks no stored form and no older device; on a
 * submit the answer quotes the daemon's own copy, never the one in the reference).
 *
 * Shared by the server (validation of references on submit, the answer summary, storage
 * names) and the client (the picker, the upload, the list it draws). No platform code.
 */
import { isJsonObject } from "./model/json";

export type AttachmentKind = "image" | "file" | "audio";

/** One attached file as the data model holds it. Never bytes, never a path. */
export interface AttachmentRef {
  /** Chosen by the daemon when the upload begins (`ATTACHMENT_ID`). */
  id: string;
  /** The file name as the device gave it (shown, quoted in the answer; never used as a path). */
  name: string;
  mimeType: string;
  /** Bytes stored on the daemon. */
  size: number;
  kind: AttachmentKind;
  /** A recording's length (`VoiceInput`): measured by the daemon for WAV, else the device's word. */
  durationMs?: number;
  /** The words of a recording made with voice typing, as Paseo's speech recognition heard them. */
  transcript?: string;
}

/** The id the daemon gives an upload: 24 lowercase hex digits (96 random bits). */
export const ATTACHMENT_ID = /^[0-9a-f]{24}$/;

const KINDS: readonly AttachmentKind[] = ["image", "file", "audio"];

/** `value` as an attachment reference, or null when it is not one. Unknown keys are ignored. */
export function readAttachmentRef(value: unknown): AttachmentRef | null {
  if (!isJsonObject(value)) return null;
  const { id, name, mimeType, size, kind, durationMs, transcript } = value;
  if (typeof id !== "string" || !ATTACHMENT_ID.test(id)) return null;
  if (typeof name !== "string" || typeof mimeType !== "string") return null;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 0) return null;
  if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) return null;
  const ref: AttachmentRef = { id, name, mimeType, size, kind: kind as AttachmentKind };
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0) ref.durationMs = Math.round(durationMs);
  if (typeof transcript === "string") ref.transcript = transcript;
  return ref;
}

/** The references in an `AttachmentInput` value (an array); entries that are not references are left out. */
export function readAttachmentList(value: unknown): AttachmentRef[] {
  if (!Array.isArray(value)) return [];
  const out: AttachmentRef[] = [];
  for (const entry of value) {
    const ref = readAttachmentRef(entry);
    if (ref) out.push(ref);
  }
  return out;
}

/** The plain JSON of a reference (what is written to the data model), keys in a fixed order. */
export function attachmentJson(ref: AttachmentRef): Record<string, string | number> {
  const out: Record<string, string | number> = { id: ref.id, name: ref.name, mimeType: ref.mimeType, size: ref.size, kind: ref.kind };
  if (ref.durationMs !== undefined) out.durationMs = ref.durationMs;
  if (ref.transcript !== undefined) out.transcript = ref.transcript;
  return out;
}

// ---------------------------------------------------------------------------------------
// Limits

/** Largest file the daemon stores, whatever `maxSizeMB` says (`maxSizeMB` cannot exceed 25). */
export const MAX_ATTACHMENT_MB = 25;
export const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;
/** `maxSizeMB` when the agent gives none. */
export const DEFAULT_MAX_SIZE_MB = 10;
/** Most files one `AttachmentInput` holds (`maxCount` cannot exceed it). */
export const MAX_ATTACHMENT_COUNT = 10;
/** `maxCount` when the agent gives none. */
export const DEFAULT_MAX_COUNT = 5;
/** All files stored for one form, partial uploads included. */
export const MAX_SURFACE_BYTES = 100 * 1024 * 1024;
/** `VoiceInput.maxSeconds`: default and range. */
export const DEFAULT_VOICE_SECONDS = 120;
export const MIN_VOICE_SECONDS = 5;
export const MAX_VOICE_SECONDS = 600;
/** Images sent to the agent as image blocks of one answer; more are listed by path only. */
export const MAX_PROMPT_IMAGES = 20;
/** Images are downscaled on the device to this long side before upload (the daemon resizes to 2000 px anyway). */
export const IMAGE_MAX_SIDE = 2000;
/** Bytes per upload request. Far below the relay's 32 MiB frame and Android's 16 MiB send limit. */
export const CHUNK_BYTES = 256 * 1024;
/** Bytes of a stored recording per `attachment.audio` answer (base64: about 1.4 MB a frame). */
export const AUDIO_PART_BYTES = 1024 * 1024;

/** Image types the agent's provider reads as images; other images are attached as files. */
export const PROMPT_IMAGE_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/gif", "image/webp"];

export type AttachmentAccept = "image" | "file";

export interface AttachmentLimits {
  accept: AttachmentAccept;
  maxCount: number;
  maxBytes: number;
}

function wholeIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function megabytes(value: unknown): number {
  const mb = typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.min(value, MAX_ATTACHMENT_MB) : DEFAULT_MAX_SIZE_MB;
  return Math.floor(mb * 1024 * 1024);
}

/** The limits of an `AttachmentInput` as written (literals; anything else falls back to the default). */
export function attachmentLimits(def: { readonly [key: string]: unknown }): AttachmentLimits {
  return {
    accept: def.accept === "image" ? "image" : "file",
    maxCount: wholeIn(def.maxCount, 1, MAX_ATTACHMENT_COUNT, DEFAULT_MAX_COUNT),
    maxBytes: megabytes(def.maxSizeMB),
  };
}

/** The longest recording of a `VoiceInput`, in seconds. */
export function voiceSeconds(def: { readonly [key: string]: unknown }): number {
  return wholeIn(def.maxSeconds, MIN_VOICE_SECONDS, MAX_VOICE_SECONDS, DEFAULT_VOICE_SECONDS);
}

/** Why a file may not be attached to a field, or null when it may. Checked on the device and again by the daemon. */
export type AttachRefusal = { why: "type" } | { why: "size"; maxBytes: number } | { why: "count"; maxCount: number } | { why: "empty" };

export function attachRefusal(file: { mimeType: string; size: number; kind: AttachmentKind }, limits: AttachmentLimits, held: number): AttachRefusal | null {
  if (held >= limits.maxCount) return { why: "count", maxCount: limits.maxCount };
  if (limits.accept === "image" && (file.kind !== "image" || !file.mimeType.startsWith("image/"))) return { why: "type" };
  if (file.size <= 0) return { why: "empty" };
  if (file.size > limits.maxBytes) return { why: "size", maxBytes: limits.maxBytes };
  return null;
}

/** Why a recording may not be stored, or null. */
export function voiceRefusal(file: { mimeType: string; size: number }): AttachRefusal | null {
  if (!file.mimeType.startsWith("audio/")) return { why: "type" };
  if (file.size <= 0) return { why: "empty" };
  if (file.size > MAX_ATTACHMENT_BYTES) return { why: "size", maxBytes: MAX_ATTACHMENT_BYTES };
  return null;
}

/** The kind a picked file has: an image type is an image, an audio type audio, anything else a file. */
export function kindOfMime(mimeType: string): AttachmentKind {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("audio/")) return "audio";
  return "file";
}

const EXTENSION_TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  zip: "application/zip",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
};

/** The type of a file whose device gave none, from its extension; `application/octet-stream` when unknown. */
export function mimeOfName(name: string, given?: string | null): string {
  const clean = typeof given === "string" ? given.trim().toLowerCase() : "";
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(clean.split(";")[0] ?? "")) return clean.split(";")[0]!;
  const extension = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();
  return (extension && EXTENSION_TYPES[extension]) || "application/octet-stream";
}

const TYPE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
};

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const MAX_NAME_CHARS = 80;

/**
 * The name a file is saved under on the daemon: the device's name reduced to `A-Z a-z 0-9 . _ -`
 * (no directory, no leading dot, no Windows device name), at most 80 characters with the
 * extension kept, and an extension from the type when the name has none. Never empty. The
 * file sits in a folder of its own named by its id, so two files of one name never collide.
 */
export function storedFileName(name: string, mimeType: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dotted = /\.([A-Za-z0-9]{1,8})$/.exec(base);
  const extension = dotted ? dotted[1]! : (TYPE_EXTENSIONS[mimeType] ?? "");
  let stem = (dotted ? base.slice(0, -dotted[0].length) : base)
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+/, "")
    .replace(/[._]+$/, "");
  if (WINDOWS_RESERVED.test(stem)) stem = `_${stem}`;
  const room = MAX_NAME_CHARS - (extension ? extension.length + 1 : 0);
  stem = stem.slice(0, room).replace(/[._]+$/, "") || "file";
  return extension ? `${stem}.${extension}` : stem;
}

// ---------------------------------------------------------------------------------------
// Sizes and scaling

/** A byte count as people read it, fixed English on every device (`512 B`, `8.5 KB`, `340 KB`, `1.2 MB`). */
/** `2026-12-13-090507`: the device's local date and time, to the second, for a file's name. */
export function fileStamp(at: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}

/** The name of a photo the camera took: `photo-YYYY-MM-DD-HHmmss.jpg`, the device's local time (not the picker's UUID). */
export function cameraPhotoName(at: Date): string {
  return `photo-${fileStamp(at)}.jpg`;
}

/** `name` split before its extension (`photo` + `.jpg`); a leading dot is not an extension. */
function splitExtension(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" };
}

/**
 * `name`, or `name` with `-2`, `-3`, ... before its extension when a file of the form has it
 * already (letter case aside): the agent tells files of the same name apart.
 */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  const lower = new Set([...taken].map((entry) => entry.toLowerCase()));
  if (!lower.has(name.toLowerCase())) return name;
  const { stem, extension } = splitExtension(name);
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}${extension}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return kb < 10 ? `${(Math.round(kb * 10) / 10).toFixed(1)} KB` : `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return mb < 100 ? `${(Math.round(mb * 10) / 10).toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

/** A recording's length: `0:42`, `12:05`, `1:02:03`. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`;
}

/** The size an image is uploaded at: the long side at most `maxSide`, the aspect ratio kept, never enlarged. */
export function scaledSize(width: number, height: number, maxSide = IMAGE_MAX_SIDE): { width: number; height: number; scaled: boolean } {
  if (!(width > 0) || !(height > 0)) return { width, height, scaled: false };
  const long = Math.max(width, height);
  if (long <= maxSide) return { width, height, scaled: false };
  const ratio = maxSide / long;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), scaled: true };
}

// ---------------------------------------------------------------------------------------
// Upload framing

/** How many requests a file of `size` bytes takes. An empty file takes none. */
export function chunkCount(size: number, chunkBytes = CHUNK_BYTES): number {
  return size <= 0 ? 0 : Math.ceil(size / chunkBytes);
}

/** The byte range `[start, end)` of chunk `index`. */
export function chunkRange(index: number, size: number, chunkBytes = CHUNK_BYTES): { start: number; end: number } {
  const start = index * chunkBytes;
  return { start, end: Math.min(size, start + chunkBytes) };
}

/**
 * A plugin RPC carries binary data only as its whole input (a top-level `Uint8Array`), so a
 * chunk names its upload inside the bytes: `A2UC`, one byte of header length, the ASCII
 * header `<id>:<index>`, then the payload.
 */
const MAGIC = [0x41, 0x32, 0x55, 0x43];

export function encodeChunk(id: string, index: number, payload: Uint8Array): Uint8Array {
  const header = `${id}:${index}`;
  const out = new Uint8Array(MAGIC.length + 1 + header.length + payload.length);
  out.set(MAGIC, 0);
  out[MAGIC.length] = header.length;
  for (let i = 0; i < header.length; i += 1) out[MAGIC.length + 1 + i] = header.charCodeAt(i);
  out.set(payload, MAGIC.length + 1 + header.length);
  return out;
}

/** The parts of a chunk, or null when the bytes are not one. `payload` is a view, not a copy. */
export function decodeChunk(bytes: Uint8Array): { id: string; index: number; payload: Uint8Array } | null {
  if (bytes.length < MAGIC.length + 1 || MAGIC.some((byte, i) => bytes[i] !== byte)) return null;
  const length = bytes[MAGIC.length]!;
  const start = MAGIC.length + 1;
  if (length === 0 || length > 64 || bytes.length < start + length) return null;
  let header = "";
  for (let i = 0; i < length; i += 1) header += String.fromCharCode(bytes[start + i]!);
  const match = /^([0-9a-f]{24}):(0|[1-9]\d{0,6})$/.exec(header);
  if (!match) return null;
  return { id: match[1]!, index: Number(match[2]), payload: bytes.subarray(start + length) };
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
let decodeTable: Int16Array | null = null;

/** Bytes to base64 (standard alphabet, padded). Hermes has no `btoa` for binary. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64[a >> 2]! + BASE64[((a & 3) << 4) | (b >> 4)]!;
    out += i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)]! : "=";
    out += i + 2 < bytes.length ? BASE64[c & 63]! : "=";
  }
  return out;
}

/** Base64 (standard alphabet, padding optional, whitespace ignored) to bytes; null when it is not base64. Hermes has no `atob` for binary. */
export function base64ToBytes(text: string): Uint8Array | null {
  if (!decodeTable) {
    decodeTable = new Int16Array(128).fill(-1);
    for (let i = 0; i < BASE64.length; i += 1) decodeTable[BASE64.charCodeAt(i)] = i;
    decodeTable["-".charCodeAt(0)] = 62;
    decodeTable["_".charCodeAt(0)] = 63;
  }
  const table = decodeTable;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4) + 3);
  let length = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 61) break; // "="
    if (code === 32 || code === 10 || code === 13 || code === 9) continue;
    const value = code < 128 ? table[code]! : -1;
    if (value < 0) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[length] = (buffer >> bits) & 0xff;
      length += 1;
    }
  }
  return out.subarray(0, length);
}

// ---------------------------------------------------------------------------------------
// Text

/**
 * The canonical text of an attachment value for change tracking and the "old → new" mark:
 * the file names, a recording with its length (`voice.m4a (0:42)`). Names are the device's,
 * not the plugin's wording, so the text is the same in every language. Null when the value
 * holds no reference.
 */
export function attachmentText(value: unknown): string | null {
  const single = readAttachmentRef(value);
  if (single) return refText(single);
  if (!Array.isArray(value) || value.length === 0) return null;
  const refs = value.map(readAttachmentRef);
  if (refs.some((ref) => ref === null)) return null;
  return (refs as AttachmentRef[]).map(refText).join(", ");
}

function refText(ref: AttachmentRef): string {
  return ref.durationMs !== undefined ? `${ref.name} (${formatDuration(ref.durationMs)})` : ref.name;
}

/**
 * The image type the first bytes of a file show (JPEG, PNG, GIF, WebP), or null. The daemon
 * sends a file to the agent as an image only when its bytes are one of these, whatever type
 * the device named: a provider refuses an image it cannot decode, and with it the answer.
 */
export function sniffImageType(head: Uint8Array): string | null {
  const at = (index: number) => head[index] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) return "image/png";
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return "image/gif";
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return "image/webp";
  return null;
}
