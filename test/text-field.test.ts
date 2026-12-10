import { describe, expect, it } from "vitest";
import type { ComponentDef, SurfaceMessage } from "../shared/a2ui/types";
import {
  advanceEditorSession,
  COUNTER_NEAR_RATIO,
  counterOf,
  EDITOR_CHROME_HEIGHT,
  EDITOR_MIN_INPUT_HEIGHT,
  EDITOR_REST_INPUT_HEIGHT,
  editorInputBounds,
  editorTitle,
  editorView,
  fieldIdentity,
  fieldInfoOf,
  growthMode,
  heightForLines,
  inlineHeights,
  isGrowing,
  lengthLimit,
  MAX_LINES_COMPACT,
  MAX_LINES_WIDE,
  mirrorText,
  openEditorSession,
  READ_ONLY_MOVED,
  READ_ONLY_REMOVED,
  READ_ONLY_SUBMITTED,
  READ_ONLY_UNBOUND,
  REOPEN_WINDOW_MS,
  shouldReopenEditor,
  SINGLE_LINE_INPUT,
  toSingleLine,
  valueToStore,
  variantOf,
  type EditorTarget,
  type FieldSnapshot,
} from "../client/components/text-field-logic";
import { ECHO_WINDOW_MS, noteEditorEdit, noteModelText, startEditorEcho } from "../client/components/text-field-logic";
import { msg, say } from "../client/message";
import { EditorMemory } from "../client/state/editor-memory";
import { joinLabel } from "../shared/changes/labels";
import { computeView } from "../shared/changes/view";
import { createScope, failingChecks } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { lengthOf } from "../shared/functions/validators";
import type { JsonValue } from "../shared/model/json";
import { applyMessages } from "../shared/surface/reducer";
import type { SurfaceState } from "../shared/surface/state";
import reviewForm from "./fixtures/decision-review.json";
import { en, ko } from "./helpers/translate";

const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

function reviewState(): SurfaceState {
  return applyMessages({}, reviewForm as unknown as SurfaceMessage[]).surfaces.feature_review!;
}

function update(state: SurfaceState, ...messages: Record<string, unknown>[]): SurfaceState {
  const result = applyMessages(
    { [state.surfaceId]: state },
    messages.map((message) => ({ version: "1.0", ...message })) as unknown as SurfaceMessage[],
  );
  expect(result.issues).toEqual([]);
  return result.surfaces[state.surfaceId]!;
}

const length = (path: string, args: Record<string, unknown>) => ({ "@call": "length", args: { value: { "@path": path }, ...args } });
const rule = (condition: unknown, message = "Too long") => ({ condition, message });

describe("TextField variants", () => {
  it("draws anything but the three other catalog variants as shortText (the catalog default)", () => {
    expect(variantOf(undefined)).toBe("shortText");
    expect(variantOf("shortText")).toBe("shortText");
    expect(variantOf("multiline")).toBe("shortText");
    expect(variantOf({ "@path": "/v" })).toBe("shortText");
    expect(variantOf("longText")).toBe("longText");
    expect(variantOf("number")).toBe("number");
    expect(variantOf("obscured")).toBe("obscured");
  });

  it("grows and expands shortText and longText only", () => {
    expect(isGrowing("shortText")).toBe(true);
    expect(isGrowing("longText")).toBe(true);
    expect(isGrowing("number")).toBe(false);
    expect(isGrowing("obscured")).toBe(false);
  });
});

