/**
 * Wording the plugin makes itself, in a form that carries no language.
 *
 * A timeline row is drawn on every device, each in its own language, and it is the stored
 * record of a form. A sentence written into a row could never be translated, so wherever the
 * plugin (not the user, not the agent) supplies the words, the row holds a code with its
 * values instead, and each device words it when it draws it (`./render.ts`):
 *
 * - `Token`: a short piece, e.g. `{ t: "empty" }` for a value with no text;
 * - `Shown`: a displayed value: text someone typed or an agent wrote (a plain string, never
 *   translated), or a token;
 * - `Label`: the name of a value: a plain string, or parts when one of them is a token
 *   (`Item 2`, `Price (label)`);
 * - `Notice`: a whole sentence for the user, as `{ code, ...values }`.
 *
 * A plain string is therefore always somebody's own text. A user who types "(empty)" or
 * "Yes" gets exactly that back in every language, because typed text is never a token.
 *
 * Rows written before these codes existed hold English sentences and English tokens as
 * plain strings; they are read as they are (`./legacy.ts`).
 */

export interface Token {
  /** Which wording this is; see the constructors below and `renderToken`. */
  readonly t: string;
  readonly [value: string]: string | number;
}

export type Shown = string | Token;
export type LabelPart = string | Token;
export type Label = string | LabelPart[];

/** Between the heading of a list item and the name of a value inside it. */
export const LABEL_SEPARATOR = " › ";

export function isToken(value: unknown): value is Token {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { t?: unknown }).t === "string";
}

export function isShown(value: unknown): value is Shown {
  return typeof value === "string" || isToken(value);
}

export function isLabel(value: unknown): value is Label {
  return typeof value === "string" || (Array.isArray(value) && value.every(isShown));
}

// Displayed values.
/** A value with no text (so "old → new" never has an empty side). */
export const EMPTY: Token = { t: "empty" };
/** Instead of the text of an `obscured` input. */
export const HIDDEN: Token = { t: "hidden" };
export const YES: Token = { t: "yes" };
export const NO: Token = { t: "no" };

export function isTokenOf(value: unknown, t: string): boolean {
  return isToken(value) && value.t === t;
}

// Change-log wording.
/** `3 items` */
export const itemsToken = (n: number): Token => ({ t: "items", n });
/** `3 parts of the form changed (1 added, 2 changed)` */
export const layoutToken = (added: number, removed: number, changed: number): Token => ({ t: "layout", added, removed, changed });
export const ORDER: Token = { t: "order" };
/** What a component sends or does when pressed was changed. */
export const SENDS: Token = { t: "sends" };
/** A component that did nothing now sends or does something. */
export const SENDS_NOW: Token = { t: "sendsNow" };
export const CHECKS: Token = { t: "checks" };

// Label parts.
/** The label of the change-log line about the layout of the whole form. */
export const FORM_LABEL: Label = [{ t: "form" }];
/** Heading of a list item that has no text of its own: `Item 2`. */
export const itemToken = (n: number): Token => ({ t: "item", n });
/** A property of a named value other than its main text: `Price (label)`. */
export const partToken = (name: string, part: string): Token => ({ t: "part", name, part });

/** A label from its parts: one string when every part is plain text, else the parts. */
export function makeLabel(parts: readonly LabelPart[]): Label {
  return parts.every((part) => typeof part === "string") ? parts.join(LABEL_SEPARATOR) : [...parts];
}

function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** A displayed value cut to `max` characters; a token is already short. */
export function shortenShown(value: Shown, max: number): Shown {
  return typeof value === "string" ? cut(value, max) : value;
}

/**
 * `text` cut to at most `max` UTF-16 units, exactly: no ellipsis, no trimming, and never in
 * the middle of a surrogate pair. For text the user may want back as they typed it.
 */
export function cutExact(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = Math.max(0, max);
  const last = end > 0 ? text.charCodeAt(end - 1) : 0;
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end);
}

// `shortenLabel` lives in `./render.ts`: a label is cut by the length of its wording.

export type DroppedReason = "item-removed" | "unmatched" | "no-input" | "field-removed";

/** One sentence for the user under the form, acknowledged like a changed value. */
export type NoticeCode =
  /** More notices exist than are kept. */
  | { code: "more" }
  /** The form changed after a device began to show it, and what it showed is not known. */
  | { code: "unseen" }
  /** `count` changed values are not marked one by one (`some`: others are). */
  | { code: "collapsed"; count: number; some: boolean }
  /** A template list has more or fewer items. */
  | { code: "list"; label: string; from: number; to: number }
  | { code: "layout"; added: number; removed: number; changed: number }
  /** What a component sends or does when pressed was changed. */
  | { code: "action"; label: string }
  | { code: "checks"; label: string }
  /** The items of a list were reordered. */
  | { code: "order"; label: string }
  /**
   * An edit of the user was removed. `mine` is the short quote (what the agent's change log
   * and the sentence show). `full` is what the user typed, exactly (line breaks and spaces
   * kept), so that a long note can be copied before the notice is acknowledged; it is absent
   * when the quote already is the whole text, for an `obscured` input and for anything that
   * is not typed text. `part` says that the text a device can show is only the beginning of
   * what was typed: `full` was cut at its limit, or was dropped to fit the row
   * (`shared/changes/budget.ts`).
   */
  | { code: "dropped"; reason: DroppedReason; label: Label; mine: Shown; full?: string; part?: boolean }
  /** A conflict on a field that has no input any more; `path` is the data path of the edit. */
  | { code: "orphan"; path: string; label: Label; mine: Shown; theirs: Shown };

/** A notice of a row written before notices were codes: an English sentence, shown as it is. */
export type LegacyNotice = string;
export type Notice = LegacyNotice | NoticeCode;

export function isNotice(value: unknown): value is Notice {
  if (typeof value === "string") return true;
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { code?: unknown }).code === "string";
}

export function isNoticeOf<Code extends NoticeCode["code"]>(notice: Notice, code: Code): notice is Extract<NoticeCode, { code: Code }> {
  return typeof notice !== "string" && notice.code === code;
}

/**
 * The text the user typed, in full, that a notice carries for copying; null for every other
 * notice, for a dropped edit without it (rows written before it existed) and for anything
 * that is not text. Read loosely: the row may come from another version.
 */
export function copyableTextOf(notice: Notice): string | null {
  if (typeof notice === "string" || notice.code !== "dropped") return null;
  const full = (notice as { full?: unknown }).full;
  return typeof full === "string" && full !== "" ? full : null;
}
