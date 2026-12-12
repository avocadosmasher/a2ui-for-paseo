/**
 * Every decision of `AttachmentInput` and `VoiceInput` as pure functions (`AttachmentInput.tsx`
 * and `VoiceInput.tsx` only draw them): which buttons a field shows, what its list holds, how a
 * new reference enters the value, what a refusal or a failure says, and the recorder's states.
 */
import {
  attachmentJson,
  formatBytes,
  formatDuration,
  readAttachmentList,
  readAttachmentRef,
  type AttachRefusal,
  type AttachmentAccept,
  type AttachmentKind,
  type AttachmentRef,
} from "../../shared/attachments";
import type { JsonValue } from "../../shared/model/json";
import type { MediaCapabilities, MediaError } from "../media/types";
import { msg, type Message } from "../message";

export interface FieldButtons {
  gallery: boolean;
  camera: boolean;
  files: boolean;
  /** Nothing can be attached on this device: say where else to attach (Paseo's message box). */
  noneHint: boolean;
}

/**
 * The buttons of an `AttachmentInput`: an image field offers the photo library and the camera,
 * a file field any file and also those two (a photo is a file too). Only what this device
 * has; with nothing at all, a hint instead.
 */
export function fieldButtons(accept: AttachmentAccept, caps: MediaCapabilities): FieldButtons {
  const gallery = caps.gallery;
  const camera = caps.camera;
  const files = accept === "file" && caps.files;
  return { gallery, camera, files, noneHint: !gallery && !camera && !files };
}

/** An upload this device is running or that failed. */
export interface PendingUpload {
  localId: string;
  name: string;
  size: number;
  kind: AttachmentKind;
  previewUri: string | null;
  /** 0 to 1. */
  progress: number;
  state: "uploading" | "failed";
  error: Message | null;
}

/** One row of the list under the buttons. */
export interface AttachmentRow {
  key: string;
  name: string;
  /** `image/jpeg · 1.2 MB`, or the progress while uploading. */
  detail: Message;
  kind: AttachmentKind;
  /** A thumbnail this device can draw: the one it made when it picked the image, else the one fetched from the daemon. */
  previewUri: string | null;
  state: "stored" | "uploading" | "failed";
  progress: number;
  error: Message | null;
  /** The stored reference, for a row that is one. */
  ref: AttachmentRef | null;
}

/**
 * The rows: the references in the value, in order, then this device's uploads. An entry of the
 * value that is not a reference is not drawn (the daemon refuses it at the submit).
 */
export function attachmentRows(value: unknown, uploads: readonly PendingUpload[], previews: { get(id: string): string | undefined }): AttachmentRow[] {
  const stored: AttachmentRow[] = readAttachmentList(value).map((ref) => ({
    key: ref.id,
    name: ref.name,
    detail: msg("attach.detail", { type: ref.mimeType, size: formatBytes(ref.size) }),
    kind: ref.kind,
    previewUri: ref.kind === "image" ? (previews.get(ref.id) ?? null) : null,
    state: "stored",
    progress: 1,
    error: null,
    ref,
  }));
  const pending: AttachmentRow[] = uploads.map((upload) => ({
    key: upload.localId,
    name: upload.name,
    detail:
      upload.state === "failed"
        ? msg("attach.failedShort")
        : msg("attach.uploading", { percent: Math.floor(Math.min(1, Math.max(0, upload.progress)) * 100), size: formatBytes(upload.size) }),
    kind: upload.kind,
    previewUri: upload.kind === "image" ? upload.previewUri : null,
    state: upload.state,
    progress: upload.progress,
    error: upload.error,
    ref: null,
  }));
  return [...stored, ...pending];
}

/** How many more files fit: `maxCount` minus the references held and the uploads running. */
export function roomLeft(value: unknown, uploads: readonly PendingUpload[], maxCount: number): number {
  const running = uploads.filter((upload) => upload.state === "uploading").length;
  return Math.max(0, maxCount - readAttachmentList(value).length - running);
}

/**
 * The value with `refs` appended: entries already there stay as they are (also an entry that
 * is not a reference: the device does not drop what it cannot read), a reference already in
 * the value is not added twice, and the value never holds more than `maxCount` references.
 */
export function withAppended(value: unknown, refs: readonly AttachmentRef[], maxCount: number): JsonValue {
  const current: JsonValue[] = Array.isArray(value) ? [...(value as JsonValue[])] : [];
  const ids = new Set(readAttachmentList(current).map((ref) => ref.id));
  let held = ids.size;
  for (const ref of refs) {
    if (ids.has(ref.id) || held >= maxCount) continue;
    ids.add(ref.id);
    held += 1;
    current.push(attachmentJson(ref));
  }
  return current;
}

/** The value without the reference `id`. */
export function withoutRef(value: unknown, id: string): JsonValue {
  const current: JsonValue[] = Array.isArray(value) ? (value as JsonValue[]) : [];
  return current.filter((entry) => readAttachmentRef(entry)?.id !== id);
}

