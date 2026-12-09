/**
 * Review: official `conformance/core/actions.yaml` (dispatch_action), which the project's
 * tests do not run, plus schema validation of the action messages the plugin really builds.
 */
import { describe, expect, it } from "vitest";
import { BASIC_CATALOG_ID } from "../../shared/a2ui/spec";
import type { ComponentDef } from "../../shared/a2ui/types";
import { buildActionMessage, eventActionOf } from "../../shared/action/build-action";
import { callFunction, createScope } from "../../shared/eval/evaluate";
import { FUNCTIONS } from "../../shared/functions/registry";
import type { JsonValue } from "../../shared/model/json";
import { RENDERER_TO_AGENT_ID, validatorFor } from "../../server/validation/schemas";
import { validateBatch } from "../../server/validation/validate";
import actionsYaml from "../conformance/upstream/actions.yaml?raw";
import { parseCases, type Case } from "./conformance-harness";

const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function notApplicable(testCase: Case): string | null {
  const payload = testCase.actionPayload as Record<string, unknown>;
  if (testCase.metadata) return "dispatch-time action.metadata is an optional SDK feature the plugin does not offer";
  if (!("event" in payload) && !("functionCall" in payload)) return "v0.9 direct-name shorthand";
  const call = payload.functionCall as Record<string, unknown> | undefined;
  if (call && !FUNCTIONS.has(call["@call"] as string)) return `custom function ${String(call["@call"])}`;
  if (testCase.protocolVersion !== "1.0" && /"(path|call)":\s*"/.test(JSON.stringify((payload.event as Record<string, unknown>)?.context ?? {})) && testCase.name.includes("data_binding")) {
    return "v0.9 binding syntax";
  }
  if (testCase.protocolVersion !== "1.0" && testCase.name === "test_action_event_with_relative_scope") return "v0.9 binding syntax";
  return null;
}

describe("conformance: actions.yaml (dispatch_action)", () => {
  for (const testCase of parseCases(actionsYaml)) {
    const reason = notApplicable(testCase);
    if (reason) {
      it.skip(`${testCase.name} [n/a: ${reason}]`, () => undefined);
      continue;
    }
    it(testCase.name, () => {
      const surfaceId = (testCase.surfaceId as string | undefined) ?? "s1";
      const sourceId = (testCase.sourceComponentId as string | undefined) ?? "btn";
      const scopePath = (testCase.scope as string | undefined) ?? "/";
      const index = /\/(\d+)$/.exec(scopePath)?.[1];
      const component = { id: sourceId, component: "Button", child: "label", action: testCase.actionPayload } as unknown as ComponentDef;
      const scope = createScope((testCase.dataModel ?? {}) as JsonValue, FUNCTIONS, {
        scopePath,
        indexStack: index === undefined ? [] : [Number(index)],
        userActivated: testCase.userActivation !== false,
      });

      const dispatch = () => {
        // The plugin validates a form before it can ever dispatch; a rejected form dispatches nothing.
        const validation = validateBatch(
          [
            {
              version: "1.0",
              createSurface: {
                surfaceId,
                catalogId: BASIC_CATALOG_ID,
                dataModel: testCase.dataModel ?? {},
                components: [
                  // A case with a collection scope ("/items/1") describes a button that a list
                  // template repeats. The form is built that way since `@index` outside a
                  // template became a validation error (official case
                  // test_index_function_outside_loop_error); a plain Column would be rejected.
                  index === undefined
                    ? { id: "root", component: "Column", children: [sourceId] }
                    : { id: "root", component: "List", children: { componentId: sourceId, path: scopePath.replace(/\/\d+$/, "") } },
                  component,
                  { id: "label", component: "Text", text: "x" },
                ],
              },
            },
          ],
          {},
        );
        if (validation.issues.length > 0) throw new Error(`INVALID_ACTION ${validation.issues[0]!.message}`);
        const event = eventActionOf(component);
        if (event) return buildActionMessage({ surfaceId, component, event, scope, timestamp: new Date().toISOString() });
        callFunction((testCase.actionPayload as { functionCall: never }).functionCall, scope);
        return null;
      };

      if (testCase.expectError) {
        expect(dispatch).toThrow(testCase.expectError.message ? new RegExp(testCase.expectError.message as string) : undefined);
        return;
      }
      const message = dispatch();
      const expected = testCase.expectDispatched as Record<string, unknown> | null;
      if (expected === null) {
        expect(message).toBeNull();
        return;
      }
      expect(message).not.toBeNull();
      const action = message!.action;
      expect(validatorFor(RENDERER_TO_AGENT_ID)(message), JSON.stringify(validatorFor(RENDERER_TO_AGENT_ID).errors)).toBe(true);
      expect(action.name).toBe(expected.name);
      if ("context" in expected) expect(action.context).toEqual(expected.context);
      if ("userMessage" in expected) expect(action.userMessage).toBe(expected.userMessage);
      if ("surfaceId" in expected) expect(action.surfaceId).toBe(expected.surfaceId);
      if ("sourceComponentId" in expected) expect(action.sourceComponentId).toBe(expected.sourceComponentId);
      if (expected.timestampIso8601) expect(action.timestamp).toMatch(ISO_8601);
      if (expected.metadata === null) expect(action.metadata).toBeUndefined();
    });
  }
});

