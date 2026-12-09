/** Basic catalog `regex`: validates a value against a pattern in the A2UI regex dialect
 * (see `regex-dialect.ts`; matching is done by `regex-engine.ts`, never by the JavaScript
 * engine's `RegExp`). Returns a `ValidationResult`. */
import { isDataBinding, isFunctionCall } from "../a2ui/dynamic";
import { toDisplayString } from "../eval/coerce";
import { ExpressionError } from "../eval/errors";
import { analyzeRegex, compileRegex, countCodePoints, MAX_VALUE_CODE_POINTS } from "./regex-dialect";
import { matchProgram, MAX_MATCH_STEPS, RegexBudgetError, regexStepsUsed, type RegexProgram } from "./regex-engine";
import type { A2uiFunction } from "./types";

/** Results of recent matches: a form re-evaluates every check on every render. */
const RESULT_CACHE_LIMIT = 256;
const RESULT_CACHE_MAX_VALUE = 512;
const results = new Map<string, { matched: boolean; steps: number }>();
let work = 0;

/**
 * Matching steps the `regex` calls so far would have cost without the result cache. The
 * server uses the difference around one evaluation of a form to bound what a device has to
 * compute when it draws that form for the first time.
 */
export function regexWork(): number {
  return work;
}

/**
 * Budget for all `regex` calls together, per second. One match is bounded by
 * `MAX_MATCH_STEPS`, but a form can hold many checks on the same field, and a long pasted
 * value re-runs all of them in one render. When the budget of the current second is spent,
 * further calls fail with an expression error until the next second instead of blocking the
 * device. Ordinary forms use a fraction of a percent of it.
 */
export const REGEX_WINDOW_MS = 1000;
export const REGEX_WINDOW_STEPS = 4 * MAX_MATCH_STEPS;
let windowStart = 0;
let windowSteps = 0;

function windowAllowance(): number {
  const now = Date.now();
  if (now - windowStart >= REGEX_WINDOW_MS || now < windowStart) {
    windowStart = now;
    windowSteps = 0;
  }
  return REGEX_WINDOW_STEPS - windowSteps;
}

/** Starts a fresh budget window (the server does this before it evaluates a form it validates). */
export function resetRegexWindow(): void {
  windowStart = Date.now();
  windowSteps = 0;
}

class RegexOverloadError extends Error {}

function test(pattern: string, program: RegexProgram, text: string): boolean {
  const cacheable = text.length <= RESULT_CACHE_MAX_VALUE;
  const key = cacheable ? `${pattern}\u0000${text}` : "";
  if (cacheable) {
    const known = results.get(key);
    if (known !== undefined) {
      work += known.steps;
      return known.matched;
    }
  }
  const allowance = windowAllowance();
  if (allowance <= 0) throw new RegexOverloadError("regex budget of this second is spent");
  const before = regexStepsUsed();
  let matched: boolean;
  try {
    matched = matchProgram(program, text, Math.min(MAX_MATCH_STEPS, allowance));
  } finally {
    const used = regexStepsUsed() - before;
    work += used;
    windowSteps += used;
  }
  if (cacheable) {
    if (results.size >= RESULT_CACHE_LIMIT) results.delete(results.keys().next().value as string);
    results.set(key, { matched, steps: regexStepsUsed() - before });
  }
  return matched;
}

export const regex: A2uiFunction = {
  name: "regex",
  returnType: "validationResult",
  checkArgs({ pattern }) {
    // The catalog types `pattern` as a plain string; anything dynamic is rejected by the schema.
    if (typeof pattern !== "string" || isDataBinding(pattern) || isFunctionCall(pattern)) return null;
    const analysis = analyzeRegex(pattern);
    return analysis.ok ? null : `regex pattern ${JSON.stringify(pattern)} rejected: ${analysis.message}`;
  },
  execute({ value, pattern }) {
    if (typeof pattern !== "string") throw new ExpressionError("regex: args.pattern must be a string");
    let program: RegexProgram;
    try {
      program = compileRegex(pattern);
    } catch (error) {
      throw new ExpressionError(error instanceof Error ? error.message : String(error));
    }
    const text = toDisplayString(value);
    // Spec: a value over 4,096 code points does not match; no error.
    if (text.length > MAX_VALUE_CODE_POINTS * 2 || countCodePoints(text) > MAX_VALUE_CODE_POINTS) {
      return { valid: false, message: "Value exceeds the maximum length for pattern matching." };
    }
    try {
      return test(pattern, program, text) ? { valid: true } : { valid: false, message: "Value does not match required pattern." };
    } catch (error) {
      if (error instanceof RegexOverloadError) {
        throw new ExpressionError("regex: EXCESSIVE_REPETITION: this form runs too many expensive regex checks at once; use fewer or simpler patterns");
      }
      if (error instanceof RegexBudgetError) {
        throw new ExpressionError(
          `regex: EXCESSIVE_REPETITION: pattern ${JSON.stringify(pattern)} needs too many steps for a value of ${countCodePoints(text)} characters; lower its {n,m} counts or anchor it with ^`,
        );
      }
      throw error;
    }
  },
};
