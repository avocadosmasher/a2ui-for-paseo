/**
 * The decisions of `OpenChoicePicker` (`client/components/open-choice-logic.ts`), the text
 * it keeps outside the form (`client/state/other-text-memory.ts`) and which catalog a drawn
 * component is looked up in (`client/components/catalog-dispatch.ts`).
 *
 * The component itself cannot be run here (no React Native renderer), so the tests drive
 * the same functions it calls, in the order it calls them: a user action is a `Step`
 * (`pressOption`, `pressOther`, `typeOther`), its array is written, and the view is then
 * synchronised with the array as on the next draw (`syncView`).
 */
import { describe, expect, it } from "vitest";
import { dispatchTarget } from "../client/components/catalog-dispatch";
import {
  choiceSignature,
  initialView,
  isBlank,
  optionValuesOf,
  pressOption,
  pressOther,
  readSelection,
  syncView,
  textToKeep,
  typeOther,
  writeSelection,
  type OtherView,
  type Step,
} from "../client/components/open-choice-logic";
import registrySource from "../client/components/registry.ts?raw";
import { MAX_KEPT_TEXTS, OtherTextMemory } from "../client/state/other-text-memory";
import en from "../client/locales/en.json";
import ko from "../client/locales/ko.json";
import { OPEN_CHOICE_PICKER, PASEO_CATALOG_ID, PASEO_COMPONENTS } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { DEFAULT_OTHER_LABEL } from "../shared/action/summary";
import { RENDERED_PASEO_COMPONENTS } from "../shared/protocol/capabilities";

const OPTIONS = ["this_sprint", "later", "yes"];

/** One field as a device holds it: the array in the form, the view of the free-text row, and the kept text. */
class Field {
  selected: string[];
  view: OtherView;
  kept: string | null = null;
  /** Every array that was written, in order (what the outbox would send). */
  writes: string[][] = [];
  focused = 0;

  constructor(
    readonly single: boolean,
    selected: string[] = [],
    readonly options: string[] = OPTIONS,
  ) {
    this.selected = selected;
    this.view = initialView(readSelection(selected, options), null);
  }

  private apply(step: Step): this {
    if (step.remember !== undefined) this.kept = step.remember;
    if (step.focus) this.focused += 1;
    if (step.value !== null) {
      this.selected = step.value;
      this.writes.push(step.value);
    }
    // The next draw: the view follows the array.
    const drawn = syncView(step.view, readSelection(this.selected, this.options));
    const keep = textToKeep(step.view, drawn);
    if (keep !== null) this.kept = keep;
    this.view = drawn;
    return this;
  }

  option(value: string): this {
    return this.apply(pressOption(this.view, this.selected, this.options, this.single, value));
  }
  other(): this {
    return this.apply(pressOther(this.view, this.selected, this.options, this.single));
  }
  type(text: string): this {
    return this.apply(typeOther(this.view, this.selected, this.options, this.single, text));
  }
  /** Types `text` one character at a time, as a keyboard does. */
  keys(text: string): this {
    for (let length = 1; length <= text.length; length += 1) this.type(text.slice(0, length));
    return this;
  }
  /** The array changed somewhere else (the agent, another device, a resolved conflict). */
  external(selected: string[]): this {
    this.selected = selected;
    const drawn = syncView(this.view, readSelection(selected, this.options));
    const keep = textToKeep(this.view, drawn);
    if (keep !== null) this.kept = keep;
    this.view = drawn;
    return this;
  }
  /** The row unmounts and mounts again: the view is rebuilt from the array and the kept text. */
  remount(): this {
    this.view = initialView(readSelection(this.selected, this.options), this.kept);
    return this;
  }
}

