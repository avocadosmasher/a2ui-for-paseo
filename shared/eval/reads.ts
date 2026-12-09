/**
 * Which data paths an expression reads. Used to tell whether a value that leaves the device
 * without a button press (a media URL) can contain what the user typed.
 */
import { getCallArgs, getCallName, getPathOf, isDataBinding, isFunctionCall } from "../a2ui/dynamic";
import { isCallPart, isPathPart, parseTemplate, type ArgValue } from "../functions/expression";
import type { FunctionScope } from "../functions/types";
import { isJsonObject } from "../model/json";
import { parsePointer, resolvePath } from "../model/pointer";

const WHOLE_MODEL = "/";

function addPath(path: string, scope: FunctionScope, out: Set<string>): void {
  try {
    out.add(resolvePath(path, scope.scopePath));
  } catch {
    // Not a valid pointer: it reads nothing.
  }
}

function templateReads(part: ArgValue, scope: FunctionScope, out: Set<string>, depth: number): void {
  if (isPathPart(part)) addPath(part.path, scope, out);
  else if (isCallPart(part)) {
    if (part.call === "formatString" && typeof part.args.value === "string") stringTemplateReads(part.args.value, scope, out, depth + 1);
    for (const arg of Object.values(part.args)) templateReads(arg, scope, out, depth + 1);
  }
}

function stringTemplateReads(template: string, scope: FunctionScope, out: Set<string>, depth: number): void {
  if (depth > 100) {
    out.add(WHOLE_MODEL);
    return;
  }
  try {
    for (const part of parseTemplate(template)) templateReads(part, scope, out, depth);
  } catch {
    // An unparsable template fails at evaluation and produces no value.
  }
}

function collect(value: unknown, scope: FunctionScope, out: Set<string>, depth: number): void {
  if (value === null || typeof value !== "object") return;
  if (depth > 100) {
    out.add(WHOLE_MODEL);
    return;
  }
  if (isDataBinding(value)) {
    addPath(getPathOf(value), scope, out);
    return;
  }
  if (isFunctionCall(value)) {
    const args = getCallArgs(value);
    if (getCallName(value) === "formatString") {
      if (typeof args.value === "string") stringTemplateReads(args.value, scope, out, depth + 1);
      // A template that itself comes from data can interpolate any path.
      else if (args.value !== undefined) out.add(WHOLE_MODEL);
    }
    for (const arg of Object.values(args)) collect(arg, scope, out, depth + 1);
    return;
  }
  if (Array.isArray(value)) for (const entry of value) collect(entry, scope, out, depth + 1);
  else if (isJsonObject(value)) for (const entry of Object.values(value)) collect(entry, scope, out, depth + 1);
}

/**
 * Absolute data paths `value` reads when it is evaluated in `scope` (bindings, `${...}`
 * paths of `formatString` templates, arguments of nested calls). `/` stands for "possibly
 * the whole model".
 */
export function readPaths(value: unknown, scope: FunctionScope): string[] {
  const out = new Set<string>();
  collect(value, scope, out, 0);
  return [...out];
}

/** True when one path is the other or lies inside it (so a write to one changes a read of the other). */
export function pathsOverlap(a: string, b: string): boolean {
  let left: string[];
  let right: string[];
  try {
    left = parsePointer(a);
    right = parsePointer(b);
  } catch {
    return false;
  }
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) if (left[i] !== right[i]) return false;
  return true;
}
