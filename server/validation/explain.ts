/**
 * Precise, path-specific schema checks for agent -> renderer messages.
 *
 * The official schemas use `oneOf` for every dynamic value (`string | {"@path"} | {"@call"}`)
 * and for the 15 function signatures, so raw Ajv output for one mistake is dozens of
 * unrelated branch errors. This module walks the same official schemas but chooses the
 * branch the agent evidently meant (a `@path` object is a binding, a `@call` object is a
 * call to that function) and validates only that branch, so each mistake yields one
 * message. `gate.ts` checks the official schemas afterwards as the final gate.
 *
 * Every component and every function call is visited once; derived schemas are compiled
 * against the flat schema copies (`schemas.ts`), so the work is proportional to the size of
 * the message. Callers must have checked the nesting depth first (`guards.ts`).
 */
import type { ErrorObject } from "ajv";
import { ATTACHMENT_INPUT, DATE_RANGE_INPUT, OPEN_CHOICE_PICKER, QUESTION, STYLE_PREVIEW, VOICE_INPUT } from "../../shared/a2ui/catalogs";
import { parseDay } from "../../shared/date-range";
import { isIdentifier } from "../../shared/a2ui/identifier";
import { BASIC_FUNCTIONS, CALL_KEY, CHECKS_KEY, COMPONENT_CATALOG_KEY, INDEX_FUNCTION, PATH_KEY } from "../../shared/a2ui/spec";
import { isReservedDirectiveKey } from "../../shared/a2ui/dynamic";
import { isJsonObject } from "../../shared/model/json";
import { hasValidEscapes } from "../../shared/model/pointer";
import { MAX_JSON_DEPTH } from "../../shared/surface/limits";
import {
  BASIC_CATALOG,
  CATALOGS,
  FLAT_COMMON_ID,
  FLAT_ENVELOPE_ID,
  PASEO_CATALOG,
  catalogById,
  catalogDeclaring,
  catalogSchema,
  commonSchema,
  compileRelative,
  compiledRelative,
  componentDefinition,
  envelopeSchema,
  type CatalogEntry,
} from "./schemas";

export interface Issue {
  path: string;
  message: string;
}

/**
 * What a component of one message resolves its catalog against (spec: "Mixable catalogs and
 * component resolution logic": its own `@catalogId`, else the surface default, no fallback).
 */
export interface CatalogContext {
  /**
   * Default catalog of the surface the message addresses: the id `createSurface` named, null
   * when it named none, undefined when the surface is not known (the reducer reports that).
   */
  defaultCatalog: string | null | undefined;
  /** The message is an `updateComponents` (every update has to carry `@catalogId` again). */
  update: boolean;
  /**
   * Where the message itself names that default (`.../createSurface/catalogId`), when it
   * does: the agent can still choose another default there. An update cannot.
   */
  defaultAt?: string;
}

/** Used where no surface is known: every component is checked by its name alone. */
export const NO_CATALOG_CONTEXT: CatalogContext = { defaultCatalog: undefined, update: false };

type Schema = Record<string, unknown>;

/** Common types handled by dedicated checks below (they are `oneOf`-heavy). */
const LEAF_TYPES = new Set([
  "DynamicString",
  "DynamicNumber",
  "DynamicBoolean",
  "DynamicStringList",
  "DynamicValue",
  "DataBinding",
  "FunctionCall",
  "ChildList",
  "Child",
  "ComponentId",
  "Action",
  "CheckRule",
  "AccessibilityAttributes",
]);
/** Common types that only add properties; they are inlined. */
const TRAIT_TYPES = new Set(["Checkable", "ComponentCommon"]);

/** Name of a common type referenced by `ref` (refs inside common_types.json are local). */
function commonRefName(ref: string, local: Schema): string | null {
  const match = /^common_types\.json#\/\$defs\/(\w+)$/.exec(ref) ?? (local === commonSchema ? /^#\/\$defs\/(\w+)$/.exec(ref) : null);
  return match ? match[1]! : null;
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "object") return "an object";
  return `${typeof value} ${JSON.stringify(value).slice(0, 40)}`;
}

/** URI of the document a `#/...` ref inside `local` points into. */
function documentUri(local: Schema): string {
  if (local === commonSchema) return FLAT_COMMON_ID;
  const catalog = CATALOGS.find((entry) => entry.schema === local);
  return catalog ? catalog.flatId : FLAT_ENVELOPE_ID;
}

/** Copies a subtree verbatim, making document-local refs absolute. */
function absolutize(schema: unknown, uri: string): unknown {
  if (Array.isArray(schema)) return schema.map((entry) => absolutize(entry, uri));
  if (!isJsonObject(schema)) return schema;
  const out: Schema = {};
  for (const [key, value] of Object.entries(schema)) {
    out[key] = key === "$ref" && typeof value === "string" && value.startsWith("#") ? `${uri}${value}` : absolutize(value, uri);
  }
  return out;
}

/**
 * Copies `schema` with leaf common-type refs replaced by `{}` (checked separately),
 * trait refs and document-local refs inlined. `local` resolves `#/$defs/...` refs.
 * `oneOf`/`anyOf` subtrees are kept intact so their semantics do not change.
 */
function shallow(schema: unknown, local: Schema): unknown {
  if (Array.isArray(schema)) return schema.map((entry) => shallow(entry, local));
  if (!isJsonObject(schema)) return schema;
  if (literalUnion(schema, local)) return {};
  const ref = typeof schema.$ref === "string" ? schema.$ref : null;
  if (ref) {
    const name = commonRefName(ref, local);
    if (name && LEAF_TYPES.has(name)) return {};
    if (name && TRAIT_TYPES.has(name)) return shallow(commonSchema.$defs[name], commonSchema);
    const localMatch = /^#\/\$defs\/(\w+)$/.exec(ref);
    if (localMatch) {
      const defs = (local.$defs ?? {}) as Record<string, unknown>;
      return shallow(defs[localMatch[1]!], local);
    }
  }
  const out: Schema = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "oneOf" || key === "anyOf") out[key] = absolutize(value, documentUri(local));
    else if (key === "$ref") {
      out[key] = typeof value === "string" && value.startsWith("#") ? `${documentUri(local)}${value}` : value;
    }
    else if (typeof value === "object" && value !== null) out[key] = shallow(value, local);
    else out[key] = value;
  }
  return out;
}