describe("reading and writing the array", () => {
  it("reads option values as options and anything else as the typed text", () => {
    expect(readSelection([], OPTIONS)).toEqual({ chosen: [], typed: null });
    expect(readSelection(["later"], OPTIONS)).toEqual({ chosen: ["later"], typed: null });
    expect(readSelection(["after the audit"], OPTIONS)).toEqual({ chosen: [], typed: "after the audit" });
    expect(readSelection(["later", "this_sprint", "after the audit"], OPTIONS)).toEqual({ chosen: ["later", "this_sprint"], typed: "after the audit" });
    // A value whose option the agent removed reads as typed text; of several, the last is the box.
    expect(readSelection(["removed_option", "later", "typed"], OPTIONS)).toEqual({ chosen: ["later"], typed: "typed" });
    expect(readSelection(["later", "later"], OPTIONS)).toEqual({ chosen: ["later"], typed: null });
    // Exactly as stored: no trimming, no case folding.
    expect(readSelection([" Later "], OPTIONS)).toEqual({ chosen: [], typed: " Later " });
  });

  it("writes one element for mutuallyExclusive, and options then text for multipleSelection", () => {
    expect(writeSelection(true, [], null)).toEqual([]);
    expect(writeSelection(true, ["later"], null)).toEqual(["later"]);
    expect(writeSelection(true, [], "my own")).toEqual(["my own"]);
    expect(writeSelection(true, ["later"], "my own")).toEqual(["my own"]);
    expect(writeSelection(false, ["later", "yes"], null)).toEqual(["later", "yes"]);
    expect(writeSelection(false, ["later", "yes"], "my own")).toEqual(["later", "yes", "my own"]);
    expect(writeSelection(false, ["later"], "later")).toEqual(["later"]);
  });

  it("treats only whitespace as blank", () => {
    for (const text of ["", " ", "\t", "\n", " ", "　 "]) expect(isBlank(text), JSON.stringify(text)).toBe(true);
    for (const text of ["a", " a ", "0", "한"]) expect(isBlank(text), text).toBe(false);
  });

  it("takes option values from the definition and skips broken entries", () => {
    expect(optionValuesOf([{ label: "A", value: "a" }, { label: "B" }, "c", null, { value: 5 }, { label: { "@path": "/x" }, value: "d" }])).toEqual(["a", "d"]);
    expect(optionValuesOf(undefined)).toEqual([]);
    expect(optionValuesOf({ value: "a" })).toEqual([]);
  });
});

