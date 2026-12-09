/** Basic catalog validation functions: `required`, `length`, `numeric`, `email`.
 * v1.0 validators return a `ValidationResult`: `{ valid: true }`, or `{ valid: false }` with
 * the default `message` (and `code`, where the reference has one) of the reference
 * implementation. A `CheckRule.message` replaces the default message (see `toValidationResult`).
 *
 * What a function returns is fixed English: it is part of the form's data and the same on
 * the daemon and on every device. Each validator therefore first states WHY a value fails
 * (`CheckFailure`, without words) and derives its message from that, so that a device can
 * word the same failure in the app's language when it shows a default message
 * (`defaultCheckFailure` in `shared/eval/check-failure.ts`). */
import type { ValidationResult } from "../a2ui/types";
import { toNumericValue } from "../eval/coerce";
import type { A2uiFunction } from "./types";

/** Why a value fails one of the basic validators. */
export type CheckFailure =
  | { check: "required" }
  | { check: "minLength"; n: number }
  | { check: "maxLength"; n: number }
  | { check: "notNumber" }
  | { check: "minValue"; n: number }
  | { check: "maxValue"; n: number }
  | { check: "email" };

/** The default message of a failure: the wording of the reference implementation. */
export function defaultCheckMessage(failure: CheckFailure): string {
  switch (failure.check) {
    case "required":
      return "This field is required.";
    case "minLength":
      return `Minimum length is ${failure.n}.`;
    case "maxLength":
      return `Maximum length is ${failure.n}.`;
    case "notNumber":
      return "Value must be a valid number.";
    case "minValue":
      return `Minimum value is ${failure.n}.`;
    case "maxValue":
      return `Maximum value is ${failure.n}.`;
    case "email":
      return "Please enter a valid email address (e.g. user@example.com).";
  }
}

function result(failure: CheckFailure | null): ValidationResult {
  return failure ? { valid: false, message: defaultCheckMessage(failure) } : { valid: true };
}

const isLimit = (value: unknown): value is number => typeof value === "number" && !Number.isNaN(value);

function requiredFailure({ value }: Record<string, unknown>): CheckFailure | null {
  const missing = value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
  return missing ? { check: "required" } : null;
}

export const required: A2uiFunction = {
  name: "required",
  returnType: "validationResult",
  execute: (args) => result(requiredFailure(args)),
};

/**
 * Length in code points for text (so one emoji is one character, as the `regex` limits are
 * counted), item count for arrays, and the length of the standard string form for numbers
 * and booleans (spec "Type conversion"). The reference counts UTF-16 units and gives 0 for
 * numbers; see ARCHITECTURE.md, "Deliberate differences".
 */
export function lengthOf(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (Array.isArray(value)) return value.length;
  const text = typeof value === "string" ? value : String(value);
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) i += 1;
    }
    count += 1;
  }
  return count;
}

function lengthFailure({ value, min, max }: Record<string, unknown>): CheckFailure | null {
  const size = lengthOf(value);
  if (isLimit(min) && size < min) return { check: "minLength", n: min };
  if (isLimit(max) && size > max) return { check: "maxLength", n: max };
  return null;
}

export const length: A2uiFunction = {
  name: "length",
  returnType: "validationResult",
  execute: (args) => result(lengthFailure(args)),
};

function numericFailure({ value, min, max }: Record<string, unknown>): CheckFailure | null {
  const number = toNumericValue(value);
  if (Number.isNaN(number)) return { check: "notNumber" };
  if (isLimit(min) && number < min) return { check: "minValue", n: min };
  if (isLimit(max) && number > max) return { check: "maxValue", n: max };
  return null;
}

export const numeric: A2uiFunction = {
  name: "numeric",
  returnType: "validationResult",
  execute: (args) => result(numericFailure(args)),
};

/**
 * Implementation guide: "a standard email regex pattern (e.g., /^[^\s@]+@[^\s@]+\.[^\s@]+$/)";
 * the official cases add that a one-character top-level domain is invalid. The reference
 * narrows this to ASCII letters, which rejects internationalised addresses; this does not.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

function emailFailure({ value }: Record<string, unknown>): CheckFailure | null {
  return typeof value === "string" && value.length <= 320 && EMAIL.test(value) ? null : { check: "email" };
}

export const email: A2uiFunction = {
  name: "email",
  returnType: "validationResult",
  execute(args) {
    const failure = emailFailure(args);
    if (!failure) return { valid: true };
    return { valid: false, code: "INVALID_EMAIL", severity: "error", message: defaultCheckMessage(failure) };
  },
};

const FAILURES: Readonly<Record<string, (args: Record<string, unknown>) => CheckFailure | null>> = {
  required: requiredFailure,
  length: lengthFailure,
  numeric: numericFailure,
  email: emailFailure,
};

/**
 * Why the validator `name` rejects `args` (already evaluated), or null when it accepts them
 * or `name` is not one of the validators above.
 */
export function validatorFailure(name: string, args: Record<string, unknown>): CheckFailure | null {
  return Object.prototype.hasOwnProperty.call(FAILURES, name) ? FAILURES[name]!(args) : null;
}
