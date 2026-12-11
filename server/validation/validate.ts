/**
 * Validates a batch of agent -> renderer messages before anything is rendered:
 * 0. size and nesting guards on the raw payload, without recursion (`guards.ts`);
 * 1. precise per-message schema checks (`explain.ts`), each component against the catalog it
 *    resolves to (its `@catalogId`, else the default of its surface);
 * 2. the official JSON schemas (`agent_to_renderer.json` + the basic catalog and the plugin's
 *    mix-in catalog) as the gate, applied node by node (`gate.ts`);
 * 3. semantic checks (catalog ids, functions this renderer implements, static argument
 *    checks, `formatString` templates);
 * 4. checks on the state the batch would produce (`root` present, references resolve, no
 *    cycles, nesting depth, components sent but not reachable, size, how many components
 *    the form expands to, media URLs built from user input, expressions that fail).
 *
 * Every step is linear in the payload: each component and each function call is looked at
 * a bounded number of times. `MAX_VALIDATION_MS` is only a backstop.
 */
import { PASEO_CATALOG_ID, catalogDefining, isDateRangeInput, isSupportedCatalog } from "../../shared/a2ui/catalogs";
import { isFunctionCall } from "../../shared/a2ui/dynamic";
import { BASIC_CATALOG_ID, CALL_KEY, COMPONENT_CATALOG_KEY, INDEX_FUNCTION, ROOT_COMPONENT_ID } from "../../shared/a2ui/spec";
import type { SurfaceMessage } from "../../shared/a2ui/types";
import { errorMessage } from "../../shared/eval/errors";
import { isCallPart, isPathPart, parseTemplate, type CallPart } from "../../shared/functions/expression";
import { FUNCTIONS } from "../../shared/functions/registry";
import { isJsonObject, jsonByteLength } from "../../shared/model/json";
import { MAX_ROW_BYTES } from "../../shared/protocol/timeline";
import { MAX_BATCH_BYTES, MAX_JSON_DEPTH } from "../../shared/surface/limits";
import { applyMessages, messageType, type ApplyResult, type SurfaceMap } from "../../shared/surface/reducer";
import { findCycle, findDanglingReferences } from "../../shared/surface/tree";
import { NO_CATALOG_CONTEXT, explainMessage, pointerProblem, type CatalogContext, type Issue } from "./explain";
import { gateMessage } from "./gate";
import { Deadline, measureJson, ValidationTimeout } from "./guards";
import { catalogSchema } from "./schemas";
import { dateRangeIssues } from "./date-range-checks";
import { componentDepthIssue, orphanIssues, renderedFindings } from "./surface-checks";

export type { Issue };

/** Wall-clock backstop for one `validateBatch` call (it normally takes a few milliseconds). */
export const MAX_VALIDATION_MS = 2000;

export interface BatchValidation {
  issues: Issue[];
  /** Present when `issues` is empty. */
  result: ApplyResult | null;
  /**
   * The messages as they were applied (equal to the input except for accepted legacy
   * spellings). Present when `issues` is empty; pass these on, not the raw input.
   */
  messages: SurfaceMessage[] | null;
  /** Problems that do not stop rendering but that the agent should fix (failing expressions). */
  warnings: Issue[];
  /**
   * Present when there is something to say that is neither an error nor a failure: data this
   * call set on an `OpenChoicePicker` that is not in the shape the component writes
   * (`openChoiceNotes` in `surface-checks.ts`). The form is shown; the tool result says so.
   */
  notes?: Issue[];
}

function rejected(issues: Issue[]): BatchValidation {
  return { issues, result: null, messages: null, warnings: [] };
}

/** Visits every object nested in `value` with its path. */
function forEachObject(value: unknown, path: string, visit: (object: Record<string, unknown>, path: string) => void): void {
  if (Array.isArray(value)) value.forEach((entry, index) => forEachObject(entry, `${path}/${index}`, visit));
  else if (isJsonObject(value)) {
    visit(value, path);
    for (const [key, entry] of Object.entries(value)) forEachObject(entry, `${path}/${key}`, visit);
  }
}

