/**
 * Basic catalog `pluralize`. Exact counts 0, 1 and 2 use `zero`, `one` and `two` when given
 * (an empty string counts as given); everything else uses the English (en-US) CLDR rule,
 * `one` for 1 and `other` for the rest, and falls back to `other`.
 *
 * `Intl.PluralRules` is not used: Hermes does not provide it on all phones, and with the
 * locale pinned to en-US the rule is two lines anyway, so every device gives the same answer.
 */
import { toDisplayString, toNumericValue } from "../eval/coerce";
import type { A2uiFunction } from "./types";

const given = (value: unknown): boolean => value !== undefined && value !== null;

export const pluralize: A2uiFunction = {
  name: "pluralize",
  returnType: "string",
  execute(args) {
    const n = toNumericValue(args.value);
    let category = "other";
    if (n === 0 && given(args.zero)) category = "zero";
    else if (n === 1) category = "one";
    else if (n === 2 && given(args.two)) category = "two";
    const chosen = given(args[category]) ? args[category] : args.other;
    return given(chosen) ? toDisplayString(chosen) : "";
  },
};
