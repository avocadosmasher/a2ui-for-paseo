/** Basic catalog `formatString`: `${...}` interpolation of data and function results. */
import { CALL_KEY, PATH_KEY } from "../a2ui/spec";
import type { FunctionCall } from "../a2ui/types";
import { toDisplayString } from "../eval/coerce";
import { ExpressionError, ParseError } from "../eval/errors";
import { callFunction, readPath } from "../eval/evaluate";
import type { JsonValue } from "../model/json";
import { type ArgValue, isCallPart, isPathPart, parseTemplate, type CallPart } from "./expression";
import type { A2uiFunction, FunctionScope } from "./types";

/** Converts a parsed `${name(...)}` call to a wire-format FunctionCall. */
function toFunctionCall(part: CallPart): FunctionCall {
  const args: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(part.args)) args[key] = toWireValue(value);
  return { [CALL_KEY]: part.call, args };
}

function toWireValue(value: ArgValue): JsonValue {
  if (isPathPart(value)) return { [PATH_KEY]: value.path };
  if (isCallPart(value)) return toFunctionCall(value) as unknown as JsonValue;
  return value;
}

export function interpolate(template: string, scope: FunctionScope): string {
  let parts;
  try {
    parts = parseTemplate(template);
  } catch (error) {
    if (error instanceof ParseError) throw new ExpressionError(`formatString: ${error.message}`);
    throw error;
  }
  return parts
    .map((part) => {
      if (isPathPart(part)) return toDisplayString(readPath(part.path, scope));
      if (isCallPart(part)) return toDisplayString(callFunction(toFunctionCall(part), scope));
      return toDisplayString(part);
    })
    .join("");
}

export const formatString: A2uiFunction = {
  name: "formatString",
  returnType: "string",
  execute({ value }, scope) {
    return interpolate(toDisplayString(value), scope);
  },
};
