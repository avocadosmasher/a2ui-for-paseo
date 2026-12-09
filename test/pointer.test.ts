import { describe, expect, it } from "vitest";
import type { JsonValue } from "../shared/model/json";
import { DataError, deleteAt, getAt, resolvePath, setAt } from "../shared/model/pointer";
import { loadCases } from "./conformance/load";

/** Steps that need an observable data model (watchers) are out of scope for a pure pointer. */
const UNSUPPORTED_OPS = new Set(["dispose", "mutate_input"]);

describe("conformance: data_model.yaml", () => {
  for (const testCase of loadCases("dataModel")) {
    it(testCase.name, () => {
      let model: JsonValue = testCase.initial ?? {};
      for (const step of testCase.steps as Record<string, unknown>[]) {
        if (UNSUPPORTED_OPS.has(step.op as string)) continue;
        const path = step.path as string;
        const run = () => {
          if (step.op === "get") return getAt(model, path);
          if (step.op === "set") model = setAt(model, path, step.value as JsonValue);
          if (step.op === "delete") model = deleteAt(model, path);
          return undefined;
        };
        if (step.expect_error) {
          const expected = step.expect_error as { message?: string };
          expect(run).toThrow(DataError);
          if (expected.message) expect(run).toThrow(expected.message);
          continue;
        }
        const value = run();
        if (step.op !== "get") {
          for (const [watched, expected] of Object.entries((step.expect_values ?? {}) as Record<string, JsonValue>)) {
            expect(getAt(model, watched)).toEqual(expected);
          }
          continue;
        }
        if ("expect" in step) expect(value).toEqual(step.expect);
        // The suite allows a padded list slot to read as null or absent.
        if (step.expect_absent) expect(value ?? undefined).toBeUndefined();
        if (step.expect_type === "list") expect(Array.isArray(value)).toBe(true);
        if (step.expect_type === "object") {
          expect(typeof value === "object" && value !== null && !Array.isArray(value)).toBe(true);
        }
      }
    });
  }
});

describe("conformance: data_context.yaml", () => {
  for (const testCase of loadCases("dataContext")) {
    if (testCase.action !== "resolve_path") continue;
    it(testCase.name, () => {
      const { path, contextPath } = testCase.args as { path: string; contextPath?: string };
      expect(resolvePath(path, contextPath)).toBe(testCase.expect);
    });
  }
});

describe("conformance: data_deletion.yaml (updateDataModel value null)", () => {
  for (const testCase of loadCases("dataDeletion")) {
    it(testCase.name, () => {
      const [create, update] = (testCase.steps as { payload: Record<string, any>[] }[]).map(
        (step) => step.payload[0]!,
      ) as [Record<string, any>, Record<string, any>];
      let model: JsonValue = create.createSurface.dataModel ?? {};
      const { path, value } = update.updateDataModel;
      model = value === null ? deleteAt(model, path ?? "/") : setAt(model, path ?? "/", value);
      expect(model).toEqual(testCase.expect.surfaces.s1.dataModel);
    });
  }
});