function formatAjvError(error: ErrorObject, base: string): Issue {
  const path = `${base}${error.instancePath}`;
  const params = error.params as Record<string, unknown>;
  switch (error.keyword) {
    case "required":
      return { path, message: `missing required property ${quote(String(params.missingProperty))}` };
    case "additionalProperties":
      return { path, message: `unknown property ${quote(String(params.additionalProperty))}` };
    case "unevaluatedProperties":
      return { path, message: `unknown property ${quote(String(params.unevaluatedProperty))}` };
    case "enum":
      return { path, message: `must be one of ${(params.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(", ")}` };
    case "const":
      return { path, message: `must be ${JSON.stringify(params.allowedValue)}` };
    default:
      return { path, message: error.message ?? error.keyword };
  }
}

/** Derived validators of schema objects that live in the static schema documents. */
const shallowByObject = new WeakMap<object, ReturnType<typeof compileRelative>>();
let shallowCounter = 0;

/**
 * Validates `value` against `schema` with the leaf common types left out. `key` names an
 * ad-hoc schema built by the caller (same key, same schema); without it `schema` must be
 * an object of the static schema documents and is cached by identity.
 */
function runShallow(schema: unknown, local: Schema, value: unknown, path: string, issues: Issue[], key?: string): void {
  let validate = key !== undefined ? compiledRelative(key) : isJsonObject(schema) ? shallowByObject.get(schema) : undefined;
  if (!validate) {
    const derived = shallow(schema, local) as Schema;
    shallowCounter += 1;
    validate = compileRelative(derived, key ?? `shallow-by-object-${shallowCounter}`);
    if (key === undefined && isJsonObject(schema)) shallowByObject.set(schema, validate);
  }
  if (validate(value)) return;
  const seen = new Set<string>();
  for (const error of validate.errors ?? []) {
    if (error.keyword === "oneOf" || error.keyword === "anyOf" || error.keyword === "if") continue;
    const issue = formatAjvError(error, path);
    const key = `${issue.path}|${issue.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      issues.push(issue);
    }
  }
  if (seen.size === 0) issues.push(...(validate.errors ?? []).slice(0, 1).map((error) => formatAjvError(error, path)));
}

/** Follows `properties` / `items` / `allOf` and dispatches leaf common types. */
function walk(schema: unknown, local: Schema, value: unknown, path: string, issues: Issue[]): void {
  if (!isJsonObject(schema) || value === undefined) return;
  const ref = typeof schema.$ref === "string" ? schema.$ref : null;
  if (ref) {
    const name = commonRefName(ref, local);
    if (name && LEAF_TYPES.has(name)) {
      const before = issues.length;
      checkLeaf(name, value, path, issues);
      if (issues.length === before) checkLiteralLimits(schema, value, path, issues);
      return;
    }
    if (name && TRAIT_TYPES.has(name)) {
      walk(commonSchema.$defs[name], commonSchema, value, path, issues);
      return;
    }
    const localMatch = /^#\/\$defs\/(\w+)$/.exec(ref);
    if (localMatch) walk(((local.$defs ?? {}) as Schema)[localMatch[1]!], local, value, path, issues);
    return;
  }
  if (Array.isArray(schema.allOf)) for (const part of schema.allOf) walk(part, local, value, path, issues);
  const union = literalUnion(schema, local);
  if (union) {
    checkLiteralUnion(union, value, path, issues);
    return;
  }
  for (const keyword of ["oneOf", "anyOf"] as const) {
    const branches = schema[keyword];
    if (!Array.isArray(branches) || !isJsonObject(value)) continue;
    // A value with "@call" / "@path" in a position that admits a call or a binding is one.
    const names = branches.map((branch) => (isJsonObject(branch) && typeof branch.$ref === "string" ? commonRefName(branch.$ref, local) : null));
    if (CALL_KEY in value && names.includes("FunctionCall")) checkCall(value, path, issues);
    else if (PATH_KEY in value && names.includes("DataBinding")) checkBinding(value, path, issues);
  }
  if (isUntyped(schema)) {
    checkFreeValue(value, path, issues);
    return;
  }
  if (isJsonObject(schema.properties) && isJsonObject(value)) {
    for (const [key, sub] of Object.entries(schema.properties)) {
      if (key in value) walk(sub, local, value[key], `${path}/${key}`, issues);
    }
  }
  if (isJsonObject(schema.additionalProperties) && isJsonObject(value)) {
    const declared = isJsonObject(schema.properties) ? schema.properties : {};
    for (const [key, entry] of Object.entries(value)) {
      if (!(key in declared)) walk(schema.additionalProperties, local, entry, `${path}/${key}`, issues);
    }
  }
  if (isJsonObject(schema.items) && Array.isArray(value)) {
    value.forEach((entry, index) => walk(schema.items, local, entry, `${path}/${index}`, issues));
  }
}

const CONSTRAINT_KEYWORDS = ["type", "properties", "items", "allOf", "oneOf", "anyOf", "const", "enum", "not", "additionalProperties", "required"];

/** A schema position that accepts any JSON (e.g. `required.args.value`). */
function isUntyped(schema: Schema): boolean {
  return CONSTRAINT_KEYWORDS.every((keyword) => !(keyword in schema));
}

/**
 * A value in a position the schema leaves open (any JSON, or the inside of a literal array
 * or object of a `DynamicValue`). Renderers resolve bindings and calls nested in there, and
 * a single-"@" key is reserved at every depth, so both are checked here as well.
 */
function checkFreeValue(value: unknown, path: string, issues: Issue[]): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => checkFreeValue(entry, `${path}/${index}`, issues));
    return;
  }
  if (!isJsonObject(value)) return;
  if (PATH_KEY in value) return checkBinding(value, path, issues);
  if (CALL_KEY in value) return checkCall(value, path, issues);
  for (const [key, entry] of Object.entries(value)) {
    if (isReservedDirectiveKey(key)) {
      issues.push({ path: `${path}/${key}`, message: `keys starting with a single "@" are reserved; escape a literal key as "@${key}"` });
    } else checkFreeValue(entry, `${path}/${key}`, issues);
  }
}

const HEX_COLOR_PATTERN = "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$";
const BINDING_HINT = 'a {"@path": "/pointer"} binding';

/**
 * Limits a catalog states next to a Dynamic common type (`pattern`, `minimum`, `maximum`: the
 * style values of the mix-in's StylePreview; `format: "date"`: the min and max of its
 * DateRangeInput). They constrain a literal only: a JSON Schema `pattern` and `format` apply to
 * strings and a range to numbers, so a binding or a call passes, and the renderer falls back
 * or clamps what it resolves to. `shallow` leaves these keywords out with the leaf type, so
 * they are checked here, with a message that says what to write.
 */
function checkLiteralLimits(schema: Schema, value: unknown, path: string, issues: Issue[]): void {
  if (typeof value === "string" && schema.format === "date" && parseDay(value) === null) {
    issues.push({ path, message: `${quote(value)} is not a date: use "YYYY-MM-DD" (e.g. "2026-12-17"), or ${BINDING_HINT}` });
  }
  if (typeof value === "string" && typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) {
    const names = /^\^\(([\w|]+)\)\$$/.exec(schema.pattern)?.[1]?.split("|");
    if (schema.pattern === HEX_COLOR_PATTERN) issues.push({ path, message: `${quote(value)} is not a colour: use "#RGB" or "#RRGGBB" (e.g. "#3366cc"), or ${BINDING_HINT}` });
    else if (names) issues.push({ path, message: `must be one of ${names.map((name) => JSON.stringify(name)).join(", ")}, or ${BINDING_HINT}` });
    else issues.push({ path, message: `must match the pattern ${schema.pattern}` });
  }
  if (typeof value === "number") {
    const min = typeof schema.minimum === "number" ? schema.minimum : null;
    const max = typeof schema.maximum === "number" ? schema.maximum : null;
    if ((min !== null && value < min) || (max !== null && value > max)) {
      const range = min !== null && max !== null ? `the range ${min} to ${max}` : min !== null ? `the range from ${min}` : `the range up to ${max}`;
      issues.push({ path, message: `${value} is outside ${range}` });
    }
  }
}

/** What a {@link literalUnion} accepts: its literal branches, and whether a binding or a call is one. */
interface LiteralUnion {
  literals: Schema[];
  binding: boolean;
  call: boolean;
}

const LITERAL_TYPES = ["string", "number", "integer", "boolean"];
const LITERAL_KEYWORDS = ["type", "pattern", "enum", "minimum", "maximum", "description"];

/**
 * A property that is a `oneOf` of literal types with at most a pattern, an enum or a range,
 * and a binding and/or a call: the shape of the basic catalog's `Icon.name` without its object
 * branch (the mix-in's `StylePreview.fontWeight`: a name or a CSS weight). Validated by
 * `checkLiteralUnion` alone (`shallow` leaves it out), so a wrong value gets one message that
 * lists what the property takes, not one per branch.
 */
function literalUnion(schema: Schema, local: Schema): LiteralUnion | null {
  if (!Array.isArray(schema.oneOf)) return null;
  const union: LiteralUnion = { literals: [], binding: false, call: false };
  for (const branch of schema.oneOf) {
    if (!isJsonObject(branch)) return null;
    if (typeof branch.$ref === "string") {
      const name = commonRefName(branch.$ref, local);
      if (name === "DataBinding" && Object.keys(branch).length === 1) union.binding = true;
      else if (name === "FunctionCall" && Object.keys(branch).length === 1) union.call = true;
      else return null;
      continue;
    }
    if (!LITERAL_TYPES.includes(String(branch.type)) || Object.keys(branch).some((key) => !LITERAL_KEYWORDS.includes(key))) return null;
    union.literals.push(branch);
  }
  return union.literals.length > 0 ? union : null;
}

function literalTypeMatches(branch: Schema, value: unknown): boolean {
  switch (branch.type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    default:
      return typeof value === "boolean";
  }
}

function outsideRange(branch: Schema, value: number): boolean {
  return (typeof branch.minimum === "number" && value < branch.minimum) || (typeof branch.maximum === "number" && value > branch.maximum);
}

function literalAccepted(branch: Schema, value: unknown): boolean {
  if (!literalTypeMatches(branch, value)) return false;
  if (Array.isArray(branch.enum) && !branch.enum.includes(value)) return false;
  if (typeof branch.pattern === "string" && !new RegExp(branch.pattern, "u").test(String(value))) return false;
  return typeof value !== "number" || !outsideRange(branch, value);
}

/** One branch as the rejection names it: the names a pattern or an enum lists, a type with its range. */
function describeLiteralBranch(branch: Schema): string[] {
  const names = Array.isArray(branch.enum) ? branch.enum.map(String) : typeof branch.pattern === "string" ? /^\^\(([\w|]+)\)\$$/.exec(branch.pattern)?.[1]?.split("|") : undefined;
  if (names) return names.map((name) => JSON.stringify(name));
  if (branch.type === "string") return [typeof branch.pattern === "string" ? `a string matching ${branch.pattern}` : "a string"];
  if (branch.type === "boolean") return ["true or false"];
  const kind = branch.type === "integer" ? "a whole number" : "a number";
  const min = typeof branch.minimum === "number" ? branch.minimum : null;
  const max = typeof branch.maximum === "number" ? branch.maximum : null;
  if (min !== null && max !== null) return [`${kind} from ${min} to ${max}`];
  if (min !== null) return [`${kind} from ${min}`];
  return [max !== null ? `${kind} up to ${max}` : kind];
}

/**
 * A value for a {@link literalUnion}: a binding or a call is checked as anywhere else; a
 * number of the right type outside the range is named with the range (as `checkLiteralLimits`
 * does); anything else is told every form the property takes.
 */
function checkLiteralUnion(union: LiteralUnion, value: unknown, path: string, issues: Issue[]): void {
  if (isJsonObject(value) && PATH_KEY in value && union.binding) return checkBinding(value, path, issues);
  if (isJsonObject(value) && CALL_KEY in value && union.call) return checkCall(value, path, issues);
  if (union.literals.some((branch) => literalAccepted(branch, value))) return;
  const ranged = typeof value === "number" ? union.literals.find((branch) => literalTypeMatches(branch, value) && outsideRange(branch, value)) : undefined;
  if (ranged && typeof value === "number") {
    const min = typeof ranged.minimum === "number" ? ranged.minimum : null;
    const max = typeof ranged.maximum === "number" ? ranged.maximum : null;
    const range = min !== null && max !== null ? `the range ${min} to ${max}` : min !== null ? `the range from ${min}` : `the range up to ${max}`;
    issues.push({ path, message: `${value} is outside ${range}` });
    return;
  }
  const forms = [...union.literals.flatMap(describeLiteralBranch), ...(union.binding ? [BINDING_HINT] : [])];
  const list = forms.length > 1 ? `${forms.slice(0, -1).join(", ")}, or ${forms[forms.length - 1]}` : forms[0];
  issues.push({ path, message: `must be ${forms.length > 1 ? "one of " : ""}${list}` });
}

const DYNAMIC_HINT = 'a literal, a {"@path": "/pointer"} binding, or a {"@call": "fn", "args": {...}} call';

function checkLeaf(name: string, value: unknown, path: string, issues: Issue[]): void {
  switch (name) {
    case "DynamicString":
    case "DynamicNumber":
    case "DynamicBoolean":
    case "DynamicStringList":
    case "DynamicValue":
      checkDynamic(name, value, path, issues);
      return;
    case "DataBinding":
      checkBinding(value, path, issues);
      return;
    case "FunctionCall":
      checkCall(value, path, issues);
      return;
    case "Child":
    case "ComponentId":
      if (typeof value !== "string") issues.push({ path, message: `must be a component id string, got ${describe(value)}` });
      return;
    case "ChildList":
      checkChildList(value, path, issues);
      return;
    case "Action":
      checkAction(value, path, issues);
      return;
    case "CheckRule":
      checkRule(value, path, issues);
      return;
    case "AccessibilityAttributes":
      runShallow(commonSchema.$defs.AccessibilityAttributes, commonSchema, value, path, issues);
      walk(commonSchema.$defs.AccessibilityAttributes, commonSchema, value, path, issues);
      return;
  }
}

function checkDynamic(kind: string, value: unknown, path: string, issues: Issue[]): void {
  if (isJsonObject(value) && PATH_KEY in value) return checkBinding(value, path, issues);
  if (isJsonObject(value) && CALL_KEY in value) return checkCall(value, path, issues);
  const ok =
    kind === "DynamicString"
      ? typeof value === "string"
      : kind === "DynamicNumber"
        ? typeof value === "number"
        : kind === "DynamicBoolean"
          ? typeof value === "boolean"
          : kind === "DynamicStringList"
            ? Array.isArray(value) && value.every((entry) => typeof entry === "string")
            : value !== null;
  if (!ok) {
    const expected = { DynamicString: "a string", DynamicNumber: "a number", DynamicBoolean: "a boolean", DynamicStringList: "an array of strings", DynamicValue: "a JSON value" }[kind];
    issues.push({ path, message: `expected ${expected} (${DYNAMIC_HINT}), got ${describe(value)}` });
    return;
  }
  // Bindings, calls and reserved keys nested in a literal array or object are resolved by
  // renderers too (spec: `action.context` is sent "after resolving all dynamic data bindings").
  if (kind === "DynamicValue") checkFreeValue(value, path, issues);
}

/** Problem with a JSON Pointer the agent wrote, or null. */
export function pointerProblem(pointer: string): string | null {
  if (!hasValidEscapes(pointer)) return `Invalid path syntax: "~" must be followed by 0 or 1 ("~0" is "~", "~1" is "/")`;
  let segments = 0;
  for (let i = 0; i < pointer.length; i += 1) if (pointer.charCodeAt(i) === 0x2f) segments += 1;
  if (segments > MAX_JSON_DEPTH) return `Invalid path syntax: more than ${MAX_JSON_DEPTH} segments`;
  return null;
}

function checkBinding(value: unknown, path: string, issues: Issue[]): void {
  if (!isJsonObject(value)) {
    issues.push({ path, message: `expected {"@path": "/json/pointer"}, got ${describe(value)}` });
    return;
  }
  const pointer = value[PATH_KEY];
  if (typeof pointer !== "string") issues.push({ path: `${path}/@path`, message: "must be a JSON Pointer string" });
  else {
    const problem = pointerProblem(pointer);
    if (problem) issues.push({ path: `${path}/@path`, message: problem });
  }
  for (const key of Object.keys(value)) {
    if (key !== PATH_KEY) issues.push({ path, message: `a data binding may only contain "@path"; remove ${quote(key)}` });
  }
}

function checkCall(value: unknown, path: string, issues: Issue[]): void {
  if (!isJsonObject(value)) {
    issues.push({ path, message: `expected {"@call": "name", "args": {...}}, got ${describe(value)}` });
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== CALL_KEY && key !== "args" && key !== "catalogId") {
      issues.push({ path, message: `a function call may only contain "@call", "args" and "catalogId"; remove ${quote(key)}` });
    }
  }
  const name = value[CALL_KEY];
  if (typeof name !== "string") {
    issues.push({ path: `${path}/@call`, message: "must be a function name string" });
    return;
  }
  if (value.catalogId !== undefined && typeof value.catalogId !== "string") {
    issues.push({ path: `${path}/catalogId`, message: "must be a string" });
  }
  const args = value.args;
  if (name === INDEX_FUNCTION) {
    if (args !== undefined) {
      if (!isJsonObject(args)) issues.push({ path: `${path}/args`, message: "must be an object" });
      else {
        for (const key of Object.keys(args)) {
          if (key !== "offset") issues.push({ path: `${path}/args`, message: `@index only accepts "offset"; remove ${quote(key)}` });
        }
        if ("offset" in args) checkDynamic("DynamicNumber", args.offset, `${path}/args/offset`, issues);
      }
    }
    return;
  }
  const fn = catalogSchema.functions[name];
  if (!fn) {
    issues.push({ path: `${path}/@call`, message: `unknown function ${quote(name)}; the basic catalog has: ${[...BASIC_FUNCTIONS, INDEX_FUNCTION].join(", ")}` });
    return;
  }
  const argsSchema = (fn.properties as Schema).args as Schema | undefined;
  if (args === undefined) {
    if (Array.isArray(fn.required) && fn.required.includes("args")) {
      issues.push({ path, message: `${name} needs "args" (${Object.keys((argsSchema?.properties as Schema) ?? {}).join(", ")})` });
    }
    return;
  }
  if (!isJsonObject(args)) {
    issues.push({ path: `${path}/args`, message: `must be an object, got ${describe(args)}` });
    return;
  }
  const declared = (argsSchema?.properties ?? {}) as Schema;
  for (const key of Object.keys(args)) {
    if (!(key in declared)) {
      issues.push({ path: `${path}/args`, message: `unknown argument ${quote(key)} for ${name}; expected: ${Object.keys(declared).join(", ")}` });
    }
  }
  runShallow(argsSchema, catalogSchema, args, `${path}/args`, issues);
  walk(argsSchema, catalogSchema, args, `${path}/args`, issues);
}

function checkChildList(value: unknown, path: string, issues: Issue[]): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      if (typeof entry !== "string") issues.push({ path: `${path}/${index}`, message: `must be a component id string, got ${describe(entry)}` });
    });
    return;
  }
  if (isJsonObject(value)) {
    if (typeof value.componentId !== "string") issues.push({ path, message: 'a template needs "componentId" (string)' });
    if (typeof value.path !== "string") {
      issues.push({ path, message: 'a template needs "path": a plain JSON Pointer string such as "/items" (not {"@path": ...})' });
    } else {
      const problem = pointerProblem(value.path);
      if (problem) issues.push({ path: `${path}/path`, message: problem });
    }
    for (const key of Object.keys(value)) {
      if (key !== "componentId" && key !== "path") issues.push({ path, message: `unknown template property ${quote(key)}` });
    }
    return;
  }
  issues.push({ path, message: `expected an array of component ids or {"componentId", "path"}, got ${describe(value)}` });
}

function checkAction(value: unknown, path: string, issues: Issue[]): void {
  if (!isJsonObject(value)) {
    issues.push({ path, message: `expected {"event": {"name": ...}} or {"functionCall": {...}}, got ${describe(value)}` });
    return;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1 || (keys[0] !== "event" && keys[0] !== "functionCall")) {
    issues.push({ path, message: 'an action holds exactly one of "event" or "functionCall"' });
    return;
  }
  if ("functionCall" in value) {
    checkCall(value.functionCall, `${path}/functionCall`, issues);
    return;
  }
  const event = value.event;
  const eventPath = `${path}/event`;
  if (!isJsonObject(event)) {
    issues.push({ path: eventPath, message: `must be an object, got ${describe(event)}` });
    return;
  }
  if (typeof event.name !== "string") issues.push({ path: eventPath, message: 'needs "name" (string)' });
  for (const key of Object.keys(event)) {
    if (!["name", "userMessage", "context"].includes(key)) issues.push({ path: eventPath, message: `unknown property ${quote(key)}` });
  }
  if ("userMessage" in event) checkDynamic("DynamicString", event.userMessage, `${eventPath}/userMessage`, issues);
  if ("context" in event) {
    if (!isJsonObject(event.context)) issues.push({ path: `${eventPath}/context`, message: "must be an object" });
    else {
      for (const [key, entry] of Object.entries(event.context)) {
        checkDynamic("DynamicValue", entry, `${eventPath}/context/${key}`, issues);
      }
    }
  }
}

function checkRule(value: unknown, path: string, issues: Issue[]): void {
  if (!isJsonObject(value)) {
    issues.push({ path, message: `expected {"condition": ..., "message": "..."}, got ${describe(value)}` });
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== "condition" && key !== "message") issues.push({ path, message: `unknown property ${quote(key)}` });
  }
  if (value.message !== undefined && typeof value.message !== "string") issues.push({ path: `${path}/message`, message: "must be a string" });
  const condition = value.condition;
  if (isJsonObject(condition) && PATH_KEY in condition) checkBinding(condition, `${path}/condition`, issues);
  else if (isJsonObject(condition) && CALL_KEY in condition) checkCall(condition, `${path}/condition`, issues);
  else issues.push({ path: `${path}/condition`, message: 'must be a {"@path": ...} binding or a {"@call": ...} function call' });
}

/** The component names of a catalog: `A, B, C`, or `A, B and C` with `last` = " and ". */
function componentNames(catalog: CatalogEntry, last = ", "): string {
  const names = Object.keys(catalog.schema.components);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")}${last}${names[names.length - 1]}`;
}

/**
 * The catalog a component is checked against. Its own `@catalogId`, else the surface
 * default, when that names a supported catalog: the component must then be declared there.
 * In every other case (an unknown catalog id, a surface without a default, a surface that
 * is not known) the catalog step that follows reports the missing or unknown catalog, and
 * the properties are checked against the catalog that declares the component's name.
 */
export function catalogOfComponent(component: Record<string, unknown>, context: CatalogContext): { target: CatalogEntry | undefined; home: CatalogEntry | undefined } {
  const own = component[COMPONENT_CATALOG_KEY];
  // A `@catalogId` that is not a string names no catalog and does not fall back to the
  // default either: the property check reports its type.
  const target = own === undefined ? catalogById(context.defaultCatalog) : typeof own === "string" ? catalogById(own) : undefined;
  const home = typeof component.component === "string" ? catalogDeclaring(component.component) : undefined;
  return { target, home };
}

/**
 * A `createSurface` that names the mix-in catalog as the surface default, with basic
 * components that name no catalog. The usual shape is the other way round, and it is the
 * one to recommend: the mix-in has three components and no functions. One message for the
 * whole surface (it is the same for every such component, and reported once). It leads with
 * the fix, in one sentence; the reason and the other way out follow.
 */
export function mixInDefaultAdvice(): string {
  const names = componentNames(PASEO_CATALOG, " and ");
  return `Use "catalogId":"${BASIC_CATALOG.id}" here and put ${mixInTag()} on each ${names} component instead. Catalog "${PASEO_CATALOG.id}" has only ${names} and no functions, so as the surface default it leaves the other components and every function call without a catalog. (To keep this default instead, every other component needs "${COMPONENT_CATALOG_KEY}":"${BASIC_CATALOG.id}" and every function call "catalogId":"${BASIC_CATALOG.id}".)`;
}

/** `"@catalogId":"<the plugin's catalog>"`, the tag each mix-in component carries. */
function mixInTag(): string {
  return `"${COMPONENT_CATALOG_KEY}":"${PASEO_CATALOG.id}"`;
}

/**
 * `@catalogId` written on `createSurface` or `updateComponents` instead of on the components
 * (models that read "OpenChoicePicker and Question need @catalogId" as "the surface needs it").
 * The envelope reports it as an unknown property; this says where it goes, fix first.
 */
export function messageCatalogTagAdvice(type: string): string {
  const keep = type === "createSurface" ? `; createSurface keeps "catalogId":"${BASIC_CATALOG.id}"` : "";
  return `Put ${mixInTag()} on each ${componentNames(PASEO_CATALOG, " and ")} component instead, not on ${type}${keep}.`;
}

/**
 * `{"reopen":"<id>"}` sent as a message (or as a key of one) inside `messages`. It is a field of
 * the tool input, given alone; the fix comes first, with the id the agent wrote when it is one.
 */
export function reopenInMessagesAdvice(value: unknown): string {
  const id = typeof value === "string" ? value : "<surfaceId>";
  return `Call with only ${JSON.stringify({ reopen: id })}, without "messages": "reopen" is not an A2UI message.`;
}

/** Whether a component definition includes the `Checkable` trait (`@checks`). */
function isCheckable(definition: Schema): boolean {
  return (Array.isArray(definition.allOf) ? (definition.allOf as unknown[]) : []).some(
    (part) => isJsonObject(part) && (String(part.$ref ?? "").endsWith("/Checkable") || isCheckable(part)),
  );
}

/**
 * `checks` without the "@", or `@checks` on a component that takes none (most often a
 * Question, whose input is its child). `null` for every other issue.
 */
function checksHint(type: string, key: string, checkable: boolean): string | null {
  const unknown = `unknown property ${quote(key)}`;
  if (checkable) return key === "checks" ? `${unknown}: did you mean ${quote(CHECKS_KEY)}?` : null;
  if (key !== "checks" && key !== CHECKS_KEY) return null;
  return type === QUESTION
    ? `${unknown}: a ${QUESTION} takes no checks; put ${quote(CHECKS_KEY)} on its input (the component "child" names)`
    : `${unknown}: ${quote(type)} takes no checks; put ${quote(CHECKS_KEY)} on an input or a Button`;
}

/** Names agents reach for from CSS or React Native, and the StylePreview property that is meant. */
const STYLE_PREVIEW_ALIASES: Readonly<Record<string, string>> = {
  textColor: "color",
  fontColor: "color",
  foregroundColor: "color",
  background: "backgroundColor",
  bgColor: "backgroundColor",
  borderRadius: "cornerRadius",
  radius: "cornerRadius",
  size: "fontSize",
  textSize: "fontSize",
  bold: "fontWeight",
  alpha: "opacity",
  title: "label",
  caption: "label",
  children: "child",
  content: "child",
};

/**
 * An unknown property on a StylePreview: the property that is meant when the name is a known
 * other spelling, else the list of what it takes (an agent that sends `style` or CSS text is
 * told that the values are data). `null` for every other component.
 */
function stylePreviewHint(type: string, key: string, definition: Schema): string | null {
  if (type !== STYLE_PREVIEW) return null;
  const unknown = `unknown property ${quote(key)}`;
  const alias = Object.prototype.hasOwnProperty.call(STYLE_PREVIEW_ALIASES, key) ? STYLE_PREVIEW_ALIASES[key]! : null;
  if (alias) return `${unknown}: did you mean ${quote(alias)}?`;
  const styles = Object.keys((definition.properties ?? {}) as Schema).filter((name) => !["component", "child", "label", "weight"].includes(name));
  return `${unknown}: ${STYLE_PREVIEW} takes no CSS and no style object, only: ${styles.join(", ")}`;
}

/** Names agents reach for on a DateRangeInput, and what it takes instead. */
const DATE_RANGE_HINTS: Readonly<Record<string, string>> = {
  value: `a ${DATE_RANGE_INPUT} has no value; bind "start" and "end" to two paths`,
  from: 'did you mean "start"?',
  to: 'did you mean "end"?',
  startDate: 'did you mean "start"?',
  endDate: 'did you mean "end"?',
  minDate: 'did you mean "min"?',
  maxDate: 'did you mean "max"?',
  enableTime: `a ${DATE_RANGE_INPUT} picks whole days; use two DateTimeInputs for times`,
  enableDate: `a ${DATE_RANGE_INPUT} always picks dates; remove "enableDate"`,
};

/** An unknown property on a DateRangeInput that has a known meaning: what to write. `null` otherwise. */
function dateRangeHint(type: string, key: string): string | null {
  if (type !== DATE_RANGE_INPUT || !Object.prototype.hasOwnProperty.call(DATE_RANGE_HINTS, key)) return null;
  return `unknown property ${quote(key)}: ${DATE_RANGE_HINTS[key]!}`;
}

/** Names agents reach for on an AttachmentInput or a VoiceInput, and what they take instead. */
const ATTACHMENT_HINTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  [ATTACHMENT_INPUT]: {
    multiple: 'use "maxCount" for how many files the field holds',
    maxFiles: 'did you mean "maxCount"?',
    max: 'did you mean "maxCount"?',
    maxSize: 'did you mean "maxSizeMB" (megabytes)?',
    maxBytes: 'use "maxSizeMB" (megabytes)',
    maxSizeMb: 'did you mean "maxSizeMB"?',
    mimeTypes: 'use "accept": "image" or "file"',
    fileTypes: 'use "accept": "image" or "file"',
    types: 'use "accept": "image" or "file"',
    files: 'did you mean "value"? Bind it to an array, e.g. {"@path": "/files"}',
  },
  [VOICE_INPUT]: {
    maxDuration: 'did you mean "maxSeconds"?',
    duration: 'did you mean "maxSeconds"?',
    maxLength: 'did you mean "maxSeconds"?',
    transcript: "a VoiceInput gives the agent the saved recording's path and length; there is no transcript property",
  },
};

