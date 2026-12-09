/**
 * Change tracking on the server: plans agent updates and user edits on a record using the
 * pure functions in `shared/changes/`. Everything the clients show (highlighted values,
 * conflicts, notices, the change log) is computed here and stored in the row.
 *
 * Nothing here changes a record. Every function returns the NEXT record as a copy; the
 * caller commits it with `commitRecord`, which writes the row first. A plan that cannot be
 * stored therefore leaves no trace.
 */
import type { ComponentDef, SurfaceMessage } from "../../shared/a2ui/types";
import {
  addNotices,
  appendLog,
  applyAgentChange,
  logEntry,
  prunePending,
  rebasePending,
  type ChangeStamp,
} from "../../shared/changes/diff";
import { formatDisplayValue, isMasked, shownValue } from "../../shared/changes/display";
import {
  agentModelOf,
  applyUserOps,
  reconcileDrafts,
  resolveConflict,
  type DraftConflict,
  type Drafts,
  type DroppedDraft,
} from "../../shared/changes/drafts";
import { stableJson } from "../../shared/changes/hash";
import { MAX_DROPPED_TEXT_CHARS, MAX_LOG_TEXT_CHARS } from "../../shared/changes/limits";
import { createRebaser, type RebaseStep } from "../../shared/changes/rebase";
import { computeView, inputPaths, rebaseView, slotForPath, slotTextWith, type View, type ViewSlot } from "../../shared/changes/view";
import { createScope } from "../../shared/eval/evaluate";
import { errorMessage } from "../../shared/eval/errors";
import { FUNCTIONS } from "../../shared/functions/registry";
import { LEGACY_HIDDEN_TEXT } from "../../shared/i18n/legacy";
import { renderNotice, shortenLabel } from "../../shared/i18n/render";
import {
  HIDDEN,
  ORDER,
  cutExact,
  isNoticeOf,
  isTokenOf,
  shortenShown,
  type DroppedReason,
  type Label,
  type Notice,
  type NoticeCode,
  type Shown,
} from "../../shared/i18n/text";
import type { JsonValue } from "../../shared/model/json";
import { childPointer, deleteAt, getAt, normalizePointer, parsePointer, setAt } from "../../shared/model/pointer";
import type { DraftOp, SurfaceRpcResult } from "../../shared/protocol/rpc";
import type { ChangeLogEntry, ClearAtUpdate, ConflictInfo } from "../../shared/protocol/timeline";
import { applyMessages, messageType } from "../../shared/surface/reducer";
import type { SurfaceState } from "../../shared/surface/state";
import { MAX_UNSEEN_HISTORY, type SurfaceRecord } from "./record";

/** Characters of a user's value quoted in a notice (so a dropped edit can be typed again). */
const MAX_QUOTED_CHARS = 120;

/** The form changed after a device began to show it, and what it showed is not known any more. */
const UNSEEN_UPDATE_NOTICE: Notice = { code: "unseen" };

interface Described {
  label: Label;
  mine: Shown;
  theirs: Shown;
  /**
   * The value is text the user typed into a `TextField` that is not `obscured`: the only
   * kind of value whose full text a removed edit may keep. False when the component is not
   * known (a field the agent replaced before the edit arrived), as it may have been hidden.
   */
  typed: boolean;
}

const isTypedText = (def: ComponentDef | undefined): boolean => def !== undefined && def.component === "TextField" && !isMasked(def, "value");

/** The form as it was before, for naming a field that is no longer an input. */
interface Earlier {
  state: SurfaceState;
  view: View;
  path: string;
}

function inputSlot(view: View, path: string): ViewSlot | null {
  const slot = slotForPath(view, path);
  return slot && slot.propPath === "value" ? slot : null;
}

/**
 * Label and both sides of a conflict (or dropped edit) as the field would show them.
 * `masked`: the edit came from an `obscured` input (the device said so: `DraftOp.masked`,
 * remembered in `DraftEntry.masked`). Then neither side is ever worded as text, whatever
 * component the path is bound to now: the server may no longer have the input to ask.
 */
