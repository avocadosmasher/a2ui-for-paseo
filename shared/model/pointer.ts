/**
 * JSON Pointer (RFC 6901) reads and writes on a JSON data model, with the A2UI data model
 * rules from the official conformance suite (`conformance/core/data_model.yaml`):
 * - empty segments are dropped (`//a///b//` is `/a/b`); `/` is the root;
 * - writes vivify missing containers, choosing a list when the next segment is an index;
 * - writing through a primitive, or a non-numeric segment into a list, is a `DataError`;
 * - list indices above 10000, and indices with leading zeros, are rejected on write;
 * - `__proto__`, `constructor` and `prototype` segments are forbidden;
 * - `~` must be followed by `0` or `1` (RFC 6901); anything else (`~2`, a trailing `~`) is
 *   invalid path syntax (conformance: `test_v10_invalid_binding_path_error`);
 * - deleting removes an object key; deleting a list element leaves `null` in its slot
 *   (`conformance/core/data_deletion.yaml`), and deleting past the end is a no-op.
 *
 * All functions are pure: they return a new root and never mutate their input.
 */
import type { JsonObject, JsonValue } from "./json";
import { cloneJson, isJsonObject } from "./json";

export class DataError extends Error {
  readonly category = "DataError";
}

export const MAX_LIST_INDEX = 10000;
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function decodeSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** RFC 6901 escapes only: every `~` is followed by `0` or `1`. */
export function hasValidEscapes(pointer: string): boolean {
  for (let i = pointer.indexOf("~"); i >= 0; i = pointer.indexOf("~", i + 1)) {
    const next = pointer.charCodeAt(i + 1);
    if (next !== 0x30 && next !== 0x31) return false;
  }
  return true;
}

function encodeSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

/** Splits a pointer into decoded segments. `""`, `"/"` and `"///"` all mean the root. */
export function parsePointer(pointer: string): string[] {
  if (!hasValidEscapes(pointer)) {
    throw new DataError(`Invalid path syntax: "${pointer}" ("~" must be written "~0", and "/" inside a key "~1")`);
  }
  const segments = pointer
    .split("/")
    .filter((segment) => segment.length > 0)
    .map(decodeSegment);
  for (const segment of segments) {
    if (FORBIDDEN_SEGMENTS.has(segment)) {
      throw new DataError(`Forbidden path segment "${segment}" in ${pointer}`);
    }
  }
  return segments;
}

export function formatPointer(segments: readonly string[]): string {
  return segments.length === 0 ? "/" : `/${segments.map(encodeSegment).join("/")}`;
}

/** Canonical form of a pointer (`//a/b/` becomes `/a/b`). */
export function normalizePointer(pointer: string): string {
  return formatPointer(parsePointer(pointer));
}

/** Strict list index per RFC 6901: digits without leading zeros. */
function parseIndex(segment: string): number | null {
  if (!/^(0|[1-9][0-9]*)$/.test(segment)) return null;
  const index = Number(segment);
  return Number.isSafeInteger(index) ? index : null;
}

function hasOwn(object: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** Reads the value at `pointer`; `undefined` means absent. */
export function getAt(root: JsonValue | undefined, pointer: string): JsonValue | undefined {
  let current: JsonValue | undefined = root;
  for (const segment of parsePointer(pointer)) {
    if (Array.isArray(current)) {
      const index = parseIndex(segment);
      if (index === null || index >= current.length) return undefined;
      current = current[index];
    } else if (isJsonObject(current)) {
      if (!hasOwn(current, segment)) return undefined;
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function containerFor(nextSegment: string): JsonValue {
  return parseIndex(nextSegment) !== null ? [] : {};
}

function checkWritableIndex(segment: string, pointer: string): number {
  const index = parseIndex(segment);
  if (index === null) {
    throw new DataError(`Cannot set path ${pointer}: non-numeric segment "${segment}" on a list`);
  }
  if (index > MAX_LIST_INDEX) {
    throw new DataError(`Cannot set path ${pointer}: list index ${index} exceeds ${MAX_LIST_INDEX}`);
  }
  return index;
}

function setIn(node: JsonValue | undefined, segments: string[], depth: number, value: JsonValue, pointer: string): JsonValue {
  if (depth === segments.length) return value;
  const segment = segments[depth]!;
  // A missing or null slot is vivified with a container chosen by the next segment.
  const base: JsonValue = node === undefined || node === null ? containerFor(segment) : node;
  if (Array.isArray(base)) {
    const index = checkWritableIndex(segment, pointer);
    const copy = base.slice();
    while (copy.length < index) copy.push(null);
    copy[index] = setIn(copy[index], segments, depth + 1, value, pointer);
    return copy;
  }
  if (isJsonObject(base)) {
    const copy: JsonObject = { ...base };
    const existing = hasOwn(base, segment) ? base[segment] : undefined;
    copy[segment] = setIn(existing, segments, depth + 1, value, pointer);
    return copy;
  }
  throw new DataError(`Cannot set path ${pointer}: "${segments.slice(0, depth).join("/")}" holds a primitive`);
}

/** Returns a new root with `value` written at `pointer`. Writing `/` replaces the root. */
export function setAt(root: JsonValue, pointer: string, value: JsonValue): JsonValue {
  const segments = parsePointer(pointer);
  const copy = cloneJson(value);
  if (segments.length === 0) return copy;
  if (root === null || typeof root !== "object") {
    throw new DataError(`Cannot set path ${pointer}: the root holds a primitive`);
  }
  return setIn(root, segments, 0, copy, pointer);
}

function deleteIn(node: JsonValue, segments: string[], depth: number): JsonValue | undefined {
  const segment = segments[depth]!;
  const last = depth === segments.length - 1;
  if (Array.isArray(node)) {
    const index = parseIndex(segment);
    if (index === null || index >= node.length) return undefined;
    const copy = node.slice();
    if (last) {
      copy[index] = null;
      return copy;
    }
    const child = copy[index];
    if (child === null || typeof child !== "object") return undefined;
    const next = deleteIn(child, segments, depth + 1);
    if (next === undefined) return undefined;
    copy[index] = next;
    return copy;
  }
  if (isJsonObject(node)) {
    if (!hasOwn(node, segment)) return undefined;
    const copy: JsonObject = { ...node };
    if (last) {
      delete copy[segment];
      return copy;
    }
    const child = node[segment]!;
    if (child === null || typeof child !== "object") return undefined;
    const next = deleteIn(child, segments, depth + 1);
    if (next === undefined) return undefined;
    copy[segment] = next;
    return copy;
  }
  return undefined;
}

/**
 * Returns a new root without the value at `pointer`. Deleting `/` resets the model to `{}`.
 * Deleting an absent path returns the root unchanged.
 */
export function deleteAt(root: JsonValue, pointer: string): JsonValue {
  const segments = parsePointer(pointer);
  if (segments.length === 0) return {};
  if (root === null || typeof root !== "object") return root;
  return deleteIn(root, segments, 0) ?? root;
}

/** Resolves `path` against a scope (spec: "Path resolution & scope"). */
export function resolvePath(path: string, scopePath = "/"): string {
  if (path.startsWith("/")) return normalizePointer(path);
  const scope = parsePointer(scopePath);
  if (path === "" || path === ".") return formatPointer(scope);
  return formatPointer([...scope, ...parsePointer(path)]);
}

/** Appends one raw (unencoded) segment to a pointer. */
export function childPointer(pointer: string, segment: string | number): string {
  return formatPointer([...parsePointer(pointer), String(segment)]);
}
