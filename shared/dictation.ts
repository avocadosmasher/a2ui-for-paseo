/**
 * Voice typing ("Voice typing (experimental)" in the plugin's settings): the pure parts both
 * sides share. The device records 16 kHz PCM (`./pcm.ts`) and streams it through the plugin's
 * requests to the plugin's server, which hands it to Paseo's own dictation on the daemon
 * (`server/dictation/`); the text comes back through a subscription as snapshots
 * (`DictationSnapshot`). See "Voice typing" in ARCHITECTURE.md.
 *
 * - `insertTranscript`: where the final text goes in a field (at the caret, replacing a
 *   selection, else at the end), with a space where words meet.
 * - `dictationStep` / `fromSnapshot`: the states of one dictation as a device draws them.
 * - The reasons a dictation does not start or ends without text (`DictationReason`).
 */
import type { AttachmentRef } from "./attachments";

/** Why voice typing did not start, or ended without text. A device words each in its language. */
export const DICTATION_REASONS = [
  /** The setting is off. */
  "disabled",
  /** Paseo's dictation is off on this computer, or the plugin cannot reach it; `detail` says why. */
  "unavailable",
  /** The speech model is not downloaded; `detail` names it. */
  "models_missing",
  /** The speech model is being downloaded. */
  "model_downloading",
  /** The connection to Paseo on this computer failed; `detail` says why. */
  "daemon",
  /** The user did not allow the microphone. */
  "microphone",
  /** This device has no microphone the plugin can use. */
  "no_microphone",
  /** The microphone is in use (Paseo's own dictation, or another field). */
  "busy",
  /** Speech recognition failed; `detail` says why. */
  "failed",
  /** Nothing was recorded. */
  "empty",
  /** A recording was saved, but without its words (recognition failed); `detail` says why. */
  "no_transcript",
  /** The form, the field or the recording could not take the recording (see `detail`). */
  "not_stored",
  /** The dictation is not known to the daemon side (it ended, or the plugin restarted). */
  "no_session",
  /**
   * The device's own copy of a `VoiceInput` recording is uploaded as a file, without its words:
   * the daemon side could not store it, or the user stopped waiting for the words; `detail` says why.
   */
  "salvaged",
  /**
   * The words came back empty: speech recognition heard no words (silence, noise, or speech too
   * quiet for it). Nothing is written into a text field; a recording keeps an empty transcript.
   */
  "no_speech",
] as const;
export type DictationReason = (typeof DICTATION_REASONS)[number];

export interface DictationProblem {
  reason: DictationReason;
  /** Text that belongs to the problem and is not the plugin's wording (the daemon's message, a model id). */
  detail?: string;
}

/**
 * What a dictation is for: text typed into a field, or a `VoiceInput` recording that is saved
 * on the daemon as WAV with its transcript.
 */
export type DictationTarget = { kind: "text" } | { kind: "voice"; agentId: string; surfaceId: string; componentId: string; maxSeconds: number };

/** The daemon side's state of one dictation, as the subscription sends it (whole, every time). */
export interface DictationSnapshot {
  state: "listening" | "transcribing" | "done" | "failed";
  /** What was heard so far (`listening`, `transcribing`), or the final text (`done`). */
  text: string;
  /** A `VoiceInput` recording, stored (`done`). */
  ref?: AttachmentRef;
  /** `failed`: why. `done`: a note (`no_transcript`). */
  reason?: string;
  detail?: string;
}

export type DictationPhase = "idle" | "starting" | "listening" | "stopping" | "transcribing" | "done" | "failed" | "cancelled";

export interface DictationView {
  phase: DictationPhase;
  /** What was heard so far (the daemon closes a segment about every 15 s, so it comes in steps). */
  partial: string;
  /** The final text (`done`). */
  text: string | null;
  problem: DictationProblem | null;
  /** A stored `VoiceInput` recording (`done`). */
  ref?: AttachmentRef;
  /** `done` with something to say (a recording saved without its words). */
  note?: DictationProblem;
}

export const DICTATION_IDLE: DictationView = { phase: "idle", partial: "", text: null, problem: null };

export type DictationEvent =
  | { type: "start" }
  | { type: "started" }
  | { type: "refused"; problem: DictationProblem }
  | { type: "partial"; text: string }
  | { type: "stop" }
  | { type: "sent" }
  | { type: "final"; text: string; ref?: AttachmentRef; note?: DictationProblem }
  | { type: "error"; problem: DictationProblem }
  | { type: "cancel" };

const TERMINAL: readonly DictationPhase[] = ["done", "failed", "cancelled"];

/** Recording, sending or waiting for the text. */
export function isActive(view: DictationView): boolean {
  return view.phase === "starting" || view.phase === "listening" || view.phase === "stopping" || view.phase === "transcribing";
}