describe("mutuallyExclusive: one option or the typed text", () => {
  it("selects an option, then another, and writes one element each time", () => {
    const field = new Field(true).option("later").option("this_sprint");
    expect(field.writes).toEqual([["later"], ["this_sprint"]]);
    expect(field.view).toEqual({ active: false, text: "", lent: false });
    // Pressing the selected option again writes nothing.
    expect(field.option("this_sprint").writes).toHaveLength(2);
  });

  it("selecting the free-text row deselects the option, focuses the box and writes no text yet", () => {
    const field = new Field(true, ["later"]).other();
    expect(field.selected).toEqual([]);
    expect(field.view).toEqual({ active: true, text: "", lent: false });
    expect(field.focused).toBe(1);
    // "Selected but still empty" is not in the data: a required check keeps failing.
    expect(field.writes).toEqual([[]]);
  });

  it("stores the text exactly as typed and never a whitespace-only text", () => {
    const field = new Field(true).other().type(" ");
    expect(field.selected).toEqual([]);
    expect(field.view.text).toBe(" ");
    field.type(" a");
    expect(field.selected).toEqual([" a"]);
    field.type(" after  the audit ");
    expect(field.selected).toEqual([" after  the audit "]);
    expect(field.view).toEqual({ active: true, text: " after  the audit ", lent: false });
    // Cleared again: the element leaves the array, the row stays selected.
    field.type("   ");
    expect(field.selected).toEqual([]);
    expect(field.view).toEqual({ active: true, text: "   ", lent: false });
  });

  it("writes every step of a Korean composition as the input reports it", () => {
    const field = new Field(true).other();
    for (const text of ["ㅎ", "하", "한", "한ㄱ", "한그", "한글"]) {
      field.type(text);
      // The box shows exactly what the input reported: nothing rewrites it mid-composition.
      expect(field.view.text).toBe(text);
      expect(field.selected).toEqual([text]);
    }
    expect(field.writes).toHaveLength(6);
  });

  it("keeps the text when an option is chosen instead, and restores it when the row is selected again", () => {
    const field = new Field(true).other().type("after the audit").option("later");
    expect(field.selected).toEqual(["later"]);
    // Deselected: greyed out in the box, kept on the device, not in the array.
    expect(field.view).toEqual({ active: false, text: "after the audit", lent: false });
    expect(field.kept).toBe("after the audit");
    expect(JSON.stringify(field.selected)).not.toContain("audit");
    field.other();
    expect(field.selected).toEqual(["after the audit"]);
    expect(field.view).toEqual({ active: true, text: "after the audit", lent: false });
    // It is in the array again, so nothing is kept beside it.
    expect(field.kept).toBeNull();
    expect(field.focused).toBe(2);
  });

  it("forgets a row that was selected but left empty", () => {
    const field = new Field(true).other().type("x").type("").option("later");
    expect(field.kept).toBeNull();
    expect(field.view).toEqual({ active: false, text: "", lent: false });
    expect(field.other().selected).toEqual([]);
  });

  it("pressing the selected free-text row changes nothing but puts the focus back in the box", () => {
    const field = new Field(true).other().type("mine");
    const writes = field.writes.length;
    field.other();
    expect(field.writes).toHaveLength(writes);
    expect(field.selected).toEqual(["mine"]);
    expect(field.focused).toBe(2);
  });

  it("a typed text that equals an option value reads as that option", () => {
    const field = new Field(true).other().keys("later");
    expect(field.selected).toEqual(["later"]);
    expect(readSelection(field.selected, OPTIONS)).toEqual({ chosen: ["later"], typed: null });
    // The box keeps what was typed and the row stays selected, so typing goes on.
    expect(field.view).toEqual({ active: true, text: "later", lent: false });
    field.type("later on");
    expect(field.selected).toEqual(["later on"]);
    expect(readSelection(field.selected, OPTIONS)).toEqual({ chosen: [], typed: "later on" });
  });
});

describe("multipleSelection: option values, then at most one typed text", () => {
  it("toggles options and keeps the typed text last", () => {
    const field = new Field(false).option("later").other().type("my own").option("this_sprint");
    expect(field.selected).toEqual(["later", "this_sprint", "my own"]);
    field.option("later");
    expect(field.selected).toEqual(["this_sprint", "my own"]);
    expect(field.view).toEqual({ active: true, text: "my own", lent: false });
  });

  it("selecting the free-text row leaves the options alone and writes nothing while it is empty", () => {
    const field = new Field(false, ["later"]).other();
    expect(field.writes).toEqual([]);
    expect(field.selected).toEqual(["later"]);
    expect(field.view.active).toBe(true);
    field.type("  ");
    expect(field.writes).toEqual([]);
    field.type("  x");
    expect(field.selected).toEqual(["later", "  x"]);
    field.type("");
    expect(field.selected).toEqual(["later"]);
  });

  it("deselecting the row takes the text out of the array and keeps it; selecting it again puts it back last", () => {
    const field = new Field(false, ["later"]).other().type("my own").other();
    expect(field.selected).toEqual(["later"]);
    expect(field.view).toEqual({ active: false, text: "my own", lent: false });
    expect(field.kept).toBe("my own");
    field.option("yes").other();
    expect(field.selected).toEqual(["later", "yes", "my own"]);
    expect(field.kept).toBeNull();
  });

  it("typing through an option value does not leave that option selected", () => {
    // "yes please" passes through "yes", which is an option value.
    const field = new Field(false, ["later"]).other().keys("yes");
    expect(field.selected).toEqual(["later", "yes"]);
    expect(field.view).toEqual({ active: true, text: "yes", lent: true });
    field.keys("yes please");
    expect(field.selected).toEqual(["later", "yes please"]);
    expect(field.view.lent).toBe(false);
    // And back again, deleting to "yes" and then to nothing.
    field.type("yes").type("ye").type("");
    expect(field.selected).toEqual(["later"]);
  });

  it("an option the user selected stays selected when the text passes through its value", () => {
    const field = new Field(false).option("yes").other().keys("yes");
    expect(field.selected).toEqual(["yes"]);
    expect(field.view.lent).toBe(false);
    field.type("yes!");
    expect(field.selected).toEqual(["yes", "yes!"]);
    field.type("");
    expect(field.selected).toEqual(["yes"]);
  });

  it("deselecting the row gives back an option that was selected only through the text", () => {
    const field = new Field(false, ["later"]).other().keys("yes").other();
    expect(field.selected).toEqual(["later"]);
    expect(field.view).toEqual({ active: false, text: "yes", lent: false });
    expect(field.kept).toBe("yes");
  });

  it("unticking the option that the text equals deselects the row", () => {
    const field = new Field(false).other().keys("yes").option("yes");
    expect(field.selected).toEqual([]);
    expect(field.view).toEqual({ active: false, text: "yes", lent: false });
  });
});