function describeConflict(
  state: SurfaceState,
  view: View,
  conflict: { path: string; mine: JsonValue | undefined; theirs?: JsonValue },
  earlier?: Earlier,
  known?: ConflictInfo,
  masked = false,
): Described {
  const text = describeFields(state, view, conflict, earlier, known);
  return masked ? { ...text, mine: HIDDEN, theirs: HIDDEN, typed: false } : text;
}

function describeFields(
  state: SurfaceState,
  view: View,
  conflict: { path: string; mine: JsonValue | undefined; theirs?: JsonValue },
  earlier?: Earlier,
  known?: ConflictInfo,
): Described {
  const slot = inputSlot(view, conflict.path);
  if (slot) {
    return {
      label: slot.label,
      mine: slotTextWith(state, FUNCTIONS, slot, conflict.path, conflict.mine),
      theirs: slotTextWith(state, FUNCTIONS, slot, conflict.path, conflict.theirs),
      typed: isTypedText(state.components[slot.componentId]),
    };
  }
  // No input shows the path now: describe it as the input that used to.
  const old = earlier ? inputSlot(earlier.view, earlier.path) : null;
  const oldDef = old && earlier ? earlier.state.components[old.componentId] : undefined;
  const other = old ? null : slotForPath(view, conflict.path);
  if (!oldDef && other) {
    return {
      label: known?.label ?? other.label,
      mine: slotTextWith(state, FUNCTIONS, other, conflict.path, conflict.mine),
      theirs: slotTextWith(state, FUNCTIONS, other, conflict.path, conflict.theirs),
      typed: isTypedText(state.components[other.componentId]),
    };
  }
  const def = oldDef ?? { id: "", component: "" };
  // A value that was hidden stays hidden (also one a row of an earlier version names in English).
  const hidden = (oldDef !== undefined && isMasked(oldDef, "value")) || isTokenOf(known?.mine, "hidden") || known?.mine === LEGACY_HIDDEN_TEXT;
  const scope = createScope(state.dataModel, FUNCTIONS);
  const plain = (value: JsonValue | undefined): Shown =>
    hidden ? HIDDEN : shownValue({ id: "", component: "" }, "", value, formatDisplayValue(def, oldDef ? "value" : "", value, scope));
  return {
    label: old?.label ?? known?.label ?? conflict.path,
    mine: plain(conflict.mine),
    theirs: plain(conflict.theirs),
    // `hidden` is also what an earlier version stored for a masked value.
    typed: !hidden && isTypedText(oldDef),
  };
}

/**
 * The view that agent changes are compared in: `computeView(state)`, except that no slot reads
 * what the user typed into an obscured field and has not sent. Every component that reads the
 * path of a masked edit (`DraftEntry.masked`: a `Text` or a `Question` summary bound to it, the
 * obscured input itself) reads the agent's own value under it (the edit's `base`), as if the
 * user had not typed. Otherwise a change of such a component (or of the field once it is no
 * longer obscured) would quote the password in `pending`, the change log and the prompt that
 * lists the acknowledged changes. A submitted password is set back before the agent's next
 * update is compared (`clearSubmittedPasswords`). The data model itself is not changed here.
 */
function viewOf(state: SurfaceState, drafts: Drafts): View {
  let model = state.dataModel;
  let changed = false;
  for (const [path, entry] of Object.entries(drafts)) {
    if (entry.masked !== true) continue;
    try {
      model = entry.base === undefined ? deleteAt(model, path) : setAt(model, path, entry.base as JsonValue);
      changed = true;
    } catch {
      // The path does not fit the data any more; nothing reads it.
    }
  }
  return computeView(changed ? { ...state, dataModel: model } : state, FUNCTIONS);
}

/** Whether the input bound to `path` in `view` is an obscured TextField. */
function obscuredInputAt(state: SurfaceState, view: View, path: string): boolean {
  const slot = inputSlot(view, path);
  const def = slot ? state.components[slot.componentId] : undefined;
  return def !== undefined && isMasked(def, "value");
}

/** The bindings of the obscured TextFields drawn now. */
function obscuredBindings(state: SurfaceState): string[] {
  const out: string[] = [];
  for (const slot of computeView(state, FUNCTIONS).slots.values()) {
    if (slot.propPath !== "value" || slot.path === null) continue;
    const def = state.components[slot.componentId];
    if (def && isMasked(def, "value")) out.push(slot.path);
  }
  return out;
}

