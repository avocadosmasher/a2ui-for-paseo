/**
 * Renderer-side functions available to surfaces. Add a function by creating its module in
 * this folder and listing it here; `BASIC_FUNCTIONS` in `shared/a2ui/spec.ts` lists the
 * full basic catalog, and `missingBasicFunctions()` reports what is not implemented yet.
 */
import { BASIC_FUNCTIONS } from "../a2ui/spec";
import { formatDate } from "./format-date";
import { formatString } from "./format-string";
import { and, not, or } from "./logic";
import { formatCurrency, formatNumber } from "./number-format";
import { openUrl } from "./open-url";
import { pluralize } from "./pluralize";
import { regex } from "./regex";
import type { A2uiFunction, FunctionRegistry } from "./types";
import { email, length, numeric, required } from "./validators";

const IMPLEMENTED: readonly A2uiFunction[] = [
  required,
  regex,
  length,
  numeric,
  email,
  formatString,
  formatNumber,
  formatCurrency,
  formatDate,
  pluralize,
  openUrl,
  and,
  or,
  not,
];

export const FUNCTIONS: FunctionRegistry = new Map(IMPLEMENTED.map((fn) => [fn.name, fn]));

export function missingBasicFunctions(): string[] {
  return BASIC_FUNCTIONS.filter((name) => !FUNCTIONS.has(name));
}
