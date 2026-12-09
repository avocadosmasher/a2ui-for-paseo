/**
 * Finds the expressions of one component that fail to evaluate. A failing binding or call
 * resolves to nothing (spec: `EXPRESSION_ERROR`), which a reader of the form cannot tell
 * from an empty value, so the server reports these to the agent and the client marks them.
 */
import { getCallArgs, isDataBinding, isFunctionCall } from "../a2ui/dynamic";
import { CALL_KEY, CHECKS_KEY } from "../a2ui/spec";
import type { ComponentDef } from "../a2ui/types";
import type { FunctionScope } from "../functions/types";
import { isJsonObject } from "../model/json";
import { errorMessage } from "./errors";
import { evaluate } from "./evaluate";

export interface ProbeOptions {
  /** Also evaluate what a press would run (`action`), as a user gesture. Nothing is opened. */
  actions: boolean;
  /** Also evaluate `@checks` conditions (a failing one already shows as a failed check). */
  checks: boolean;
}

/** Evaluates every binding and call of `component` once; `report` gets those that throw. */
export function probeExpressions(
  component: ComponentDef,
  scope: FunctionScope,
  options: ProbeOptions,
  report: (property: string, message: string) => void,
): void {
  const probe = (value: unknown, at: FunctionScope, property: string): void => {
    if (isDataBinding(value) || isFunctionCall(value)) {
      try {
        evaluate(value, at);
      } catch (error) {
        report(property, errorMessage(error));
      }
      return;
    }
    if (Array.isArray(value)) value.forEach((entry, index) => probe(entry, at, `${property}/${index}`));
    else if (isJsonObject(value)) for (const [key, entry] of Object.entries(value)) probe(entry, at, `${property}/${key}`);
  };
  for (const [key, value] of Object.entries(component)) {
    if (key === "id" || key === "component") continue;
    if (key === CHECKS_KEY && !options.checks) continue;
    if (key === "action") {
      if (!options.actions || !isJsonObject(value)) continue;
      const pressed = { ...scope, userActivated: true };
      if (isJsonObject(value.event)) probe(value.event, pressed, "action/event");
      // The call itself is not run (it would open a URL); its arguments are.
      else if (isFunctionCall(value.functionCall)) probe(getCallArgs(value.functionCall), pressed, "action/functionCall/args");
      continue;
    }
    probe(value, scope, key);
  }
}

const callCache = new WeakMap<object, boolean>();

function containsCall(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (Array.isArray(current)) pending.push(...current);
    else if (isJsonObject(current)) {
      if (typeof current[CALL_KEY] === "string") return true;
      pending.push(...Object.values(current));
    }
  }
  return false;
}

/**
 * Messages of the display expressions of `component` that fail in `scope` (not `action`,
 * not `@checks`). Components without any function call are answered without evaluating:
 * a plain binding cannot fail.
 */
export function displayErrors(component: ComponentDef, scope: FunctionScope): string[] {
  let hasCall = callCache.get(component);
  if (hasCall === undefined) {
    hasCall = containsCall(component);
    callCache.set(component, hasCall);
  }
  if (!hasCall) return [];
  const messages: string[] = [];
  probeExpressions(component, scope, { actions: false, checks: false }, (_property, message) => {
    if (!messages.includes(message)) messages.push(message);
  });
  return messages;
}