/**
 * What a submit records about the passwords it sends (`SurfaceRecord.clearAtUpdate`): every
 * edit that was typed into an obscured input (flagged `masked`, or at or around the binding of
 * an obscured TextField drawn now: an older device sends no flag), by path, with the agent's
 * own value under it (the edit's `base`). Never the user's value. An entry recorded by an
 * earlier submit and not yet cleared is kept: the base of an edit typed after "Edit again" is
 * the password sent before, and the agent's own value is the older one.
 *
 * `hidden` is every path the answer summary hides: these, and the obscured bindings.
 */
export function passwordsAtSubmit(record: SurfaceRecord): { entries: ClearAtUpdate; hidden: string[]; model: JsonValue } {
  const bindings = obscuredBindings(record.state);
  const entries: ClearAtUpdate = { ...(record.clearAtUpdate ?? {}) };
  for (const [path, entry] of Object.entries(record.drafts)) {
    // An edit without the flag (an older device) counts only at the exact path an obscured
    // TextField writes: a choice bound to an array that holds the password is not one.
    if (entry.masked !== true && !bindings.includes(path)) continue;
    if (Object.prototype.hasOwnProperty.call(entries, path)) continue;
    entries[path] = entry.base === undefined ? {} : { base: entry.base as JsonValue };
  }
  return { entries, hidden: [...new Set([...Object.keys(entries), ...bindings])].sort(), model: maskedModel(record.state.dataModel, entries) };
}

const depthOf = (path: string) => parsePointer(path).length;

/** `model` with each entry's path reading the agent's value there (deepest first). */
function maskedModel(model: JsonValue, entries: ClearAtUpdate): JsonValue {
  let out = model;
  for (const path of Object.keys(entries).sort((a, b) => depthOf(b) - depthOf(a))) {
    const base = entries[path]!.base;
    try {
      out = base === undefined ? deleteAt(out, path) : setAt(out, path, base);
    } catch {
      // The path no longer fits the data.
    }
  }
  return out;
}

function valueAt(model: JsonValue, path: string): JsonValue | undefined {
  try {
    return getAt(model, path);
  } catch {
    return undefined;
  }
}

/**
 * The record with every submitted password still in its data set back to the agent's own
 * value (or its path deleted when the agent had none), and nothing left to clear; null when
 * there is nothing to clear. Called before the agent's next update or reopen of the form is
 * validated or applied, so no check, comparison or text sees the password. It is not a
 * change: nothing is compared, noted or logged.
 *
 * Edits the user made since ("Edit again") may overlap a cleared path (a choice bound to the
 * array that holds the password, or a new password typed below a cleared object), so the
 * state is rebuilt rather than patched:
 * 1. the agent's model (every edit replayed out) with each entry set back, deepest first, is
 *    the clean agent model;
 * 2. the form keeps every edit, except that a cleared path the user has not changed since
 *    (it reads the same with and without the edits, i.e. still the submitted password) is set
 *    back there too;
 * 3. each edit's base is read from the clean agent model, so no base holds the password; an
 *    edit that now equals its base (the password typed back to the agent's value) is dropped
 *    unless it is a conflict.
 */
export function clearSubmittedPasswords(record: SurfaceRecord): SurfaceRecord | null {
  const entries = record.clearAtUpdate;
  if (!entries || Object.keys(entries).length === 0) return null;
  const effective = record.state.dataModel;
  const agent = agentModelOf(effective, record.drafts);
  const clean = maskedModel(agent, entries);
  let model = effective;
  for (const path of Object.keys(entries).sort((a, b) => depthOf(b) - depthOf(a))) {
    if (stableJson(valueAt(effective, path)) !== stableJson(valueAt(agent, path))) continue;
    const base = entries[path]!.base;
    try {
      model = base === undefined ? deleteAt(model, path) : setAt(model, path, base);
    } catch {
      // The path no longer fits the data; nothing to set back.
    }
  }
  const drafts: Drafts = {};
  for (const [path, entry] of Object.entries(record.drafts)) {
    const base = valueAt(clean, path);
    if (entry.conflict !== true && stableJson(valueAt(model, path)) === stableJson(base)) continue;
    drafts[path] = base === undefined ? withoutBase(entry) : { ...entry, base };
  }
  return { ...record, state: { ...record.state, dataModel: model }, drafts, clearAtUpdate: undefined };
}