function componentsOf(message: Record<string, unknown>): { type: string; components: unknown[] } | null {
  const type = messageType(message);
  if (type !== "createSurface" && type !== "updateComponents") return null;
  const payload = message[type];
  return isJsonObject(payload) && Array.isArray(payload.components) ? { type, components: payload.components } : null;
}

/**
 * Accepts one legacy spelling the official cases use
 * (`test_v10_index_function_on_surface_without_default`): a bare `catalogId` on a component
 * whose schema declares no such property means `@catalogId`. It is stored as `@catalogId`.
 */
function normalizeMessage(message: unknown): unknown {
  if (!isJsonObject(message)) return message;
  const found = componentsOf(message);
  if (!found) return message;
  const legacy = (component: unknown) =>
    isJsonObject(component) &&
    typeof component.catalogId === "string" &&
    component[COMPONENT_CATALOG_KEY] === undefined &&
    typeof component.component === "string" &&
    !("catalogId" in ((catalogSchema.components[component.component]?.properties as Record<string, unknown> | undefined) ?? {}));
  if (!found.components.some(legacy)) return message;
  const components = found.components.map((component) => {
    if (!legacy(component)) return component;
    const { catalogId, ...rest } = component as Record<string, unknown>;
    return { ...rest, [COMPONENT_CATALOG_KEY]: catalogId };
  });
  return { ...message, [found.type]: { ...(message[found.type] as object), components } };
}

/**
 * Catalog resolution on a surface created without `catalogId` (spec: optional). Such a
 * surface has no default catalog, and the official cases
 * (`test_v10_component_without_catalog_id_errors_with_a_single_catalog`, ...) rule out a
 * fallback to the renderer's catalog even when it has only one: every component must name
 * `@catalogId` and every catalog function call `catalogId`. `@index` belongs to no catalog;
 * calls inside a `formatString` template use that call's catalog.
 */
function missingCatalogIssues(surfaceId: string, components: unknown[], path: string): Issue[] {
  const issues: Issue[] = [];
  const why = `surface "${surfaceId}" has no default catalogId (createSurface omitted it)`;
  components.forEach((component, index) => {
    const componentPath = `${path}/${index}`;
    if (isJsonObject(component) && component[COMPONENT_CATALOG_KEY] === undefined) {
      // A mix-in component needs its own tag whatever the surface default is.
      const mixIn = typeof component.component === "string" && catalogDefining(component.component) === PASEO_CATALOG_ID;
      issues.push({
        path: componentPath,
        message: mixIn
          ? `CATALOG_NOT_FOUND: ${why}: give this component "@catalogId": "${PASEO_CATALOG_ID}"`
          : `CATALOG_NOT_FOUND: ${why}: give createSurface "catalogId": "${BASIC_CATALOG_ID}", or this component "@catalogId"`,
      });
    }
    forEachObject(component, componentPath, (object, objectPath) => {
      if (isFunctionCall(object) && object[CALL_KEY] !== INDEX_FUNCTION && object.catalogId === undefined) {
        issues.push({
          path: objectPath,
          message: `CATALOG_NOT_FOUND: ${why}: give createSurface "catalogId": "${BASIC_CATALOG_ID}", or this call "catalogId"`,
        });
      }
    });
  });
  return issues.slice(0, 4);
}

/**
 * A function call that resolves to the mix-in catalog, which declares no functions: every
 * function this renderer has is a basic catalog function. `@index` belongs to no catalog.
 */