describe("reserved keys and unsupported messages on the basic catalog (checked, no finding)", () => {
  const form = (context: Record<string, unknown>) => [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "s1",
        catalogId: BASIC_CATALOG_ID,
        components: [
          { id: "root", component: "Button", child: "label", action: { event: { name: "go", context } } },
          { id: "label", component: "Text", text: "x" },
        ],
      },
    },
  ];
  it("rejects an unknown single-@ key and a bare @ key in a literal context object", () => {
    expect(validateBatch(form({ v: { "@foo": 1 } }), {}).issues.length).toBeGreaterThan(0);
    expect(validateBatch(form({ v: { "@": 1 } }), {}).issues.length).toBeGreaterThan(0);
    expect(validateBatch(form({ v: { "@@foo": 1, path: "/x", call: "y" } }), {}).issues).toEqual([]);
  });
  it("rejects callRendererFunction and agentFunctionResponse with a message that names them", () => {
    const call = validateBatch([{ version: "1.0", callRendererFunction: { functionCallId: "c1", callFunction: { "@call": "formatString", catalogId: BASIC_CATALOG_ID, args: { value: "x" } } } }], {});
    expect(call.issues[0]!.message).toMatch(/callRendererFunction is not supported/);
    const response = validateBatch([{ version: "1.0", agentFunctionResponse: { functionCallId: "c1", value: 1 } }], {});
    expect(response.issues[0]!.message).toMatch(/agentFunctionResponse is not supported/);
  });
  it("rejects a call to a function the renderer does not have (no silent callAgentFunction)", () => {
    const issues = validateBatch(form({ v: { "@call": "verifyProvider", args: {} } }), {}).issues;
    expect(issues.map((issue) => issue.message).join(" ")).toMatch(/unknown function "verifyProvider"/);
  });
});

describe("action message: context resolution beyond the conformance cases", () => {
  const build = (context: Record<string, unknown>, data: JsonValue = {}, userMessage?: unknown) => {
    const component = { id: "btn", component: "Button", child: "label", action: { event: { name: "go", context, ...(userMessage === undefined ? {} : { userMessage }) } } } as unknown as ComponentDef;
    const message = buildActionMessage({
      surfaceId: "s1",
      component,
      event: eventActionOf(component)!,
      scope: createScope(data, FUNCTIONS, { userActivated: true }),
      timestamp: "2026-12-08T00:00:00.000Z",
    });
    const valid = validatorFor(RENDERER_TO_AGENT_ID);
    expect(valid(message), JSON.stringify(valid.errors)).toBe(true);
    return message.action;
  };

  /**
   * common_types.json `DynamicValue` allows a literal array (`{"type": "array"}`) and a literal
   * object. The reference binder (web_core `GenericBinder`) resolves bindings nested inside
   * them; spec `action`: "context ... after resolving all dynamic data bindings".
   */
  it("resolves a binding nested inside a literal object in context", () => {
    const action = build({ item: { id: { "@path": "/id" }, note: "x" } }, { id: 7 });
    expect(action.context).toEqual({ item: { id: 7, note: "x" } });
  });

  it("unescapes @@ keys at every depth of a literal object", () => {
    const action = build({ outer: { inner: { "@@type": "Thing" } } });
    expect(action.context).toEqual({ outer: { inner: { "@type": "Thing" } } });
  });

  it("an absent binding stays representable (spec: resolves to null/undefined)", () => {
    const action = build({ missing: { "@path": "/nope" } });
    expect(action.context).toEqual({ missing: null });
  });

  it("userMessage that resolves to a non-string is coerced to a string (schema: type string)", () => {
    const action = build({}, { n: 3 }, { "@path": "/n" });
    expect(action.userMessage).toBe("3");
  });
});