function withoutBase<T extends { base?: unknown }>(entry: T): T {
  const { base: _base, ...rest } = entry;
  return rest as T;
}

function quoted(text: Shown): Shown {
  return shortenShown(text, MAX_QUOTED_CHARS);
}

/**
 * The user's edit was removed; it is quoted so that it can be entered again. A text the user
 * typed is also kept whole (`full`), exactly as typed, up to `MAX_DROPPED_TEXT_CHARS`, so a
 * long note can be copied. Nothing is kept for an `obscured` input or for a value that is not
 * typed text; the agent's change log and prompt keep the short quote only.
 */
function droppedNotice(text: Described, reason: DroppedDraft["reason"] | "no-input", value: JsonValue | undefined): Notice {
  const why: DroppedReason = reason ?? "field-removed";
  const mine = quoted(text.mine);
  const notice: Extract<NoticeCode, { code: "dropped" }> = { code: "dropped", reason: why, label: shortenLabel(text.label, MAX_LOG_TEXT_CHARS), mine };
  // Whitespace only is nothing to copy; text the quote already shows exactly needs no copy.
  if (!text.typed || isTokenOf(text.mine, "hidden") || typeof value !== "string" || value.trim() === "" || value === mine) return notice;
  const full = cutExact(value, MAX_DROPPED_TEXT_CHARS);
  return { ...notice, full, ...(full.length < value.length ? { part: true } : {}) };
}

/**
 * How every conflicting draft reads. A conflict whose field has no input any more is marked
 * `orphan`; it keeps the label it had while the input existed.
 */
function conflictInfoOf(
  drafts: Drafts,
  state: SurfaceState,
  view: View,
  previous: Record<string, ConflictInfo>,
  earlier?: { state: SurfaceState; view: View; origins: Record<string, string> },
): Record<string, ConflictInfo> {
  const out: Record<string, ConflictInfo> = {};
  for (const [path, entry] of Object.entries(drafts)) {
    if (entry.conflict !== true) continue;
    const origin = earlier?.origins[path] ?? path;
    const text = describeConflict(
      state,
      view,
      { path, mine: getAt(state.dataModel, path), theirs: entry.base as JsonValue | undefined },
      earlier ? { state: earlier.state, view: earlier.view, path: origin } : undefined,
      previous[origin],
      entry.masked === true,
    );
    const orphan = !view.truncated && inputSlot(view, path) === null;
    out[path] = {
      label: shortenLabel(text.label, MAX_LOG_TEXT_CHARS),
      mine: quoted(text.mine),
      theirs: quoted(text.theirs),
      ...(orphan ? { orphan: true } : {}),
    };
  }
  return out;
}

/**
 * The conflict at `path` is on a field without an input: acknowledging takes the agent's
 * value unless the user chooses "Keep mine" first. The notice names the path, so it is found
 * again when the conflict is settled.
 */
function orphanNotice(path: string, info: ConflictInfo): Notice {
  return { code: "orphan", path, label: info.label, mine: info.mine, theirs: info.theirs };
}

/** `notices` without the announcement for the conflict at `path`, which no longer applies. */
function withoutOrphanNotice(notices: Notice[], path: string, settled: ConflictInfo): Notice[] {
  // A row of an earlier version stored the announcement as its English sentence. The same
  // wording also identifies it when the field's list item (and so its path) moved since.
  const sentence = renderNotice(orphanNotice(path, settled));
  const kept = notices.filter((notice) => {
    if (typeof notice === "string") return notice !== sentence;
    return !(isNoticeOf(notice, "orphan") && (notice.path === path || renderNotice(notice) === sentence));
  });
  return kept.length === notices.length ? notices : kept;
}

export interface AgentUpdateSummary {
  /** Displayed values waiting for the user's acknowledgement. */
  pendingValues: number;
  notices: number;
  /** Fields the user had edited that the agent also changed (the user's value was kept). */
  conflicts: number;
  dropped: number;
}

export interface AgentUpdatePlan {
  next: SurfaceRecord;
  summary: AgentUpdateSummary;
}