describe("field height", () => {
  it("keeps the previous minimum and caps at 8 lines on wide layouts, 6 on phones", () => {
    expect(inlineHeights("shortText", false)).toEqual({ min: 44, max: heightForLines(MAX_LINES_WIDE) });
    expect(inlineHeights("longText", false)).toEqual({ min: 88, max: heightForLines(MAX_LINES_WIDE) });
    expect(inlineHeights("shortText", true)).toEqual({ min: 44, max: heightForLines(MAX_LINES_COMPACT) });
    expect(inlineHeights("longText", true)).toEqual({ min: 88, max: heightForLines(MAX_LINES_COMPACT) });
    expect(MAX_LINES_WIDE).toBe(8);
    expect(MAX_LINES_COMPACT).toBe(6);
    expect(heightForLines(8)).toBe(190);
    expect(heightForLines(6)).toBe(148);
    // One line fits the 44 pt minimum, and the cap is above the longText minimum everywhere.
    expect(heightForLines(1)).toBeLessThanOrEqual(44);
    expect(heightForLines(MAX_LINES_COMPACT)).toBeGreaterThan(88);
  });

  it("lets iOS and Android grow the input themselves and mirrors the text on the web", () => {
    expect(growthMode("ios")).toBe("native");
    expect(growthMode("android")).toBe("native");
    expect(growthMode("web")).toBe("mirror");
  });

  it("gives the mirror a line for an empty value and for a trailing line break", () => {
    expect(mirrorText("", undefined)).toBe(" ");
    expect(mirrorText("", "Optional note")).toBe("Optional note");
    expect(mirrorText("one line", "ignored")).toBe("one line");
    const trailing = mirrorText("first\n", undefined);
    expect(trailing.startsWith("first\n")).toBe(true);
    expect(trailing.length).toBe("first\n".length + 1);
    expect(trailing.charCodeAt(trailing.length - 1)).toBe(0x200b);
  });

  it("caps the editor input above an on-screen keyboard and lets it fill the editor otherwise", () => {
    // No keyboard: no cap (the input fills the editor) and at least ten lines.
    expect(editorInputBounds(900, 0)).toEqual({ min: EDITOR_REST_INPUT_HEIGHT, max: null });
    expect(editorInputBounds(0, 300)).toEqual({ min: EDITOR_REST_INPUT_HEIGHT, max: null });
    expect(editorInputBounds(Number.NaN, Number.NaN)).toEqual({ min: EDITOR_REST_INPUT_HEIGHT, max: null });
    expect(EDITOR_REST_INPUT_HEIGHT).toBe(heightForLines(10));
    // A tall phone: what is left above the keyboard, minus the editor's own chrome.
    expect(editorInputBounds(844, 336)).toEqual({ min: EDITOR_MIN_INPUT_HEIGHT, max: 844 - 336 - EDITOR_CHROME_HEIGHT });
    // A small phone: never below four lines, so the input stays usable.
    expect(editorInputBounds(568, 253)).toEqual({ min: EDITOR_MIN_INPUT_HEIGHT, max: EDITOR_MIN_INPUT_HEIGHT });
    expect(EDITOR_MIN_INPUT_HEIGHT).toBe(heightForLines(4));
    for (const [height, keyboard] of [[844, 336], [932, 346], [667, 260], [568, 253]] as const) {
      const { min, max } = editorInputBounds(height, keyboard);
      expect(max).not.toBeNull();
      expect(max!).toBeGreaterThanOrEqual(min);
    }
  });
});

describe("single-line value of shortText", () => {
  it("never touches an edit that adds no line break (typing, deleting, IME composition steps)", () => {
    // Korean composition: each step replaces the syllable being composed.
    const steps = ["ㅎ", "하", "한", "한ㄱ", "한그", "한글", "한글 ", "한글 ㅇ", "한글 이", "한글 입", "한글 입ㄹ", "한글 입려", "한글 입력"];
    let previous = "";
    for (const step of steps) {
      expect(toSingleLine(step, previous)).toBe(step);
      previous = step;
    }
    expect(toSingleLine("한글 입", "한글 입력")).toBe("한글 입");
    expect(toSingleLine("", "abc")).toBe("");
    // Surrogate pairs and combining sequences pass through unchanged.
    expect(toSingleLine("a👍🏽é", "a")).toBe("a👍🏽é");
  });

  it("leaves a value that already had line breaks alone while the user edits around them", () => {
    // The agent's own value may contain a line break; rewriting it under a composition would reset the input.
    expect(toSingleLine("first\nsecondㅎ", "first\nsecond")).toBe("first\nsecondㅎ");
    expect(toSingleLine("first\nsecon", "first\nsecond")).toBe("first\nsecon");
    expect(toSingleLine("firstsecond", "first\nsecond")).toBe("firstsecond");
  });

  it("drops a typed Enter", () => {
    expect(toSingleLine("hello\n", "hello")).toBe("hello");
    expect(toSingleLine("hel\nlo", "hello")).toBe("hello");
    expect(toSingleLine("hello\r\n", "hello")).toBe("hello");
    expect(toSingleLine(`hello${LS}`, "hello")).toBe("hello");
    expect(toSingleLine("\n", "")).toBe("");
    // Also next to a line break that was there before.
    expect(toSingleLine("a\n\nb", "a\nb")).toBe("a\nb");
  });

  it("turns each run of pasted line breaks into one space", () => {
    expect(toSingleLine("one\ntwo", "")).toBe("one two");
    expect(toSingleLine("one\r\ntwo\n\n\nthree", "")).toBe("one two three");
    expect(toSingleLine(`intro one${PS}two${LS}three`, "intro ")).toBe("intro one two three");
    expect(toSingleLine("한글\n입력", "한글")).toBe("한글 입력");
    expect(toSingleLine("kept\nold new\nline", "kept\nold")).toBe("kept old new line");
  });

  it("stores every change as the input reports it, and nothing for a typed Enter in a one-line value", () => {
    // longText: always the text itself, line breaks included.
    expect(valueToStore("a\nb", "a", false)).toBe("a\nb");
    expect(valueToStore("same", "same", false)).toBe("same");
    // shortText: ordinary edits are stored unchanged, also when the text equals the previous
    // one (an edit and its undo can arrive before the next render; skipping would leave the
    // stored value behind the input).
    expect(valueToStore("한그", "한", true)).toBe("한그");
    expect(valueToStore("한", "한", true)).toBe("한");
    expect(valueToStore("first\nsecondㅎ", "first\nsecond", true)).toBe("first\nsecondㅎ");
    expect(valueToStore("hello\n", "hello", true)).toBeNull();
    expect(valueToStore("one\ntwo", "", true)).toBe("one two");
    expect(valueToStore("\n", "", true)).toBeNull();
  });

  it("makes the Return key end editing on native and on the web without rewriting text", () => {
    expect(SINGLE_LINE_INPUT.submitBehavior).toBe("blurAndSubmit");
    expect(SINGLE_LINE_INPUT.blurOnSubmit).toBe(true);
    expect(SINGLE_LINE_INPUT.returnKeyType).toBe("done");
    // React Native Web prevents the line break only when a submit handler is present.
    expect(typeof SINGLE_LINE_INPUT.onSubmitEditing).toBe("function");
  });
});

