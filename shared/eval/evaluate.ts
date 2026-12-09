/**
 * Resolves dynamic values (`@path` bindings and `@call` function calls) against a surface's
 * data model, and evaluates `@checks`.
 */
import { getCallArgs, getCallName, getPathOf, isDataBinding, isFunctionCall, unescapeLiteralKey } from "../a2ui/dynamic";
import { BASIC_CATALOG_ID, INDEX_FUNCTION } from "../a2ui/spec";
import type { CheckRule, FunctionCall, ValidationResult } from "../a2ui/types";
import type { JsonValue } from "../model/json";
import { isJsonObject } from "../model/json";
import { getAt, resolvePath } from "../model/pointer";
import type { FunctionRegistry, FunctionScope } from "../functions/types";
import { toBoolean, toDisplayString, toNumber, toValidationResult } from "./coerce";
import { ExpressionError, errorMessage } from "./errors";

/** Maximum nesting of function calls and interpolations (conformance: limit 100). */
export const MAX_EVAL_DEPTH = 100;
/**
 * Maximum nesting of literal arrays and objects inside one dynamic value. Validated forms
 * stay far below it (`MAX_JSON_DEPTH`); it keeps evaluation from overflowing the stack on
 * anything else.
 */
export const MAX_LITERAL_DEPTH = 64;

export function createScope(
  dataModel: JsonValue,
  functions: FunctionRegistry,
  options: Partial<Pick<FunctionScope, "scopePath" | "indexStack" | "userActivated">> = {},
): FunctionScope {
  return {
    dataModel,
    functions,
    scopePath: options.scopePath ?? "/",
    indexStack: options.indexStack ?? [],
    userActivated: options.userActivated ?? false,
    depth: 0,
  };
}

/** A child scope for one item of a list template. */
export function itemScope(scope: FunctionScope, itemPath: string, index: number): FunctionScope {
  return { ...scope, scopePath: itemPath, indexStack: [...scope.indexStack, index] };
}

export function readPath(path: string, scope: FunctionScope): JsonValue | undefined {
  return getAt(scope.dataModel, resolvePath(path, scope.scopePath));
}

export function callFunction(call: FunctionCall, scope: FunctionScope): unknown {
  const name = getCallName(call);
  if (scope.depth >= MAX_EVAL_DEPTH) throw new ExpressionError("Max recursion depth exceeded");
  const inner: FunctionScope = { ...scope, depth: scope.depth + 1 };
  if (name === INDEX_FUNCTION) {
    const index = scope.indexStack[scope.indexStack.length - 1];
    if (index === undefined) {
      throw new ExpressionError(
        "@index function can only be evaluated inside a collection template iteration scope.",
      );
    }
    const offsetRaw = evaluate(getCallArgs(call).offset ?? 0, inner);
    const offset = toNumber(offsetRaw);
    return index + (Number.isNaN(offset) ? 0 : offset);
  }
  if (call.catalogId !== undefined && call.catalogId !== BASIC_CATALOG_ID) {
    throw new ExpressionError(`Catalog not found: ${call.catalogId}`);
  }
  const fn = scope.functions.get(name);
  if (!fn) throw new ExpressionError(`Function "${name}" is not available in this renderer`);
  if (fn.requiresUserActivation && !scope.userActivated) {
    throw new ExpressionError(`Function "${name}" can only run from a user action`);
  }
  const args: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(getCallArgs(call))) {
    args[key] = evaluate(value, inner);
  }
  return fn.execute(args, inner);
}

/**
 * Evaluates a dynamic value. Bindings and calls are resolved at every depth of a literal
 * array or object (so `and.values` may hold calls, and `action.context` may hold
 * `{"item": {"id": {"@path": "/id"}}}`), and `@@` keys of literal objects are unescaped at
 * every depth, as the reference binder does. Data read through a binding is returned as it
 * is. Throws `ExpressionError` on failure.
 */
export function evaluate(value: unknown, scope: FunctionScope): unknown {
  return evaluateNested(value, scope, 0);
}

function evaluateNested(value: unknown, scope: FunctionScope, depth: number): unknown {
  if (value === null || typeof value !== "object") return value;
  if (isDataBinding(value)) return readPath(getPathOf(value), scope);
  if (isFunctionCall(value)) return callFunction(value, scope);
  if (depth >= MAX_LITERAL_DEPTH) throw new ExpressionError("Maximum dynamic value nesting depth exceeded");
  if (Array.isArray(value)) return value.map((entry) => evaluateNested(entry, scope, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    // defineProperty: an unescaped or literal "__proto__" key must stay an ordinary key.
    Object.defineProperty(out, unescapeLiteralKey(key), {
      value: evaluateNested(entry, scope, depth + 1),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

export interface Evaluated<T> {
  value: T;
  error: string | null;
}

/** Evaluates without throwing; a failure resolves to `fallback` (spec: binding -> null). */
export function evaluateSafe(value: unknown, scope: FunctionScope): Evaluated<unknown> {
  try {
    return { value: evaluate(value, scope), error: null };
  } catch (error) {
    return { value: null, error: errorMessage(error) };
  }
}

export function evaluateString(value: unknown, scope: FunctionScope): Evaluated<string> {
  const result = evaluateSafe(value, scope);
  return { value: toDisplayString(result.value), error: result.error };
}

export function evaluateBoolean(value: unknown, scope: FunctionScope): Evaluated<boolean> {
  const result = evaluateSafe(value, scope);
  return { value: toBoolean(result.value), error: result.error };
}

/** Evaluates a `DynamicStringList`; non-string entries are dropped. */
export function evaluateStringList(value: unknown, scope: FunctionScope): Evaluated<string[]> {
  const result = evaluateSafe(value, scope);
  const list = Array.isArray(result.value)
    ? result.value.filter((entry): entry is string => typeof entry === "string")
    : [];
  return { value: list, error: result.error };
}

export interface CheckOutcome extends ValidationResult {
  ruleIndex: number;
}

/** Evaluates every rule; returns the failing ones in order. */
export function failingChecks(rules: unknown, scope: FunctionScope): CheckOutcome[] {
  if (!Array.isArray(rules)) return [];
  const failures: CheckOutcome[] = [];
  rules.forEach((rule: unknown, ruleIndex) => {
    if (!isJsonObject(rule)) return;
    const { condition, message } = rule as unknown as CheckRule;
    const fallback = typeof message === "string" ? message : undefined;
    let result: ValidationResult;
    try {
      result = toValidationResult(evaluate(condition, scope), fallback, isFunctionCall(condition));
    } catch (error) {
      result = { valid: false, message: fallback ?? errorMessage(error), severity: "error" };
    }
    if (!result.valid) failures.push({ ...result, ruleIndex });
  });
  return failures;
}

/**
 * The failures that stop an action. Rules with severity `warning` or `info` are shown but do
 * not block (conformance: `test_validation_result_warning_and_info_non_blocking`).
 */
export function blockingChecks(failures: CheckOutcome[]): CheckOutcome[] {
  return failures.filter((failure) => (failure.severity ?? "error") === "error");
}
