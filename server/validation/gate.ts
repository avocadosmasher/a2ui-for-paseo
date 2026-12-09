/**
 * The official-schema gate for agent -> renderer messages, in time proportional to the
 * message size (see `schemas.ts` for why the official schema cannot be run as one piece).
 *
 * - the envelope is checked against the official message definition, with each component
 *   standing in as "an object";
 * - each component is checked against `ComponentCommon` + the one catalog component its
 *   `component` names, in the catalog the component resolves to (its `@catalogId`, else the
 *   surface default), with `unevaluatedProperties: false` (the official `Component`);
 * - each object with a string `@call`, at any depth of a component, is checked against
 *   `FunctionCommon` + the one catalog function it names (or `IndexSystemFunction`), with
 *   `unevaluatedProperties: false` (the official `FunctionCall`). Nested calls are checked
 *   when the walk reaches them, not again from every enclosing call.
 *
 * `explain.ts` runs first and words nearly every mistake precisely; what only this gate
 * finds is reported with the schema's own message.
 */
import type { ErrorObject, ValidateFunction } from "ajv";
import { CALL_KEY, INDEX_FUNCTION } from "../../shared/a2ui/spec";
import { isJsonObject } from "../../shared/model/json";
import { messageType } from "../../shared/surface/reducer";
import { NO_CATALOG_CONTEXT, catalogOfComponent, type CatalogContext, type Issue } from "./explain";
import { FLAT_ENVELOPE_ID, catalogSchema, compileRelative, componentDefinition, validatorFor, type CatalogEntry } from "./schemas";

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function messageValidator(type: string): ValidateFunction {
  return validatorFor(`${FLAT_ENVELOPE_ID}#/$defs/${type[0]!.toUpperCase()}${type.slice(1)}Message`);
}

/** The official `Component` for one component of one catalog. */
function componentValidator(catalog: CatalogEntry, type: string): ValidateFunction | null {
  if (!componentDefinition(catalog, type)) return null;
  return compileRelative(
    {
      allOf: [
        { $ref: "common_types.json#/$defs/ComponentCommon" },
        { $ref: `${catalog.file}#/components/${type}` },
        { type: "object", properties: { component: { not: { const: "Surface" } } } },
      ],
      unevaluatedProperties: false,
    },
    `gate-component-${catalog.file}-${type}`,
  );
}

function callValidator(name: string): ValidateFunction | null {
  if (name !== INDEX_FUNCTION && !hasOwn(catalogSchema.functions, name)) return null;
  const specific = name === INDEX_FUNCTION ? "common_types.json#/$defs/IndexSystemFunction" : `catalog.json#/functions/${name}`;
  return compileRelative(
    { allOf: [{ $ref: "common_types.json#/$defs/FunctionCommon" }, { $ref: specific }], unevaluatedProperties: false },
    `gate-call-${name}`,
  );
}

function schemaIssues(errors: ErrorObject[] | null | undefined, base: string): Issue[] {
  const relevant = (errors ?? []).filter((error) => !["oneOf", "anyOf", "allOf", "if", "not"].includes(error.keyword));
  const pool = relevant.length > 0 ? relevant : (errors ?? []);
  const deepest = Math.max(0, ...pool.map((error) => error.instancePath.length));
  return pool
    .filter((error) => error.instancePath.length === deepest)
    .slice(0, 3)
    .map((error) => ({ path: `${base}${error.instancePath}`, message: `${error.message ?? error.keyword} (official schema)` }));
}

function gateCalls(value: unknown, path: string, issues: Issue[]): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => gateCalls(entry, `${path}/${index}`, issues));
    return;
  }
  if (!isJsonObject(value)) return;
  const name = value[CALL_KEY];
  if (typeof name === "string") {
    const validate = callValidator(name);
    if (!validate) issues.push({ path: `${path}/${CALL_KEY}`, message: `unknown function ${JSON.stringify(name)} (official schema)` });
    else if (!validate(value)) issues.push(...schemaIssues(validate.errors, path));
  }
  for (const [key, entry] of Object.entries(value)) gateCalls(entry, `${path}/${key}`, issues);
}

/**
 * Issues of one message against the official schemas; empty when it is valid. A component
 * is checked against the catalog it resolves to (`context`, as in `explain.ts`).
 */
export function gateMessage(message: unknown, path: string, context: CatalogContext = NO_CATALOG_CONTEXT): Issue[] {
  const type = messageType(message);
  if (!type || !isJsonObject(message)) return [{ path, message: "not an A2UI surface message (official schema)" }];
  const payload = message[type];
  const components = isJsonObject(payload) && Array.isArray(payload.components) ? payload.components : null;
  const issues: Issue[] = [];
  const envelope = messageValidator(type);
  if (!envelope(message)) issues.push(...schemaIssues(envelope.errors, path));
  (components ?? []).forEach((component, index) => {
    const componentPath = `${path}/${type}/components/${index}`;
    const kind = isJsonObject(component) ? component.component : undefined;
    const resolved = isJsonObject(component) ? catalogOfComponent(component, context) : null;
    // A supported catalog the component resolves to decides; else the one that declares its name.
    const catalog = resolved?.target ?? resolved?.home;
    const validate = typeof kind === "string" && catalog ? componentValidator(catalog, kind) : null;
    if (!validate) issues.push({ path: componentPath, message: "unknown component type (official schema)" });
    else if (!validate(component)) issues.push(...schemaIssues(validate.errors, componentPath));
    gateCalls(component, componentPath, issues);
  });
  return issues;
}
