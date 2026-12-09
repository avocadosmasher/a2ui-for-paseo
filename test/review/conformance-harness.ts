/**
 * Review harness: runs official A2UI conformance cases that the project's own tests do not
 * run (`test/conformance/upstream/*.yaml`, copied unmodified from
 * https://github.com/a2ui-project/a2ui at commit aaf3b14ece0688a1818bd968cf2991ed85899d8e,
 * Apache-2.0) against the plugin's public pipeline: `validateBatch` (schema + semantic +
 * reducer) for `validate` / `process_messages`, and the evaluator for check results.
 *
 * The plugin is a single-catalog (basic), strict-only renderer, so cases that need custom
 * catalogs or permissive buffering are reported as not applicable, with the reason.
 */
import { parse } from "yaml";
import { BASIC_CATALOG_ID, CHECKS_KEY } from "../../shared/a2ui/spec";
import { toDisplayString } from "../../shared/eval/coerce";
import { createScope, evaluateSafe, failingChecks } from "../../shared/eval/evaluate";
import { FUNCTIONS } from "../../shared/functions/registry";
import { jsonEqual } from "../../shared/model/json";
import type { SurfaceMap } from "../../shared/surface/reducer";
import type { SurfaceState } from "../../shared/surface/state";
import { walkRendered } from "../../shared/surface/walk";
import { validateBatch } from "../../server/validation/validate";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Case = Record<string, any> & { name: string; action: string };

export function parseCases(raw: string): Case[] {
  return parse(raw) as Case[];
}

export type Outcome =
  | { status: "pass"; note?: string }
  | { status: "fail"; detail: string }
  | { status: "na"; reason: string };