/**
 * Replays the batch message by message on the agent's own data (without the user's edits),
 * recording every write, so list items can be followed through it (`createRebaser`).
 * A deleteSurface followed by a createSurface in the batch is a write of the whole model.
 */
function replayOnAgentData(start: SurfaceState, messages: readonly SurfaceMessage[]): { state: SurfaceState; steps: RebaseStep[] } | null {
  const surfaceId = start.surfaceId;
  let current: SurfaceState | undefined = start;
  let model = start.dataModel;
  const steps: RebaseStep[] = [];
  for (const message of messages) {
    const result = applyMessages(current ? { [surfaceId]: current } : {}, [message]);
    if (result.issues.length > 0) return null;
    const next: SurfaceState | undefined = result.surfaces[surfaceId];
    if (next && next.dataModel !== model) {
      let write = "/";
      if (messageType(message) === "updateDataModel") {
        const path = (message as { updateDataModel: { path?: string } }).updateDataModel.path;
        try {
          write = normalizePointer(path ?? "/");
        } catch {
          return null;
        }
      }
      steps.push({ before: model, after: next.dataModel, write });
      model = next.dataModel;
    }
    current = next;
  }
  return current ? { state: current, steps } : null;
}

function lastSegmentIndex(path: string): number {
  const segments = parsePointer(path);
  return Number(segments[segments.length - 1]);
}

/**
 * Plans an agent batch on an existing record. `messages` are the batch's messages for this
 * surface; `validated` is the state the validator computed from the effective model (used
 * only if the batch cannot be replayed on the agent's own model).
 */
