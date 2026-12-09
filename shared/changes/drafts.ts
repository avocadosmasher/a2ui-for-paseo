/**
 * User edits ("drafts") against agent updates, at the data level.
 *
 * The stored data model is the EFFECTIVE model: the agent's data with the user's
 * unsubmitted edits written over it. `drafts[path].base` remembers the agent's value under
 * each edit, so the agent's own model can be rebuilt (`agentModelOf`) and an agent batch is
 * applied to that, never to the user's edits. Afterwards each draft is checked:
 *
 *   agent value at the path unchanged      -> the edit stays (re-applied on the new model)
 *   agent value changed to the user's      -> they agree; the draft is no longer needed
 *   agent value changed to something else  -> CONFLICT: the user's value stays on screen,
 *                                             `base` becomes the agent's proposal
 *   the field's container was removed      -> the edit is dropped (reported as a notice)
 *
 * A conflict is resolved by the user: "mine" keeps the edit (the proposal becomes the new
 * base), "theirs" writes the agent's value and forgets the draft.
 *
 * List items. A path names an item by position, but an edit belongs to its item. When the
 * agent replaced a list, `rebase` (see `./rebase.ts`) says where the item of each edit is
 * now; the edit is checked and re-applied there. An item that is gone, or that cannot be
 * told apart from others, loses its edit (`dropped`, with the reason) instead of the edit
 * landing on a different item.
 *
 * All functions are pure; they return new values and never mutate their input.
 */
import type { JsonValue } from "../model/json";
import { jsonEqual } from "../model/json";
import { deleteAt, formatPointer, getAt, normalizePointer, parsePointer, setAt } from "../model/pointer";
import type { DraftOp } from "../protocol/rpc";
import type { DraftEntry } from "../protocol/timeline";
import type { Rebased } from "./rebase";

export type Drafts = Record<string, DraftEntry>;

function depth(path: string): number {
  return parsePointer(path).length;
}

function parentOf(path: string): string {
  return formatPointer(parsePointer(path).slice(0, -1));
}

function entryWithBase(base: JsonValue | undefined, conflict: boolean, masked = false): DraftEntry {
  return { ...(base !== undefined ? { base } : {}), ...(conflict ? { conflict: true } : {}), ...(masked ? { masked: true } : {}) };
}

/** True when the edit came from an `obscured` input (see `DraftEntry.masked`). */
const isMaskedDraft = (entry: DraftEntry | undefined): boolean => entry?.masked === true;

export function hasConflicts(drafts: Drafts): boolean {
  return Object.values(drafts).some((entry) => entry.conflict === true);
}

/** The data as the agent wrote it: the effective model with every draft put back to its base. */
export function agentModelOf(model: JsonValue, drafts: Drafts): JsonValue {
  let out = model;
  // Deeper paths first, so the base of an outer path (which holds the agent's inner values) wins.
  const paths = Object.keys(drafts).sort((a, b) => depth(b) - depth(a));
  for (const path of paths) {
    const base = drafts[path]!.base as JsonValue | undefined;
    try {
      out = base === undefined ? deleteAt(out, path) : setAt(out, path, base);
    } catch {
      // The path no longer fits the model; nothing to restore.
    }
  }
  return out;
}

export interface DraftConflict {
  path: string;
  mine: JsonValue;
  /** The agent's value; `undefined` when the agent removed it. */
  theirs: JsonValue | undefined;
}

/** An edit that did not survive an agent update. `path` is where it was before the update. */
export interface DroppedDraft {
  path: string;
  mine: JsonValue;
  /**
   * Absent: the agent removed the field. `item-removed`: the agent removed the list item
   * the edit was on. `unmatched`: the list changed and the item cannot be told apart.
   */
  reason?: "item-removed" | "unmatched";
  /** The edit came from an `obscured` input: its value is never worded as text. */
  masked?: boolean;
}

export interface ReconcileResult {
  /** New effective model: the agent's new data with the surviving edits on top. */
  model: JsonValue;
  /** Surviving edits, keyed by where they are now. */
  drafts: Drafts;
  /** Conflicts that are new or whose agent value changed in this update. */
  conflicts: DraftConflict[];
  /** Edits lost because the agent removed the place they were written to. */
  dropped: DroppedDraft[];
  /** For every surviving edit: the path it had before the update (differs when its item moved). */
  origins: Record<string, string>;
}

