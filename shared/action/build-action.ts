/** Builds the spec `action` message (renderer -> agent) for a component's `action.event`. */
import { A2UI_VERSION } from "../a2ui/spec";
import type { ActionMessage, ComponentDef } from "../a2ui/types";
import { toDisplayString } from "../eval/coerce";
import { evaluate } from "../eval/evaluate";
import type { FunctionScope } from "../functions/types";
import type { JsonObject, JsonValue } from "../model/json";
import { isJsonObject } from "../model/json";

export interface EventAction {
  name: string;
  userMessage?: unknown;
  context?: Record<string, unknown>;
}

export function eventActionOf(component: ComponentDef): EventAction | null {
  const action = component.action;
  if (!isJsonObject(action) || !isJsonObject(action.event)) return null;
  const event = action.event;
  if (typeof event.name !== "string") return null;
  return event as unknown as EventAction;
}

/** Makes an evaluated value JSON-safe (`undefined` becomes `null`). */
function toJson(value: unknown): JsonValue {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

/**
 * Resolves `context` and `userMessage` in `scope` (which must be user-activated) and returns
 * the action message. Throws `ExpressionError` when a context value cannot be evaluated
 * (spec: an action pipeline failure stops the action).
 */
export function buildActionMessage(input: {
  surfaceId: string;
  component: ComponentDef;
  event: EventAction;
  scope: FunctionScope;
  timestamp: string;
}): ActionMessage {
  const scope = { ...input.scope, userActivated: true };
  const context: JsonObject = {};
  for (const [key, value] of Object.entries(input.event.context ?? {})) {
    context[key] = toJson(evaluate(value, scope));
  }
  const action: ActionMessage["action"] = {
    name: input.event.name,
    surfaceId: input.surfaceId,
    sourceComponentId: input.component.id,
    timestamp: input.timestamp,
    context,
  };
  if (input.event.userMessage !== undefined) {
    action.userMessage = toDisplayString(evaluate(input.event.userMessage, scope));
  }
  return { version: A2UI_VERSION, action };
}
