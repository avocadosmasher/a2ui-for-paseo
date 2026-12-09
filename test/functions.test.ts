import { describe, expect, it } from "vitest";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { isValidationResult } from "../shared/eval/coerce";
import { ExpressionError } from "../shared/eval/errors";
import { callFunction, createScope } from "../shared/eval/evaluate";
import { parseTemplate } from "../shared/functions/expression";
import { FUNCTIONS } from "../shared/functions/registry";
import type { JsonValue } from "../shared/model/json";
import { loadCases } from "./conformance/load";

function joinLiterals(parts: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (const part of parts) {
    if (typeof part === "string" && typeof out[out.length - 1] === "string") {
      out[out.length - 1] = `${out[out.length - 1] as string}${part}`;
    } else out.push(part);
  }
  return out;
}

describe("conformance: expressions.yaml (formatString template parser)", () => {
  for (const testCase of loadCases("expressions")) {
    if (testCase.action !== "parse_expression_template") continue;
    it(testCase.name, () => {
      const parse = () => joinLiterals(parseTemplate(testCase.input as string));
      if (testCase.expect_error) {
        expect(parse).toThrow(testCase.expect_error.message as string);
      } else {
        expect(parse()).toEqual(testCase.expect);
      }
    });
  }
});

/**
 * Why a case of functions.yaml is not run, or null. Every skip is explicit and shows up in
 * the test report with its reason; nothing is dropped silently.
 */
function skipReason(testCase: Record<string, any>): string | null {
  if (testCase.action !== "evaluate_function") return `action ${String(testCase.action)} (validate cases run in test/review/conformance-messages.test.ts)`;
  if (testCase.protocolVersion === "v0.9") return "protocol v0.9";
  if (!FUNCTIONS.has(testCase.function as string)) return `function ${String(testCase.function)} is not in the basic catalog (custom catalog case)`;
  // Catalog resolution across several catalogs: this renderer has exactly one.
  if (testCase.surface && testCase.surface.catalogId !== BASIC_CATALOG_ID) return "surface with another or no default catalog (catalog negotiation)";
  if (Array.isArray(testCase.catalogs) && testCase.catalogs.length > 0) return "custom catalogs";
  return null;
}

describe("conformance: functions.yaml (implemented functions)", () => {
  const cases = loadCases("functions");
  it("runs every evaluate_function case of the basic catalog for v1.0", () => {
    const run = cases.filter((testCase) => skipReason(testCase) === null);
    // The two cases a text scan for `name(` used to drop (a regex pattern and a URL that
    // contain "(") are among them.
    expect(run.map((testCase) => testCase.name)).toEqual(
      expect.arrayContaining(["test_evaluate_function_regex_invalid_pattern", "test_evaluate_function_open_url_disallowed_scheme"]),
    );
    expect(run.length).toBeGreaterThan(120);
  });
  for (const testCase of cases) {
    const reason = skipReason(testCase);
    if (reason) {
      it.skip(`${testCase.name} [n/a: ${reason}]`, () => undefined);
      continue;
    }
    it(testCase.name, () => {
      const scope = createScope((testCase.dataModel ?? {}) as JsonValue, FUNCTIONS, {
        userActivated: FUNCTIONS.get(testCase.function as string)?.requiresUserActivation === true,
      });
      const run = () =>
        callFunction({ "@call": testCase.function, args: testCase.args, catalogId: testCase.catalogId }, scope);
      if (testCase.expectError) {
        expect(run).toThrow(ExpressionError);
        if (testCase.expectError.message) expect(run).toThrow(testCase.expectError.message as string);
        return;
      }
      const value = run();
      // Cases without a protocol version are written against v0.9, where validators
      // returned booleans; v1.0 validators return { valid }.
      if (typeof testCase.expect === "boolean" && isValidationResult(value)) {
        expect(value.valid).toBe(testCase.expect);
      } else if (isValidationResult(testCase.expect)) {
        // `{valid: false}` is a subset match (harness guide): validators add a default message.
        expect(value).toMatchObject(testCase.expect);
      } else {
        expect(value).toEqual(testCase.expect);
      }
    });
  }
});

describe("@index and scopes", () => {
  it("returns the innermost template index with an offset", () => {
    const scope = createScope({}, FUNCTIONS, { indexStack: [3, 1] });
    expect(callFunction({ "@call": "@index", args: { offset: 1 } }, scope)).toBe(2);
  });
  it("fails outside a template", () => {
    expect(() => callFunction({ "@call": "@index" }, createScope({}, FUNCTIONS))).toThrow(ExpressionError);
  });
  it("formatString resolves relative paths and @index inside a template scope", () => {
    const scope = createScope({ items: [{ name: "A" }, { name: "B" }] }, FUNCTIONS, {
      scopePath: "/items/1",
      indexStack: [1],
    });
    expect(
      callFunction({ "@call": "formatString", args: { value: "#${@index(offset: 1)} ${name}" } }, scope),
    ).toBe("#2 B");
  });
});
