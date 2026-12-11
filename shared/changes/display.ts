/**
 * The text a user would read for one property of a drawn component ("display text").
 * Change tracking compares these texts, not raw data paths: a value built with
 * `formatString`/`formatCurrency` changes when its inputs change, and two different raw
 * values that read the same are not a change.
 *
 * Used by the server (to detect changes) and by the client (to show "old -> new" next to a
 * component), so both sides must agree: keep this module free of platform code.
 */
import { inputProperties } from "../a2ui/catalogs";
import { attachmentText } from "../attachments";
import { getPathOf, isDataBinding } from "../a2ui/dynamic";
import { evaluateSafe, evaluateString } from "../eval/evaluate";
import type { ComponentDef } from "../a2ui/types";
import type { FunctionScope } from "../functions/types";
import { EMPTY, HIDDEN, NO, YES, type Shown } from "../i18n/text";
import { isJsonObject } from "../model/json";
import { resolvePath } from "../model/pointer";
import { stripMarkdown } from "../text/markdown";

/** Reads `a/0/b` inside a component definition; `undefined` when absent. */
export function readProp(def: ComponentDef, propPath: string): unknown {
  let current: unknown = def;
  for (const segment of propPath.split("/")) {
    if (Array.isArray(current)) current = current[Number(segment)];
    else if (isJsonObject(current)) current = Object.prototype.hasOwnProperty.call(current, segment) ? current[segment] : undefined;
    else return undefined;
  }
  return current;
}

/** Collapses whitespace so re-wrapped text is not a change. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Values of an input whose text must not be shown (basic catalog: TextField `obscured`). */
export function isMasked(def: ComponentDef, propPath: string): boolean {
  return propPath === "value" && def.variant === "obscured";
}

/**
 * Text for an evaluated value. Markdown markers are removed (a styling change is not a
 * value change). A list that selects from the component's `options` reads as the option
 * labels, as the user sees them; attachment references read as their file names.
 *
 * This is the canonical text: the same on the daemon and on every device, in every app
 * language ("Yes" / "No" for a boolean). It is what change tracking compares and hashes,
 * and it is never shown or stored as it is; see `shownValue` for that.
 */
export function formatDisplayValue(def: ComponentDef, propPath: string, value: unknown, scope: FunctionScope): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return normalizeText(stripMarkdown(value));
  // The references of an AttachmentInput or VoiceInput read as the file names (`voice.m4a (0:42)`).
  const attached = attachmentText(value);
  if (attached !== null) return attached;
  if (Array.isArray(value)) {
    const options = propPath === "value" && Array.isArray(def.options) ? def.options : [];
    return value
      .map((entry) => {
        const option = options.find((candidate) => isJsonObject(candidate) && candidate.value === entry);
        if (isJsonObject(option)) return normalizeText(stripMarkdown(evaluateString(option.label, scope).value)) || String(entry);
        return typeof entry === "string" ? entry : JSON.stringify(entry);
      })
      .join(", ");
  }
  return JSON.stringify(value);
}

/** The display text of `propPath` of `def` in `scope` (unmasked; see `isMasked`). */
export function displayText(def: ComponentDef, propPath: string, scope: FunctionScope): string {
  const raw = readProp(def, propPath);
  if (raw === undefined) return "";
  return formatDisplayValue(def, propPath, evaluateSafe(raw, scope).value, scope);
}

/**
 * What to show or store for an evaluated value whose canonical text is `text`. A masked
 * input never leaks, and where the plugin supplies the words (a boolean, an empty value) the
 * result is a token, which each device words in its own language. Text that a user typed or
 * an agent wrote is returned as it is, also when it reads "Yes" or "(empty)".
 */
export function shownValue(def: ComponentDef, propPath: string, value: unknown, text: string): Shown {
  if (isMasked(def, propPath)) return HIDDEN;
  if (typeof value === "boolean") return value ? YES : NO;
  return text === "" ? EMPTY : text;
}

/** The canonical text of `propPath` of `def` in `scope`, and what to show or store for it. */
export function displayValue(def: ComponentDef, propPath: string, scope: FunctionScope): { text: string; shown: Shown } {
  const raw = readProp(def, propPath);
  const value = raw === undefined ? undefined : evaluateSafe(raw, scope).value;
  const text = raw === undefined ? "" : formatDisplayValue(def, propPath, value, scope);
  return { text, shown: shownValue(def, propPath, value, text) };
}

/**
 * Absolute data path a property is bound to when it is a plain "@path" binding, else null.
 * An input component writes the user's edits to the paths its input properties are bound to
 * (`inputBindings`).
 */
export function boundDataPath(value: unknown, scopePath: string): string | null {
  if (!isDataBinding(value)) return null;
  try {
    return resolvePath(getPathOf(value), scopePath);
  } catch {
    return null;
  }
}

/** One property of a component through which the user's edits reach the data, and its absolute path. */
export interface InputBinding {
  prop: string;
  path: string;
}

/**
 * Where a component writes what the user enters: each of its input properties
 * (`inputProperties`: `value`, or `start` and `end` of a `DateRangeInput`) that is a plain
 * `@path` binding, with its absolute path. Empty for a component that writes nothing (a
 * `Text`, an input whose value is a literal or a call).
 */
export function inputBindings(def: ComponentDef, scopePath: string): InputBinding[] {
  const out: InputBinding[] = [];
  for (const prop of inputProperties(def.component)) {
    const path = boundDataPath(def[prop], scopePath);
    if (path !== null) out.push({ prop, path });
  }
  return out;
}