function mixInCallIssue(call: Record<string, unknown>, path: string, context: CatalogContext): Issue | null {
  const name = String(call[CALL_KEY]);
  if (call.catalogId === PASEO_CATALOG_ID) {
    const fix = context.defaultCatalog === BASIC_CATALOG_ID ? "remove catalogId" : `use "catalogId": "${BASIC_CATALOG_ID}"`;
    return { path: `${path}/catalogId`, message: `Catalog "${PASEO_CATALOG_ID}" has no functions; "${name}" is a basic catalog function: ${fix}` };
  }
  if (call.catalogId === undefined && context.defaultCatalog === PASEO_CATALOG_ID && name !== INDEX_FUNCTION) {
    // While the surface is being created its default can still be the basic catalog, which
    // is the usual shape and needs no catalog on any call.
    const usual = context.defaultAt !== undefined ? `, or use "catalogId": "${BASIC_CATALOG_ID}" on createSurface and tag only the mix-in components` : "";
    return {
      path,
      message: `"${name}" resolves to the surface default catalog "${PASEO_CATALOG_ID}", which has no functions: add "catalogId": "${BASIC_CATALOG_ID}" to this call${usual}`,
    };
  }
  return null;
}

function semanticIssues(message: Record<string, unknown>, path: string, context: CatalogContext): Issue[] {
  const issues: Issue[] = [];
  const type = messageType(message);
  if (type === "createSurface") {
    // `catalogId` is optional (spec); without it the surface has no default catalog.
    const payload = message.createSurface as Record<string, unknown>;
    if (payload.catalogId !== undefined && !isSupportedCatalog(payload.catalogId)) {
      issues.push({
        path: `${path}/createSurface/catalogId`,
        message: `Catalog not found: this renderer has one catalog; use "${BASIC_CATALOG_ID}" or omit catalogId`,
      });
    }
  }
  // Components only: the data model is plain data and may hold any keys.
  const found = componentsOf(message);
  (found?.components ?? []).forEach((component, index) => {
    const componentPath = `${path}/${found!.type}/components/${index}`;
    // What the mix-in's schema cannot say about a DateRangeInput (its two bindings, its limits, its checks).
    if (isJsonObject(component) && isDateRangeInput(component, context.defaultCatalog)) issues.push(...dateRangeIssues(component, componentPath));
    forEachObject(component, componentPath, (object, objectPath) => {
      const componentCatalog = object[COMPONENT_CATALOG_KEY];
      // Only a component itself may name the mix-in catalog (`explain.ts` checked that its type is declared there).
      const supported = object === component ? isSupportedCatalog(componentCatalog) : componentCatalog === BASIC_CATALOG_ID;
      if (componentCatalog !== undefined && !supported) {
        const mixIn = object === component && typeof object.component === "string" && catalogDefining(object.component) === PASEO_CATALOG_ID;
        issues.push({
          path: `${objectPath}/${COMPONENT_CATALOG_KEY}`,
          message: mixIn
            ? `Catalog not found: "${String(object.component)}" belongs to catalog "${PASEO_CATALOG_ID}"; use that as @catalogId`
            : "Catalog not found: this renderer has one catalog; remove @catalogId",
        });
      }
      if (!isFunctionCall(object)) return;
      const name = object[CALL_KEY];
      const mixInCall = mixInCallIssue(object, objectPath, context);
      if (mixInCall) issues.push(mixInCall);
      else if (object.catalogId !== undefined && object.catalogId !== BASIC_CATALOG_ID) {
        issues.push({ path: `${objectPath}/catalogId`, message: "Catalog not found: this renderer has one catalog; remove catalogId" });
      }
      if (name !== INDEX_FUNCTION && !FUNCTIONS.has(name)) {
        issues.push({
          path: `${objectPath}/@call`,
          message: `"${name}" is valid A2UI but this renderer does not implement it yet; available: ${[...FUNCTIONS.keys(), INDEX_FUNCTION].join(", ")}`,
        });
      }
      const args = object.args;
      const inAction = objectPath.includes("/action/functionCall");
      issues.push(...callIssues(name, isJsonObject(args) ? args : {}, `${objectPath}/args`, objectPath, inAction));
      if (name === "formatString" && isJsonObject(args) && typeof args.value === "string") {
        let parts: ReturnType<typeof parseTemplate> | null = null;
        try {
          parts = parseTemplate(args.value);
        } catch (error) {
          issues.push({ path: `${objectPath}/args/value`, message: `formatString template: ${errorMessage(error)}` });
        }
        for (const part of parts ?? []) {
          const problem = isPathPart(part) ? pointerProblem(part.path) : null;
          if (problem) issues.push({ path: `${objectPath}/args/value`, message: `formatString template \${${(part as { path: string }).path}}: ${problem}` });
        }
        for (const call of parts ? templateCalls(parts) : []) {
          issues.push(...callIssues(call.call, call.args, `${objectPath}/args/value`, `${objectPath}/args/value`, inAction));
        }
      }
    });
  });
  return issues;
}

