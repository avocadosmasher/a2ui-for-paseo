/**
 * Every decision of `OpenChoicePicker` (the mix-in catalog's choice with a free-text row) as
 * pure functions; `./OpenChoicePicker.tsx` only draws them. No React, no platform APIs.
 *
 * The data is one string array, as for a ChoicePicker. An element that equals an option
 * value selects that option. An element that equals no option value is text the user typed
 * into the free-text row; a `multipleSelection` array holds it last, after the option values,
 * and a `mutuallyExclusive` array holds one option value or the typed text. That is all the
 * agent ever receives, so three things exist only on the device and never reach the array:
 *
 * - a free-text row that is selected while its box is still empty (or holds only spaces):
 *   whitespace is never written, so the array says "nothing typed" (`OtherView.active`);
 * - the text of a row that was deselected: it stays in the box, greyed out, and comes back
 *   when the row is selected again (`../state/other-text-memory.ts`);
 * - what the box shows while the user types. It is exactly what the input reported, never a
 *   trimmed or rewritten copy, so an IME composition (Korean, Japanese) is not reset.
 */
import { COMPONENT_CATALOG_KEY } from "../../shared/a2ui/spec";
import type { ComponentDef } from "../../shared/a2ui/types";
import { isJsonObject } from "../../shared/model/json";
import type { Translate } from "../message";

/** What the bound array says. */
export interface Selection {
  /** The selected option values, in the order of the array, each once. */
  chosen: string[];
  /** The typed text: the last element that is no option value. Null when there is none. */
  typed: string | null;
}

/** The free-text row as the device shows it. */
export interface OtherView {
  /** The row is selected, also while its box is still empty. */
  active: boolean;
  /** What the box shows: what the user typed, or the text kept from before the row was deselected. */
  text: string;
  /**
   * `multipleSelection` only: the text in the box equals the value of an option that the user
   * had not selected, so that option reads as selected because of the text. It is given back
   * when the text changes (typing "yes please" passes through "yes").
   */
  lent: boolean;
}

/** What one user action leads to. */
export interface Step {
  view: OtherView;
  /** The array to write to the bound path; null when it stays as it is. */
  value: string[] | null;
  /**
   * The text to keep for later, greyed out in the box: a string to keep, null to forget what
   * was kept, undefined to leave it as it is.
   */
  remember?: string | null;
  /** Move the keyboard focus into the box. */
  focus?: boolean;
}

/** Whitespace only (or nothing): such a text is never written to the array. */
export function isBlank(text: string): boolean {
  return text.trim() === "";
}

/**
 * The label of the free-text row: the agent's `otherLabel`, or the device's wording for
 * "Other" when it gave none or only whitespace (as the answer summary reads it).
 */
export function otherRowLabel(label: string, fallback: string): string {
  return isBlank(label) ? fallback : label;
}

/** The option values of a component definition, in order; entries without a string value are skipped. */
export function optionValuesOf(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  const values: string[] = [];
  for (const option of options) {
    if (isJsonObject(option) && typeof option.value === "string") values.push(option.value);
  }
  return values;
}

/**
 * Reads the array. An element that matches no option is typed text; it is also how a value
 * looks whose option the agent removed afterwards. When several elements match no option
 * (data the agent wrote), the last one is the text of the box; the first edit of the field
 * writes the array in its normal shape and the others are gone.
 */
export function readSelection(selected: readonly string[], optionValues: readonly string[]): Selection {
  const chosen: string[] = [];
  let typed: string | null = null;
  for (const entry of selected) {
    if (optionValues.includes(entry)) {
      if (!chosen.includes(entry)) chosen.push(entry);
    } else typed = entry;
  }
  return { chosen, typed };
}

