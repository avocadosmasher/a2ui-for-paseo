/**
 * Review: official A2UI conformance cases for `validate` and `process_messages` that the
 * project's own tests do not run. Source files are unmodified copies from
 * https://github.com/a2ui-project/a2ui (commit aaf3b14ece0688a1818bd968cf2991ed85899d8e,
 * `conformance/core/`, Apache-2.0) in `test/conformance/upstream/`; the two vendored suites
 * `expressions.yaml` and `functions.yaml` are included for their `validate` cases, which
 * `test/functions.test.ts` filters out.
 *
 * Each case runs through `validateBatch` (see `conformance-harness.ts`). Outcomes:
 * - pass
 * - fail: the plugin accepts what must be rejected, rejects what must be accepted, or ends in
 *   a different state. These are listed in the review report.
 * - skipped with a reason: needs a custom catalog, permissive buffering or another protocol
 *   version, none of which this single-catalog strict renderer has.
 */
import { describe, expect, it } from "vitest";
import expressions from "../conformance/expressions.yaml?raw";
import functions from "../conformance/functions.yaml?raw";
import composition from "../conformance/upstream/composition_constraints.yaml?raw";
import pointers from "../conformance/upstream/data_model_pointers.yaml?raw";
import errorResponses from "../conformance/upstream/error_responses.yaml?raw";
import indexFunction from "../conformance/upstream/index_function.yaml?raw";
import processor from "../conformance/upstream/message_processor_v1_0.yaml?raw";
import multiCatalog from "../conformance/upstream/multi_catalog.yaml?raw";
import reserved from "../conformance/upstream/reserved_keys.yaml?raw";
import validationResult from "../conformance/upstream/validation_result.yaml?raw";
import validator from "../conformance/upstream/validator_v1_0.yaml?raw";
import { parseCases, runMessageCase } from "./conformance-harness";

const SUITES: Record<string, string> = {
  "core/validator_v1_0.yaml": validator,
  "core/message_processor_v1_0.yaml": processor,
  "core/error_responses.yaml": errorResponses,
  "core/reserved_keys.yaml": reserved,
  "core/validation_result.yaml": validationResult,
  "core/composition_constraints.yaml": composition,
  "core/index_function.yaml": indexFunction,
  "core/data_model_pointers.yaml": pointers,
  "core/multi_catalog.yaml": multiCatalog,
  "core/expressions.yaml (validate cases)": expressions,
  "core/functions.yaml (validate cases)": functions,
};

/**
 * Cases that are not executed because `validateBatch` does not return in bounded time: each
 * nests function calls or interpolations to the official depth limit, and validation time
 * grows about 9x per level (test/review/security.test.ts, C-1). They count as failures.
 */
const DOES_NOT_TERMINATE = new Set<string>([
  // Empty since validation became linear (finding C-1 fixed): the two cases that were listed
  // here, test_v10_nested_function_calls_at_global_depth_limit and
  // test_v10_nested_function_calls_past_global_depth_error, now run like every other case.
]);

/** Fixtures written for the reference runners' permissive stand-in catalog, not for a real one. */
const FIXTURE_NEEDS_PERMISSIVE_CATALOG: Record<string, string> = {
  test_v10_update_components_stores_component_metadata: "uses the legacy bare `metadata` key on a Text, which the published basic catalog forbids",
  test_v10_update_components_replaces_component_metadata: "uses the legacy bare `metadata` key on a Text, which the published basic catalog forbids",
  test_v10_update_components_omitted_metadata_clears_component_metadata: "uses the legacy bare `metadata` key on a Text, which the published basic catalog forbids",
};

const only = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env.A2UI_CASE;

for (const [suite, raw] of Object.entries(SUITES)) {
  describe(`conformance: ${suite}`, () => {
    const cases = parseCases(raw).filter((testCase) => testCase.action === "validate" || testCase.action === "process_messages");
    it("loads cases", () => expect(cases.length).toBeGreaterThan(0));
    for (const testCase of cases) {
      if (only && only !== testCase.name) continue;
      if (DOES_NOT_TERMINATE.has(testCase.name) && !only) {
        it(testCase.name, () => {
          expect.fail("not executed: validateBatch does not return in bounded time for this official case (finding C-1)");
        });
        continue;
      }
      const fixtureReason = FIXTURE_NEEDS_PERMISSIVE_CATALOG[testCase.name];
      if (fixtureReason) {
        it.skip(`${testCase.name} [n/a: ${fixtureReason}]`, () => undefined);
        continue;
      }
      const probe = runProbe(testCase);
      if (probe) {
        it.skip(`${testCase.name} [n/a: ${probe}]`, () => undefined);
        continue;
      }
      it(testCase.name, () => {
        const outcome = runMessageCase(testCase);
        if (outcome.status === "fail") expect.fail(outcome.detail);
      });
    }
  });
}

/** Static "not applicable" reasons, decided without running the case. */
function runProbe(testCase: Parameters<typeof runMessageCase>[0]): string | null {
  const version = testCase.protocolVersion ?? testCase.catalog?.protocolVersion ?? "1.0";
  if (version !== "1.0") return `protocol version ${String(version)}`;
  const inline = testCase.catalog as Record<string, unknown> | undefined;
  if (inline && (inline.components || inline.functions || inline.$defs)) return "inline custom catalog (single-catalog renderer)";
  if (Array.isArray(testCase.catalogs) && testCase.catalogs.length > 0) return "custom / multiple catalogs (single-catalog renderer)";
  const paths = [...((testCase.catalogPaths as string[] | undefined) ?? [])];
  if (paths.some((path) => path !== "catalogs/basic/v1/catalog.json")) return "catalog fixture other than the basic catalog";
  if (testCase.strictMode === false) return "permissive (non-strict) buffering; the plugin validates every call strictly";
  const steps = (Array.isArray(testCase.steps) ? testCase.steps : []) as Record<string, unknown>[];
  if (steps.some((step) => step.validationConfig || step.addCatalogPaths)) return "per-call validationConfig / addCatalog";
  return null;
}
