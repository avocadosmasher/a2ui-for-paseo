/**
 * The large editor on the free-text row of an `OpenChoicePicker`: which text it edits (the
 * typed element of the bound array), what it writes (what typing in the row writes), how it
 * is named, and how an open editor follows the field through agent updates.
 *
 * The component and the editor cannot be run here (no React Native renderer), so the tests
 * drive the same pure functions they call. Typing in the editor is played against typing in
 * the row (`typeOther`), because the two have to agree.
 */
import { describe, expect, it } from "vitest";
import {
  advanceEditorSession,
  editorTitle,
  editorView,
  fieldInfoOf,
  noteEditorEdit,
  noteModelText,
  openEditorSession,
  startEditorEcho,
  type EditorTarget,
} from "../client/components/text-field-logic";
import { echoedOtherText, otherEditorName, otherTextOf, typeOther, writeOtherText } from "../client/components/open-choice-logic";
import { OtherEditorBridge } from "../client/state/other-editor-bridge";
import { OPEN_CHOICE_PICKER, PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { FUNCTIONS } from "../shared/functions/registry";
import { applyMessages } from "../shared/surface/reducer";
import type { SurfaceState } from "../shared/surface/state";
import { en, ko } from "./helpers/translate";

const OPTIONS = [
  { label: "This sprint", value: "this_sprint" },
  { label: "Later", value: "later" },
];
const VALUES = ["this_sprint", "later"];

function formState(data: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}): SurfaceState {
  const result = applyMessages({}, [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "timing",
        catalogId: BASIC_CATALOG_ID,
        components: [
          { id: "root", component: "Column", children: ["when", "extras"] },
          {
            id: "when",
            component: OPEN_CHOICE_PICKER,
            "@catalogId": PASEO_CATALOG_ID,
            label: "Release timing",
            variant: "mutuallyExclusive",
            options: OPTIONS,
            value: { "@path": "/release" },
            otherLabel: "Another date",
            ...overrides,
          },
          { id: "extras", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID, label: "Extras", variant: "multipleSelection", options: OPTIONS, value: { "@path": "/extras" } },
        ],
      },
    },
    { version: "1.0", updateDataModel: { surfaceId: "timing", value: { release: [], extras: [], ...data } } },
  ] as never);
  return result.surfaces.timing!;
}

const WHEN: EditorTarget = { componentId: "when", scopePath: "/", indexStack: [], kind: "other" };
const EXTRAS: EditorTarget = { componentId: "extras", scopePath: "/", indexStack: [], kind: "other" };
const at = (state: SurfaceState, target: EditorTarget) => fieldInfoOf(state.components, state.dataModel, FUNCTIONS, target, 1);

describe("the text the editor edits", () => {
  it("is the typed element of the array, and nothing when an option or nothing is selected", () => {
    expect(otherTextOf(["after the audit"], VALUES)).toBe("after the audit");
    expect(otherTextOf(["this_sprint"], VALUES)).toBe("");
    expect(otherTextOf([], VALUES)).toBe("");
    expect(otherTextOf(["later", "after the audit"], VALUES)).toBe("after the audit");
    // Several elements that are no option: the last is the box, as `readSelection` says.
    expect(otherTextOf(["a", "b"], VALUES)).toBe("b");
  });

  it("is read from the form for a single and for a multiple selection", () => {
    const state = formState({ release: ["after the audit"], extras: ["later", "with a note"] });
    expect(at(state, WHEN)!.snapshot.text).toBe("after the audit");
    expect(at(state, WHEN)!.snapshot.path).toBe("/release");
    expect(at(state, EXTRAS)!.snapshot.text).toBe("with a note");
    expect(at(state, EXTRAS)!.snapshot.path).toBe("/extras");
    expect(at(formState({ release: ["later"] }), WHEN)!.snapshot.text).toBe("");
  });

  it("is a one-line text named like the change log names the picker", () => {
    const info = at(formState(), WHEN)!;
    expect(info.snapshot.label).toBe("Release timing");
    expect(info.snapshot.singleLine).toBe(true);
    expect(info.snapshot.other).toEqual({ label: "Another date", optionValues: VALUES, single: true });
    expect(at(formState(), EXTRAS)!.snapshot.other).toEqual({ label: "", optionValues: VALUES, single: false });
    expect(info.snapshot.identity).toBe("form");
  });

  it("is found only for an OpenChoicePicker, and a text editor target never finds one", () => {
    const state = formState();
    expect(at(state, { ...WHEN, componentId: "root" })).toBeNull();
    expect(at(state, { ...WHEN, componentId: "missing" })).toBeNull();
    expect(at(state, { componentId: "when", scopePath: "/", indexStack: [] })).toBeNull();
    // The unmarked target is a TextField's; a TextField's id with the other kind is no picker.
    const text = applyMessages({}, [
      { version: "1.0", createSurface: { surfaceId: "t", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "TextField", label: "Note", value: { "@path": "/note" } }] } },
    ] as never).surfaces.t!;
    expect(at(text, { componentId: "root", scopePath: "/", indexStack: [], kind: "other" })).toBeNull();
    expect(at(text, { componentId: "root", scopePath: "/", indexStack: [] })).not.toBeNull();
  });

  it("is not found any more once the component is no longer an OpenChoicePicker", () => {
    const state = formState({}, { component: "Text", text: "gone" });
    expect(at(state, WHEN)).toBeNull();
  });
});

