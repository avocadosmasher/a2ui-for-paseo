/** Basic catalog logical functions: `and`, `or`, `not` (operands use DynamicBoolean coercion). */
import { toBoolean } from "../eval/coerce";
import { ExpressionError } from "../eval/errors";
import type { A2uiFunction } from "./types";

function operands(name: string, values: unknown): boolean[] {
  if (!Array.isArray(values) || values.length < 2) {
    throw new ExpressionError(`${name} needs an args.values array with at least 2 entries`);
  }
  return values.map(toBoolean);
}

export const and: A2uiFunction = {
  name: "and",
  returnType: "boolean",
  execute({ values }) {
    return operands("and", values).every(Boolean);
  },
};

export const or: A2uiFunction = {
  name: "or",
  returnType: "boolean",
  execute({ values }) {
    return operands("or", values).some(Boolean);
  },
};

export const not: A2uiFunction = {
  name: "not",
  returnType: "boolean",
  execute({ value }) {
    return !toBoolean(value);
  },
};
