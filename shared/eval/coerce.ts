/** Value coercions defined by the A2UI v1.0 spec ("DynamicBoolean and CheckRule Coercion",
 * "Type conversion"). */
import type { ValidationResult } from "../a2ui/types";

export function isValidationResult(value: unknown): value is ValidationResult {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { valid?: unknown }).valid === "boolean"
  );
}

/** Coercion table for `DynamicBoolean`. */
export function toBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (isValidationResult(value)) return value.valid;
  if (typeof value === "string") return value.toLowerCase() === "true";
  if (typeof value === "number") return value !== 0 && !Number.isNaN(value);
  return false;
}

/** String conversion for interpolation and text display. */
export function toDisplayString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** Strict numeric parse: plain decimal literals only; `NaN` when not a finite number. */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value === "string") {
    const text = value.trim();
    if (!DECIMAL.test(text)) return Number.NaN;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }
  return Number.NaN;
}

/**
 * Numeric parse of the reference's basic functions (`parseNumericValue`): like `toNumber`,
 * and a boolean counts as 1 or 0. Used by `numeric`, `formatNumber`, `formatCurrency` and
 * `pluralize`.
 */
export function toNumericValue(value: unknown): number {
  if (typeof value === "boolean") return value ? 1 : 0;
  return toNumber(value);
}

/**
 * `ValidationResult` from a check condition (coercion rule 2).
 *
 * `ruleMessage` is `CheckRule.message`. When the condition is a function call
 * (`fromFunction`), an explicit rule message replaces the default message the function
 * returns; when it is a `@path` binding, the stored result's own message carries the finding
 * and the rule message is only the fallback (official cases `validation_result.yaml`, guide:
 * "an explicit rule message overrides the default message the condition function returns").
 */
export function toValidationResult(value: unknown, ruleMessage?: string, fromFunction = false): ValidationResult {
  if (isValidationResult(value)) {
    if (value.valid) return value;
    const own = typeof value.message === "string" ? value.message : undefined;
    return {
      ...value,
      message: fromFunction ? (ruleMessage ?? own) : (own ?? ruleMessage),
      severity: value.severity ?? "error",
    };
  }
  return toBoolean(value) ? { valid: true } : { valid: false, message: ruleMessage, severity: "error" };
}
