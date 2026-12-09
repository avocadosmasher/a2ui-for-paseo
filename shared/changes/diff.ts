/**
 * Change tracking between what the user last acknowledged and what the form shows now.
 *
 * Model. No full "acknowledged view" is stored. `pending` holds one entry per slot whose
 * text differs from the text the user last acknowledged, with that acknowledged text
 * (`from`, shortened, and `fromHash`, a 128-bit digest of the full text, to notice a
 * revert). For every slot NOT in `pending`, the current text is by definition the
 * acknowledged one. The two views of an update are compared as full texts, never by hash.
 * So when an agent update turns view `before` into `after`:
 *
 *   slot changed, not pending        -> pending, from = text in `before`
 *   slot changed, already pending    -> stays pending with its old `from` (intermediate
 *                                       values are skipped: 320 -> 345 -> 360 shows 320 -> 360)
 *   slot changed back to its `from`  -> no longer pending (nothing to acknowledge)
 *   acknowledge                      -> pending = {} (everything shown is acknowledged)
 *
 * Every step is also written to the change log, including the skipped intermediate ones.
 *
 * What cannot be shown per value becomes a notice that must be acknowledged as well:
 * components added, removed, retyped or moved ("layout"), and template lists whose number
 * of items changed. Values inside such a list are not compared one by one (an inserted
 * item shifts every later item, which would highlight the whole list). A changed `action`
 * or `@checks` (what a button sends, what a field requires) is a notice too: the user must
 * know that the same button now does something else.
 *
 * When the agent replaced a list, the caller first moves the "before" view and the pending
 * entries to where each item is now (`rebaseView`, `rebasePending`), so an item is compared
 * with itself and not with whatever took its position.
 *
 * Nothing here writes a sentence. Notices are codes and the sides of a log line are tokens
 * wherever the plugin supplies the words (`shared/i18n/text.ts`); each device words them in
 * its own language, and `formatLogEntry` words a log line in English for the agent.
 *
 * All functions are pure.
 */
import { renderLogEntry, shortenLabel } from "../i18n/render";
import {
  CHECKS,
  FORM_LABEL,
  SENDS,
  SENDS_NOW,
  isNoticeOf,
  itemsToken,
  layoutToken,
  shortenShown,
  type Label,
  type Notice,
  type Shown,
} from "../i18n/text";
import type { ChangeLog, ChangeLogEntry, PendingEntry } from "../protocol/timeline";
import { shorten } from "./display";
import { digestText, matchesHash, stableJson } from "./hash";
import { nodeKey, slotKey, splitSlotKey } from "./keys";
import { MAX_FROM_CHARS, MAX_LOG_ENTRIES, MAX_LOG_TEXT_CHARS, MAX_NOTICES } from "./limits";
import type { View } from "./view";

export interface ChangeState {
  pending: Record<string, PendingEntry>;
  notices: Notice[];
  changeLog: ChangeLog;
}

export const EMPTY_CHANGE_LOG: ChangeLog = { entries: [], omitted: 0 };

export function emptyChangeState(): ChangeState {
  return { pending: {}, notices: [], changeLog: EMPTY_CHANGE_LOG };
}

export interface ChangeStamp {
  revision: number;
  at: string;
}

export function logEntry(
  kind: ChangeLogEntry["kind"],
  label: Label,
  from: Shown,
  to: Shown,
  stamp: ChangeStamp,
): ChangeLogEntry {
  return {
    kind,
    label: shortenLabel(label, MAX_LOG_TEXT_CHARS),
    from: shortenShown(from, MAX_LOG_TEXT_CHARS),
    to: shortenShown(to, MAX_LOG_TEXT_CHARS),
    revision: stamp.revision,
    at: stamp.at,
  };
}

/** Appends entries, keeping the newest `max` and counting the rest. */
export function appendLog(log: ChangeLog, entries: readonly ChangeLogEntry[], max = MAX_LOG_ENTRIES): ChangeLog {
  if (entries.length === 0) return log;
  const all = [...log.entries, ...entries];
  const dropped = Math.max(0, all.length - max);
  return { entries: dropped ? all.slice(dropped) : all, omitted: log.omitted + dropped };
}

/** Adds notices without repeating one; beyond `max` the last one says that more exist. */
export function addNotices(current: readonly Notice[], added: readonly Notice[], max = MAX_NOTICES): Notice[] {
  const out = current.filter((notice) => !isNoticeOf(notice, "more"));
  let overflow = out.length !== current.length;
  // Two notices are the same when they say the same: same code, same values.
  const known = new Set(out.map(stableJson));
  for (const notice of added) {
    const key = stableJson(notice);
    if (known.has(key)) continue;
    if (out.length >= max - 1) overflow = true;
    else {
      out.push(notice);
      known.add(key);
    }
  }
  if (overflow) out.push({ code: "more" });
  return out;
}

/**
 * One line for a log entry in English, e.g. `Price: 320,000원 → 345,000원`: the agent is told
 * about changes in English whatever the user's app shows. A device words the entry in its
 * own language with `renderLogEntry` and its translator.
 */
export function formatLogEntry(entry: Pick<ChangeLogEntry, "kind" | "label" | "from" | "to">): string {
  return renderLogEntry(entry);
}