/** Every function call inside a parsed formatString template, nested calls included. */
function templateCalls(parts: readonly unknown[]): CallPart[] {
  const out: CallPart[] = [];
  const visit = (part: unknown) => {
    if (!isCallPart(part as never)) return;
    const call = part as CallPart;
    out.push(call);
    Object.values(call.args).forEach(visit);
  };
  parts.forEach(visit);
  return out;
}

/** Static checks a function declares for its literal arguments, and the user-gesture rule. */
function callIssues(name: string, args: Record<string, unknown>, argsPath: string, callPath: string, inAction: boolean): Issue[] {
  const fn = FUNCTIONS.get(name);
  if (!fn) return [];
  const issues: Issue[] = [];
  if (fn.requiresUserActivation && !inAction) {
    issues.push({
      path: callPath,
      message: `"${name}" runs only from a user gesture; use it as a Button's action: {"functionCall":{"@call":"${name}","args":{...}}}, not in a text, label or @checks`,
    });
  }
  const problem = fn.checkArgs?.(args);
  if (problem) issues.push({ path: argsPath, message: problem });
  return issues;
}

/** Size and nesting guards on the raw payload. Nothing recursive may run before these pass. */
function guardIssues(messages: unknown[], basePath: string): Issue[] {
  const issues: Issue[] = [];
  let budget = MAX_BATCH_BYTES;
  for (let index = 0; index < messages.length; index += 1) {
    const measure = measureJson(messages[index], MAX_JSON_DEPTH, budget);
    budget -= measure.nodes;
    if (measure.tooLarge) {
      return [{ path: basePath, message: `the messages are larger than ${MAX_BATCH_BYTES / 1024} KiB in total; send smaller forms` }];
    }
    if (measure.tooDeepAt !== null) {
      issues.push({
        path: `${basePath}/${index}${measure.tooDeepAt}`,
        message: `Global recursion limit exceeded: nested deeper than ${MAX_JSON_DEPTH} levels below the message. Flatten nested function calls or data.`,
      });
    }
  }
  if (issues.length > 0) return issues;
  const bytes = jsonByteLength(messages);
  if (bytes > MAX_BATCH_BYTES) {
    return [{ path: basePath, message: `the messages are ${Math.ceil(bytes / 1024)} KiB in total; the limit is ${MAX_BATCH_BYTES / 1024} KiB. Send smaller forms.` }];
  }
  return [];
}

/**
 * Validates `messages` against the current surfaces of one agent. `basePath` prefixes
 * issue paths (the tool input field, e.g. `/messages`).
 */
/**
 * `current` is what every device draws (the agent's data with the user's unsent edits on top):
 * the structure, security and size checks run on it. `agentCurrent`, when given, is the same
 * surfaces with those edits replayed out: warnings and notes, the texts that quote or judge
 * data, are then worded on it, so a tool result never quotes what the user has not sent.
 */