describe("the view follows the array", () => {
  it("starts selected when the array holds a typed text, and shows it", () => {
    expect(initialView(readSelection(["later", "from the agent"], OPTIONS), null)).toEqual({ active: true, text: "from the agent", lent: false });
    expect(initialView(readSelection(["later"], OPTIONS), null)).toEqual({ active: false, text: "", lent: false });
    expect(initialView(readSelection(["later"], OPTIONS), "kept before")).toEqual({ active: false, text: "kept before", lent: false });
    // A typed text in the array wins over a kept one.
    expect(initialView(readSelection(["typed"], OPTIONS), "kept before")).toEqual({ active: true, text: "typed", lent: false });
  });

  it("returns the same view while nothing changes, so drawing does not loop", () => {
    const field = new Field(false).other().type("mine");
    expect(syncView(field.view, readSelection(field.selected, OPTIONS))).toBe(field.view);
    const idle = new Field(true, ["later"]);
    expect(syncView(idle.view, readSelection(idle.selected, OPTIONS))).toBe(idle.view);
    const empty = new Field(true).other();
    expect(syncView(empty.view, readSelection(empty.selected, OPTIONS))).toBe(empty.view);
  });

  it("takes a text the agent or another device wrote", () => {
    const field = new Field(true, ["later"]).external(["written elsewhere"]);
    expect(field.view).toEqual({ active: true, text: "written elsewhere", lent: false });
    field.external(["changed again"]);
    expect(field.view.text).toBe("changed again");
  });

  it("deselects the row and keeps its text when the array loses the text somewhere else", () => {
    const field = new Field(true).other().type("mine").external(["later"]);
    expect(field.view).toEqual({ active: false, text: "mine", lent: false });
    expect(field.kept).toBe("mine");
    // An empty selected row that the array never knew about stays as it is.
    const empty = new Field(false).other().external(["later"]);
    expect(empty.view).toEqual({ active: true, text: "", lent: false });
  });

  it("survives a row that unmounts: the array and the kept text bring the view back", () => {
    const typed = new Field(true).other().type("mine").remount();
    expect(typed.view).toEqual({ active: true, text: "mine", lent: false });
    const deselected = new Field(true).other().type("mine").option("later").remount();
    expect(deselected.view).toEqual({ active: false, text: "mine", lent: false });
    expect(deselected.other().selected).toEqual(["mine"]);
    // "Selected but empty" is view state only: it is gone with the row.
    const empty = new Field(true, ["later"]).other().remount();
    expect(empty.view).toEqual({ active: false, text: "", lent: false });
  });

  it("writes the array in its normal shape at the first edit of data that has several unknown values", () => {
    const field = new Field(false, ["gone_option", "later", "typed"]);
    expect(field.view).toEqual({ active: true, text: "typed", lent: false });
    field.option("yes");
    expect(field.selected).toEqual(["later", "yes", "typed"]);
  });
});

