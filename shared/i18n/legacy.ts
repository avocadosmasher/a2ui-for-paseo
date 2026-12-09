/**
 * Rows written before stored wording became codes (`./text.ts`) hold English: notices are
 * sentences, the change log carries phrases such as "3 items", and the tokens of displayed
 * values are the strings "(empty)", "(hidden)", "Yes" and "No".
 *
 * Such rows stay valid and are drawn as they are. This module turns into codes only what is
 * certain to be the plugin's own wording, so that it follows the app's language too:
 *
 * - a notice is always a sentence the plugin wrote. The sentences without a quoted value,
 *   and those that name one list or one component, are recognised by their fixed English
 *   text. The two that quote a label AND a value (a removed edit, a conflict on a removed
 *   field) are left as sentences: where the label ends cannot be told for certain;
 * - in a change-log entry of kind `list`, `layout` or `action`, the `from` / `to` sides and
 *   the label "Form layout" are the plugin's wording, whatever they say.
 *
 * The displayed values of old rows ("(empty)", "Yes", ...) are NOT touched: in a row they
 * are indistinguishable from the same text typed by a user, and typed text is never
 * translated. They keep reading in English until the form is changed again.
 *
 * The regular expressions here read rows of one fixed earlier version. Nothing written by
 * the current version is recognised by its text.
 */
import { CHECKS, FORM_LABEL, ORDER, SENDS, SENDS_NOW, itemsToken, layoutToken, type Label, type Notice, type Shown } from "./text";

/** What a row written before tokens were codes holds for the value of an `obscured` input. */
export const LEGACY_HIDDEN_TEXT = "(hidden)";

const MORE = "More changes were made; check the whole form.";
const UNSEEN = "The agent changed this form after a device had started to show it. Check the whole form before you answer.";
const COLLAPSED = /^(\d+) (more )?values? changed and (?:is|are) not marked one by one\. Check the whole form before you acknowledge\.$/;
const LAYOUT = /^The agent changed the form layout: (.+)\.$/;
const LAYOUT_PART = /^(\d+) (added|removed|changed)$/;
const LIST = /^(.*): (\d+) items? → (\d+) items?\.$/;
const ORDER_NOTICE = /^(.*): the agent changed the order of the items\.$/;
const ACTION = /^The agent changed what “(.*)” sends or does when pressed\.$/;
const CHECKS_NOTICE = /^The agent changed the checks on “(.*)”\.$/;

function layoutCounts(parts: string): { added: number; removed: number; changed: number } | null {
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const part of parts.split(", ")) {
    const match = LAYOUT_PART.exec(part);
    if (!match) return null;
    counts[match[2] as keyof typeof counts] = Number(match[1]);
  }
  return counts;
}

/** The code of a notice an earlier version stored as a sentence; other values are returned as they are. */
export function upgradeLegacyNotice(notice: Notice): Notice {
  if (typeof notice !== "string") return notice;
  if (notice === MORE) return { code: "more" };
  if (notice === UNSEEN) return { code: "unseen" };
  let match = COLLAPSED.exec(notice);
  if (match) return { code: "collapsed", count: Number(match[1]), some: match[2] !== undefined };
  match = LAYOUT.exec(notice);
  if (match) {
    const counts = layoutCounts(match[1]!);
    if (counts) return { code: "layout", ...counts };
  }
  match = LIST.exec(notice);
  if (match) return { code: "list", label: match[1]!, from: Number(match[2]), to: Number(match[3]) };
  match = ORDER_NOTICE.exec(notice);
  if (match) return { code: "order", label: match[1]! };
  match = ACTION.exec(notice);
  if (match) return { code: "action", label: match[1]! };
  match = CHECKS_NOTICE.exec(notice);
  if (match) return { code: "checks", label: match[1]! };
  return notice;
}

/** `notices` with the sentences of an earlier version as codes; the same array when there are none. */
export function upgradeLegacyNotices(notices: Notice[]): Notice[] {
  if (!notices.some((notice) => typeof notice === "string")) return notices;
  const upgraded = notices.map(upgradeLegacyNotice);
  return upgraded.some((notice, index) => notice !== notices[index]) ? upgraded : notices;
}

const ITEMS = /^(\d+) items?$/;
const LAYOUT_SUMMARY = /^\d+ parts? of the form changed \((.+)\)$/;
const PHRASES: Readonly<Record<string, Shown>> = {
  "the order of the items changed": ORDER,
  "what it sends or does when pressed was changed": SENDS,
  "it now sends or does something when pressed": SENDS_NOW,
  "its checks were changed": CHECKS,
};

function upgradeSide(text: Shown): Shown {
  if (typeof text !== "string") return text;
  if (Object.prototype.hasOwnProperty.call(PHRASES, text)) return PHRASES[text]!;
  const items = ITEMS.exec(text);
  if (items) return itemsToken(Number(items[1]));
  const summary = LAYOUT_SUMMARY.exec(text);
  const counts = summary ? layoutCounts(summary[1]!) : null;
  return counts ? layoutToken(counts.added, counts.removed, counts.changed) : text;
}

interface LogSides {
  kind: string;
  label: Label;
  from: Shown;
  to: Shown;
}

/**
 * A change-log entry with the phrases of an earlier version as tokens. Only entries whose
 * sides are the plugin's own wording (`list`, `layout`, `action`) are looked at; the same
 * object is returned when nothing changes.
 */
export function upgradeLegacyLogEntry<Entry extends LogSides>(entry: Entry): Entry {
  if (entry.kind !== "list" && entry.kind !== "layout" && entry.kind !== "action") return entry;
  const label = entry.kind === "layout" && entry.label === "Form layout" ? FORM_LABEL : entry.label;
  const from = upgradeSide(entry.from);
  const to = upgradeSide(entry.to);
  return label === entry.label && from === entry.from && to === entry.to ? entry : { ...entry, label, from, to };
}