/** An unknown property on an AttachmentInput or a VoiceInput that has a known meaning: what to write. `null` otherwise. */
function attachmentHint(type: string, key: string): string | null {
  const hints = Object.prototype.hasOwnProperty.call(ATTACHMENT_HINTS, type) ? ATTACHMENT_HINTS[type]! : null;
  if (!hints || !Object.prototype.hasOwnProperty.call(hints, key)) return null;
  return `unknown property ${quote(key)}: ${hints[key]!}`;
}

/** A component whose type is declared in `home` but resolves to `target`: what to change. */
function wrongCatalogIssue(component: Record<string, unknown>, type: string, target: CatalogEntry, home: CatalogEntry, context: CatalogContext, path: string): Issue {
  const tagged = typeof component[COMPONENT_CATALOG_KEY] === "string";
  const tag = `"${COMPONENT_CATALOG_KEY}":"${home.id}"`;
  if (target === BASIC_CATALOG) {
    if (tagged) return { path: `${path}/${COMPONENT_CATALOG_KEY}`, message: `${quote(type)} is not in the basic catalog: its ${quote(COMPONENT_CATALOG_KEY)} must be ${quote(home.id)}` };
    // True for a component that is new in the update and for one that had the tag before.
    const repeat = context.update ? `. Every updateComponents has to carry it: a component without ${COMPONENT_CATALOG_KEY} resolves to the surface default` : "";
    return { path, message: `${quote(type)} is not in the basic catalog, the default of this surface: add ${tag} to this component${repeat}` };
  }
  const has = `(it has: ${componentNames(target)})`;
  // The message that names the default can still name another one; an update has to live with it.
  if (!tagged && context.defaultAt !== undefined) return { path: context.defaultAt, message: mixInDefaultAdvice() };
  if (!tagged) return { path, message: `${quote(type)} is not in ${target.label}, the default of this surface ${has}: add ${tag} to this component` };
  const fix = home === BASIC_CATALOG && context.defaultCatalog === BASIC_CATALOG.id ? `remove ${quote(COMPONENT_CATALOG_KEY)}` : `its ${quote(COMPONENT_CATALOG_KEY)} must be ${quote(home.id)}`;
  return { path: `${path}/${COMPONENT_CATALOG_KEY}`, message: `${quote(type)} is not in ${target.label} ${has}: ${fix}` };
}