describe("the text kept outside the form", () => {
  const def = (extra: Record<string, unknown> = {}) => ({
    id: "when",
    component: OPEN_CHOICE_PICKER,
    "@catalogId": PASEO_CATALOG_ID,
    label: "Release timing",
    options: [
      { label: "This sprint", value: "this_sprint" },
      { label: "Later", value: "later" },
    ],
    value: { "@path": "/release" },
    ...extra,
  });
  const FORM = "agent-1\nform";
  const PATH = "/release";

  it("is found again for the same question, also after an agent update elsewhere", () => {
    const memory = new OtherTextMemory();
    const signature = choiceSignature(def());
    memory.keep(FORM, PATH, { text: "after the audit", revision: 3, signature, inList: false });
    expect(memory.read(FORM, PATH, 3, signature)).toBe("after the audit");
    expect(memory.read(FORM, PATH, 4, signature)).toBe("after the audit");
    // Another form, another field; and ids that only look alike when joined.
    expect(memory.read("agent-1\nother", PATH, 3, signature)).toBeNull();
    expect(memory.read(FORM, "/other", 3, signature)).toBeNull();
    expect(memory.read("agent-1", `form\n${PATH}`, 3, signature)).toBeNull();
    expect(memory.size).toBe(1);
  });

  it("is discarded when the question became another one", () => {
    const signature = choiceSignature(def());
    for (const changed of [
      def({ options: [{ label: "This sprint", value: "this_sprint" }] }),
      def({ variant: "multipleSelection" }),
      def({ value: { "@path": "/timing" } }),
      def({ component: "ChoicePicker", "@catalogId": undefined }),
    ]) {
      const memory = new OtherTextMemory();
      memory.keep(FORM, PATH, { text: "after the audit", revision: 3, signature, inList: false });
      expect(memory.read(FORM, PATH, 4, choiceSignature(changed)), JSON.stringify(changed)).toBeNull();
      // Gone for good, not only hidden.
      expect(memory.size).toBe(0);
      expect(memory.read(FORM, PATH, 4, signature)).toBeNull();
    }
  });

  it("stays through a rewording: labels are not part of the question", () => {
    const reworded = def({ label: "When do we release?", otherLabel: "Another date", options: [{ label: "In this sprint", value: "this_sprint" }, { label: "Some time later", value: "later" }], displayStyle: "chips", filterable: true });
    expect(choiceSignature(reworded)).toBe(choiceSignature(def()));
  });

  it("is discarded on any agent update when the field sits in a list, and for a form that starts over", () => {
    const signature = choiceSignature(def());
    const inList = new OtherTextMemory();
    inList.keep(FORM, PATH, { text: "mine", revision: 3, signature, inList: true });
    expect(inList.read(FORM, PATH, 3, signature)).toBe("mine");
    // The item at this position may be another one now.
    expect(inList.read(FORM, PATH, 4, signature)).toBeNull();
    const restarted = new OtherTextMemory();
    restarted.keep(FORM, PATH, { text: "mine", revision: 5, signature, inList: false });
    // A lower revision under the same id is a new form (deleted and created again).
    expect(restarted.read(FORM, PATH, 1, signature)).toBeNull();
  });

  it("forgets on request and keeps a bounded number of texts", () => {
    const memory = new OtherTextMemory(3);
    const signature = choiceSignature(def());
    for (const name of ["a", "b", "c", "d"]) memory.keep(FORM, name, { text: name, revision: 1, signature, inList: false });
    expect(memory.size).toBe(3);
    expect(memory.read(FORM, "a", 1, signature)).toBeNull();
    expect(memory.read(FORM, "d", 1, signature)).toBe("d");
    memory.forget(FORM, "d");
    expect(memory.read(FORM, "d", 1, signature)).toBeNull();
    // Keeping a key again moves it to the newest place.
    memory.keep(FORM, "b", { text: "b2", revision: 1, signature, inList: false });
    memory.keep(FORM, "e", { text: "e", revision: 1, signature, inList: false });
    memory.keep(FORM, "f", { text: "f", revision: 1, signature, inList: false });
    expect(memory.read(FORM, "b", 1, signature)).toBe("b2");
    expect(memory.read(FORM, "c", 1, signature)).toBeNull();
    expect(MAX_KEPT_TEXTS).toBeGreaterThanOrEqual(50);
  });
});