describe("character counter", () => {
  const own = { "@path": "note" };
  const scopePath = "/features/1";

  it("reads the limit from a length check on the field's own value with a literal max", () => {
    expect(lengthLimit([rule(length("note", { max: 200 }))], own, scopePath)).toBe(200);
    expect(lengthLimit([rule(length("/features/1/note", { max: 200 }))], own, scopePath)).toBe(200);
    expect(lengthLimit([rule(length("note", { min: 3, max: 50 }))], own, scopePath)).toBe(50);
    expect(lengthLimit([rule({ "@call": "required", args: { value: own } }), rule(length("note", { max: 80 }))], own, scopePath)).toBe(80);
    expect(lengthLimit([rule(length("/title", { max: 30 }))], { "@path": "/title" }, "/")).toBe(30);
  });

  it("reads a length check nested directly in `and`, and takes the smallest of several", () => {
    const both = { "@call": "and", args: { values: [{ "@call": "required", args: { value: own } }, length("note", { max: 120 })] } };
    expect(lengthLimit([rule(both)], own, scopePath)).toBe(120);
    expect(lengthLimit([rule(both), rule(length("note", { max: 100 }))], own, scopePath)).toBe(100);
    expect(lengthLimit([rule(length("note", { max: 100 })), rule(both)], own, scopePath)).toBe(100);
  });

  it("allows what the check allows for a fractional max", () => {
    expect(lengthLimit([rule(length("note", { max: 200.5 }))], own, scopePath)).toBe(200);
    expect(lengthLimit([rule(length("note", { max: 0 }))], own, scopePath)).toBe(0);
  });

  it("shows no counter when the limit is not stated that way", () => {
    const cases: unknown[][] = [
      [rule({ "@call": "regex", args: { value: own, pattern: "^.{0,200}$" } })],
      [rule(length("note", { min: 3 }))],
      [rule(length("note", { max: { "@path": "/limit" } }))],
      [rule(length("note", { max: "200" }))],
      [rule(length("note", { max: -1 }))],
      [rule(length("note", { max: Number.POSITIVE_INFINITY }))],
      // Another field's value, a literal, and a computed value are not "the field's own value".
      [rule(length("other", { max: 200 }))],
      [rule(length("/features/0/note", { max: 200 }))],
      [rule({ "@call": "length", args: { value: "literal", max: 200 } })],
      [rule({ "@call": "length", args: { value: { "@call": "formatString", args: { value: "${note}" } }, max: 200 } })],
      // Inside `or` or `not`, or deeper than one `and`, the limit does not simply apply.
      [rule({ "@call": "or", args: { values: [length("note", { max: 200 }), { "@call": "required", args: { value: own } }] } })],
      [rule({ "@call": "not", args: { value: length("note", { max: 200 }) } })],
      [rule({ "@call": "and", args: { values: [{ "@call": "and", args: { values: [length("note", { max: 200 }), true] } }, true] } })],
      // Another catalog's `length` is not this function.
      [rule({ "@call": "length", catalogId: "https://example.com/catalog.json", args: { value: own, max: 200 } })],
      [],
      ["not a rule", null, 7],
    ];
    for (const checks of cases) expect(lengthLimit(checks, own, scopePath), JSON.stringify(checks)).toBeNull();
    expect(lengthLimit(undefined, own, scopePath)).toBeNull();
    expect(lengthLimit({ condition: length("note", { max: 200 }) }, own, scopePath)).toBeNull();
    // A field whose value is not a binding has no own path to compare with.
    expect(lengthLimit([rule(length("note", { max: 200 }))], "fixed text", scopePath)).toBeNull();
    expect(lengthLimit([rule(length("note", { max: 200 }))], { "@call": "formatString", args: { value: "x" } }, scopePath)).toBeNull();
  });

  it("counts code points, exactly like the length function", () => {
    const samples: unknown[] = ["", "abc", "한글 입력", "👍", "a👍🏽b", "é", "line\nbreak", 12345, 1.5, true, null, undefined, "\ud83d"];
    for (const sample of samples) expect(counterOf(sample, 10).count, String(sample)).toBe(lengthOf(sample));
    expect(counterOf("한글 입력", 10).count).toBe(5);
    expect(counterOf("👍", 10).count).toBe(1);
    expect(counterOf("a👍🏽b", 10).count).toBe(4);
    expect(counterOf(12345, 10).count).toBe(5);
    expect(counterOf(null, 10).count).toBe(0);
  });

  it("agrees with the check about what is over the limit", () => {
    const check = [rule(length("/note", { max: 5 }))];
    for (const text of ["", "1234", "12345", "123456", "한글입력끝", "한글입력끝!", "👍👍👍👍👍", "👍👍👍👍👍👍"]) {
      const failing = failingChecks(check, createScope({ note: text }, FUNCTIONS)).length > 0;
      expect(counterOf(text, 5).state === "over", text).toBe(failing);
    }
  });

  it("warns from 90 % of the limit and marks what is over it", () => {
    expect(COUNTER_NEAR_RATIO).toBe(0.9);
    const within = counterOf("x".repeat(132), 200);
    expect(within).toEqual({ count: 132, max: 200, state: "ok", text: "132 / 200", spoken: msg("field.counter", { used: 132, max: 200 }) });
    expect(say(en, within.spoken)).toBe("132 of 200 characters");
    expect(say(ko, within.spoken)).toBe("200자 중 132자");
    expect(counterOf("x".repeat(179), 200).state).toBe("ok");
    expect(counterOf("x".repeat(180), 200).state).toBe("near");
    expect(counterOf("x".repeat(200), 200).state).toBe("near");
    const over = counterOf("x".repeat(203), 200);
    expect(over.state).toBe("over");
    expect(over.text).toBe("203 / 200");
    expect(say(en, over.spoken)).toBe("203 of 200 characters, 3 over the limit");
    expect(say(ko, over.spoken)).toBe("200자 중 203자, 3자 초과");
    // Small limits: the warning starts at the last character, and an empty field is never "near".
    expect(counterOf("1234", 5).state).toBe("ok");
    expect(counterOf("12345", 5).state).toBe("near");
    expect(counterOf("", 1).state).toBe("ok");
    expect(counterOf("", 0).state).toBe("ok");
    expect(counterOf("x", 0).state).toBe("over");
  });
});