/** `otherLabel` belongs to the mix-in's OpenChoicePicker; a basic ChoicePicker has no free-text row. */
const OTHER_LABEL_UNKNOWN = 'unknown property "otherLabel"';
const OTHER_LABEL_HINT = `${OTHER_LABEL_UNKNOWN}: a ChoicePicker has no free-text row. For a choice with a "type your own" answer use "component":"${OPEN_CHOICE_PICKER}" with "${COMPONENT_CATALOG_KEY}":"${PASEO_CATALOG.id}"`;

/** Checks one component definition. `path` points at the component. */
export function explainComponent(component: unknown, path: string, context: CatalogContext = NO_CATALOG_CONTEXT): Issue[] {
  const issues: Issue[] = [];
  if (!isJsonObject(component)) return [{ path, message: `a component must be an object, got ${describe(component)}` }];
  if (typeof component.id !== "string") issues.push({ path, message: 'missing "id" (string)' });
  else if (!isIdentifier(component.id)) {
    issues.push({ path: `${path}/id`, message: `${quote(component.id)} is not a valid id: use letters, digits and "_" and do not start with a digit (e.g. "feature_1", not "feature-1")` });
  }
  const type = component.component;
  if (typeof type !== "string") {
    issues.push({ path, message: 'missing "component" (the component type, e.g. "Text")' });
    return issues;
  }
  const { target, home } = catalogOfComponent(component, context);
  if (!home) {
    const others = target && target !== BASIC_CATALOG ? `${target.label} has: ${componentNames(target)}; ` : "";
    issues.push({ path: `${path}/component`, message: `unknown component ${quote(type)}; ${others}the basic catalog has: ${componentNames(BASIC_CATALOG)}` });
    return issues;
  }
  if (target && target !== home) {
    issues.push(wrongCatalogIssue(component, type, target, home, context, path));
    return issues;
  }
  const definition = componentDefinition(home, type)!;
  const schema = {
    allOf: [{ $ref: "common_types.json#/$defs/ComponentCommon" }, definition],
    unevaluatedProperties: false,
  };
  const own: Issue[] = [];
  runShallow(schema, home.schema, component, path, own, `explain-component-${home.file}-${type}`);
  walk(schema, home.schema, component, path, own);
  const tag = component[COMPONENT_CATALOG_KEY];
  const checkable = isCheckable(definition);
  for (const issue of own) {
    const misplaced = home === BASIC_CATALOG && type === "ChoicePicker" && issue.path === path && issue.message === OTHER_LABEL_UNKNOWN;
    // A mix-in component whose tag has the wrong type: say what it has to be, not only "a string".
    const badTag = home === PASEO_CATALOG && tag !== undefined && typeof tag !== "string" && issue.path === `${path}/${COMPONENT_CATALOG_KEY}`;
    const unknownKey = issue.path === path ? /^unknown property "(@?checks)"$/.exec(issue.message)?.[1] : undefined;
    const checks = unknownKey ? checksHint(type, unknownKey, checkable) : null;
    const anyUnknown = issue.path === path ? /^unknown property "(.+)"$/.exec(issue.message)?.[1] : undefined;
    const style = anyUnknown !== undefined && !checks && !anyUnknown.startsWith("@") ? (stylePreviewHint(type, anyUnknown, definition) ?? dateRangeHint(type, anyUnknown) ?? attachmentHint(type, anyUnknown)) : null;
    if (misplaced) issues.push({ path, message: OTHER_LABEL_HINT });
    else if (badTag) issues.push({ path: issue.path, message: `must be the string ${quote(PASEO_CATALOG.id)}, got ${describe(tag)}` });
    else if (checks) issues.push({ path, message: checks });
    else if (style) issues.push({ path, message: style });
    else issues.push(issue);
  }
  return dedupe(issues);
}