export function reconcileDrafts(input: {
  /** Effective model before the update (holds the user's values). */
  effectiveBefore: JsonValue;
  /** `agentModelOf(effectiveBefore, drafts)`. */
  agentBefore: JsonValue;
  /** The agent model after its batch was applied. */
  agentAfter: JsonValue;
  drafts: Drafts;
  /** Where a path of `agentBefore` is in `agentAfter` when the agent replaced a list. */
  rebase?: (path: string) => Rebased;
}): ReconcileResult {
  const { effectiveBefore, agentBefore, agentAfter } = input;
  let model = agentAfter;
  const drafts: Drafts = {};
  const conflicts: DraftConflict[] = [];
  const dropped: DroppedDraft[] = [];
  const origins: Record<string, string> = {};
  const isContainer = (value: JsonValue | undefined) => typeof value === "object" && value !== null;

  // Outer paths first, so an inner edit is written into an outer one.
  const paths = Object.keys(input.drafts).sort((a, b) => depth(a) - depth(b));
  for (const path of paths) {
    const entry = input.drafts[path]!;
    const mine = getAt(effectiveBefore, path);
    if (mine === undefined) continue;
    const base = entry.base as JsonValue | undefined;
    const masked = isMaskedDraft(entry);
    const lost = (reason?: DroppedDraft["reason"]): DroppedDraft => ({ path, mine, ...(reason ? { reason } : {}), ...(masked ? { masked } : {}) });

    const moved: Rebased = input.rebase ? input.rebase(path) : { kind: "ok", path };
    if (moved.kind !== "ok") {
      dropped.push(lost(moved.kind === "gone" ? "item-removed" : "unmatched"));
      continue;
    }
    const target = moved.path;
    if (drafts[target]) {
      // Two edits cannot land on one field; keep the first and report the other.
      dropped.push(lost("unmatched"));
      continue;
    }
    const theirs = getAt(agentAfter, target);

    const parent = parentOf(path);
    const parentBefore = getAt(agentBefore, parent);
    // An empty container under an edit the agent had no value for was created by that edit.
    const createdByEdit = base === undefined && isContainer(parentBefore) && Object.keys(parentBefore as object).length === 0;
    const hadParent = parent === path || (isContainer(parentBefore) && !createdByEdit);
    const targetParent = parentOf(target);
    const hasParent = targetParent === target || isContainer(getAt(agentAfter, targetParent));
    if (hadParent && !hasParent) {
      dropped.push(lost());
      continue;
    }

    const agentChanged = !jsonEqual(theirs, base);
    if (agentChanged && jsonEqual(theirs, mine)) continue;
    try {
      model = setAt(model, target, mine);
    } catch {
      dropped.push(lost());
      continue;
    }
    origins[target] = path;
    if (agentChanged) {
      drafts[target] = entryWithBase(theirs, true, masked);
      conflicts.push({ path: target, mine, theirs });
    } else {
      drafts[target] = entry;
    }
  }
  return { model, drafts, conflicts, dropped, origins };
}

export interface UserOpsResult {
  model: JsonValue;
  drafts: Drafts;
  /** Normalised paths written by the ops. */
  editedPaths: string[];
  /** Edits that crossed an agent change in flight and became conflicts. */
  conflicts: DraftConflict[];
}

/**
 * Applies user edits. Throws `DataError` when a path cannot be written.
 *
 * An op whose `base` (what the device showed before the edit) differs from the agent's
 * current value was made against an outdated form: the agent changed the field while the
 * edit was on its way. It becomes a conflict instead of silently replacing the agent's value.
 */
export function applyUserOps(model: JsonValue, current: Drafts, ops: readonly DraftOp[]): UserOpsResult {
  let next = model;
  const drafts: Drafts = { ...current };
  const edited = new Set<string>();
  const conflicts = new Map<string, DraftConflict>();
  for (const op of ops) {
    const path = normalizePointer(op.path);
    const value = (op.value ?? null) as JsonValue;
    const entry = drafts[path];
    // Display only: the flag never changes what is validated or what is stored as the value.
    const masked = op.masked === true;
    if (!entry) {
      const agentNow = getAt(next, path);
      if (!jsonEqual(value, agentNow)) {
        const crossed = op.base !== undefined && !jsonEqual(op.base.value, agentNow);
        drafts[path] = entryWithBase(agentNow, crossed, masked);
        if (crossed) conflicts.set(path, { path, mine: value, theirs: agentNow });
      }
    } else if (jsonEqual(value, entry.base)) {
      // The user's value is the agent's value again: nothing left to keep or to resolve.
      delete drafts[path];
      conflicts.delete(path);
    } else {
      // Once an edit of the field was masked it stays so, whatever a later edit says.
      if (masked && !isMaskedDraft(entry)) drafts[path] = { ...entry, masked: true };
      if (conflicts.has(path)) conflicts.set(path, { ...conflicts.get(path)!, mine: value });
    }
    next = setAt(next, path, value);
    edited.add(path);
  }
  return { model: next, drafts, editedPaths: [...edited], conflicts: [...conflicts.values()] };
}

/** Resolves the conflict at `path`; returns null when there is none. */
export function resolveConflict(
  model: JsonValue,
  current: Drafts,
  path: string,
  choice: "mine" | "theirs",
): { model: JsonValue; drafts: Drafts } | null {
  const entry = current[path];
  if (!entry || entry.conflict !== true) return null;
  const drafts: Drafts = { ...current };
  const theirs = entry.base as JsonValue | undefined;
  if (choice === "mine") {
    drafts[path] = entryWithBase(theirs, false, isMaskedDraft(entry));
    return { model, drafts };
  }
  delete drafts[path];
  return { model: theirs === undefined ? deleteAt(model, path) : setAt(model, path, theirs), drafts };
}