describe("large editor: the field it follows", () => {
  const memo = (index: number): EditorTarget => ({ componentId: "feature_memo", scopePath: `/features/${index}`, indexStack: [index] });

  it("is titled like the change log names the field", () => {
    const state = reviewState();
    const info = fieldInfoOf(state.components, state.dataModel, FUNCTIONS, memo(1), 1)!;
    expect(info).not.toBeNull();
    expect(info.snapshot.label).toBe("Memo");
    expect(info.snapshot.prefix).toMatch(/^2\. /);
    const slot = [...computeView(state, FUNCTIONS).slots.values()].find(
      (entry) => entry.componentId === "feature_memo" && entry.scopePath === "/features/1" && entry.propPath === "value",
    )!;
    expect(joinLabel(info.snapshot.prefix, info.snapshot.label)).toBe(slot.label);
    expect(info.snapshot.path).toBe("/features/1/memo");
    expect(info.snapshot.singleLine).toBe(false);
    expect(info.scope.scopePath).toBe("/features/1");
    expect(info.scope.indexStack).toEqual([1]);
  });

  it("reads the field's current text and the single-line rule from the form", () => {
    let state = reviewState();
    state = update(state, { updateDataModel: { surfaceId: state.surfaceId, path: "/features/0/memo", value: "긴 메모\n둘째 줄" } });
    expect(fieldInfoOf(state.components, state.dataModel, FUNCTIONS, memo(0), 2)!.snapshot.text).toBe("긴 메모\n둘째 줄");
    state = update(state, {
      updateComponents: { surfaceId: state.surfaceId, components: [{ id: "feature_memo", component: "TextField", label: "Memo", value: { "@path": "memo" } }] },
    });
    expect(fieldInfoOf(state.components, state.dataModel, FUNCTIONS, memo(0), 3)!.snapshot.singleLine).toBe(true);
  });

  it("finds no field when it is not a TextField, is not drawn, or its item is gone", () => {
    const state = reviewState();
    const at = (target: EditorTarget, next: SurfaceState = state) => fieldInfoOf(next.components, next.dataModel, FUNCTIONS, target, 1);
    expect(at({ componentId: "feature_include", scopePath: "/features/0", indexStack: [0] })).toBeNull();
    expect(at({ componentId: "missing", scopePath: "/", indexStack: [] })).toBeNull();
    expect(at(memo(99))).toBeNull();
    const obscured = update(state, {
      updateComponents: { surfaceId: state.surfaceId, components: [{ id: "feature_memo", component: "TextField", label: "Memo", variant: "obscured", value: { "@path": "memo" } }] },
    });
    // Every variant is found: a phone types a number or a password in the docked input.
    expect(at(memo(0), obscured)!.snapshot).toMatchObject({ variant: "obscured", singleLine: true });
    // A2UI cannot delete a component; the agent drops a field by no longer referring to it.
    const dropped = update(state, {
      updateComponents: { surfaceId: state.surfaceId, components: [{ id: "feature_item", component: "Column", children: ["feature_name", "feature_include"] }] },
    });
    expect(dropped.components.feature_memo).toBeDefined();
    expect(at(memo(0), dropped)).toBeNull();
    const shorter = update(state, { updateDataModel: { surfaceId: state.surfaceId, path: "/features", value: [{ id: "only", name: "Only", include: true, memo: "" }] } });
    expect(at(memo(0), shorter)).not.toBeNull();
    expect(at(memo(1), shorter)).toBeNull();
  });

  it("tells items apart by id or key, else by their heading", () => {
    const data: JsonValue = { items: [{ id: "a", name: "A" }, { key: 7, name: "B" }, { name: "C" }, "plain"] };
    expect(fieldIdentity(data, "/", "ignored")).toBe("form");
    expect(fieldIdentity(data, "/items/0", "1. A")).toBe("id:string:a");
    expect(fieldIdentity(data, "/items/1", "2. B")).toBe("key:number:7");
    expect(fieldIdentity(data, "/items/2", "3. C")).toBe("title:3. C");
    expect(fieldIdentity(data, "/items/3", "4")).toBe("title:4");
    expect(fieldIdentity(data, "/items/9", "")).toBe("title:");
    expect(fieldIdentity(data, "/items/0", "1. A")).not.toBe(fieldIdentity({ items: [{ id: "b", name: "A" }] }, "/items/0", "1. A"));
  });
});

