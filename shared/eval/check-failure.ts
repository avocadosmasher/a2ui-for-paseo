/**
 * Why a check rule fails, when the message it shows is a function's default one.
 *
 * A rule without a `message` of its own whose condition is a call of `required`, `length`,
 * `numeric` or `email` shows the default message of that function, which is English text in
 * the function's result. A device that shows the message can word it in the app's language
 * instead: this tells it which failure it is, with its number.
 *
 * Null in every other case, and the message is then shown as it is: the agent's own text
 * (`rule.message`), the message of a result read through `@path`, or the error of a
 * condition that could not be evaluated.
 */
import { getCallArgs, getCallName, isFunctionCall } from "../a2ui/dynamic";
import { BASIC_CATALOG_ID } from "../a2ui/spec";
import type { FunctionScope } from "../functions/types";
import { validatorFailure, type CheckFailure } from "../functions/validators";
import { isJsonObject } from "../model/json";
import { evaluate } from "./evaluate";

export function defaultCheckFailure(rule: unknown, scope: FunctionScope): CheckFailure | null {
  if (!isJsonObject(rule) || typeof rule.message === "string") return null;
  const condition: unknown = rule.condition;
  if (!isFunctionCall(condition)) return null;
  if (condition.catalogId !== undefined && condition.catalogId !== BASIC_CATALOG_ID) return null;
  try {
    const args = evaluate(getCallArgs(condition), scope);
    return isJsonObject(args) ? validatorFailure(getCallName(condition), args) : null;
  } catch {
    return null;
  }
}