/** Applies one agent update (`before` -> `after`) to the tracked changes. */
export function applyAgentChange(state: ChangeState, before: View, after: View, stamp: ChangeStamp): ChangeState {
  const entries: ChangeLogEntry[] = [];
  const notices: Notice[] = [];

  // Lists whose item count changed; their contents are not compared value by value.
  const resized = new Set<string>();
  for (const [key, list] of after.lists) {
    const old = before.lists.get(key);
    if (!old || old.count === list.count) continue;
    resized.add(key);
    // A list inside another resized list is covered by the outer one.
    if (list.lists.some((outer) => resized.has(outer))) continue;
    entries.push(logEntry("list", list.label, itemsToken(old.count), itemsToken(list.count), stamp));
    notices.push({ code: "list", label: list.label, from: old.count, to: list.count });
  }
  const inResized = (lists: readonly string[]) => lists.some((key) => resized.has(key));

  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const [key, node] of after.nodes) {
    if (inResized(node.lists)) continue;
    const old = before.nodes.get(key);
    if (!old) added += 1;
    else if (old.signature !== node.signature) changed += 1;
  }
  for (const [key, node] of before.nodes) {
    if (!after.nodes.has(key) && !inResized(node.lists)) removed += 1;
  }
  if (added + removed + changed > 0) {
    entries.push(logEntry("layout", FORM_LABEL, "", layoutToken(added, removed, changed), stamp));
    notices.push({ code: "layout", added, removed, changed });
  }

  const pending: Record<string, PendingEntry> = {};
  for (const [key, entry] of Object.entries(state.pending)) {
    const slot = after.slots.get(key);
    // A slot that is gone or sits in a resized list cannot be shown; the notice covers it.
    if (slot && !inResized(slot.lists)) pending[key] = entry;
  }
  for (const [key, slot] of after.slots) {
    if (inResized(slot.lists)) continue;
    const old = before.slots.get(key);
    if (!old || old.text === slot.text) continue;
    entries.push(logEntry("value", slot.label, old.shown, slot.shown, stamp));
    const tracked = pending[key];
    if (!tracked) {
      pending[key] = {
        label: shortenLabel(slot.label, MAX_LOG_TEXT_CHARS),
        from: shortenShown(old.shown, MAX_FROM_CHARS),
        fromHash: digestText(old.text),
        ...(slot.path ? { path: slot.path } : {}),
      };
    } else if (matchesHash(slot.text, tracked.fromHash)) {
      delete pending[key];
    }
  }

  // What a component sends or requires, compared as written (both definitions are in memory).
  const drawn = new Set([...after.nodes.values()].map((node) => node.componentId));
  const named = (label: string) => shorten(label, MAX_LOG_TEXT_CHARS);
  for (const [id, old] of before.behaviours) {
    if (!drawn.has(id)) continue; // A removed component is a layout change.
    const now = after.behaviours.get(id);
    if (old.action !== (now?.action ?? "")) {
      entries.push(logEntry("action", old.label, "", SENDS, stamp));
      notices.push({ code: "action", label: named(now?.label ?? old.label) });
    }
    if (old.checks !== (now?.checks ?? "")) {
      entries.push(logEntry("action", old.label, "", CHECKS, stamp));
      notices.push({ code: "checks", label: named(now?.label ?? old.label) });
    }
  }
  const drawnBefore = new Set([...before.nodes.values()].map((node) => node.componentId));
  for (const [id, now] of after.behaviours) {
    // Drawn before without an action or checks, and has them now.
    if (before.behaviours.has(id) || !drawnBefore.has(id)) continue;
    if (now.action) {
      entries.push(logEntry("action", now.label, "", SENDS_NOW, stamp));
      notices.push({ code: "action", label: named(now.label) });
    }
    if (now.checks) {
      entries.push(logEntry("action", now.label, "", CHECKS, stamp));
      notices.push({ code: "checks", label: named(now.label) });
    }
  }

  return {
    pending,
    notices: addNotices(state.notices, notices),
    changeLog: appendLog(state.changeLog, entries),
  };
}

/**
 * After user edits: an input the user overwrote is no longer an unseen agent change, and a
 * slot that reads like its acknowledged text again (or is gone) has nothing to acknowledge.
 */
export function prunePending(
  pending: Record<string, PendingEntry>,
  view: View,
  editedPaths: ReadonlySet<string> = new Set(),
): Record<string, PendingEntry> {
  const out: Record<string, PendingEntry> = {};
  for (const [key, entry] of Object.entries(pending)) {
    if (entry.path !== undefined && editedPaths.has(entry.path)) continue;
    const slot = view.slots.get(key);
    if (!slot || matchesHash(slot.text, entry.fromHash)) continue;
    out[key] = entry;
  }
  return out;
}

/**
 * Pending entries moved to where their list item is now (see `./rebase.ts`). An entry whose
 * item is gone or cannot be told apart is dropped; the list then raises a notice of its own.
 */
export function rebasePending(
  pending: Record<string, PendingEntry>,
  mapScope: (path: string) => string | null,
): Record<string, PendingEntry> {
  const out: Record<string, PendingEntry> = {};
  for (const [key, entry] of Object.entries(pending)) {
    const { node, propPath } = splitSlotKey(key);
    const at = node.indexOf("@");
    if (at < 0) {
      out[key] = entry;
      continue;
    }
    const scope = node.slice(at + 1);
    const movedScope = scope === "/" ? "/" : mapScope(scope);
    if (movedScope === null) continue;
    let path = entry.path;
    if (path !== undefined) {
      const movedPath = mapScope(path);
      if (movedPath === null) continue;
      path = movedPath;
    }
    out[slotKey(nodeKey(node.slice(0, at), movedScope), propPath)] = { ...entry, ...(path !== undefined ? { path } : {}) };
  }
  return out;
}