describe("large editor: an agent update while it is open", () => {
  const field = (overrides: Partial<FieldSnapshot> = {}): FieldSnapshot => ({
    path: "/features/1/note",
    identity: "id:string:csv",
    text: "draft",
    prefix: "2. CSV export",
    prefixLabel: "2. CSV export",
    label: "Note",
    singleLine: false,
    revision: 4,
    ...overrides,
  });

  it("follows its field: typing and a value the agent or another device wrote show up", () => {
    const opened = openEditorSession(field());
    expect(opened.detached).toBeNull();
    expect(advanceEditorSession(opened, field())).toBe(opened);
    const typed = advanceEditorSession(opened, field({ text: "draft, longer" }));
    expect(typed).toEqual({ ...field({ text: "draft, longer" }), detached: null });
    // An agent update that leaves this item where it is: the editor stays on it.
    const updated = advanceEditorSession(typed, field({ text: "draft, longer", revision: 5, prefix: "2. CSV export (v2)" }));
    expect(updated.detached).toBeNull();
    expect(updated.prefix).toBe("2. CSV export (v2)");
    expect(editorView(updated, false)).toEqual({ editable: true, notice: null });
  });

  it("stops writing and keeps the last text when the field is removed", () => {
    const typed = advanceEditorSession(openEditorSession(field()), field({ text: "what I typed" }));
    const removed = advanceEditorSession(typed, null);
    expect(removed.detached).toBe("removed");
    expect(removed.text).toBe("what I typed");
    expect(removed.label).toBe("Note");
    expect(editorView(removed, false)).toEqual({ editable: false, notice: READ_ONLY_REMOVED });
    // It does not attach again by itself, also when a field shows up at the same place.
    expect(advanceEditorSession(removed, field({ text: "another item's text" }))).toBe(removed);
  });

  it("stops following when another item takes the field's position", () => {
    const typed = advanceEditorSession(openEditorSession(field()), field({ text: "about CSV" }));
    const swapped = advanceEditorSession(typed, field({ identity: "id:string:dark", prefix: "2. Dark mode", text: "", revision: 5 }));
    expect(swapped.detached).toBe("moved");
    expect(swapped.text).toBe("about CSV");
    expect(swapped.prefix).toBe("2. CSV export");
    expect(editorView(swapped, false)).toEqual({ editable: false, notice: READ_ONLY_MOVED });
    // Same for a field that now writes somewhere else.
    expect(advanceEditorSession(typed, field({ path: "/features/1/comment", revision: 5 })).detached).toBe("moved");
    expect(advanceEditorSession(typed, field({ path: null })).detached).toBe("moved");
  });

  it("does not detach an item without an id when the user's own typing changes its heading", () => {
    const untitled = field({ identity: "title:2. CSV export" });
    const opened = openEditorSession(untitled);
    // Same revision: no agent update happened, so the item cannot have been swapped.
    const renamed = advanceEditorSession(opened, field({ identity: "title:2. CSV export!", prefix: "2. CSV export!" }));
    expect(renamed.detached).toBeNull();
    expect(renamed.identity).toBe("title:2. CSV export!");
    // An agent update with another heading at that position: not followed by guess.
    expect(advanceEditorSession(renamed, field({ identity: "title:2. Dark mode", prefix: "2. Dark mode", revision: 5 })).detached).toBe("moved");
    // An agent update that keeps the heading: followed.
    expect(advanceEditorSession(renamed, field({ identity: "title:2. CSV export!", prefix: "2. CSV export!", revision: 5 })).detached).toBeNull();
    // An id never changes by typing: a different one is another item at any revision.
    expect(advanceEditorSession(openEditorSession(field()), field({ identity: "id:string:other" })).detached).toBe("moved");
    expect(advanceEditorSession(opened, field({ identity: "id:string:csv" })).detached).toBe("moved");
  });

  it("is read-only on a submitted form and editable again after `Edit again`", () => {
    const session = openEditorSession(field({ text: "my long answer" }));
    expect(editorView(session, true)).toEqual({ editable: false, notice: READ_ONLY_SUBMITTED });
    expect(editorView(session, false)).toEqual({ editable: true, notice: null });
    // The field's name is the agent's text; "(read-only)" and the word for a nameless field are the app's.
    expect(editorTitle(session, true)).toEqual({ name: "Note", readOnly: false });
    expect(editorTitle(session, false)).toEqual({ name: "Note", readOnly: true });
    expect(editorTitle({ label: "" }, true)).toEqual({ name: null, readOnly: false });
    expect(en("editor.titleReadOnly", { name: "Note" })).toBe("Note (read-only)");
    expect(ko("editor.titleReadOnly", { name: "Note" })).toBe("Note (읽기 전용)");
    expect(en("editor.unnamed")).toBe("Text");
    expect(en(READ_ONLY_SUBMITTED)).toBe("Read-only: this form was submitted. Close this and press “Edit again” under the form to change the answer.");
    expect(ko(READ_ONLY_SUBMITTED)).toContain("읽기 전용");
    // The reason for a detached editor wins over "submitted": its text is not the field's any more.
    expect(editorView(advanceEditorSession(session, null), true).notice).toBe(READ_ONLY_REMOVED);
  });

  it("is read-only for a value that is not bound to data, and for a field that was never found", () => {
    expect(editorView(openEditorSession(field({ path: null })), false)).toEqual({ editable: false, notice: READ_ONLY_UNBOUND });
    const missing = openEditorSession(null);
    expect(missing.detached).toBe("removed");
    expect(editorView(missing, false).editable).toBe(false);
  });

  it("goes through a real agent update: the list is re-sent in another order", () => {
    let state = reviewState();
    const features = (state.dataModel as { features: Record<string, JsonValue>[] }).features;
    const withIds = features.map((feature, index) => ({ ...feature, id: `f${index}` }));
    state = update(state, { updateDataModel: { surfaceId: state.surfaceId, path: "/features", value: withIds } });
    const target: EditorTarget = { componentId: "feature_memo", scopePath: "/features/0", indexStack: [0] };
    let session = openEditorSession(fieldInfoOf(state.components, state.dataModel, FUNCTIONS, target, 2)!.snapshot);
    expect(session.identity).toBe("id:string:f0");

    // The agent changes another field of the same item: still the same field.
    const edited = update(state, { updateDataModel: { surfaceId: state.surfaceId, path: "/features/0/name", value: "Renamed" } });
    session = advanceEditorSession(session, fieldInfoOf(edited.components, edited.dataModel, FUNCTIONS, target, 3)?.snapshot ?? null);
    expect(session.detached).toBeNull();
    expect(session.prefix).toContain("Renamed");

    // The agent re-sends the list reversed: position 0 is another item now.
    const reversed = update(edited, { updateDataModel: { surfaceId: state.surfaceId, path: "/features", value: [...withIds].reverse() } });
    session = advanceEditorSession(session, fieldInfoOf(reversed.components, reversed.dataModel, FUNCTIONS, target, 4)?.snapshot ?? null);
    expect(session.detached).toBe("moved");
    expect(session.prefix).toContain("Renamed");
  });
});