/** The array for a selection: one element when `single`, else the option values and then the text. */
export function writeSelection(single: boolean, chosen: readonly string[], typed: string | null): string[] {
  if (single) return typed !== null ? [typed] : chosen.slice(0, 1);
  if (typed === null || chosen.includes(typed)) return [...chosen];
  return [...chosen, typed];
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

/** `next` when it differs from what the path holds, else null (no write). */
function changed(current: readonly string[], next: string[]): string[] | null {
  return sameList(current, next) ? null : next;
}

/** The text the box contributes to the array: nothing while it is blank or the row is not selected. */
function liveText(view: OtherView): string | null {
  return view.active && !isBlank(view.text) ? view.text : null;
}

/** The option values that are selected on their own, without the one the text in the box lends. */
function ownChoices(view: OtherView, selection: Selection): string[] {
  return view.active && view.lent ? selection.chosen.filter((value) => value !== view.text) : selection.chosen;
}

/**
 * The view for the array as it is now. Called on every draw: the array may have been
 * changed by this component, by the agent, by another device or by a resolved conflict.
 * Returns `view` itself when nothing changes.
 *
 * - Typed text in the array: the row is selected and the box shows that text.
 * - None, and the row is selected: it stays selected while the box is blank, or holds a text
 *   that equals a selected option value (the array then reads as that option). Otherwise the
 *   text left the array somewhere else: the row is deselected and keeps the text greyed out.
 * - None, and the row is not selected: nothing changes; the box keeps showing its text greyed out.
 */
export function syncView(view: OtherView, selection: Selection): OtherView {
  if (selection.typed !== null) {
    if (view.active && view.text === selection.typed && !view.lent) return view;
    return { active: true, text: selection.typed, lent: false };
  }
  if (view.active) {
    if (isBlank(view.text) || selection.chosen.includes(view.text)) return view;
    return { active: false, text: view.text, lent: false };
  }
  return view.lent ? { ...view, lent: false } : view;
}

/**
 * The view of a row that is drawn for the first time, or whose question changed: selected
 * when the array holds a typed text, else not selected, showing `remembered` (the text kept
 * from an earlier draw of the same question) greyed out.
 */
export function initialView(selection: Selection, remembered: string | null): OtherView {
  return syncView({ active: false, text: remembered ?? "", lent: false }, selection);
}

/**
 * The text a view asks to keep when the array made it deselect the row (`syncView` turned
 * `before` into `after`): the text the box held, unless it was blank.
 */
export function textToKeep(before: OtherView, after: OtherView): string | null {
  return before.active && !after.active && !isBlank(after.text) ? after.text : null;
}

/** The user pressed an option. */
export function pressOption(view: OtherView, selected: readonly string[], optionValues: readonly string[], single: boolean, value: string): Step {
  const selection = readSelection(selected, optionValues);
  if (single) {
    // A radio: the option replaces whatever was selected, the free-text row included.
    if (!view.active) return { view, value: changed(selected, [value]) };
    return { view: { active: false, text: view.text, lent: false }, value: changed(selected, [value]), remember: isBlank(view.text) ? null : view.text };
  }
  const chosen = selection.chosen.includes(value) ? selection.chosen.filter((entry) => entry !== value) : [...selection.chosen, value];
  const text = liveText(view);
  // The text in the box is an answer of its own unless it equals an option value: then it
  // is that option, and stays selected only as long as that option does.
  const typed = text !== null && !optionValues.includes(text) ? text : null;
  if (text !== null && typed === null && !chosen.includes(text)) {
    return { view: { active: false, text: view.text, lent: false }, value: changed(selected, writeSelection(false, chosen, null)), remember: view.text };
  }
  const lent = view.lent && text !== null && text !== value;
  return { view: view.lent === lent ? view : { ...view, lent }, value: changed(selected, writeSelection(false, chosen, typed)) };
}

/** The user pressed the free-text row (or its box while the row was not selected). */
export function pressOther(view: OtherView, selected: readonly string[], optionValues: readonly string[], single: boolean): Step {
  const selection = readSelection(selected, optionValues);
  if (view.active) {
    // A selected radio stays selected; a selected check box is cleared and keeps its text for later.
    if (single) return { view, value: null, focus: true };
    const chosen = ownChoices(view, selection);
    return {
      view: { active: false, text: view.text, lent: false },
      value: changed(selected, writeSelection(false, chosen, null)),
      remember: isBlank(view.text) ? null : view.text,
    };
  }
  // Selected again: the text kept from before goes back into the array.
  const text = isBlank(view.text) ? null : view.text;
  const chosen = single ? [] : selection.chosen;
  const lent = !single && text !== null && optionValues.includes(text) && !chosen.includes(text);
  return {
    view: { active: true, text: view.text, lent },
    value: changed(selected, writeSelection(single, chosen, text)),
    remember: null,
    focus: true,
  };
}

/**
 * The input reported a new text for the box. The box shows `text` exactly as given.
 *
 * While the row is selected, a blank text takes the typed element out of the array and any
 * other text is written exactly as typed, without trimming.
 *
 * While the row is not selected, the text is only the kept text: the array is not written
 * and the row stays deselected. The box cannot be typed in then, but an input may still
 * report a change after the row was deselected (iOS applies a pending autocorrection when
 * the input loses the focus, which deselecting causes); that must not select the row again
 * or put the text back into the answer.
 */
export function typeOther(view: OtherView, selected: readonly string[], optionValues: readonly string[], single: boolean, text: string): Step {
  if (!view.active) {
    if (view.text === text) return { view, value: null };
    return { view: { active: false, text, lent: false }, value: null, remember: isBlank(text) ? null : text };
  }
  const selection = readSelection(selected, optionValues);
  const typed = isBlank(text) ? null : text;
  const chosen = single ? [] : ownChoices(view, selection);
  const lent = !single && typed !== null && optionValues.includes(typed) && !chosen.includes(typed);
  return { view: { active: true, text, lent }, value: changed(selected, writeSelection(single, chosen, typed)) };
}

/**
 * What tells one free-text question from another: the component's type and catalog, where it
 * writes, whether it takes one answer or several, and its option values. Labels are left
 * out: a reworded question is the same question. A kept text is shown only under the
 * signature it was typed under (`../state/other-text-memory.ts`).
 */
export function choiceSignature(def: ComponentDef): string {
  return JSON.stringify([def.component, def[COMPONENT_CATALOG_KEY] ?? null, def.variant === "multipleSelection", def.value ?? null, optionValuesOf(def.options)]);
}

// ---------------------------------------------------------------------------------------
// The large editor (`../renderer/FieldEditor.tsx`) on the free-text row

/** The text the free-text row holds according to the array: the typed element, or "" when there is none. */
export function otherTextOf(selected: readonly string[], optionValues: readonly string[]): string {
  return readSelection(selected, optionValues).typed ?? "";
}

/**
 * What the editor writes for `text` when no drawn picker takes it (the row is scrolled out of
 * a virtualised chat): what typing `text` in a selected row writes, or null when the array
 * already says it. A drawn picker answers the editor itself (`../state/other-editor-bridge.ts`),
 * which keeps what only the row knows (a text that lends its option's selection).
 */
export function writeOtherText(selected: readonly string[], optionValues: readonly string[], single: boolean, text: string): string[] | null {
  const view: OtherView = { active: true, text: otherTextOf(selected, optionValues), lent: false };
  return typeOther(view, selected, optionValues, single, text).value;
}

/**
 * What `otherTextOf` will say once `text` was written: a blank text is not in the array, and a
 * text that equals an option's value is that option. The editor's input keeps the text it
 * shows, so this is what it must expect back as the echo of its own edit.
 */
export function echoedOtherText(text: string, optionValues: readonly string[]): string {
  return isBlank(text) || optionValues.includes(text) ? "" : text;
}

/** The name of the free-text answer: the picker's label and the row's label (`Release timing: Another date`). */
export function otherEditorName(label: string, other: string, t: Translate): string {
  return label === "" ? other : t("editor.otherNamed", { name: label, other });
}
