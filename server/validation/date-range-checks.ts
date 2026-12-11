/**
 * What the schema cannot say about a `DateRangeInput` (`shared/a2ui/schemas/paseo_catalog.json`),
 * checked on the component as written, without data:
 *
 * - `start` and `end` are where the picker writes the two days, so each must be a `@path`
 *   binding (the catalog asks for one), to two separate paths: one inside the other would
 *   overwrite it.
 * - Literal limits must leave a period to pick: `min` not after `max`, `minDays` not above
 *   `maxDays`, and `minDays` days between a literal `min` and `max`.
 * - A check must read data. The component has no `value`, so the official Express compiler
 *   does not put the component's binding into `?required("message")`: it compiles to
 *   `required` of the literal message, which never fails. Said with the Express fix.
 *
 * Bound limits are the agent's data; the picker reads them as they come (`date-range-logic.ts`).
 */
import { getPathOf, isDataBinding, isFunctionCall } from "../../shared/a2ui/dynamic";
import { CHECKS_KEY } from "../../shared/a2ui/spec";
import { parseDay, spanDays } from "../../shared/date-range";
import { createScope } from "../../shared/eval/evaluate";
import { pathsOverlap, readPaths } from "../../shared/eval/reads";
import { FUNCTIONS } from "../../shared/functions/registry";
import { isJsonObject } from "../../shared/model/json";
import type { Issue } from "./explain";

const SIDES = { start: "first", end: "last" } as const;

export function dateRangeIssues(component: Record<string, unknown>, path: string): Issue[] {
  const issues: Issue[] = [];
  for (const [side, which] of Object.entries(SIDES)) {
    if (component[side] !== undefined && !isDataBinding(component[side])) {
      issues.push({ path: `${path}/${side}`, message: `must be a {"@path": "/pointer"} binding: DateRangeInput writes the ${which} day there` });
    }
  }
  if (isDataBinding(component.start) && isDataBinding(component.end)) {
    const start = getPathOf(component.start);
    const end = getPathOf(component.end);
    // Two relative paths resolve against the same item; compared as written they overlap exactly when they will.
    if (pathsOverlap(start.startsWith("/") ? start : `/${start}`, end.startsWith("/") ? end : `/${end}`)) {
      issues.push({ path: `${path}/end`, message: `start and end must be bound to two separate paths; ${JSON.stringify(start)} and ${JSON.stringify(end)} overlap` });
    }
  }

  const min = typeof component.min === "string" ? parseDay(component.min) : null;
  const max = typeof component.max === "string" ? parseDay(component.max) : null;
  const minDays = typeof component.minDays === "number" ? component.minDays : null;
  const maxDays = typeof component.maxDays === "number" ? component.maxDays : null;
  if (min && max && spanDays(min, max) < 1) {
    issues.push({ path: `${path}/max`, message: `${JSON.stringify(component.max)} is before min ${JSON.stringify(component.min)}` });
  } else if (min && max && minDays !== null && spanDays(min, max) < minDays) {
    issues.push({
      path: `${path}/minDays`,
      message: `${minDays} days do not fit between min ${JSON.stringify(component.min)} and max ${JSON.stringify(component.max)} (${spanDays(min, max)} days)`,
    });
  }
  if (minDays !== null && maxDays !== null && minDays > maxDays) {
    issues.push({ path: `${path}/minDays`, message: `${minDays} is more than maxDays ${maxDays}` });
  }

  const checks = component[CHECKS_KEY];
  if (Array.isArray(checks)) {
    const scope = createScope({}, FUNCTIONS);
    checks.forEach((rule, index) => {
      const condition = isJsonObject(rule) ? rule.condition : undefined;
      if (condition === undefined || (isFunctionCall(condition) || isDataBinding(condition) ? readPaths(condition, scope).length > 0 : false)) return;
      issues.push({
        path: `${path}/${CHECKS_KEY}/${index}/condition`,
        message:
          'this check reads no data path, so it never sees the dates; name the path, e.g. {"@call":"required","args":{"value":{"@path":"/to"}}} (Express: ?required($/to, "Pick the dates"))',
      });
    });
  }
  return issues;
}
