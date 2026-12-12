/**
 * Every decision of voice typing's microphone button and status line, as pure functions
 * (`test/dictation-ui-logic.test.ts`); `./DictationButton.tsx` only draws them.
 */
import type { AttachmentRef } from "../../shared/attachments";
import type { DictationProblem, DictationReason, DictationView } from "../../shared/dictation";
import { msg, type Message, type MessageKey } from "../message";
import { formatDuration } from "../../shared/attachments";
import { recordingClock } from "./attachment-logic";

/**
 * Whether a field gets the microphone button: plain and long text and the free-text row of an
 * `OpenChoicePicker`, while voice typing is available, the device can record raw audio and the
 * field can be typed in. Never a number (not spoken) or a password (never sent to speech
 * recognition).
 */
export function dictatable(input: { variant: "shortText" | "longText" | "number" | "obscured" | "other"; available: boolean; capable: boolean; editable: boolean }): boolean {
  if (input.variant === "number" || input.variant === "obscured") return false;
  return input.available && input.capable && input.editable;
}

export interface MicButton {
  icon: "Mic" | "Square" | "X";
  label: MessageKey;
  hint: MessageKey;
  disabled: boolean;
  action: "start" | "stop" | "cancel" | "none";
}

/** The button in each state; `elsewhere`: another field holds the microphone. */
export function micButton(view: DictationView, elsewhere: boolean): MicButton {
  switch (view.phase) {
    case "starting":
      return { icon: "Mic", label: "voiceTyping.start", hint: "voiceTyping.startHint", disabled: true, action: "none" };
    case "listening":
      return { icon: "Square", label: "voiceTyping.stop", hint: "voiceTyping.stopHint", disabled: false, action: "stop" };
    // The words are recognized: the button stops waiting for them (the field keeps what it had).
    case "stopping":
    case "transcribing":
      return { icon: "X", label: "voiceTyping.cancel", hint: "voiceTyping.cancelHint", disabled: false, action: "cancel" };
    // A recording is held (or being held), or waits for review: the choice on it comes first (`heldChoices`).
    case "holding":
    case "held":
      return { icon: "Mic", label: "voiceTyping.start", hint: view.review ? "voiceTyping.reviewHint" : "voiceTyping.heldHint", disabled: true, action: "none" };
    default:
      return elsewhere
        ? { icon: "Mic", label: "voiceTyping.start", hint: "voiceTyping.elsewhere", disabled: true, action: "none" }
        : { icon: "Mic", label: "voiceTyping.start", hint: "voiceTyping.startHint", disabled: false, action: "start" };
  }
}

const REASON_KEYS: Record<DictationReason, MessageKey> = {
  disabled: "voiceTyping.reason.disabled",
  unavailable: "voiceTyping.reason.unavailable",
  models_missing: "voiceTyping.reason.models_missing",
  model_downloading: "voiceTyping.reason.model_downloading",
  daemon: "voiceTyping.reason.daemon",
  microphone: "voiceTyping.reason.microphone",
  no_microphone: "voiceTyping.reason.no_microphone",
  busy: "voiceTyping.reason.busy",
  failed: "voiceTyping.reason.failed",
  empty: "voiceTyping.reason.empty",
  no_transcript: "voiceTyping.reason.no_transcript",
  not_stored: "voiceTyping.reason.not_stored",
  no_session: "voiceTyping.reason.no_session",
  salvaged: "voiceTyping.reason.salvaged",
  no_speech: "voiceTyping.reason.no_speech",
  at_limit: "voiceTyping.reason.at_limit",
};

/** A reason in the app's language; `detail` is the daemon's own text (or a model id), shown as it is. */
export function problemMessage(problem: DictationProblem): Message {
  return msg(REASON_KEYS[problem.reason], { detail: problem.detail ?? "" });
}

/**
 * The line under the field: the clock and what was heard, the recognizing, why it failed, or that
 * a recording is held. `choicesHere`: the held recording's choices are drawn next to the line;
 * otherwise the line says to open the field for them (a phone's field opens its card).
 */
