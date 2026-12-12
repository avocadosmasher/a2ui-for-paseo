/**
 * Where the caret is after dictated words went into a text field, so that pressing the
 * microphone again goes on from there (`client/components/dictation-logic.ts`: `caretPlaced`,
 * `caretReported`; the large editor in the dock, on the page and in the desktop dialog mounts its
 * input again with the new text and puts the caret after the inserted words).
 *
 * The input that is mounted again reports a selection of its own (its start, or wherever the
 * platform puts it) before or after the caret is placed: that report must not move the caret the
 * next words go to. A move by the user afterwards does.
 */
import { describe, expect, it } from "vitest";
import { CARET_SETTLE_MS, caretPlaced, caretReported, NO_CARET } from "../client/components/dictation-logic";
import { insertTranscript } from "../shared/dictation";

describe("the caret after dictated words", () => {
  it("sits right after the inserted words, so a second dictation continues there", () => {
    const first = insertTranscript("Ship it", null, "on Monday", false);
    expect(first).toEqual({ text: "Ship it on Monday", caret: 17 });
    let memory = caretPlaced(first.caret, 1000);
    expect(memory.caret).toEqual({ start: 17, end: 17 });
    // The input mounted again reports its start: ignored, it is not the user's move.
    memory = caretReported(memory, { start: 0, end: 0 }, 1010, false);
    expect(memory.caret).toEqual({ start: 17, end: 17 });
    const second = insertTranscript(first.text, memory.caret, "at noon", false);
    expect(second).toEqual({ text: "Ship it on Monday at noon", caret: 25 });
  });

  it("adds a space between words, none after a line break, none before punctuation", () => {
    expect(insertTranscript("Hello", { start: 5, end: 5 }, "world", false)).toEqual({ text: "Hello world", caret: 11 });
    expect(insertTranscript("Hello\n", { start: 6, end: 6 }, "world", false)).toEqual({ text: "Hello\nworld", caret: 11 });
    expect(insertTranscript("Hello ", { start: 6, end: 6 }, "world", false)).toEqual({ text: "Hello world", caret: 11 });
    expect(insertTranscript("Hello", { start: 5, end: 5 }, ", world", false)).toEqual({ text: "Hello, world", caret: 12 });
    // In the middle of a text: set apart from the word before; the caret goes right after the words,
    // so the next ones are set apart again.
    expect(insertTranscript("Ship Monday", { start: 4, end: 4 }, "it", false)).toEqual({ text: "Ship it Monday", caret: 7 });
    expect(insertTranscript("Ship it Monday", { start: 7, end: 7 }, "now", false)).toEqual({ text: "Ship it now Monday", caret: 11 });
  });

  it("the report that confirms the placed caret ends the settling; a later move by the user is followed", () => {
    let memory = caretPlaced(17, 1000);
    memory = caretReported(memory, { start: 17, end: 17 }, 1005, false);
    expect(memory).toEqual({ caret: { start: 17, end: 17 }, placed: null });
    memory = caretReported(memory, { start: 3, end: 3 }, 1010, false);
    expect(memory.caret).toEqual({ start: 3, end: 3 });
  });

  it("a different report after the input settled is the user's move", () => {
    const memory = caretReported(caretPlaced(17, 1000), { start: 4, end: 9 }, 1000 + CARET_SETTLE_MS + 1, false);
    expect(memory).toEqual({ caret: { start: 4, end: 9 }, placed: null });
  });

  it("while words are dictated the caret stays where the microphone was pressed", () => {
    const memory = caretReported({ caret: { start: 5, end: 5 }, placed: null }, { start: 0, end: 0 }, 5000, true);
    expect(memory.caret).toEqual({ start: 5, end: 5 });
  });

  it("before any report the words go at the end (no caret known)", () => {
    expect(NO_CARET.caret).toBeNull();
    expect(insertTranscript("Ship it", NO_CARET.caret, "now", false)).toEqual({ text: "Ship it now", caret: 11 });
  });
});