/** Catalog ids the upstream fixtures use for "the basic catalog of this version". */
const BASIC_ALIASES = new Set([
  "basic",
  "test-catalog-v10",
  "https://a2ui.org/catalogs/basic/v1/catalog.json",
  BASIC_CATALOG_ID,
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rewrites basic-catalog aliases to the real id; collects any other catalog id. */
export function normalizeCatalogs(value: unknown, foreign: Set<string>, parentKey = ""): unknown {
  if (Array.isArray(value)) return value.map((entry) => normalizeCatalogs(entry, foreign, parentKey));
  if (!isObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    // Data model content is plain data, never catalog references.
    const isData = (parentKey === "createSurface" && key === "dataModel") || (parentKey === "updateDataModel" && key === "value");
    if (isData) out[key] = entry;
    else if ((key === "catalogId" || key === "@catalogId") && typeof entry === "string") {
      if (BASIC_ALIASES.has(entry)) out[key] = BASIC_CATALOG_ID;
      else {
        foreign.add(entry);
        out[key] = entry;
      }
    } else out[key] = normalizeCatalogs(entry, foreign, key);
  }
  return out;
}

function unwrapMessages(input: unknown): unknown[] {
  if (Array.isArray(input)) return input;
  if (isObject(input) && Array.isArray(input.messages)) return input.messages;
  return [input];
}

interface Step {
  messages: unknown[];
  expectError: Record<string, unknown> | null;
  expect: Record<string, unknown> | null;
  raw: Record<string, unknown>;
}

function stepsOf(testCase: Case): Step[] {
  const list: Record<string, unknown>[] = Array.isArray(testCase.steps) ? testCase.steps : [testCase];
  return list.map((step) => ({
    messages: unwrapMessages(step.messages ?? step.payload ?? []),
    expectError: (step.expectError ?? step.expect_error ?? null) as Record<string, unknown> | null,
    expect: (step.expect ?? null) as Record<string, unknown> | null,
    raw: step,
  }));
}

function hasCustomCatalog(testCase: Case): string | null {
  const inline = testCase.catalog;
  if (isObject(inline) && (inline.components || inline.functions || inline.$defs)) return "inline custom catalog";
  if (Array.isArray(testCase.catalogs) && testCase.catalogs.length > 0) return "custom / multiple catalogs";
  const paths = [...(testCase.catalogPaths ?? []), ...(testCase.catalogPath ? [testCase.catalogPath] : [])] as string[];
  const other = paths.filter((path) => path !== "catalogs/basic/v1/catalog.json");
  if (other.length > 0) return `catalog fixture ${other.join(", ")}`;
  return null;
}

/** A component as a renderer resolves it: every dynamic property evaluated in its scope. */
export function resolvedNodes(state: SurfaceState): Map<string, Record<string, unknown>> {
  const nodes = new Map<string, Record<string, unknown>>();
  walkRendered(state, FUNCTIONS, ({ component, scope }) => {
    const resolved: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(component)) resolved[key] = evaluateSafe(value, scope).value;
    const index = scope.indexStack[scope.indexStack.length - 1];
    // Upstream names template instances `<id>_<index>`.
    if (index !== undefined) nodes.set(`${component.id}_${index}`, resolved);
    if (!nodes.has(component.id)) nodes.set(component.id, resolved);
  });
  return nodes;
}

function looseEqual(expected: unknown, actual: unknown): boolean {
  if (expected === null && actual === undefined) return true;
  if (jsonEqual(expected, actual)) return true;
  if (typeof expected === "string" && (typeof actual === "number" || typeof actual === "boolean")) return expected === toDisplayString(actual);
  return false;
}

function subsetMatch(expected: unknown, actual: unknown): boolean {
  if (isObject(expected)) {
    if (!isObject(actual)) return false;
    return Object.entries(expected).every(([key, value]) => subsetMatch(value, actual[key]));
  }
  return looseEqual(expected, actual);
}

function checkSurfaces(expectSurfaces: Record<string, unknown>, surfaces: SurfaceMap, synthetic: ReadonlySet<string>): string | null {
  for (const [surfaceId, wanted] of Object.entries(expectSurfaces)) {
    if (!isObject(wanted)) continue;
    const state = surfaces[surfaceId];
    if (wanted.exists === false) {
      if (state) return `surface ${surfaceId} should not exist`;
      continue;
    }
    if (!state) return `surface ${surfaceId} does not exist`;
    if ("dataModel" in wanted && !jsonEqual(wanted.dataModel, state.dataModel)) {
      return `surface ${surfaceId} dataModel: expected ${JSON.stringify(wanted.dataModel)}, got ${JSON.stringify(state.dataModel)}`;
    }
    if ("sendDataModel" in wanted && wanted.sendDataModel !== state.sendDataModel) return `sendDataModel mismatch on ${surfaceId}`;
    const resolved = resolvedNodes(state);
    const matches = (id: string, component: unknown) =>
      subsetMatch(component, state.components[id]) || subsetMatch(component, resolved.get(id));
    if (Array.isArray(wanted.components)) {
      const actual = Object.values(state.components).filter((component) => !(synthetic.has(surfaceId) && component.id === "root"));
      if (actual.length !== wanted.components.length) {
        return `surface ${surfaceId}: expected ${wanted.components.length} components, got ${actual.length}`;
      }
      for (const component of wanted.components as Record<string, unknown>[]) {
        const id = component.id as string;
        if (!matches(id, component)) {
          return `surface ${surfaceId} component ${id}: expected ${JSON.stringify(component)}, got ${JSON.stringify(resolved.get(id) ?? state.components[id])}`;
        }
      }
    } else if (isObject(wanted.components)) {
      for (const [id, component] of Object.entries(wanted.components)) {
        if (!matches(id, component)) {
          return `surface ${surfaceId} component ${id}: expected ${JSON.stringify(component)}, got ${JSON.stringify(resolved.get(id) ?? state.components[id])}`;
        }
      }
    }
    const scope = createScope(state.dataModel, FUNCTIONS);
    const resultsOf = (id: string) => failingChecks(state.components[id]?.[CHECKS_KEY], scope);
    if (isObject(wanted.isValid)) {
      for (const [id, valid] of Object.entries(wanted.isValid)) {
        const blocking = resultsOf(id).filter((result) => (result.severity ?? "error") === "error");
        if ((blocking.length === 0) !== valid) return `isValid.${id}: expected ${String(valid)}, got ${blocking.length === 0}`;
      }
    }
    if (isObject(wanted.validationErrors)) {
      for (const [id, messages] of Object.entries(wanted.validationErrors)) {
        const actual = resultsOf(id)
          .filter((result) => (result.severity ?? "error") === "error")
          .map((result) => result.message ?? null);
        if (!jsonEqual(messages, actual)) return `validationErrors.${id}: expected ${JSON.stringify(messages)}, got ${JSON.stringify(actual)}`;
      }
    }
    if (isObject(wanted.validationResults)) {
      for (const [id, results] of Object.entries(wanted.validationResults)) {
        const actual = resultsOf(id).map(({ ruleIndex: _ruleIndex, ...rest }) => JSON.parse(JSON.stringify(rest)) as unknown);
        const expected = results as unknown[];
        if (expected.length !== actual.length || !expected.every((entry, index) => subsetMatch(entry, actual[index]))) {
          return `validationResults.${id}: expected ${JSON.stringify(results)}, got ${JSON.stringify(actual)}`;
        }
      }
    }
  }
  return null;
}

export interface RunOptions {
  /** Run cases that use permissive (non-strict) buffering as if strict. */
  ignoreStrictMode?: boolean;
}

const ROOT_ISSUE = /^surface "([^"]+)" has no component with id "root"/;