export function validateBatch(input: unknown[], current: SurfaceMap, basePath = "/messages", agentCurrent: SurfaceMap | null = null): BatchValidation {
  if (input.length === 0) return rejected([{ path: basePath, message: "send at least one message" }]);
  const guard = guardIssues(input, basePath);
  if (guard.length > 0) return rejected(guard);
  const deadline = new Deadline(MAX_VALIDATION_MS);
  try {
    return validateGuarded(input, current, basePath, deadline, agentCurrent);
  } catch (error) {
    if (!(error instanceof ValidationTimeout)) throw error;
    return rejected([{ path: basePath, message: `${error.message}: the payload is too complex to check. Send smaller or simpler forms.` }]);
  }
}

function validateGuarded(input: unknown[], current: SurfaceMap, basePath: string, deadline: Deadline, agentCurrent: SurfaceMap | null): BatchValidation {
  const issues: Issue[] = [];
  const messages = input.map(normalizeMessage);
  /** Component ids each surface received in this call. */
  const sent = new Map<string, Set<string>>();
  /** Default catalog of the surfaces this call has created or deleted so far (null: none). */
  const defaults = new Map<string, string | null | "deleted">();

  /** What the components of a message resolve their catalog against (see `CatalogContext`). */
  const contextOf = (message: unknown, path: string): CatalogContext => {
    const kind = messageType(message);
    const body = kind ? (message as Record<string, unknown>)[kind] : null;
    if (!isJsonObject(body) || (kind !== "createSurface" && kind !== "updateComponents")) return NO_CATALOG_CONTEXT;
    if (kind === "createSurface") {
      return typeof body.catalogId === "string"
        ? { defaultCatalog: body.catalogId, update: false, defaultAt: `${path}/createSurface/catalogId` }
        : { defaultCatalog: null, update: false };
    }
    const id = typeof body.surfaceId === "string" ? body.surfaceId : null;
    if (id === null) return { defaultCatalog: undefined, update: true };
    const known = defaults.has(id) ? defaults.get(id) : current[id]?.catalogId;
    return { defaultCatalog: known === "deleted" ? undefined : known, update: true };
  };

  messages.forEach((message, index) => {
    deadline.check();
    const path = `${basePath}/${index}`;
    const context = contextOf(message, path);
    const precise = explainMessage(message, path, context);
    if (precise.length > 0) {
      issues.push(...precise);
      return;
    }
    const official = gateMessage(message, path, context);
    if (official.length > 0) {
      issues.push(...official);
      return;
    }
    const record = message as Record<string, unknown>;
    issues.push(...semanticIssues(record, path, context));
    const type = messageType(record);
    const payload = type ? (record[type] as Record<string, unknown>) : null;
    const surfaceId = payload && typeof payload.surfaceId === "string" ? payload.surfaceId : null;
    if (surfaceId === null) return;
    if (type === "deleteSurface" || type === "createSurface") sent.delete(surfaceId);
    if (type === "deleteSurface") defaults.set(surfaceId, "deleted");
    if (type === "createSurface") defaults.set(surfaceId, typeof payload!.catalogId === "string" ? payload!.catalogId : null);
    const found = componentsOf(record);
    // `undefined` for a surface that does not exist; the reducer reports that.
    const defaultCatalog = defaults.has(surfaceId) ? defaults.get(surfaceId) : current[surfaceId]?.catalogId;
    if (found && defaultCatalog === null) {
      issues.push(...missingCatalogIssues(surfaceId, found.components, `${path}/${found.type}/components`));
    }
    for (const component of found?.components ?? []) {
      const ids = sent.get(surfaceId) ?? new Set<string>();
      ids.add((component as { id: string }).id);
      sent.set(surfaceId, ids);
    }
  });
  if (issues.length > 0) return rejected(issues);

  const applied = messages as SurfaceMessage[];
  const result = applyMessages(current, applied);
  for (const issue of result.issues) {
    issues.push({ path: `${basePath}/${issue.messageIndex}`, message: issue.message });
  }
  const warnings: Issue[] = [];
  const notes: Issue[] = [];
  // The same batch on the agent's own data, for the texts that quote data (see `validateBatch`).
  const agentResult = agentCurrent ? applyMessages(agentCurrent, applied) : null;
  for (const surfaceId of result.touched) {
    deadline.check();
    const state = result.surfaces[surfaceId];
    if (!state) continue;
    const where = `surface "${surfaceId}"`;
    const before = issues.length;
    const empty = Object.keys(state.components).length === 0;
    if (empty) {
      // Spec: components may follow createSurface in a later message. Nothing is drawn until then.
      warnings.push({
        path: where,
        message: 'has no components yet: the user sees an empty placeholder until updateComponents sends them (one with id "root")',
      });
    } else if (!state.components[ROOT_COMPONENT_ID]) {
      // The reference checks a surface with components the same way ("Missing root component").
      issues.push({
        path: basePath,
        message: `${where} has no component with id "root": exactly one component must have id "root". Send it in this call.`,
      });
    }
    for (const dangling of findDanglingReferences(state.components)) {
      issues.push({
        path: basePath,
        message: `${where}: component "${dangling.componentId}" references missing component "${dangling.missingId}" (${dangling.where})`,
      });
    }
    const cycle = findCycle(state.components);
    if (cycle) issues.push({ path: basePath, message: `${where}: circular component references ${cycle.join(" -> ")}` });
    else {
      const tooDeep = componentDepthIssue(state.components);
      if (tooDeep) issues.push({ path: basePath, message: `${where}: ${tooDeep}` });
    }
    for (const orphan of orphanIssues(state.components, sent.get(surfaceId) ?? new Set())) {
      issues.push({ path: basePath, message: `${where}: ${orphan}` });
    }
    const data = measureJson(state.dataModel, MAX_JSON_DEPTH, Number.MAX_SAFE_INTEGER);
    if (data.tooDeepAt !== null) {
      issues.push({
        path: basePath,
        message: `${where}: Global recursion limit exceeded: the data model would be nested deeper than ${MAX_JSON_DEPTH} levels at ${data.tooDeepAt}. Flatten the data.`,
      });
      continue;
    }
    const size = jsonByteLength({ components: state.components, dataModel: state.dataModel });
    if (size > MAX_ROW_BYTES) {
      issues.push({ path: basePath, message: `${where} is ${Math.ceil(size / 1024)} KiB; the limit is ${MAX_ROW_BYTES / 1024} KiB. Split it into smaller forms.` });
    }
    // The remaining checks expand and evaluate the form; they need a sound structure.
    if (issues.length > before || empty) continue;
    const findings = renderedFindings(state, FUNCTIONS, deadline, current[surfaceId]);
    for (const message of findings.issues) issues.push({ path: basePath, message: `${where}: ${message}` });
    let worded = findings;
    const agentState = agentResult?.surfaces[surfaceId];
    if (agentCurrent && agentCurrent[surfaceId] !== current[surfaceId]) {
      // The user has unsent edits here: warnings and notes are worded on the agent's data, or
      // left out when the batch does not apply to it (they would quote the edits otherwise).
      worded = agentState && agentResult!.issues.length === 0 ? renderedFindings(agentState, FUNCTIONS, deadline, agentCurrent[surfaceId]) : { issues: [], warnings: [], notes: [] };
    }
    for (const message of worded.warnings) warnings.push({ path: where, message });
    for (const message of worded.notes) notes.push({ path: where, message });
  }
  if (issues.length > 0) return rejected(issues);
  return notes.length > 0 ? { issues, result, messages: applied, warnings, notes } : { issues, result, messages: applied, warnings };
}

export function formatIssues(issues: Issue[], limit = 12): string {
  const lines = issues.slice(0, limit).map((issue) => `- ${issue.path}: ${issue.message}`);
  if (issues.length > limit) lines.push(`- ... and ${issues.length - limit} more`);
  return lines.join("\n");
}
