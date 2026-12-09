/**
 * The title of a `Question` (the plugin's mix-in catalog) as a name, and when an input's own
 * label only repeats it. Used by the answer summary and the change-tracking labels (an input
 * without a label of its own is named by the title of the question it sits in) and by the
 * client (a label that repeats the title is not drawn a second time).
 *
 * No catalog JSON is imported here, so client code may import this.
 */
import type { ComponentDef } from "../a2ui/types";
import { evaluateString } from "../eval/evaluate";
import type { FunctionScope } from "../functions/types";
import { stripMarkdown } from "./markdown";

/** Whitespace, then the marks a question or label may end with (`:` `?` `.` `!`, also full width). */
const TRAILING_MARKS = /[\s:?.!：？．！。]+$/;

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The title of a `Question`: Markdown marks removed, on one line; empty when it has none. */
export function questionTitle(def: ComponentDef, scope: FunctionScope): string {
  if (def.title === undefined) return "";
  return oneLine(stripMarkdown(evaluateString(def.title, scope).value));
}

function comparable(text: string): string {
  return oneLine(stripMarkdown(text)).replace(TRAILING_MARKS, "").toLowerCase();
}

/**
 * Whether an input's label says nothing the question's title does not: the same words, after
 * Markdown marks, whitespace, letter case and a closing `:` or `?` are set aside. An empty
 * label or title never repeats anything.
 */
export function labelRepeatsTitle(label: string, title: string): boolean {
  const a = comparable(label);
  return a !== "" && a === comparable(title);
}
