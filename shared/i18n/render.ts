/**
 * Words the codes a row stores (`./text.ts`). One function per kind of stored wording, each
 * taking the translator to use: the app's on a device, `english` (the default) on the
 * server, so the agent reads the same English whatever language the user's devices show.
 *
 * Unknown codes (a row written by a newer version) get a general wording instead of an
 * error; plain strings (typed text, agent text, rows written before codes existed) are
 * returned as they are.
 */
import { english, type StoredKey, type StoredTranslate } from "./stored-en";
import {
  LABEL_SEPARATOR,
  copyableTextOf,
  isToken,
  makeLabel,
  shortenShown,
  type DroppedReason,
  type Label,
  type LabelPart,
  type Notice,
  type Shown,
  type Token,
} from "./text";

const PART_KEYS: Readonly<Record<string, StoredKey>> = {
  label: "stored.part.label",
  option: "stored.part.option",
  title: "stored.part.title",
  description: "stored.part.description",
  placeholder: "stored.part.placeholder",
  url: "stored.part.url",
  posterUrl: "stored.part.posterUrl",
  name: "stored.part.name",
  min: "stored.part.min",
  max: "stored.part.max",
  otherLabel: "stored.part.otherLabel",
  summary: "stored.part.summary",
  details: "stored.part.details",
  fontSize: "stored.part.fontSize",
  fontWeight: "stored.part.fontWeight",
  color: "stored.part.color",
  backgroundColor: "stored.part.backgroundColor",
  borderColor: "stored.part.borderColor",
  borderWidth: "stored.part.borderWidth",
  cornerRadius: "stored.part.cornerRadius",
  padding: "stored.part.padding",
  opacity: "stored.part.opacity",
  start: "stored.part.start",
  end: "stored.part.end",
};

const DROPPED_KEYS: Readonly<Record<DroppedReason, StoredKey>> = {
  "item-removed": "stored.notice.droppedItem",
  unmatched: "stored.notice.droppedUnmatched",
  "no-input": "stored.notice.droppedInput",
  "field-removed": "stored.notice.droppedField",
};

function numberOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

/** The name of a property of a component (`label`, `option`); unknown names stay as written. */
export function renderPartName(part: string, t: StoredTranslate = english): string {
  const key = Object.prototype.hasOwnProperty.call(PART_KEYS, part) ? PART_KEYS[part] : undefined;
  return key ? t(key) : part;
}

/** `1 added, 2 changed`: the kinds of layout change that happened, in a fixed order. */
export function renderLayoutParts(counts: Readonly<Record<string, unknown>>, t: StoredTranslate = english): string {
  const added = numberOf(counts.added);
  const removed = numberOf(counts.removed);
  const changed = numberOf(counts.changed);
  return [
    added ? t("stored.parts.added", { n: added }) : "",
    removed ? t("stored.parts.removed", { n: removed }) : "",
    changed ? t("stored.parts.changed", { n: changed }) : "",
  ]
    .filter(Boolean)
    .join(t("stored.parts.separator"));
}

function renderToken(token: Token, t: StoredTranslate): string {
  switch (token.t) {
    case "empty":
      return t("stored.token.empty");
    case "hidden":
      return t("stored.token.hidden");
    case "yes":
      return t("stored.token.yes");
    case "no":
      return t("stored.token.no");
    case "items":
      return t("stored.token.items", { count: numberOf(token.n) });
    case "layout":
      return t("stored.token.layout", {
        count: numberOf(token.added) + numberOf(token.removed) + numberOf(token.changed),
        parts: renderLayoutParts(token, t),
      });
    case "order":
      return t("stored.token.order");
    case "sends":
      return t("stored.token.sends");
    case "sendsNow":
      return t("stored.token.sendsNow");
    case "checks":
      return t("stored.token.checks");
    case "form":
      return t("stored.label.form");
    case "item":
      return t("stored.label.item", { n: numberOf(token.n) });
    case "part":
      return t("stored.label.part", { name: textOf(token.name), part: renderPartName(textOf(token.part), t) });
    default:
      return t("stored.token.unknown");
  }
}

/** A displayed value: somebody's text as it is, a token in the reader's language. */
export function renderShown(value: Shown | undefined, t: StoredTranslate = english): string {
  if (typeof value === "string") return value;
  return isToken(value) ? renderToken(value, t) : "";
}