/** Runs a `validate` / `process_messages` case through `validateBatch`. */
export function runMessageCase(testCase: Case, options: RunOptions = {}): Outcome {
  const version = testCase.protocolVersion ?? testCase.catalog?.protocolVersion ?? "1.0";
  if (version !== "1.0") return { status: "na", reason: `protocol version ${String(version)}` };
  const custom = hasCustomCatalog(testCase);
  if (custom) return { status: "na", reason: `single-catalog renderer: ${custom}` };
  if (testCase.strictMode === false && !options.ignoreStrictMode) {
    return { status: "na", reason: "permissive (non-strict) buffering; the plugin validates every call strictly" };
  }
  let surfaces: SurfaceMap = {};
  const synthetic = new Set<string>();
  const steps = stepsOf(testCase);
  for (const [index, step] of steps.entries()) {
    if (step.raw.validationConfig) return { status: "na", reason: "per-call validationConfig" };
    if (step.raw.addCatalogPaths) return { status: "na", reason: "addCatalog" };
    const foreign = new Set<string>();
    const messages = normalizeCatalogs(step.messages, foreign) as unknown[];
    const expectsCatalogError = step.expectError?.category === "CatalogError";
    if (foreign.size > 0 && !expectsCatalogError) {
      return { status: "na", reason: `single-catalog renderer: uses catalog ${[...foreign].join(", ")}` };
    }
    let issues: { path: string; message: string }[] = [];
    try {
      const validation = validateBatch(messages, surfaces, "/messages");
      issues = validation.issues;
      if (validation.result) surfaces = validation.result.surfaces;
      // The plugin refuses a surface without a "root" component at the end of every call;
      // upstream checks completeness only on updateComponents. To still exercise the rest of
      // the case, retry with a stand-in root and note it in the outcome.
      if (!step.expectError && issues.length > 0 && issues.every((issue) => ROOT_ISSUE.test(issue.message))) {
        const ids = issues.map((issue) => ROOT_ISSUE.exec(issue.message)![1]!);
        const padded = [
          ...messages,
          ...ids.map((surfaceId) => ({
            version: "1.0",
            updateComponents: { surfaceId, components: [{ id: "root", component: "Text", text: "stand-in root" }] },
          })),
        ];
        const retry = validateBatch(padded, surfaces, "/messages");
        issues = retry.issues;
        if (retry.result) {
          ids.forEach((id) => synthetic.add(id));
          surfaces = retry.result.surfaces;
        }
      }
    } catch (error) {
      return { status: "fail", detail: `step ${index}: validateBatch threw ${String(error)}` };
    }
    const rejected = issues.length > 0;
    if (step.expectError && !rejected) {
      return { status: "fail", detail: `step ${index}: expected ${JSON.stringify(step.expectError).slice(0, 200)} but the batch was ACCEPTED` };
    }
    if (!step.expectError && rejected) {
      return {
        status: "fail",
        detail: `step ${index}: expected acceptance but REJECTED: ${issues
          .slice(0, 3)
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join(" | ")
          .slice(0, 400)}`,
      };
    }
    if (step.expect && isObject(step.expect.surfaces)) {
      const problem = checkSurfaces(step.expect.surfaces, surfaces, synthetic);
      if (problem) return { status: "fail", detail: `step ${index}: ${problem}` };
    }
  }
  const finalExpect = Array.isArray(testCase.steps) ? testCase.expect : null;
  if (isObject(finalExpect) && isObject(finalExpect.surfaces)) {
    const problem = checkSurfaces(finalExpect.surfaces, surfaces, synthetic);
    if (problem) return { status: "fail", detail: `final: ${problem}` };
  }
  return synthetic.size > 0
    ? { status: "pass", note: "only with a stand-in root component (the plugin rejects a surface without root)" }
    : { status: "pass" };
}