describe("what typing in the editor writes", () => {
  // The same call as typing in the row, from a row that is selected.
  const row = (selected: string[], single: boolean, text: string) => {
    const view = { active: true, text: otherTextOf(selected, VALUES), lent: false };
    return typeOther(view, selected, VALUES, single, text).value ?? selected;
  };

  it("writes the typed text as the only element of a single selection", () => {
    expect(writeOtherText([], VALUES, true, "a")).toEqual(["a"]);
    expect(writeOtherText(["a"], VALUES, true, "after")).toEqual(["after"]);
    // The option that was selected is replaced by the text, as in the row.
    expect(writeOtherText(["later"], VALUES, true, "next week")).toEqual(["next week"]);
  });

  it("writes the text after the chosen options of a multiple selection", () => {
    expect(writeOtherText(["later"], VALUES, false, "and more")).toEqual(["later", "and more"]);
    expect(writeOtherText(["later", "and"], VALUES, false, "and more")).toEqual(["later", "and more"]);
    expect(writeOtherText([], VALUES, false, "x")).toEqual(["x"]);
  });

  it("clears the typed element when the text becomes blank, and keeps the options", () => {
    expect(writeOtherText(["typed"], VALUES, true, "")).toEqual([]);
    expect(writeOtherText(["typed"], VALUES, true, "   ")).toEqual([]);
    expect(writeOtherText(["later", "typed"], VALUES, false, "")).toEqual(["later"]);
    expect(writeOtherText(["later", "typed"], VALUES, false, " \t")).toEqual(["later"]);
  });

  it("does not write when the array already says it", () => {
    expect(writeOtherText(["typed"], VALUES, true, "typed")).toBeNull();
    expect(writeOtherText([], VALUES, true, "  ")).toBeNull();
    expect(writeOtherText(["later"], VALUES, false, "")).toBeNull();
  });

  it("writes text exactly as typed: no trimming", () => {
    expect(writeOtherText([], VALUES, true, " hello ")).toEqual([" hello "]);
    expect(writeOtherText([], VALUES, false, "한글 ")).toEqual(["한글 "]);
  });

  it("agrees with typing in the row, key by key, for both variants", () => {
    for (const single of [true, false]) {
      let editor: string[] = single ? [] : ["later"];
      let typing: string[] = editor;
      for (const text of ["a", "ab", "ab ", "ab c", " ", "", "x", "this_sprint", "this_sprint now"]) {
        editor = writeOtherText(editor, VALUES, single, text) ?? editor;
        typing = row(typing, single, text);
        // Typing an option's value is that option in both (the row calls it "lent").
        if (text !== "this_sprint") expect(editor).toEqual(typing);
      }
    }
  });
});

describe("what the model reads back of the text the editor wrote", () => {
  it("is the text, except a blank text and an option's value, which the array does not hold as typed", () => {
    expect(echoedOtherText("after the audit", VALUES)).toBe("after the audit");
    expect(echoedOtherText("  ", VALUES)).toBe("");
    expect(echoedOtherText("", VALUES)).toBe("");
    expect(echoedOtherText("later", VALUES)).toBe("");
    expect(echoedOtherText("later ", VALUES)).toBe("later ");
  });

  it("keeps the input from being rewritten when the user types spaces over their text", () => {
    // The editor shows "abc"; the user selects it and types one space: the array holds no text.
    let echo = startEditorEcho("abc");
    echo = noteEditorEdit(echo, " ", 1000, echoedOtherText(" ", VALUES));
    expect(echo.shown).toBe(" ");
    const seen = noteModelText(echo, otherTextOf(writeOtherText(["abc"], VALUES, true, " ") ?? [], VALUES), 1100);
    expect(seen.adopt).toBe(false);
    // Without the model's reading the same edit would have been taken for another device's text.
    const plain = noteModelText(noteEditorEdit(startEditorEcho("abc"), " ", 1000), "", 1100);
    expect(plain.adopt).toBe(true);
  });

  it("still adopts a text the agent or another device wrote", () => {
    const echo = noteEditorEdit(startEditorEcho("abc"), "abcd", 1000, echoedOtherText("abcd", VALUES));
    expect(noteModelText(echo, "from the agent", 1200).adopt).toBe(true);
  });
});