describe("large editor: the form moves to a new row", () => {
  const held = { target: { componentId: "note", scopePath: "/features/1", indexStack: [1] }, session: null };

  it("reopens only within a moment of the old row going away", () => {
    expect(shouldReopenEditor(null, 1000)).toBe(false);
    expect(shouldReopenEditor(1000, 1000)).toBe(true);
    expect(shouldReopenEditor(1000, 1000 + REOPEN_WINDOW_MS)).toBe(true);
    expect(shouldReopenEditor(1000, 1001 + REOPEN_WINDOW_MS)).toBe(false);
    // A clock that went backwards is not "a moment later".
    expect(shouldReopenEditor(1000, 999)).toBe(false);
  });

  it("hands an open editor to the new row when the old one unmounts first", () => {
    const memory = new EditorMemory();
    memory.hold("agent\nform", held);
    expect(memory.claim("agent\nform", 10)).toBeNull();
    memory.release("agent\nform", 100);
    expect(memory.claim("agent\nform", 150)).toBe(held);
    // Taken once: a third row does not open it too.
    expect(memory.claim("agent\nform", 160)).toBeNull();
  });

  it("tells a row that is already mounted when the old row unmounts (new row first, then old row gone)", () => {
    const memory = new EditorMemory();
    memory.hold("agent\nform", held);
    const opened: unknown[] = [];
    const unsubscribe = memory.subscribe("agent\nform", () => opened.push(memory.claim("agent\nform", 205)));
    const other: unknown[] = [];
    memory.subscribe("agent\nother", () => other.push(1));
    memory.release("agent\nform", 200);
    expect(opened).toEqual([held]);
    expect(other).toEqual([]);
    unsubscribe();
    memory.hold("agent\nform", held);
    memory.release("agent\nform", 300);
    expect(opened).toEqual([held]);
  });

  it("does not reopen after the user closed it, after the window, or for another form", () => {
    const memory = new EditorMemory();
    memory.hold("agent\nform", held);
    memory.drop("agent\nform");
    memory.release("agent\nform", 100);
    expect(memory.claim("agent\nform", 110)).toBeNull();

    memory.hold("agent\nform", held);
    memory.release("agent\nform", 1000);
    expect(memory.claim("agent\nother", 1010)).toBeNull();
    expect(memory.claim("agent\nform", 1001 + REOPEN_WINDOW_MS)).toBeNull();
    // Forgotten for good, not kept for a later row of a form with the same id.
    expect(memory.size).toBe(0);
    expect(memory.claim("agent\nform", 1002 + REOPEN_WINDOW_MS)).toBeNull();
  });

  it("forgets editors nobody took over (their form was deleted) the next time a row goes away", () => {
    const memory = new EditorMemory();
    memory.hold("agent\ndeleted", held);
    memory.release("agent\ndeleted", 0);
    memory.hold("agent\nform", held);
    memory.release("agent\nform", 10 + REOPEN_WINDOW_MS);
    expect(memory.size).toBe(1);
    expect(memory.claim("agent\nform", 20 + REOPEN_WINDOW_MS)).toBe(held);
  });

  it("keeps an editor with its row when the row holds it again (effects run twice in development)", () => {
    const memory = new EditorMemory();
    memory.hold("agent\nform", held);
    memory.release("agent\nform", 100);
    memory.hold("agent\nform", held);
    expect(memory.claim("agent\nform", 110)).toBeNull();
  });
});