describe("a kept text does not outlive its form: the same surface id used again", () => {
  const signature = '["OpenChoicePicker","urn:a2ui-for-paseo:catalog:v1",false,{"@path":"/release"},["this_sprint","later"]]';
  const FORM = "agent-1\ntiming";
  const PATH = "/release";
  const kept = { text: "after the audit", revision: 1, signature, inList: false };

  /** The old form as a device saw it: drawn at revision 1, typed into (edit 6 applied), a text kept. */
  function oldForm(): OtherTextMemory {
    const memory = new OtherTextMemory();
    memory.observe(FORM, { generation: 0, revision: 1, applied: 0 });
    memory.observe(FORM, { generation: 0, revision: 1, applied: 6 });
    memory.keep(FORM, PATH, kept);
    expect(memory.read(FORM, PATH, 1, signature)).toBe("after the audit");
    return memory;
  }

  it("the revision alone cannot tell: a form created again starts at revision 1 like the old one", () => {
    // What the memory would answer if nothing but the revision and the question were looked at.
    const memory = new OtherTextMemory();
    memory.keep(FORM, PATH, kept);
    expect(memory.read(FORM, PATH, 1, signature)).toBe("after the audit");
  });

  it("is forgotten when the removed marker of the old form is drawn", () => {
    const memory = oldForm();
    // The form was deleted on its row of generation 0; the marker there is drawn.
    memory.removed(FORM, 0);
    expect(memory.size).toBe(0);
    // The new form, created under the same id with the same question, starts clean.
    memory.observe(FORM, { generation: 1, revision: 1, applied: 0 });
    expect(memory.read(FORM, PATH, 1, signature)).toBeNull();
    // Another form's texts are untouched by a marker.
    const other = oldForm();
    other.removed("agent-1\nelsewhere", 5);
    expect(other.read(FORM, PATH, 1, signature)).toBe("after the audit");
  });

  it("is forgotten when the new form is drawn, also when the marker never was: the row shows none of this device's edits", () => {
    const memory = oldForm();
    // No marker drawn (it scrolled out of view). The new form's row: a higher generation,
    // revision 1 again, and no edit of this device applied yet.
    memory.observe(FORM, { generation: 1, revision: 1, applied: 0 });
    expect(memory.read(FORM, PATH, 1, signature)).toBeNull();
    expect(memory.size).toBe(0);
    // A lower revision says the same.
    const revised = new OtherTextMemory();
    revised.observe(FORM, { generation: 2, revision: 4, applied: 0 });
    revised.keep(FORM, PATH, { ...kept, revision: 4 });
    revised.observe(FORM, { generation: 3, revision: 1, applied: 0 });
    expect(revised.size).toBe(0);
  });

  it("what is kept on the new form stays, also when the old form's marker is drawn again later", () => {
    const memory = oldForm();
    memory.observe(FORM, { generation: 1, revision: 1, applied: 0 });
    // The user types into the new form (edit 9) and deselects: a text of the new form.
    memory.observe(FORM, { generation: 1, revision: 1, applied: 9 });
    memory.keep(FORM, PATH, { ...kept, text: "in the new form" });
    // Scrolling up draws the marker of the old form (generation 0) again.
    memory.removed(FORM, 0);
    memory.observe(FORM, { generation: 1, revision: 1, applied: 9 });
    expect(memory.read(FORM, PATH, 1, signature)).toBe("in the new form");
  });

  it("stays through everything a living form does: saves, agent updates, the move to a new row", () => {
    const memory = oldForm();
    // More edits are saved, the agent updates the form, the turn ends and the form moves down.
    memory.observe(FORM, { generation: 0, revision: 1, applied: 8 });
    memory.observe(FORM, { generation: 0, revision: 2, applied: 8 });
    memory.observe(FORM, { generation: 1, revision: 2, applied: 8 });
    // The copy it left behind is drawn once more with what it last showed: it says nothing.
    memory.observe(FORM, { generation: 0, revision: 1, applied: 6 });
    // The marker of a move is not a removal, so `removed` is not called for it.
    expect(memory.read(FORM, PATH, 2, signature)).toBe("after the audit");
    memory.observe(FORM, { generation: 1, revision: 2, applied: 8 });
    expect(memory.read(FORM, PATH, 2, signature)).toBe("after the audit");
  });

  it("a text kept before any row was observed is treated as old: a marker removes it", () => {
    const memory = new OtherTextMemory();
    memory.keep(FORM, PATH, kept);
    memory.removed(FORM, 3);
    expect(memory.size).toBe(0);
  });
});