export function planAgentUpdate(
  record: SurfaceRecord,
  messages: readonly SurfaceMessage[],
  validated: SurfaceState,
  now: string,
): AgentUpdatePlan {
  const surfaceId = record.state.surfaceId;
  const before = record.state;
  const agentBefore = agentModelOf(before.dataModel, record.drafts);

  // Replay the batch on the agent's model, so user edits never leak into what the agent wrote.
  const replayed = replayOnAgentData({ ...before, dataModel: agentBefore }, messages);
  if (!replayed && Object.keys(record.drafts).length > 0) {
    console.error(`[a2ui-for-paseo] could not replay the update of ${surfaceId} without the user's edits; edits may be overwritten`);
  }
  const agentState = replayed?.state ?? validated;
  const rebaser = createRebaser(replayed?.steps ?? [], Object.keys(record.drafts));

  const reconciled = reconcileDrafts({
    effectiveBefore: before.dataModel,
    agentBefore,
    agentAfter: agentState.dataModel,
    drafts: record.drafts,
    ...(rebaser.identity ? {} : { rebase: rebaser.map }),
  });
  const stamp: ChangeStamp = { revision: record.revision + 1, at: now };
  // When the agent replaced a list, a path follows its item to wherever it is now.
  const mapScope = rebaser.identity
    ? null
    : (path: string) => {
        const moved = rebaser.map(path);
        return moved.kind === "ok" ? moved.path : null;
      };
  const base: SurfaceRecord = { ...record, revision: stamp.revision, changedInTurn: true, updatedAt: now };

  if (record.seenRevision === 0) {
    // Still the first version: no device has shown the form and the user has not touched it.
    // Keep what it looked like, in case a device reports this revision as shown later.
    const history = new Map(record.history);
    history.set(record.revision, before);
    while (history.size > MAX_UNSEEN_HISTORY) history.delete(history.keys().next().value!);
    return {
      next: { ...base, state: { ...agentState, dataModel: reconciled.model }, drafts: reconciled.drafts, history },
      summary: { pendingValues: 0, notices: 0, conflicts: 0, dropped: 0 },
    };
  }

  let model = reconciled.model;
  let drafts = reconciled.drafts;
  let after: SurfaceState = { ...agentState, dataModel: model };
  const viewBefore = viewOf(before, record.drafts);
  let viewAfter = viewOf(after, drafts);

  const lostEntries: ChangeLogEntry[] = [];
  const lostNotices: Notice[] = [];
  for (const lost of reconciled.dropped) {
    const text = describeConflict(before, viewBefore, { path: lost.path, mine: lost.mine }, undefined, undefined, lost.masked === true);
    lostEntries.push(logEntry("dropped", text.label, text.mine, "", stamp));
    lostNotices.push(droppedNotice(text, lost.reason, lost.mine));
  }

  // An edit whose input the agent removed (the field became plain text, or is gone) can no
  // longer be seen or changed as an input: it is not kept silently. A masked edit whose field
  // is no longer obscured is removed the same way, conflict or not: the field would show the
  // password in its plain box (and a conflict would offer it as "yours").
  let withoutInput = 0;
  if (!viewBefore.truncated && !viewAfter.truncated) {
    const inputsBefore = inputPaths(viewBefore);
    const inputsAfter = inputPaths(viewAfter);
    for (const [path, entry] of Object.entries(drafts)) {
      const origin = reconciled.origins[path] ?? path;
      const unmasked = entry.masked === true && inputsAfter.has(path) && !obscuredInputAt(after, viewAfter, path);
      // A conflict stays: it is listed under the form with both values and the two choices.
      if (!unmasked && (entry.conflict === true || !inputsBefore.has(origin) || inputsAfter.has(path))) continue;
      const mine = getAt(model, path);
      const text = describeConflict(before, viewBefore, { path: origin, mine }, undefined, undefined, entry.masked === true);
      try {
        model = entry.base === undefined ? deleteAt(model, path) : setAt(model, path, entry.base as JsonValue);
      } catch {
        continue;
      }
      const { [path]: _removed, ...rest } = drafts;
      drafts = rest;
      withoutInput += 1;
      lostEntries.push(logEntry("dropped", text.label, text.mine, "", stamp));
      lostNotices.push(droppedNotice(text, "no-input", mine));
    }
    if (withoutInput > 0) {
      after = { ...agentState, dataModel: model };
      viewAfter = viewOf(after, drafts);
    }
  }

  // When the agent replaced a list, compare every item with itself, wherever it is now.
  const tracked = applyAgentChange(
    {
      pending: mapScope ? rebasePending(record.pending, mapScope) : record.pending,
      notices: record.notices,
      changeLog: record.changeLog,
    },
    mapScope ? rebaseView(viewBefore, mapScope) : viewBefore,
    viewAfter,
    stamp,
  );

  const orderEntries: ChangeLogEntry[] = [];
  const orderNotices: Notice[] = [];
  if (mapScope) {
    for (const list of viewBefore.lists.values()) {
      const nowAt = mapScope(list.path);
      const items = nowAt === null ? undefined : getAt(model, nowAt);
      // A list with more or fewer items already has its own notice.
      if (!Array.isArray(items) || items.length !== list.count) continue;
      let reordered = false;
      for (let index = 0; index < list.count && !reordered; index += 1) {
        const moved = mapScope(childPointer(list.path, index));
        reordered = moved !== null && lastSegmentIndex(moved) !== index;
      }
      if (!reordered) continue;
      orderEntries.push(logEntry("layout", list.label, "", ORDER, stamp));
      orderNotices.push({ code: "order", label: list.label });
    }
  }

  const earlier = { state: before, view: viewBefore, origins: reconciled.origins };
  const conflictEntries = reconciled.conflicts
    .filter((conflict) => drafts[conflict.path]?.conflict === true)
    .map((conflict) => {
      const origin = reconciled.origins[conflict.path] ?? conflict.path;
      const text = describeConflict(
        after,
        viewAfter,
        conflict,
        { state: before, view: viewBefore, path: origin },
        record.conflictInfo[origin],
        drafts[conflict.path]?.masked === true,
      );
      return logEntry("conflict", text.label, text.mine, text.theirs, stamp);
    });
  const conflictInfo = conflictInfoOf(drafts, after, viewAfter, record.conflictInfo, earlier);
  const orphanNotices: Notice[] = [];
  for (const [path, info] of Object.entries(conflictInfo)) {
    const origin = reconciled.origins[path] ?? path;
    // Told again when the proposal is new; otherwise the notice of the earlier update stands.
    const isNew = reconciled.conflicts.some((conflict) => conflict.path === path) || record.conflictInfo[origin]?.orphan !== true;
    if (info.orphan && isNew) orphanNotices.push(orphanNotice(path, info));
  }

  const next: SurfaceRecord = {
    ...base,
    state: after,
    drafts,
    conflictInfo,
    pending: tracked.pending,
    notices: addNotices(tracked.notices, [...orderNotices, ...lostNotices, ...orphanNotices]),
    changeLog: appendLog(tracked.changeLog, [...orderEntries, ...conflictEntries, ...lostEntries]),
    status: "open",
  };
  return {
    next,
    summary: {
      pendingValues: Object.keys(next.pending).length,
      notices: next.notices.length,
      conflicts: Object.keys(conflictInfo).length,
      dropped: reconciled.dropped.length + withoutInput,
    },
  };
}

