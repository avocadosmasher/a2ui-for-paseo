/**
 * Where a list item is after the agent replaced or edited its list.
 *
 * Data paths name list items by position (`/legs/1/meal`). When the agent re-sends a list
 * with an item inserted, removed or moved, everything keyed by such a path (the user's
 * unsent edits, pending highlights, the "before" view) has to follow its ITEM, not its
 * position. This module maps a path of the old agent data to the new agent data.
 *
 * Which arrays are matched. An agent write names a path and replaces the whole value there.
 * Only arrays at or below a written path are matched by identity; an array the agent wrote
 * INTO (`/legs/2` or `/legs/1/time`) keeps its positions, because the agent addressed them
 * by position itself.
 *
 * How items are matched (old array `a`, new array `b`):
 * 1. equal arrays, or arrays that differ only in fields the user has edited: same positions;
 * 2. by identity: an item's `id`, else its `key` (string or number). An id that is missing
 *    from `b` means the item was removed; an id used twice is ambiguous;
 * 3. items without an id, by value: the item's JSON without the fields the user has edited
 *    (those hold the agent's old value on one side and may hold a new proposal on the
 *    other). A value that occurs once on both sides is a match, wherever it moved;
 * 4. items the agent changed, by a field that names them: a non-empty text field (not one
 *    the user edited) whose value occurs once in `a` and once in `b`, such as a name. All
 *    such fields of an item must point to the same new item, and no other old item may
 *    point to it;
 * 5. what is left: exactly one unmatched old item and one unmatched new item between the
 *    same two matched neighbours is the same item, edited in place; no candidate at all
 *    means the item is gone.
 * Everything else (duplicates, several candidates) is `ambiguous`: the caller must not
 * guess and asks the user instead.
 *
 * All functions are pure.
 */
import type { JsonValue } from "../model/json";
import { isJsonObject, jsonEqual } from "../model/json";
import { formatPointer, parsePointer } from "../model/pointer";
import { stableJson } from "./hash";

export type Rebased = { kind: "ok"; path: string } | { kind: "gone" } | { kind: "ambiguous" };

/** One agent write: the data before and after it, and the path whose value it replaced. */
export interface RebaseStep {
  before: JsonValue;
  after: JsonValue;
  write: string;
}

export interface PathRebaser {
  /** True when no step can move anything (no list was replaced). */
  readonly identity: boolean;
  map(path: string): Rebased;
}

type Target = number | "gone" | "ambiguous";

const INDEX = /^(0|[1-9][0-9]*)$/;

function safeSegments(path: string): string[] | null {
  try {
    return parsePointer(path);
  } catch {
    return null;
  }
}

function childOf(node: JsonValue | undefined, segment: string): JsonValue | undefined {
  if (Array.isArray(node)) return INDEX.test(segment) ? node[Number(segment)] : undefined;
  if (isJsonObject(node)) return Object.prototype.hasOwnProperty.call(node, segment) ? node[segment] : undefined;
  return undefined;
}

/**
 * What names a list item across an agent update: its `id`, else its `key` (a string or a
 * number). Null when it has neither. The client uses the same rule to notice that the item
 * under an open editor is no longer the one it was opened on.
 */
export function identityOf(item: JsonValue | undefined): string | null {
  if (!isJsonObject(item)) return null;
  for (const field of ["id", "key"] as const) {
    const value = item[field];
    if (typeof value === "string" || typeof value === "number") return `${field}:${typeof value}:${value}`;
  }
  return null;
}

/** `value` without what `pattern` names; a numeric segment on a list means every element. */
function strip(value: JsonValue, pattern: readonly string[], depth = 0): JsonValue {
  if (depth >= pattern.length) return value;
  const segment = pattern[depth]!;
  const last = depth === pattern.length - 1;
  if (Array.isArray(value)) {
    if (!INDEX.test(segment)) return value;
    return last ? value.map(() => null) : value.map((entry) => strip(entry, pattern, depth + 1));
  }
  if (isJsonObject(value)) {
    if (!Object.prototype.hasOwnProperty.call(value, segment)) return value;
    const copy = { ...value };
    if (last) delete copy[segment];
    else copy[segment] = strip(value[segment]!, pattern, depth + 1);
    return copy;
  }
  return value;
}

function signatureOf(item: JsonValue, patterns: readonly (readonly string[])[]): string {
  let value = item;
  // The identity fields are compared in their own step; an agent that adds ids to a list
  // it sent without them still matches by the rest of the item.
  for (const pattern of [["id"], ["key"], ...patterns]) value = strip(value, pattern);
  return stableJson(value);
}