describe("a text event after the free-text row was deselected", () => {
  // iOS applies a pending autocorrection when an input loses the focus, and deselecting the
  // row blurs its box: the input then reports a change although the row is not selected.
  it("mutuallyExclusive: updates only the kept text; the option stays the answer", () => {
    const field = new Field(true, [], ["a", "b"]).other().type("nxt week").option("a");
    expect(field.selected).toEqual(["a"]);
    expect(field.view).toEqual({ active: false, text: "nxt week", lent: false });
    const writes = field.writes.length;
    field.type("next week");
    expect(field.selected).toEqual(["a"]);
    expect(field.writes).toHaveLength(writes);
    expect(field.view).toEqual({ active: false, text: "next week", lent: false });
    expect(field.kept).toBe("next week");
    expect(field.focused).toBe(1);
    // Selecting the row again brings the corrected text back.
    expect(field.other().selected).toEqual(["next week"]);
  });

  it("multipleSelection: updates only the kept text; the array keeps its options", () => {
    const field = new Field(false, ["a"], ["a", "b"]).other().type("nxt week").other();
    expect(field.selected).toEqual(["a"]);
    const writes = field.writes.length;
    field.type("next week");
    expect(field.selected).toEqual(["a"]);
    expect(field.writes).toHaveLength(writes);
    expect(field.view).toEqual({ active: false, text: "next week", lent: false });
    expect(field.kept).toBe("next week");
    // Not even a text that equals an option value selects anything.
    field.type("b");
    expect(field.selected).toEqual(["a"]);
    expect(field.view).toEqual({ active: false, text: "b", lent: false });
  });

  it("a late event that clears the text forgets it; one that repeats the text changes nothing", () => {
    const field = new Field(true, [], ["a"]).other().type("mine").option("a");
    const same = typeOther(field.view, field.selected, field.options, true, "mine");
    expect(same).toEqual({ view: field.view, value: null });
    expect(same.view).toBe(field.view);
    field.type("  ");
    expect(field.view).toEqual({ active: false, text: "  ", lent: false });
    expect(field.kept).toBeNull();
    expect(field.selected).toEqual(["a"]);
    // Nothing comes back when the row is selected again.
    expect(field.other().selected).toEqual([]);
  });

  it("on a row that was never selected, a text event writes nothing either", () => {
    const step = typeOther(initialView(readSelection(["a"], ["a"]), null), ["a"], ["a"], false, "stray");
    expect(step).toEqual({ view: { active: false, text: "stray", lent: false }, value: null, remember: "stray" });
  });
});