describe("the editor's name", () => {
  it("joins the picker's label and the other-label", () => {
    expect(otherEditorName("Release timing", "Another date", en)).toBe("Release timing: Another date");
    expect(otherEditorName("Release timing", "직접 입력", ko)).toBe("Release timing: 직접 입력");
    // No label of its own: the other-label alone.
    expect(otherEditorName("", "Other", en)).toBe("Other");
  });

  it("is carried by the title, with the raw other-label for the app to word", () => {
    const session = openEditorSession(at(formState(), WHEN)!.snapshot);
    expect(editorTitle(session, true)).toEqual({ name: "Release timing", readOnly: false, other: "Another date" });
    expect(editorTitle(session, false).readOnly).toBe(true);
    expect(editorTitle(openEditorSession(at(formState(), EXTRAS)!.snapshot), true)).toEqual({ name: "Extras", readOnly: false, other: "" });
    // A text field's title has no such part.
    expect(Object.keys(editorTitle({ label: "Note" }, true))).toEqual(["name", "readOnly"]);
  });

  it("has an English and a Korean wording", () => {
    expect(en("editor.otherNamed", { name: "Release timing", other: "Another date" })).toBe("Release timing: Another date");
    expect(ko("editor.otherNamed", { name: "출시 시기", other: "직접 입력" })).toBe("출시 시기: 직접 입력");
  });
});

describe("an open editor on the free-text row follows the form", () => {
  it("follows typing, a text the agent writes, and a new other-label or option list", () => {
    const state = formState({ release: ["draft"] });
    const opened = openEditorSession(at(state, WHEN)!.snapshot);
    expect(opened.text).toBe("draft");
    const typed = advanceEditorSession(opened, at(formState({ release: ["draft, longer"] }), WHEN)!.snapshot);
    expect(typed.detached).toBeNull();
    expect(typed.text).toBe("draft, longer");
    const renamed = advanceEditorSession(typed, at(formState({ release: ["draft, longer"] }, { otherLabel: "Someday" }), WHEN)!.snapshot);
    expect(renamed.other?.label).toBe("Someday");
    expect(renamed.detached).toBeNull();
    const options = advanceEditorSession(renamed, at(formState({ release: ["draft, longer"] }, { options: [...OPTIONS, { label: "Never", value: "never" }] }), WHEN)!.snapshot);
    expect(options.other?.optionValues).toEqual([...VALUES, "never"]);
    expect(options.detached).toBeNull();
  });

  it("is read-only and detached when the picker is no longer drawn or writes somewhere else", () => {
    const opened = openEditorSession(at(formState({ release: ["draft"] }), WHEN)!.snapshot);
    const removed = advanceEditorSession(opened, null);
    expect(removed.detached).toBe("removed");
    expect(removed.text).toBe("draft");
    expect(removed.other).toEqual(opened.other);
    expect(editorView(removed, false).editable).toBe(false);
    const rebound = advanceEditorSession(opened, at(formState({}, { value: { "@path": "/elsewhere" } }), WHEN)!.snapshot);
    expect(rebound.detached).toBe("moved");
  });

  it("is read-only on a submitted form and when the value is not a binding", () => {
    const opened = openEditorSession(at(formState({ release: ["draft"] }), WHEN)!.snapshot);
    expect(editorView(opened, true).editable).toBe(false);
    expect(editorView(opened, false)).toEqual({ editable: true, notice: null });
    const fixed = at(formState({}, { value: ["later"] }), WHEN)!.snapshot;
    expect(fixed.path).toBeNull();
    expect(editorView(openEditorSession(fixed), false).editable).toBe(false);
  });
});

describe("the bridge between the editor and a drawn picker", () => {
  it("hands a text to the picker that is drawn for that field, and says when there is none", () => {
    const bridge = new OtherEditorBridge();
    const got: string[] = [];
    expect(bridge.write("agent:timing", "/release", "x")).toBe(false);
    const forget = bridge.register("agent:timing", "/release", { write: (text) => got.push(text) });
    expect(bridge.write("agent:timing", "/release", "after the audit")).toBe(true);
    expect(bridge.write("agent:timing", "/extras", "other field")).toBe(false);
    expect(bridge.write("agent:other-form", "/release", "other form")).toBe(false);
    expect(got).toEqual(["after the audit"]);
    forget();
    expect(bridge.write("agent:timing", "/release", "later")).toBe(false);
  });

  it("lets the newest picker answer, and an old one's cleanup never removes a newer one", () => {
    const bridge = new OtherEditorBridge();
    const got: string[] = [];
    const first = bridge.register("k", "/p", { write: () => got.push("first") });
    const second = bridge.register("k", "/p", { write: () => got.push("second") });
    bridge.write("k", "/p", "x");
    first();
    bridge.write("k", "/p", "y");
    second();
    expect(bridge.write("k", "/p", "z")).toBe(false);
    expect(got).toEqual(["second", "second"]);
  });
});