function countBy<T>(values: readonly T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/**
 * Maps every item of `a` to its index in `b`. `edited` holds, relative to an item, the
 * paths of the fields the user has edited in any item of the list.
 */
export function matchItems(a: readonly JsonValue[], b: readonly JsonValue[], edited: readonly (readonly string[])[] = []): Target[] {
  const positions = a.map((_, index) => (index < b.length ? index : ("gone" as const)));
  if (jsonEqual(a, b)) return positions;
  const signaturesA = a.map((item) => signatureOf(item, edited));
  const signaturesB = b.map((item) => signatureOf(item, edited));
  const idsA = a.map(identityOf);
  const idsB = b.map(identityOf);
  if (a.length === b.length && signaturesA.every((signature, index) => signature === signaturesB[index] && idsA[index] === idsB[index])) {
    return positions;
  }

  const result: (Target | undefined)[] = a.map(() => undefined);
  const claimed = new Set<number>();
  const claim = (from: number, to: number) => {
    result[from] = to;
    claimed.add(to);
  };

  // 2. By id. Skipped when the new list has no ids at all (the agent stopped sending them).
  const usesIds = idsB.some((id) => id !== null);
  if (usesIds) {
    const countA = countBy(idsA.filter((id): id is string => id !== null));
    const countB = countBy(idsB.filter((id): id is string => id !== null));
    idsA.forEach((id, index) => {
      if (id === null) return;
      if ((countA.get(id) ?? 0) > 1 || (countB.get(id) ?? 0) > 1) result[index] = "ambiguous";
      else if (countB.get(id) === 1) claim(index, idsB.indexOf(id));
      else result[index] = "gone";
    });
  }

  // 3. By value, among what is left.
  const openA = a.map((_, index) => index).filter((index) => result[index] === undefined);
  const openB = () => b.map((_, index) => index).filter((index) => !claimed.has(index));
  const countA = countBy(openA.map((index) => signaturesA[index]!));
  const countB = countBy(openB().map((index) => signaturesB[index]!));
  const unmatched: number[] = [];
  for (const index of openA) {
    const signature = signaturesA[index]!;
    const inA = countA.get(signature) ?? 0;
    const inB = countB.get(signature) ?? 0;
    if (inA === 1 && inB === 1) claim(index, openB().find((candidate) => signaturesB[candidate] === signature)!);
    else if (inA > 1 || inB > 1) result[index] = "ambiguous";
    else unmatched.push(index);
  }

  // 4. By a field that names the items: the agent changed something in every item (a new
  // field, a recalculated number), but each item still carries its name. A naming field is
  // a text field that every item of both lists has, with a different value in each item
  // (a status or category repeats and is not one). All naming fields of an item must point
  // to the same new item.
  if (unmatched.length > 0) {
    const editedFields = new Set(edited.filter((pattern) => pattern.length === 1).map((pattern) => pattern[0]!));
    /** Value -> index for `field` when it names every item of `items`; null otherwise. */
    const names = (items: readonly JsonValue[], field: string): Map<string, number> | null => {
      const found = new Map<string, number>();
      for (const [index, item] of items.entries()) {
        const value = isJsonObject(item) ? item[field] : undefined;
        if (typeof value !== "string" || value.trim() === "" || found.has(value)) return null;
        found.set(value, index);
      }
      return found;
    };
    const first = a[0];
    const namingFields: Map<string, number>[] = [];
    for (const field of isJsonObject(first) ? Object.keys(first) : []) {
      if (field === "id" || field === "key" || editedFields.has(field) || !names(a, field)) continue;
      const inB = names(b, field);
      if (inB) namingFields.push(new Map([...inB].map(([value, index]) => [`${field}\n${value}`, index])));
    }
    const fieldsOf = (item: JsonValue | undefined) => (isJsonObject(item) ? Object.entries(item) : []);
    const votes = new Map<number, Set<number>>();
    for (const index of unmatched) {
      const targets = new Set<number>();
      for (const [field, value] of fieldsOf(a[index])) {
        if (typeof value !== "string") continue;
        for (const naming of namingFields) {
          const target = naming.get(`${field}\n${value}`);
          if (target !== undefined && !claimed.has(target)) targets.add(target);
        }
      }
      if (targets.size > 0) votes.set(index, targets);
    }
    const wanted = countBy([...votes.values()].flatMap((targets) => [...targets]));
    for (const [index, targets] of votes) {
      const target = [...targets][0]!;
      // Its fields point to different items, or two old items point to the same one: no guess.
      if (targets.size === 1 && wanted.get(target) === 1) claim(index, target);
      else result[index] = "ambiguous";
      unmatched.splice(unmatched.indexOf(index), 1);
    }
  }

  // 5. Decided against the matches so far only, so two old items in one gap never see each
  // other's candidate as taken.
  const anchors = result.slice();
  const free = openB();
  const matched = (index: number) => typeof anchors[index] === "number";
  for (const index of unmatched) {
    let previous = index - 1;
    while (previous >= 0 && !matched(previous)) previous -= 1;
    let next = index + 1;
    while (next < a.length && !matched(next)) next += 1;
    const low = previous >= 0 ? (anchors[previous] as number) : -1;
    const high = next < a.length ? (anchors[next] as number) : b.length;
    if (low >= high) {
      // The neighbours changed their order: there is no gap to look into.
      result[index] = free.length === 0 ? "gone" : "ambiguous";
      continue;
    }
    let oldInGap = 0;
    for (let i = previous + 1; i < next; i += 1) if (anchors[i] !== "gone") oldInGap += 1;
    const newInGap = free.filter((candidate) => candidate > low && candidate < high);
    if (newInGap.length === 0) result[index] = "gone";
    else if (oldInGap === 1 && newInGap.length === 1) result[index] = newInGap[0]!;
    else result[index] = "ambiguous";
  }
  return result.map((target) => target ?? "ambiguous");
}

function startsWith(segments: readonly string[], prefix: readonly string[]): boolean {
  return prefix.length <= segments.length && prefix.every((segment, index) => segment === segments[index]);
}

class StepMapper {
  private readonly write: string[] | null;
  private readonly cache = new Map<string, Target[]>();

  constructor(
    private readonly step: RebaseStep,
    private readonly editedPaths: readonly string[][],
  ) {
    this.write = safeSegments(step.write);
  }

  private mapping(prefix: readonly string[], a: readonly JsonValue[], b: readonly JsonValue[]): Target[] {
    const key = formatPointer(prefix);
    let found = this.cache.get(key);
    if (!found) {
      const edited: string[][] = [];
      const seen = new Set<string>();
      for (const path of this.editedPaths) {
        if (path.length <= prefix.length + 1 || !startsWith(path, prefix) || !INDEX.test(path[prefix.length]!)) continue;
        const relative = path.slice(prefix.length + 1);
        const id = formatPointer(relative);
        if (!seen.has(id)) {
          seen.add(id);
          edited.push(relative);
        }
      }
      found = matchItems(a, b, edited);
      this.cache.set(key, found);
    }
    return found;
  }

  map(segments: readonly string[]): Rebased {
    if (!this.write) return { kind: "ok", path: formatPointer(segments) };
    let before: JsonValue | undefined = this.step.before;
    let after: JsonValue | undefined = this.step.after;
    const out: string[] = [];
    for (let i = 0; i < segments.length; i += 1) {
      const segment = segments[i]!;
      const prefix = segments.slice(0, i);
      // The agent replaced this list (or something that holds it): find the item again.
      if (Array.isArray(before) && Array.isArray(after) && INDEX.test(segment) && startsWith(prefix, this.write)) {
        const index = Number(segment);
        if (index < before.length) {
          const target: Target = this.mapping(prefix, before, after)[index]!;
          if (target === "gone" || target === "ambiguous") return { kind: target };
          out.push(String(target));
          before = before[index];
          after = after[target];
          continue;
        }
      }
      out.push(segment);
      before = childOf(before, segment);
      after = childOf(after, segment);
    }
    return { kind: "ok", path: formatPointer(out) };
  }
}

const IDENTITY: PathRebaser = { identity: true, map: (path) => ({ kind: "ok", path }) };

function holdsList(value: JsonValue | undefined, depth = 0): boolean {
  if (Array.isArray(value)) return true;
  if (!isJsonObject(value) || depth > 32) return false;
  return Object.values(value).some((entry) => holdsList(entry, depth + 1));
}

/**
 * Builds the mapping for a batch of agent writes, applied in order. `editedPaths` are the
 * user's unsent edits (paths of the data before the first step).
 */
export function createRebaser(steps: readonly RebaseStep[], editedPaths: readonly string[] = []): PathRebaser {
  // A write that replaces no list on either side cannot move anything.
  const relevant = steps.filter((step) => {
    const write = safeSegments(step.write);
    if (!write) return false;
    let before: JsonValue | undefined = step.before;
    let after: JsonValue | undefined = step.after;
    for (const segment of write) {
      before = childOf(before, segment);
      after = childOf(after, segment);
    }
    return holdsList(before) && holdsList(after) && !jsonEqual(before, after);
  });
  if (relevant.length === 0) return IDENTITY;

  let edited = editedPaths.map(safeSegments).filter((segments): segments is string[] => segments !== null);
  const mappers: StepMapper[] = [];
  for (const step of relevant) {
    const mapper = new StepMapper(step, edited);
    mappers.push(mapper);
    // The next step sees the edits where this step moved them.
    edited = edited
      .map((segments) => mapper.map(segments))
      .filter((moved): moved is { kind: "ok"; path: string } => moved.kind === "ok")
      .map((moved) => parsePointer(moved.path));
  }

  const results = new Map<string, Rebased>();
  return {
    identity: false,
    map(path) {
      const cached = results.get(path);
      if (cached) return cached;
      let current: Rebased = { kind: "ok", path };
      const first = safeSegments(path);
      if (first) {
        let segments = first;
        for (const mapper of mappers) {
          current = mapper.map(segments);
          if (current.kind !== "ok") break;
          segments = parsePointer(current.path);
        }
      }
      results.set(path, current);
      return current;
    },
  };
}
