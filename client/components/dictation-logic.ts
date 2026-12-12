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
    // A recording is held (or being held): the choice on it comes first (`heldChoices`).
    case "holding":
    case "held":
      return { icon: "Mic", label: "voiceTyping.start", hint: "voiceTyping.heldHint", disabled: true, action: "none" };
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
export function dictationLine(view: DictationView, elapsedMs: number, maxSeconds: number, options: { choicesHere?: boolean } = {}): { message: Message; danger: boolean } | null {
  const clock = recordingClock(elapsedMs, maxSeconds);
  switch (view.phase) {
    case "holding":
      return { message: msg("voiceTyping.holding"), danger: false };
    case "held":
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
  action: "use" | "again" | "discard";
  label: MessageKey;
  hint: MessageKey;
  primary: boolean;
}

/**
 * The choices on a recording held because its field closed: use it (a text field gets the words
 * heard so far at the cursor; a `VoiceInput` keeps the recording so far as its answer), record
 * again (the held one is thrown away), or discard it.
 */
export function heldChoices(kind: "text" | "voice"): HeldChoice[] {
  return [
    { action: "use", label: "voiceTyping.useHeld", hint: kind === "voice" ? "voiceTyping.useHeldVoiceHint" : "voiceTyping.useHeldHint", primary: true },
    { action: "again", label: "voiceTyping.recordAgain", hint: "voiceTyping.recordAgainHint", primary: false },
    { action: "discard", label: "voiceTyping.discardHeld", hint: "voiceTyping.discardHeldHint", primary: false },
  ];
}
