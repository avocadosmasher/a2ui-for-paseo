/**
 * What the user still has to look at on a surface, read from the row (the server computes
 * and stores it; nothing here is client-only state): values the agent changed since the
 * last acknowledgement, notices, and fields where the agent's change met a user edit.
 *
 * Names, values and notices are kept as the row stores them: text, or codes for what the
 * plugin words itself (`shared/i18n/text.ts`). The components that draw them word the codes
 * in the app's language.
 */
import type { ComponentDef } from "../../shared/a2ui/types";
import { displayValue, inputBindings } from "../../shared/changes/display";
import { splitSlotKey } from "../../shared/changes/keys";
import type { FunctionScope } from "../../shared/functions/types";
import { upgradeLegacyLogEntry, upgradeLegacyNotices } from "../../shared/i18n/legacy";
import { EMPTY, HIDDEN, NO, YES, type Label, type Notice, type Shown } from "../../shared/i18n/text";
import type { JsonValue } from "../../shared/model/json";
import { deleteAt, getAt, setAt } from "../../shared/model/pointer";
import type { DraftEntry, PendingEntry, SurfaceRow } from "../../shared/protocol/timeline";
import type { LocalEdit } from "./outbox";

export interface NodeChange {
  /** Property of the component whose text changed, e.g. `text` or `options/1/label`. */
  propPath: string;
  entry: PendingEntry;
}

/** One unresolved conflict, ready to be listed (also when its field is not drawn). */
export interface ConflictItem {
  /** Data path of the edit; what `resolveConflict` takes. */
  path: string;
  label: Label;
  mine: Shown;
  theirs: Shown;
  /** No input for the field exists any more; acknowledging takes the agent's value. */
  orphan: boolean;
}

export interface ReviewInfo {
  /** Changed values by node key (`<componentId>@<scopePath>`). */
  changesByNode: ReadonlyMap<string, readonly NodeChange[]>;
  pending: readonly PendingEntry[];
  /** Conflicting drafts by data path; `base` is the agent's proposed value. */
  conflicts: Readonly<Record<string, DraftEntry>>;
  conflictCount: number;
  /** The same conflicts with their texts, in row order. */
  conflictItems: readonly ConflictItem[];
  notices: readonly Notice[];
  /** Something must be acknowledged with the acknowledge control. */
  needsAcknowledge: boolean;
  /** Submitting is paused (the server refuses it too). */
  required: boolean;
}

export const NO_REVIEW: ReviewInfo = {
  changesByNode: new Map(),
  pending: [],
  conflicts: {},
  conflictCount: 0,
  conflictItems: [],
  notices: [],
  needsAcknowledge: false,
  required: false,
};

const MAX_PLAIN_CHARS = 120;

/** A value as plain text, for rows whose conflicts carry no prepared texts. */
export function plainValueText(value: unknown): Shown {
  let text: string;
  if (value === null || value === undefined) text = "";
  else if (typeof value === "string") text = value.replace(/\s+/g, " ").trim();
  else if (typeof value === "boolean") return value ? YES : NO;
  else if (Array.isArray(value)) text = value.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry))).join(", ");
  else text = typeof value === "number" ? String(value) : JSON.stringify(value);
  if (text === "") return EMPTY;
  return text.length <= MAX_PLAIN_CHARS ? text : `${text.slice(0, MAX_PLAIN_CHARS - 1).trimEnd()}…`;
}

/**
 * What a path that holds a typed password reads as when a change line is compared and worded,
 * by data path (`undefined`: no value). Today the agent's value under each masked edit: of the
 * row's drafts (`DraftEntry.masked`, `base`) and of this device's unsaved edits (`LocalEdit.masked`,
 * the row's value under them). More entries (paths of submitted passwords) can be added here
 * without touching the components that read the map.
 */
export type MaskedBases = ReadonlyMap<string, JsonValue | undefined>;

export function maskedBasesOf(
  drafts: Readonly<Record<string, DraftEntry>>,
  rowModel: JsonValue | undefined,
  localEdits: readonly LocalEdit[],
): MaskedBases {
  const out = new Map<string, JsonValue | undefined>();
  for (const [path, entry] of Object.entries(drafts)) if (entry.masked === true) out.set(path, entry.base as JsonValue | undefined);
  for (const edit of localEdits) {
    if (edit.masked !== true || out.has(edit.path)) continue;
    let value: JsonValue | undefined;
    try {
      value = getAt(rowModel, edit.path);
    } catch {
      value = undefined;
    }
    out.set(edit.path, value);
  }
  return out;
}

/**
 * `scope` with every masked path reading its base (`MaskedBases`), as the server's `viewOf`
 * compares: a `Text` or a `Question` summary that reads a typed password then shows, in its
 * change line, what the agent wrote there, and a revert reads like the acknowledged text.
 */