export function renderLabelPart(part: LabelPart, t: StoredTranslate = english): string {
  return renderShown(part, t);
}

/** The name of a value, e.g. `2. CSV export › Note` or `Item 2 › Note`. */
export function renderLabel(label: Label | undefined, t: StoredTranslate = english): string {
  if (Array.isArray(label)) return label.map((part) => renderLabelPart(part, t)).join(LABEL_SEPARATOR);
  return typeof label === "string" ? label : "";
}

/**
 * A label whose English wording has at most `max` characters, cut where the plain string
 * was cut before labels had parts, so the lines the agent reads stay as they were and a
 * stored label stays bounded. Parts are kept while they fit. The part the limit falls in
 * keeps only its own text, cut: for `Price (label)` that is the name, and the words the
 * plugin adds to it go with the cut, as they did when the whole string was cut.
 */
export function shortenLabel(label: Label, max: number): Label {
  if (typeof label === "string") return shortenShown(label, max) as string;
  if (renderLabel(label).length <= max) return label;
  const kept: LabelPart[] = [];
  let used = 0;
  for (const part of label) {
    const room = max - used - (kept.length > 0 ? LABEL_SEPARATOR.length : 0);
    if (room < 2) break;
    const text = renderLabelPart(part);
    if (text.length <= room) {
      kept.push(part);
      used = max - room + text.length;
      continue;
    }
    const own = typeof part === "string" ? part : typeof part.name === "string" ? part.name : null;
    if (own !== null) kept.push(shortenShown(own, room));
    break;
  }
  return kept.length > 0 ? makeLabel(kept) : (shortenShown(renderLabel(label), max) as string);
}

/** One notice as a sentence. */
export function renderNotice(notice: Notice, t: StoredTranslate = english): string {
  if (typeof notice === "string") return notice;
  // Read loosely: the row may come from another version of the plugin.
  const data = notice as { code: string } & Record<string, unknown>;
  const name = renderLabel(data.label as Label | undefined, t);
  switch (data.code) {
    case "more":
      return t("stored.notice.more");
    case "unseen":
      return t("stored.notice.unseen");
    case "collapsed":
      return t(data.some === true ? "stored.notice.collapsedMore" : "stored.notice.collapsed", { count: numberOf(data.count) });
    case "list":
      return t("stored.notice.list", {
        name,
        from: t("stored.token.items", { count: numberOf(data.from) }),
        to: t("stored.token.items", { count: numberOf(data.to) }),
      });
    case "layout":
      return t("stored.notice.layout", { parts: renderLayoutParts(data, t) });
    case "action":
      return t("stored.notice.action", { name });
    case "checks":
      return t("stored.notice.checks", { name });
    case "order":
      return t("stored.notice.order", { name });
    case "dropped": {
      const reason = typeof data.reason === "string" && Object.prototype.hasOwnProperty.call(DROPPED_KEYS, data.reason) ? (data.reason as DroppedReason) : "field-removed";
      const sentence = t(DROPPED_KEYS[reason], { name, value: renderShown(data.mine as Shown | undefined, t) });
      // Rows written before the full text existed have neither field: the sentence as it was.
      const more: string[] = [sentence];
      if (data.part === true) more.push(t("stored.notice.droppedBeginning"));
      if (copyableTextOf(notice) !== null) more.push(t("stored.notice.droppedCopy"));
      return more.join(" ");
    }
    case "orphan":
      return t("stored.notice.orphan", {
        name,
        mine: renderShown(data.mine as Shown | undefined, t),
        theirs: renderShown(data.theirs as Shown | undefined, t),
      });
    default:
      return t("stored.notice.unknown");
  }
}

/** The fields of a change-log entry that make up its line. */
export interface LogLine {
  kind: string;
  label: Label;
  from: Shown;
  to: Shown;
}

/** One line for a log entry, e.g. `Price: 320,000원 → 345,000원`. */
export function renderLogEntry(entry: LogLine, t: StoredTranslate = english): string {
  const values = { name: renderLabel(entry.label, t), from: renderShown(entry.from, t), to: renderShown(entry.to, t) };
  if (entry.kind === "layout" || entry.kind === "action") return t("stored.log.plain", values);
  if (entry.kind === "dropped") return t("stored.log.dropped", values);
  if (entry.kind === "conflict") return t("stored.log.conflict", values);
  return t("stored.log.value", values);
}