const MESSAGE_KEYS = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface", "callRendererFunction", "agentFunctionResponse"];

/**
 * Checks one envelope; component lists are checked component by component, each against
 * the catalog it resolves to (`context`).
 */
export function explainMessage(message: unknown, path: string, context: CatalogContext = NO_CATALOG_CONTEXT): Issue[] {
  if (!isJsonObject(message)) return [{ path, message: `each message must be an object, got ${describe(message)}` }];
  if ("reopen" in message) return [{ path, message: reopenInMessagesAdvice(message.reopen) }];
  const keys = MESSAGE_KEYS.filter((key) => key in message);
  if (keys.length !== 1) {
    return [{ path, message: `each message needs "version": "1.0" and exactly one of createSurface, updateComponents, updateDataModel, deleteSurface (found ${keys.length ? keys.join(", ") : "none"})` }];
  }
  const type = keys[0]!;
  if (type === "callRendererFunction" || type === "agentFunctionResponse") {
    return [{ path: `${path}/${type}`, message: `${type} is not supported by this renderer; use createSurface, updateComponents, updateDataModel or deleteSurface` }];
  }
  const issues: Issue[] = [];
  const defName = `${type[0]!.toUpperCase()}${type.slice(1)}Message`;
  const definition = envelopeSchema.$defs[defName];
  // Components are checked one by one below; give the envelope check a stand-in list.
  const payload = message[type];
  const components = isJsonObject(payload) && Array.isArray(payload.components) ? payload.components : null;
  const stub = components && components.length > 0 ? { ...message, [type]: { ...payload as object, components: [{}] } } : message;
  const key = `explain-message-${type}`;
  const envelope = compiledRelative(key) ? null : shallow(definition, { $defs: { ...envelopeSchema.$defs, ComponentsList: { type: "array", minItems: 1 } } });
  runShallow(envelope, envelopeSchema, stub, path, issues, key);
  // The plugin's catalog id as `@catalogId` of the message: say where it goes. Any other value
  // (a form of the basic catalog) keeps the plain "unknown property".
  if ((type === "createSurface" || type === "updateComponents") && isJsonObject(payload) && payload[COMPONENT_CATALOG_KEY] === PASEO_CATALOG.id) {
    const tagAt = issues.findIndex((issue) => issue.path === `${path}/${type}` && issue.message === `unknown property ${quote(COMPONENT_CATALOG_KEY)}`);
    if (tagAt >= 0) issues[tagAt] = { path: `${path}/${type}`, message: messageCatalogTagAdvice(type) };
  }
  if (type === "updateDataModel" && isJsonObject(payload) && typeof payload.path === "string") {
    // No scope here: the path is absolute (reference: "must be a valid RFC 6901 JSON Pointer starting with '/'").
    const problem =
      payload.path !== "" && !payload.path.startsWith("/")
        ? `Invalid path syntax: ${quote(payload.path)} must be a JSON Pointer starting with "/" (e.g. "/${payload.path.slice(0, 40)}")`
        : pointerProblem(payload.path);
    if (problem) issues.push({ path: `${path}/updateDataModel/path`, message: problem });
  }
  if (components) {
    components.forEach((component, index) => {
      issues.push(...explainComponent(component, `${path}/${type}/components/${index}`, context));
    });
  }
  return dedupe(issues);
}

function dedupe(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.path}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