/**
 * Plans the first report that a device has drawn the form at `revision` (see
 * `SurfaceRecord.seenRevision`). Returns null when the report changes nothing: tracking has
 * already started at that revision or an earlier one (another device, or a repeat).
 *
 * A report of an older revision than the current one means the agent updated the form
 * while the device was showing it: the difference becomes changes to acknowledge.
 */
export function planSeen(record: SurfaceRecord, revision: number, now: string): SurfaceRecord | null {
  const seen = Math.min(revision, record.revision);
  if (seen < 1) return null;
  if (record.seenRevision !== 0 && seen >= record.seenRevision) return null;
  // Older versions stay available for a device that reports an even earlier revision.
  const history = new Map([...record.history].filter(([at]) => at < seen));
  const next: SurfaceRecord = { ...record, seenRevision: seen, history, updatedAt: now };
  if (seen === record.revision) return next;

  const shown = record.history.get(seen);
  if (!shown) {
    // What the device showed is not known any more (restart, or too many updates since).
    return { ...next, notices: addNotices(record.notices, [UNSEEN_UPDATE_NOTICE]) };
  }
  const tracked = applyAgentChange(
    { pending: {}, notices: record.notices, changeLog: record.changeLog },
    computeView(shown, FUNCTIONS),
    viewOf(record.state, record.drafts),
    { revision: record.revision, at: now },
  );
  // What is already waiting keeps its own (acknowledged) starting point.
  return { ...next, pending: { ...tracked.pending, ...record.pending }, notices: tracked.notices, changeLog: tracked.changeLog };
}

/** Counts the form as shown from now on (the user acted on it), if it did not already. */
function shownTo(record: SurfaceRecord, revision: number, now: string): SurfaceRecord {
  if (record.seenRevision !== 0) return record;
  return planSeen(record, revision, now) ?? record;
}

/**
 * Plans user edits. Returns the next record, a failure, or null when there is nothing to
 * apply (no edits, or the batch was already applied: a retry after a lost response).
 * `seenRevision` is the revision the device showed, when the request names it.
 */