/** The references of `before` that `after` no longer holds (removed by the user: the daemon may delete them). */
export function removedRefs(before: unknown, after: unknown): AttachmentRef[] {
  const kept = new Set([...readAttachmentList(after), ...(readAttachmentRef(after) ? [readAttachmentRef(after)!] : [])].map((ref) => ref.id));
  const was = [...readAttachmentList(before), ...(readAttachmentRef(before) ? [readAttachmentRef(before)!] : [])];
  return was.filter((ref) => !kept.has(ref.id));
}

/** What the field says when the device refuses a file before uploading it. */
export function refusalMessage(refusal: AttachRefusal, name: string): Message {
  switch (refusal.why) {
    case "type":
      return msg("attach.notImage", { name });
    case "size":
      return msg("attach.tooLarge", { name, max: formatBytes(refusal.maxBytes) });
    case "count":
      return msg("attach.full", { count: refusal.maxCount });
    case "empty":
      return msg("attach.empty", { name });
  }
}

/** What the field says when the device could not pick, read or record. */
export function mediaErrorMessage(error: unknown): Message {
  const why = (error as Partial<MediaError> | null)?.why;
  if (why === "permission") return msg("attach.permission");
  if (why === "unavailable") return msg("attach.unavailable");
  if (why === "empty") return msg("attach.emptyRecording");
  const detail = error instanceof Error ? error.message : String(error);
  return msg("attach.deviceFailed", { detail });
}

// ---------------------------------------------------------------------------------------
// VoiceInput

/** Where a `VoiceInput` is: nothing recorded, asking for the microphone, recording, uploading, or holding a recording. */
export type VoicePhase = "idle" | "asking" | "recording" | "uploading" | "failed" | "recorded";

export function voicePhase(input: { recording: boolean; asking: boolean; upload: PendingUpload | null; value: unknown }): VoicePhase {
  if (input.asking) return "asking";
  if (input.recording) return "recording";
  if (input.upload?.state === "uploading") return "uploading";
  if (input.upload?.state === "failed") return "failed";
  return readAttachmentRef(input.value) ? "recorded" : "idle";
}

/** `0:42 / 2:00` while recording. */
export function recordingClock(elapsedMs: number, maxSeconds: number): string {
  return `${formatDuration(Math.min(elapsedMs, maxSeconds * 1000))} / ${formatDuration(maxSeconds * 1000)}`;
}

/** The line that names a held recording: its length and size (`0:42 · 330 KB`). */
export function recordingDetail(ref: AttachmentRef): Message {
  return msg("voice.detail", { length: formatDuration(ref.durationMs ?? 0), size: formatBytes(ref.size) });
}

// ---------------------------------------------------------------------------------------
// A file's name on one line

/** Hangul, Han, kana, CJK punctuation, full-width forms and emoji: two columns on screen. */
function wide(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  );
}

function columnsOf(char: string): number {
  return wide(char.codePointAt(0) ?? 0) ? 2 : 1;
}

/** The columns `text` takes: a wide character two, any other one (by code point, never half an emoji). */
export function displayColumns(text: string): number {
  let total = 0;
  for (const char of Array.from(text)) total += columnsOf(char);
  return total;
}

/** The longest start of `chars` within `room` columns. */
function headOf(chars: readonly string[], room: number): string {
  let used = 0;
  let out = "";
  for (const char of chars) {
    const width = columnsOf(char);
    if (used + width > room) break;
    used += width;
    out += char;
  }
  return out;
}

/** The longest end of `chars` within `room` columns. */
function tailOf(chars: readonly string[], room: number): string {
  let used = 0;
  let out = "";
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const width = columnsOf(chars[i]!);
    if (used + width > room) break;
    used += width;
    out = chars[i]! + out;
  }
  return out;
}

/** The longest extension kept whole when a name is cut (`.jpeg`, `.docx`, `.tar.gz` is `.gz`). */
const MAX_EXTENSION_CHARS = 8;

/**
 * `name` within `maxColumns` columns on one line: as it is when it fits, else its start, "…", a
 * little of its end, and its extension kept whole (`very-long-na…ile.jpg`). A name whose extension
 * leaves no room is cut in the middle as a whole.
 */
export function middleEllipsis(name: string, maxColumns: number): string {
  if (displayColumns(name) <= maxColumns) return name;
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot <= MAX_EXTENSION_CHARS + 1 && !/\s/.test(name.slice(dot)) ? name.slice(dot) : "";
  // The extension is kept only when it leaves room for a little of the name.
  const kept = extension && maxColumns - 1 - displayColumns(extension) >= 2 ? extension : "";
  const chars = Array.from(kept ? name.slice(0, dot) : name);
  const room = Math.max(1, maxColumns - 1 - displayColumns(kept));
  // Most of the room for the start (where names differ most), a quarter for the end.
  const tailRoom = room >= 2 ? Math.max(1, Math.floor(room / 4)) : 0;
  const head = headOf(chars, room - tailRoom);
  // Room a wide character could not take at the start goes to the end.
  const tail = tailRoom > 0 ? tailOf(chars.slice(Array.from(head).length), room - displayColumns(head)) : "";
  return `${head}…${tail}${kept}`;
}

/** The columns of a name that fit `width` points at `fontSize` (wide estimate, so it rarely overflows); 24 before the width is known. */
export function fitNameColumns(width: number, fontSize: number): number {
  if (width <= 0) return 24;
  return Math.max(8, Math.floor(width / (fontSize * 0.6)));
}
