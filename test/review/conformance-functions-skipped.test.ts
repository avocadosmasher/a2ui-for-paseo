/**
 * Review: vendored `functions.yaml` cases that `test/functions.test.ts` silently drops.
 *
 * `isRunnable()` there scans the whole case as text for `name(` and skips the case when the
 * word before a parenthesis is not a registered function. That was meant for templates such as
 * `${formatNumber(...)}`, but it also matches ordinary text: the regex pattern `(invalid(` and
 * the URL `javascript:alert(1)`. Two v1.0 cases are therefore never run and never reported.
 */
import { describe, expect, it } from "vitest";
import { ExpressionError } from "../../shared/eval/errors";
import { callFunction, createScope } from "../../shared/eval/evaluate";
import { FUNCTIONS } from "../../shared/functions/registry";
import type { JsonValue } from "../../shared/model/json";
import { loadCases } from "../conformance/load";

const DROPPED_BY_TEXT_SCAN = ["test_evaluate_function_regex_invalid_pattern", "test_evaluate_function_open_url_disallowed_scheme"];

describe("conformance: functions.yaml cases dropped by the text scan in test/functions.test.ts", () => {
  const cases = loadCases("functions").filter((testCase) => DROPPED_BY_TEXT_SCAN.includes(testCase.name));
  it("finds both cases in the vendored file", () => {
    expect(cases.map((testCase) => testCase.name).sort()).toEqual([...DROPPED_BY_TEXT_SCAN].sort());
  });
  for (const testCase of cases) {
    it(testCase.name, () => {
      const scope = createScope((testCase.dataModel ?? {}) as JsonValue, FUNCTIONS, { userActivated: true });
      const run = () => callFunction({ "@call": testCase.function, args: testCase.args } as never, scope);
      if (testCase.expectError) {
        expect(run).toThrow(ExpressionError);
        if (testCase.expectError.message) expect(run).toThrow(testCase.expectError.message as string);
      } else {
        expect(run()).toEqual(testCase.expect);
      }
    });
  }
});
