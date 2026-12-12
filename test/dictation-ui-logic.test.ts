/**
 * What the microphone button of a text field and its status line show
 * (`client/components/dictation-logic.ts`): which fields get the button, its icon and name in
 * each state, the line under the field, and the wording of every reason.
 */
import { describe, expect, it } from "vitest";
import { dictatable, dictationLine, micButton, problemMessage, transcriptLine } from "../client/components/dictation-logic";
import { DICTATION_IDLE, DICTATION_REASONS, dictationStep, type DictationView } from "../shared/dictation";

const run = (...events: Parameters<typeof dictationStep>[1][]): DictationView => events.reduce(dictationStep, DICTATION_IDLE);

describe("which fields can be dictated into", () => {
  it("text and long text, when voice typing is available, the device can record and the field can be typed in", () => {
    const ok = { available: true, capable: true, editable: true };
    expect(dictatable({ ...ok, variant: "shortText" })).toBe(true);
    expect(dictatable({ ...ok, variant: "longText" })).toBe(true);
    expect(dictatable({ ...ok, variant: "other" })).toBe(true);
    // A number is not spoken, and a password is never sent to speech recognition.
    expect(dictatable({ ...ok, variant: "number" })).toBe(false);
    expect(dictatable({ ...ok, variant: "obscured" })).toBe(false);
    expect(dictatable({ ...ok, variant: "shortText", available: false })).toBe(false);
    expect(dictatable({ ...ok, variant: "shortText", capable: false })).toBe(false);
    expect(dictatable({ ...ok, variant: "shortText", editable: false })).toBe(false);
  });
});

describe("the microphone button", () => {
  it("starts when idle, stops while listening, waits while the words are recognized", () => {
    expect(micButton(DICTATION_IDLE, false)).toEqual({ icon: "Mic", label: "voiceTyping.start", hint: "voiceTyping.startHint", disabled: false, action: "start" });
    expect(micButton(run({ type: "start" }), false)).toMatchObject({ icon: "Mic", disabled: true, action: "none" });
    expect(micButton(run({ type: "start" }, { type: "started" }), false)).toEqual({ icon: "Square", label: "voiceTyping.stop", hint: "voiceTyping.stopHint", disabled: false, action: "stop" });
    // While the words are recognized, the button stops the waiting (a recording is kept without words).
    expect(micButton(run({ type: "start" }, { type: "started" }, { type: "stop" }), false)).toEqual({ icon: "X", label: "voiceTyping.cancel", hint: "voiceTyping.cancelHint", disabled: false, action: "cancel" });
    expect(micButton(run({ type: "start" }, { type: "started" }, { type: "stop" }, { type: "sent" }), false)).toMatchObject({ icon: "X", action: "cancel", disabled: false });
    expect(micButton(run({ type: "start" }, { type: "refused", problem: { reason: "failed" } }), false)).toMatchObject({ icon: "Mic", action: "start", disabled: false });
  });

  it("is off while another field listens", () => {
    expect(micButton(DICTATION_IDLE, true)).toMatchObject({ disabled: true, action: "none" });
  });
});

describe("the line under the field", () => {
  it("shows the clock while listening, then what was heard", () => {
    const listening = run({ type: "start" }, { type: "started" });
    expect(dictationLine(listening, 4200, 300)).toEqual({ message: { key: "voiceTyping.listening", values: { clock: "0:04 / 5:00" } }, danger: false });
    expect(dictationLine(dictationStep(listening, { type: "partial", text: "ship it" }), 16_000, 300)).toEqual({ message: { key: "voiceTyping.heard", values: { clock: "0:16 / 5:00", text: "ship it" } }, danger: false });
  });

  it("says when the words are being recognized, and nothing when it is done", () => {
    expect(dictationLine(run({ type: "start" }, { type: "started" }, { type: "stop" }), 0, 300)?.message.key).toBe("voiceTyping.transcribing");
    expect(dictationLine(run({ type: "start" }, { type: "started" }, { type: "stop" }, { type: "sent" }), 0, 300)?.message.key).toBe("voiceTyping.transcribing");
    expect(dictationLine(run({ type: "start" }, { type: "started" }, { type: "final", text: "x" }), 0, 300)).toBeNull();
    expect(dictationLine(DICTATION_IDLE, 0, 300)).toBeNull();
  });

  it("says why it failed, in the danger colour; a recording saved without words is a note", () => {
    const failed = run({ type: "start" }, { type: "refused", problem: { reason: "models_missing", detail: "sense-voice-int8" } });
    expect(dictationLine(failed, 0, 300)).toEqual({ message: { key: "voiceTyping.reason.models_missing", values: { detail: "sense-voice-int8" } }, danger: true });
    const saved = run({ type: "start" }, { type: "started" }, { type: "final", text: "", note: { reason: "no_transcript", detail: "timeout" } });
    expect(dictationLine(saved, 0, 60)).toEqual({ message: { key: "voiceTyping.reason.no_transcript", values: { detail: "timeout" } }, danger: false });
  });

  it("a text dictation whose words came back empty says that no speech was recognised (nothing is written)", () => {
    for (const text of ["", "   "]) {
      const empty = run({ type: "start" }, { type: "started" }, { type: "stop" }, { type: "sent" }, { type: "final", text });
      expect(empty).toMatchObject({ phase: "done", note: { reason: "no_speech" } });
      expect(dictationLine(empty, 0, 300)).toEqual({ message: { key: "voiceTyping.reason.no_speech", values: { detail: "" } }, danger: false });
    }
    // A recording (it has a reference) shows its own transcript line instead; a note it came with is kept.
    const ref = { id: "a".repeat(24), name: "voice.wav", mimeType: "audio/wav", size: 44, kind: "audio" as const, transcript: "" };
    expect(run({ type: "start" }, { type: "started" }, { type: "final", text: "", ref }).note).toBeUndefined();
    expect(run({ type: "start" }, { type: "started" }, { type: "final", text: "", note: { reason: "salvaged" } }).note).toEqual({ reason: "salvaged" });
  });

  it("a recording's transcript line: the words, or that no speech was recognised, or nothing without a transcript", () => {
    const ref = { id: "a".repeat(24), name: "voice.wav", mimeType: "audio/wav", size: 44, kind: "audio" as const };
    expect(transcriptLine({ ...ref, transcript: "ship it" })).toEqual({ key: "voiceTyping.transcript", values: { text: "ship it" } });
    expect(transcriptLine({ ...ref, transcript: "" })).toEqual({ key: "voiceTyping.noSpeech" });
    expect(transcriptLine({ ...ref, transcript: " \n" })).toEqual({ key: "voiceTyping.noSpeech" });
    expect(transcriptLine(ref)).toBeNull();
  });

  it("words every reason, with the daemon's detail where there is one", () => {
    for (const reason of DICTATION_REASONS) {
      expect(problemMessage({ reason }).key).toBe(`voiceTyping.reason.${reason}`);
      expect(problemMessage({ reason, detail: "why" }).values).toEqual({ detail: "why" });
    }
    expect(problemMessage({ reason: "failed" }).values).toEqual({ detail: "" });
  });
});
