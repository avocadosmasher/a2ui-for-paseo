/**
 * What a failing `@checks` rule says under a field or a button.
 *
 * The agent's own message (`CheckRule.message`) is shown as it is. A rule without one whose
 * condition is a basic validator shows that function's default message, which is fixed
 * English in the function's result; here it is worded in the app's language instead, from
 * what failed (`defaultCheckFailure`). Pure functions, no React.
 */
import { CHECKS_KEY } from "../../shared/a2ui/spec";
import type { ComponentDef } from "../../shared/a2ui/types";
import { defaultCheckFailure } from "../../shared/eval/check-failure";
import { failingChecks, type CheckOutcome } from "../../shared/eval/evaluate";
import type { FunctionScope } from "../../shared/functions/types";
import type { CheckFailure } from "../../shared/functions/validators";
import type { MessageKey, Translate } from "../message";

/** A failing check as a component shows it; `failure` is set when its message is a validator's default. */
export interface ShownCheck extends CheckOutcome {
  failure: CheckFailure | null;
}

const CHECK_KEYS: Readonly<Record<CheckFailure["check"], MessageKey>> = {
  required: "checks.required",
  minLength: "checks.minLength",
  maxLength: "checks.maxLength",
  notNumber: "checks.notNumber",
  minValue: "checks.minValue",
  maxValue: "checks.maxValue",
  email: "checks.email",
};

/** The failing `@checks` of a component, each with what a default message stands for. */
export function shownChecks(def: ComponentDef, scope: FunctionScope): ShownCheck[] {
  const rules: unknown = def[CHECKS_KEY];
  return failingChecks(rules, scope).map((outcome) => ({
    ...outcome,
    failure: Array.isArray(rules) ? defaultCheckFailure(rules[outcome.ruleIndex], scope) : null,
  }));
}

/**
 * The text of a failing check: the agent's message as it is, a validator's default message
 * in the app's language, or null when the check has no message at all.
 */
export function checkText(check: ShownCheck, t: Translate): string | null {
  if (check.failure) return t(CHECK_KEYS[check.failure.check], "n" in check.failure ? { n: check.failure.n } : undefined);
  return check.message ?? null;
}