export function planUserEdits(
  record: SurfaceRecord,
  clientId: string,
  seq: number,
  ops: readonly DraftOp[],
  seenRevision?: number,
): { next: SurfaceRecord } | { failure: SurfaceRpcResult } | null {
  if (ops.length === 0) return null;
  if ((record.clientSeqs[clientId] ?? -1) >= seq) return null;
  const now = new Date().toISOString();
  // The user is working on the form: whatever the agent changes from here on is a change.
  const current = shownTo(record, seenRevision ?? record.revision, now);
  let result;
  try {
    result = applyUserOps(current.state.dataModel, current.drafts, ops);
  } catch (error) {
    return { failure: { ok: false, code: "invalid", detail: errorMessage(error), error: errorMessage(error) } };
  }
  const stamp: ChangeStamp = { revision: current.revision, at: now };
  let model = result.model;
  let drafts = result.drafts;
  let state: SurfaceState = { ...current.state, dataModel: model };
  // An edit from an older device carries no flag: an edit of the path an obscured TextField
  // writes is marked here, so nothing words it (and the clearing after a submit finds it).
  const obscured = obscuredBindings(state);
  for (const path of result.editedPaths) {
    const entry = drafts[path];
    if (entry && entry.masked !== true && obscured.includes(path)) drafts = { ...drafts, [path]: { ...entry, masked: true } };
  }
  let view = viewOf(state, drafts);

  // An edit typed into a field the agent has replaced meanwhile: there is no input for it.
  // A masked edit for a field that is not obscured (any more) is removed the same way: the
  // plain box would show it.
  const entries: ChangeLogEntry[] = [];
  const notices: Notice[] = [];
  if (!view.truncated) {
    const inputs = inputPaths(view);
    let removed = false;
    for (const path of result.editedPaths) {
      const entry = drafts[path];
      if (!entry) continue;
      const unmasked = entry.masked === true && inputs.has(path) && !obscuredInputAt(state, view, path);
      if (!unmasked && (entry.conflict === true || inputs.has(path) || current.drafts[path])) continue;
      const mine = getAt(model, path);
      const text = describeConflict(state, view, { path, mine }, undefined, undefined, entry.masked === true);
      try {
        model = entry.base === undefined ? deleteAt(model, path) : setAt(model, path, entry.base as JsonValue);
      } catch {
        continue;
      }
      const { [path]: _removed, ...rest } = drafts;
      drafts = rest;
      removed = true;
      entries.push(logEntry("dropped", text.label, text.mine, "", stamp));
      notices.push(droppedNotice(text, "no-input", mine));
    }
    if (removed) {
      state = { ...current.state, dataModel: model };
      view = viewOf(state, drafts);
    }
  }

  const conflicts: DraftConflict[] = result.conflicts.filter((conflict) => drafts[conflict.path]?.conflict === true);
  for (const conflict of conflicts) {
    const text = describeConflict(state, view, conflict, undefined, current.conflictInfo[conflict.path], drafts[conflict.path]?.masked === true);
    entries.push(logEntry("conflict", text.label, text.mine, text.theirs, stamp));
  }
  const conflictInfo = conflictInfoOf(drafts, state, view, current.conflictInfo);
  for (const conflict of conflicts) {
    const info = conflictInfo[conflict.path];
    if (info?.orphan) notices.push(orphanNotice(conflict.path, info));
  }
  return {
    next: {
      ...current,
      state,
      drafts,
      conflictInfo,
      pending: prunePending(current.pending, view, new Set(result.editedPaths)),
      notices: addNotices(current.notices, notices),
      changeLog: appendLog(current.changeLog, entries),
      clientSeqs: { ...current.clientSeqs, [clientId]: Math.max(seq, current.clientSeqs[clientId] ?? 0) },
      updatedAt: now,
    },
  };
}

/** Plans the user's choice on the conflict at `path`; null when there is none. */
export function planResolve(record: SurfaceRecord, path: string, choice: "mine" | "theirs", now: string): SurfaceRecord | null {
  const resolved = resolveConflict(record.state.dataModel, record.drafts, path, choice);
  if (!resolved) return null;
  const state: SurfaceState = { ...record.state, dataModel: resolved.model };
  const view = viewOf(state, resolved.drafts);
  // The notice that announced what acknowledging would do to this field no longer applies.
  const settled = record.conflictInfo[path];
  return {
    ...record,
    state,
    drafts: resolved.drafts,
    notices: settled?.orphan ? withoutOrphanNotice(record.notices, path, settled) : record.notices,
    conflictInfo: conflictInfoOf(resolved.drafts, state, view, record.conflictInfo),
    // Values that read like their acknowledged text again are done.
    pending: prunePending(record.pending, view),
    updatedAt: now,
  };
}

/**
 * Plans "I have seen the changes": everything shown is now the acknowledged state. A
 * conflict on a field without an input takes the agent's value (the notice said so; the
 * user could choose "Keep mine" first). Returns null when there is nothing to acknowledge.
 */
export function planAcknowledge(record: SurfaceRecord, now: string): SurfaceRecord | null {
  const orphans = Object.entries(record.conflictInfo).filter(([path, info]) => info.orphan === true && record.drafts[path]?.conflict === true);
  if (Object.keys(record.pending).length === 0 && record.notices.length === 0 && orphans.length === 0) return null;
  let next: SurfaceRecord = { ...record };
  const entries: ChangeLogEntry[] = [];
  for (const [path, info] of orphans) {
    try {
      const resolved = planResolve(next, path, "theirs", now);
      if (!resolved) continue;
      next = resolved;
      entries.push(logEntry("dropped", info.label, info.mine, "", { revision: record.revision, at: now }));
    } catch {
      // The path cannot be written any more; the conflict stays for the user to settle.
    }
  }
  return { ...next, pending: {}, notices: [], changeLog: appendLog(next.changeLog, entries), updatedAt: now };
}