/** The next state; an event that does not fit the state changes nothing (the same object). */
export function dictationStep(view: DictationView, event: DictationEvent): DictationView {
  if (event.type === "start") return view.phase === "idle" || TERMINAL.includes(view.phase) ? { ...DICTATION_IDLE, phase: "starting" } : view;
  if (TERMINAL.includes(view.phase) || view.phase === "idle") return view;
  switch (event.type) {
    case "started":
      return view.phase === "starting" ? { ...view, phase: "listening" } : view;
    case "refused":
      return view.phase === "starting" ? { ...view, phase: "failed", problem: event.problem } : view;
    case "partial":
      return view.phase === "starting" || event.text === view.partial ? view : { ...view, partial: event.text };
    case "stop":
      if (view.phase === "starting") return { ...view, phase: "cancelled" };
      return view.phase === "listening" ? { ...view, phase: "stopping" } : view;
    case "sent":
      return view.phase === "stopping" ? { ...view, phase: "transcribing" } : view;
    case "final": {
      if (view.phase === "starting") return view;
      // Empty words into a text field are said, not silently dropped (a recording shows its own line).
      const note = event.note ?? (!event.ref && event.text.trim() === "" ? { reason: "no_speech" as const } : undefined);
      return { ...view, phase: "done", text: event.text, partial: event.text, ...(event.ref ? { ref: event.ref } : {}), ...(note ? { note } : {}) };
    }
    case "error":
      return { ...view, phase: "failed", problem: event.problem };
    case "cancel":
      return { ...view, phase: "cancelled" };
  }
}

function reasonOf(value: string | undefined): DictationReason {
  return value !== undefined && (DICTATION_REASONS as readonly string[]).includes(value) ? (value as DictationReason) : "failed";
}

/** A snapshot from the daemon side applied to the device's view. */
export function fromSnapshot(view: DictationView, snapshot: DictationSnapshot): DictationView {
  switch (snapshot.state) {
    case "listening":
    case "transcribing":
      return dictationStep(view, { type: "partial", text: snapshot.text });
    case "done":
      return dictationStep(view, {
        type: "final",
        text: snapshot.text,
        ...(snapshot.ref ? { ref: snapshot.ref } : {}),
        ...(snapshot.reason ? { note: { reason: reasonOf(snapshot.reason), ...(snapshot.detail ? { detail: snapshot.detail } : {}) } } : {}),
      });
    case "failed":
      return dictationStep(view, { type: "error", problem: { reason: reasonOf(snapshot.reason), ...(snapshot.detail ? { detail: snapshot.detail } : {}) } });
  }
}

/** A new dictation's id: 24 hex digits (the upload chunk framing carries it like an attachment id). */
export function newSessionId(): string {
  let out = "";
  for (let i = 0; i < 24; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

// ---------------------------------------------------------------------------------------
// The final text in a field

const OPENING = "([{\"'“‘«¿¡";
const CLOSING = ".,!?;:)]}%…'\"”’»、。，！？；：）」』";

/** Han, kana, CJK punctuation and full-width forms: written without spaces between words. */
function isCjk(char: string): boolean {
  const code = char.charCodeAt(0);
  return (code >= 0x3000 && code <= 0x30ff) || (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef);
}

function isSpace(char: string): boolean {
  return char === " " || char === "\n" || char === "\t" || char === "\r" || char === " " || char === "　";
}

/** Whether a space goes between `before` (the last character on the left) and `after` (the first on the right). */
export function needsSpaceBetween(before: string, after: string): boolean {
  if (before === "" || after === "") return false;
  if (isSpace(before) || isSpace(after)) return false;
  if (OPENING.includes(before) || CLOSING.includes(after)) return false;
  if (isCjk(before) || isCjk(after)) return false;
  return true;
}

/**
 * `text` with `transcript` put in at `selection` (replacing what is selected; at the end when
 * there is no selection, or one beyond the text), a space added where words would run
 * together. A one-line value keeps one line. The caret goes after the inserted text. An empty
 * transcript changes nothing.
 */
export function insertTranscript(text: string, selection: { start: number; end: number } | null, transcript: string, singleLine: boolean): { text: string; caret: number } {
  const clamp = (value: number) => Math.max(0, Math.min(text.length, Number.isFinite(value) ? Math.floor(value) : text.length));
  let start = selection ? clamp(selection.start) : text.length;
  let end = selection ? clamp(selection.end) : text.length;
  if (start > end) [start, end] = [end, start];
  let words = transcript.trim();
  if (singleLine) words = words.replace(/\s*[\r\n]+\s*/g, " ");
  if (words === "") return { text, caret: end };
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = needsSpaceBetween(before.slice(-1), words.charAt(0)) ? " " : "";
  const trail = needsSpaceBetween(words.slice(-1), after.charAt(0)) ? " " : "";
  const inserted = `${lead}${words}${trail}`;
  return { text: `${before}${inserted}${after}`, caret: before.length + inserted.length };
}