export function dictationLine(view: DictationView, elapsedMs: number, maxSeconds: number, options: { choicesHere?: boolean; recordOnly?: boolean } = {}): { message: Message; danger: boolean } | null {
  const clock = recordingClock(elapsedMs, maxSeconds);
  // `recordOnly`: a recording without speech recognition says "Recording" and "Saving", no words to wait for.
  if (options.recordOnly && view.phase === "listening") return { message: msg("voice.clock", { clock }), danger: false };
  if (options.recordOnly && (view.phase === "stopping" || view.phase === "transcribing")) return { message: msg("voice.saving"), danger: false };
  switch (view.phase) {
    case "holding":
      return { message: msg("voiceTyping.holding"), danger: false };
    case "held":
      // Stopped by the user (the review step), or interrupted.
      if (view.review) return { message: msg(options.choicesHere ? "voiceTyping.review" : "voiceTyping.reviewOpen", { length: formatDuration(view.heldMs ?? 0) }), danger: false };
      return { message: msg(options.choicesHere ? "voiceTyping.held" : "voiceTyping.heldOpen", { length: formatDuration(view.heldMs ?? 0) }), danger: false };
    case "listening":
      return view.partial ? { message: msg("voiceTyping.heard", { clock, text: view.partial }), danger: false } : { message: msg("voiceTyping.listening", { clock }), danger: false };
    case "stopping":
    case "transcribing":
      return { message: msg("voiceTyping.transcribing"), danger: false };
    case "failed":
      return view.problem ? { message: problemMessage(view.problem), danger: true } : null;
    case "done":
      return view.note ? { message: problemMessage(view.note), danger: false } : null;
    default:
      return null;
  }
}

/**
 * The line under a recording made with voice typing: its words, or "(no speech recognised)" when
 * speech recognition heard none (an empty transcript is said, never shown as nothing); none for a
 * recording without a transcript (a file recording, or recognition failed).
 */
export function transcriptLine(ref: AttachmentRef): Message | null {
  if (ref.transcript === undefined) return null;
  return ref.transcript.trim() === "" ? msg("voiceTyping.noSpeech") : msg("voiceTyping.transcript", { text: ref.transcript });
}

/** One choice on a held recording. */
export interface HeldChoice {
  action: "use" | "continue" | "again" | "discard";
  label: MessageKey;
  hint: MessageKey;
  primary: boolean;
}

/**
 * The choices on a recording held because its field closed: use it (a text field gets the words
 * heard so far at the cursor; a `VoiceInput` keeps the recording so far as its answer), continue
 * it (`canContinue`: more is recorded after it, one recording and one text), record again (the
 * held one is thrown away), or discard it.
 */
export function heldChoices(kind: "text" | "voice", options: { canContinue?: boolean } = {}): HeldChoice[] {
  return [
    { action: "use", label: "voiceTyping.useHeld", hint: kind === "voice" ? "voiceTyping.useHeldVoiceHint" : "voiceTyping.useHeldHint", primary: true },
    ...(options.canContinue ? [{ action: "continue" as const, label: "voiceTyping.continue" as const, hint: kind === "voice" ? ("voiceTyping.continueVoiceHint" as const) : ("voiceTyping.continueHint" as const), primary: false }] : []),
    { action: "again", label: "voiceTyping.recordAgain", hint: "voiceTyping.recordAgainHint", primary: false },
    { action: "discard", label: "voiceTyping.discardHeld", hint: "voiceTyping.discardHeldHint", primary: false },
  ];
}

// ---------------------------------------------------------------------------------------
// The caret the next dictated words go to (the large editor: dock, page, desktop dialog)

export interface CaretSelection {
  start: number;
  end: number;
}

/**
 * Where the next dictated words go in the large editor's input (`caret`), and the caret the
 * editor placed itself after the last words went in (`placed`, while the input settles).
 */
export interface CaretMemory {
  caret: CaretSelection | null;
  placed: { selection: CaretSelection; at: number } | null;
}

export const NO_CARET: CaretMemory = { caret: null, placed: null };

/**
 * How long after placing the caret a different selection the input reports is taken as its own
 * (the input mounted again with the new text reports its start, or wherever the platform put the
 * caret, before or after it was placed), not as the user's move.
 */
export const CARET_SETTLE_MS = 400;

/** Dictated words went in: the caret goes right after them (`insertTranscript`'s `caret`). */
export function caretPlaced(caret: number, now: number): CaretMemory {
  const selection = { start: caret, end: caret };
  return { caret: selection, placed: { selection, at: now } };
}

/**
 * The input reported a selection. While a dictation runs the caret stays where the microphone
 * was pressed (the input is read-only; the words go there). Right after the editor placed the
 * caret, a different report is the input settling and is ignored; the report of the placed caret
 * ends the settling. Otherwise the report is the user's move.
 */
export function caretReported(memory: CaretMemory, reported: CaretSelection, now: number, dictating: boolean): CaretMemory {
  if (dictating) return memory;
  const placed = memory.placed;
  const same = placed !== null && placed.selection.start === reported.start && placed.selection.end === reported.end;
  if (placed !== null && !same && now - placed.at < CARET_SETTLE_MS) return memory;
  return { caret: { start: reported.start, end: reported.end }, placed: null };
}