export function withMaskedBases(scope: FunctionScope, bases: MaskedBases): FunctionScope {
  if (bases.size === 0) return scope;
  let model = scope.dataModel;
  for (const [path, base] of bases) {
    try {
      model = base === undefined ? deleteAt(model, path) : setAt(model, path, base);
    } catch {
      // The path does not fit the data; nothing reads it.
    }
  }
  return { ...scope, dataModel: model };
}

/**
 * Both sides of the conflict on the input `def` drawn in `scope`, as the input property bound to
 * `path` reads (`value`, or a `DateRangeInput`'s `start` or `end`): the user's (the data as
 * drawn) and the agent's proposal (`entry.base` at `path`). An edit typed
 * into an obscured field is hidden on both sides, whatever the field is now (the agent may
 * have made it a plain field in the same update).
 */
export function inlineConflictTexts(def: ComponentDef, scope: FunctionScope, path: string, entry: DraftEntry): { mine: Shown; theirs: Shown } {
  if (entry.masked === true) return { mine: HIDDEN, theirs: HIDDEN };
  const prop = inputBindings(def, scope.scopePath).find((binding) => binding.path === path)?.prop ?? "value";
  const mine = displayValue(def, prop, scope).shown;
  let model = scope.dataModel;
  try {
    model = setAt(scope.dataModel, path, (entry.base ?? null) as JsonValue);
  } catch {
    // Unwritable path: fall back to describing the current value.
  }
  return { mine, theirs: displayValue(def, prop, { ...scope, dataModel: model }).shown };
}

type ReviewRow = Pick<SurfaceRow, "pending" | "drafts" | "notices"> & Partial<Pick<SurfaceRow, "conflictInfo" | "dataModel">>;

export function reviewInfoOf(row: ReviewRow): ReviewInfo {
  const changesByNode = new Map<string, NodeChange[]>();
  const pending: PendingEntry[] = [];
  for (const [key, entry] of Object.entries(row.pending)) {
    const { node, propPath } = splitSlotKey(key);
    const list = changesByNode.get(node);
    if (list) list.push({ propPath, entry });
    else changesByNode.set(node, [{ propPath, entry }]);
    pending.push(entry);
  }
  const conflicts: Record<string, DraftEntry> = {};
  const conflictItems: ConflictItem[] = [];
  for (const [path, entry] of Object.entries(row.drafts)) {
    if (entry.conflict !== true) continue;
    conflicts[path] = entry;
    const info = row.conflictInfo?.[path];
    if (info) {
      conflictItems.push({ path, label: info.label, mine: info.mine, theirs: info.theirs, orphan: info.orphan === true });
      continue;
    }
    // An edit typed into an obscured field is never worded, also when the prepared texts are
    // gone (an old row, or trimmed to fit the row): neither side, since either may be it.
    if (entry.masked === true) {
      conflictItems.push({ path, label: path, mine: HIDDEN, theirs: HIDDEN, orphan: false });
      continue;
    }
    // A row written before conflicts carried their texts: say what the data holds.
    let mine: unknown;
    try {
      mine = getAt(row.dataModel as JsonValue | undefined, path);
    } catch {
      mine = undefined;
    }
    conflictItems.push({ path, label: path, mine: plainValueText(mine), theirs: plainValueText(entry.base), orphan: false });
  }
  const conflictCount = conflictItems.length;
  const needsAcknowledge = pending.length > 0 || row.notices.length > 0;
  if (!needsAcknowledge && conflictCount === 0) return NO_REVIEW;
  return {
    changesByNode,
    pending,
    conflicts,
    conflictCount,
    conflictItems,
    notices: row.notices,
    needsAcknowledge,
    required: true,
  };
}

/**
 * The row as the components read it: the change-tracking fields a row written before they
 * existed does not have are filled in, and the English wording of a row written before
 * stored wording became codes is turned into codes where that is certain
 * (`shared/i18n/legacy.ts`). The same object is returned when there is nothing to do.
 */
export function withRowDefaults(row: SurfaceRow): SurfaceRow {
  const loose = row as Partial<SurfaceRow>;
  const notices = upgradeLegacyNotices(loose.notices ?? []);
  const changeLog = loose.changeLog ?? { entries: [], omitted: 0 };
  let entries = changeLog.entries;
  const upgraded = entries.map(upgradeLegacyLogEntry);
  if (upgraded.some((entry, index) => entry !== entries[index])) entries = upgraded;
  const complete = loose.drafts && loose.pending && loose.notices && loose.changeLog && loose.lastSubmission !== undefined;
  if (complete && notices === loose.notices && entries === changeLog.entries) return row;
  return {
    ...row,
    drafts: loose.drafts ?? {},
    pending: loose.pending ?? {},
    notices,
    changeLog: entries === changeLog.entries ? changeLog : { ...changeLog, entries },
    lastSubmission: loose.lastSubmission ?? null,
  };
}