describe("which catalog a drawn component is looked up in", () => {
  const tagged = { id: "when", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID };

  it("is the catalog the component resolves to, not its name", () => {
    expect(dispatchTarget(tagged, BASIC_CATALOG_ID)).toEqual({ catalogId: PASEO_CATALOG_ID, type: OPEN_CHOICE_PICKER });
    expect(dispatchTarget({ id: "t", component: "Text" }, BASIC_CATALOG_ID)).toEqual({ catalogId: BASIC_CATALOG_ID, type: "Text" });
    // The picker without its tag resolves to the basic catalog, which has no such component.
    expect(dispatchTarget({ id: "when", component: OPEN_CHOICE_PICKER }, BASIC_CATALOG_ID)).toEqual({ catalogId: BASIC_CATALOG_ID, type: OPEN_CHOICE_PICKER });
    // On a surface whose default is the mix-in catalog it needs no tag, and a basic component does.
    expect(dispatchTarget({ id: "when", component: OPEN_CHOICE_PICKER }, PASEO_CATALOG_ID)).toEqual({ catalogId: PASEO_CATALOG_ID, type: OPEN_CHOICE_PICKER });
    expect(dispatchTarget({ id: "t", component: "Text" }, PASEO_CATALOG_ID)).toEqual({ catalogId: PASEO_CATALOG_ID, type: "Text" });
    expect(dispatchTarget({ id: "t", component: "Text", "@catalogId": BASIC_CATALOG_ID }, PASEO_CATALOG_ID)).toEqual({ catalogId: BASIC_CATALOG_ID, type: "Text" });
    expect(dispatchTarget({ id: "t", component: "Text", "@catalogId": "urn:unknown" }, BASIC_CATALOG_ID)).toEqual({ catalogId: "urn:unknown", type: "Text" });
    expect(dispatchTarget({ id: "t" }, BASIC_CATALOG_ID)).toBeNull();
  });

  it("falls back to the basic catalog only for a component that resolves to none (an old row)", () => {
    expect(dispatchTarget({ id: "t", component: "Text" }, null)).toEqual({ catalogId: BASIC_CATALOG_ID, type: "Text" });
  });

  it("the registry has a renderer table per catalog, and the mix-in table draws the mix-in components", () => {
    // The registry imports React Native, which Node cannot load; read its tables from the source.
    expect(registrySource).toContain("[BASIC_CATALOG_ID]: RENDERERS,");
    expect(registrySource).toContain("[PASEO_CATALOG_ID]: PASEO_RENDERERS,");
    const table = /const PASEO_RENDERERS: Record<string, ComponentRenderer> = \{([^}]*)\};/.exec(registrySource)![1]!;
    expect(table.split(",").map((entry) => entry.trim()).filter(Boolean)).toEqual([
      "[OPEN_CHOICE_PICKER]: OpenChoicePickerComponent",
      "[QUESTION]: QuestionComponent",
      "[STYLE_PREVIEW]: StylePreviewComponent",
      "[DATE_RANGE_INPUT]: DateRangeInputComponent",
      "[ATTACHMENT_INPUT]: AttachmentInputComponent",
      "[VOICE_INPUT]: VoiceInputComponent",
    ]);
    expect(registrySource).toContain("dispatchTarget(component, surfaceCatalogId)");
    expect([...RENDERED_PASEO_COMPONENTS]).toEqual([...PASEO_COMPONENTS]);
    // The basic table does not list them: a basic-catalog lookup of the names finds nothing.
    expect(registrySource).not.toMatch(/^\s{2}OpenChoicePicker:/m);
    expect(registrySource).not.toMatch(/^\s{2}Question:/m);
  });
});

describe("the default label of the free-text row", () => {
  it("is worded in the locale files, and in English it is what the answer summary says", () => {
    expect(en.choice.other).toBe("Other");
    expect(ko.choice.other).toBe("직접 입력");
    expect(en.choice.other).toBe(DEFAULT_OTHER_LABEL);
  });
});