describe("component definitions used above", () => {
  it("the review fixture has a longText memo per feature", () => {
    const state = reviewState();
    const memo = state.components.feature_memo as ComponentDef;
    expect(memo.component).toBe("TextField");
    expect(variantOf(memo.variant)).toBe("longText");
  });
});

describe("large editor: the input owns its text", () => {
  const T = 1_000_000;
  /** Types each text in turn; the model reports `reports` (possibly late, possibly skipping). */
  function run(start: string, steps: Array<{ type?: string; model?: string; at?: number }>) {
    let echo = startEditorEcho(start);
    const adopted: string[] = [];
    steps.forEach((step, index) => {
      const now = step.at ?? T + index;
      if (step.type !== undefined) echo = noteEditorEdit(echo, step.type, now);
      if (step.model !== undefined) {
        const checked = noteModelText(echo, step.model, now);
        echo = checked.echo;
        if (checked.adopt) adopted.push(step.model);
      }
    });
    return { echo, adopted };
  }

  it("never writes back while the model lags behind Korean typing (final consonants)", () => {
    // The model reports each text one or two edits late, as through the sheet's portal.
    const { adopted, echo } = run("", [
      { type: "\u3131" }, // ㄱ
      { type: "\uac00", model: "" }, // 가, model still empty
      { type: "\uac01", model: "\u3131" }, // 각 (final consonant), model one behind
      { type: "\uac01\u3134", model: "\uac00" },
      { model: "\uac01" },
      { model: "\uac01\u3134" },
    ]);
    expect(adopted).toEqual([]);
    expect(echo.shown).toBe("\uac01\u3134");
    expect(echo.sent).toEqual([]);
  });

  it("never writes back while deleting, also when a text repeats (a, ab, a)", () => {
    const { adopted } = run("", [{ type: "a" }, { type: "ab" }, { type: "a" }, { model: "a" }, { model: "ab" }, { model: "a" }]);
    expect(adopted).toEqual([]);
  });

  it("does not write back when the model skips intermediate texts", () => {
    const { adopted, echo } = run("x", [{ type: "xa" }, { type: "xab" }, { type: "xabc" }, { model: "xabc" }]);
    expect(adopted).toEqual([]);
    expect(echo.sent).toEqual([]);
  });

  it("shows a text that came from elsewhere: before typing, and after the typing was echoed", () => {
    expect(run("mine", [{ model: "agent's" }]).adopted).toEqual(["agent's"]);
    expect(run("", [{ type: "a" }, { model: "a" }, { model: "from the other device" }]).adopted).toEqual(["from the other device"]);
  });

  it("starts over from an adopted text", () => {
    const { echo } = run("", [{ type: "a" }, { model: "agent's" }]);
    expect(echo).toEqual(startEditorEcho("agent's"));
  });

  it("forgets what it wrote after the echo window, so an old text is not mistaken for an echo", () => {
    const { adopted } = run("", [
      { type: "a", at: T },
      { type: "ab", at: T + 1 },
      { model: "ab", at: T + 2 }, // "a" was skipped and stays remembered for a while
      { type: "abc", at: T + 3 },
      { model: "abc", at: T + 4 },
      { model: "ab", at: T + 4 + ECHO_WINDOW_MS + 10 }, // much later: the agent set it to "ab"
    ]);
    expect(adopted).toEqual(["ab"]);
  });

  it("a one-line value keeps its text when a line break is typed or pasted", () => {
    const echo = startEditorEcho("abc");
    expect(valueToStore("abc\n", echo.shown, true)).toBeNull(); // nothing stored; the editor shows "abc" again
    expect(valueToStore("abc ab\ncd", "abc", true)).toBe("abc ab cd"); // a paste: stored on one line, shown again
  });
});
