/** Recognising the dynamic forms of a value (spec: "Reserved Protocol Directives"). */
import type { JsonObject, JsonValue } from "../model/json";
import { isJsonObject } from "../model/json";
import type { ChildTemplate, DataBinding, FunctionCall } from "./types";
import { CALL_KEY, PATH_KEY } from "./spec";

export function isDataBinding(value: unknown): value is DataBinding {
  return isJsonObject(value) && typeof value[PATH_KEY] === "string";
}

export function isFunctionCall(value: unknown): value is FunctionCall {
  return isJsonObject(value) && typeof value[CALL_KEY] === "string";
}

export function isChildTemplate(value: unknown): value is ChildTemplate {
  return (
    isJsonObject(value) &&
    typeof value.componentId === "string" &&
    typeof value.path === "string" &&
    !Array.isArray(value)
  );
}

/**
 * Plain objects escape literal `@` keys by doubling the prefix: `"@@type"` means `"@type"`.
 * Applied to the keys of literal objects only (never to bindings or calls), at every depth
 * (`shared/eval/evaluate.ts`).
 */
export function unescapeLiteralKey(key: string): string {
  return key.startsWith("@@") ? key.slice(1) : key;
}

/** Whether `value` contains a binding or a call at any depth (so its result depends on data). */
export function hasDynamicPart(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (Array.isArray(current)) pending.push(...current);
    else if (isJsonObject(current)) {
      if (typeof current[PATH_KEY] === "string" || typeof current[CALL_KEY] === "string") return true;
      pending.push(...Object.values(current));
    }
  }
  return false;
}

/** Keys with a single leading `@` that are not protocol directives are disallowed. */
export function isReservedDirectiveKey(key: string): boolean {
  return /^@([^@]|$)/.test(key);
}

export function getPathOf(binding: DataBinding): string {
  return binding[PATH_KEY];
}

export function getCallName(call: FunctionCall): string {
  return call[CALL_KEY];
}

export function getCallArgs(call: FunctionCall): Record<string, JsonValue> {
  return isJsonObject(call.args) ? (call.args as Record<string, JsonValue>) : {};
}
