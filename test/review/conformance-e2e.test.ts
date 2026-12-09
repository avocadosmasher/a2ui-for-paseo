/**
 * Review: official end-to-end scenarios (`conformance/e2e/*.yaml`) driven through the plugin's
 * real server path: render tool -> row -> draft RPC -> submit RPC -> prompt sent to the agent.
 * The `a2ui` parts of `expectWire` are fed to the tool; `uiOps` become RPC calls; the action
 * JSON is read back out of the prompt and validated against `renderer_to_agent.json`.
 *
 * Where the plugin's own review gate applies (an agent update must be acknowledged before the
 * next answer), the harness acknowledges first and records that it had to.
 */
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { saveDraft } from "../../server/surfaces/drafts";
import { acknowledgeChanges } from "../../server/surfaces/review";
import { submitSurface } from "../../server/surfaces/submit";
import { RENDERER_TO_AGENT_ID, validatorFor } from "../../server/validation/schemas";
import { getPathOf, isDataBinding } from "../../shared/a2ui/dynamic";
import type { ComponentDef } from "../../shared/a2ui/types";
import { FUNCTIONS } from "../../shared/functions/registry";
import { jsonEqual } from "../../shared/model/json";
import { resolvePath } from "../../shared/model/pointer";
import type { FunctionScope } from "../../shared/functions/types";
import { walkRendered } from "../../shared/surface/walk";
import login from "../conformance/upstream/e2e/login_form_action.yaml?raw";
import missing from "../conformance/upstream/e2e/missing_surface_error.yaml?raw";
import newsletter from "../conformance/upstream/e2e/newsletter_signup.yaml?raw";
import restaurants from "../conformance/upstream/e2e/restaurant_list_booking.yaml?raw";
import { AGENT_ID, fakePaseo } from "../helpers/fake-paseo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Scenario = Record<string, any>;

function matches(expected: unknown, actual: unknown): boolean {
  if (typeof expected === "object" && expected !== null && !Array.isArray(expected)) {
    const record = expected as Record<string, unknown>;
    if (record.$match === "any") return actual !== undefined && actual !== null;
    if (typeof actual !== "object" || actual === null) return false;
    return Object.entries(record).every(([key, value]) => matches(value, (actual as Record<string, unknown>)[key]));
  }
  return jsonEqual(expected, actual);
}

function actionIn(prompt: string): unknown {
  const block = /A2UI action message:\n```json\n([\s\S]*?)\n```/.exec(prompt);
  return block ? JSON.parse(block[1]!) : null;
}

for (const raw of [login, newsletter, restaurants, missing]) {
  for (const scenario of parse(raw) as Scenario[]) {
    describe(`conformance: e2e/${scenario.name}`, () => {
      it("plays the scenario through the render tool and the RPCs", async () => {
        const fake = fakePaseo();
        const app = fake.connect();
        const acknowledgedFirst: string[] = [];
        let seq = 0;
        for (const [turnIndex, turn] of (scenario.turns as Scenario[]).entries()) {
          const messages = ((turn.expectWire ?? []) as Scenario[]).flatMap((part) => (part.a2ui ?? []) as unknown[]);
          const expectsError = ((turn.expectOutbound ?? []) as Scenario[]).some((message) => message.error);
          if (messages.length > 0) {
            const result = await app.render(messages);
            if (expectsError) {
              // The plugin reports errors as the tool result, not as a spec `error` envelope.
              expect(result.isError, `turn ${turnIndex}`).toBe(true);
              expect(result.text).toMatch(/does not exist/);
              continue;
            }
            expect(result.isError, `turn ${turnIndex}: ${result.text}`).toBeFalsy();
          }
          await app.endTurn();
          for (const op of (turn.uiOps ?? []) as Scenario[]) {
            const surfaceId = op.surfaceId as string;
            const row = fake.surface(surfaceId);
            const components: Record<string, ComponentDef> = {};
            for (const component of row.components) components[component.id as string] = component as ComponentDef;
            let scope: FunctionScope | null = null;
            walkRendered(
              { surfaceId, catalogId: row.catalogId, sendDataModel: row.sendDataModel, components, dataModel: row.dataModel as never, metadata: null },
              FUNCTIONS,
              (node) => {
                if (!scope && node.component.id === op.targetNode) scope = node.scope;
              },
            );
            expect(scope, `turn ${turnIndex}: ${String(op.targetNode)} is drawn`).not.toBeNull();
            const target = components[op.targetNode as string]!;
            const where = scope as unknown as FunctionScope;
            if (op.op === "user_input") {
              expect(isDataBinding(target.value)).toBe(true);
              const path = resolvePath(getPathOf(target.value as never), where.scopePath);
              const saved = await saveDraft(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId, clientId: "phone", seq: (seq += 1), ops: [{ path, value: op.inputValue }] });
              expect(saved, `turn ${turnIndex} input`).toMatchObject({ ok: true });
            } else if (op.op === "user_gesture") {
              const submit = () =>
                submitSurface(app.store, fake.paseo, {
                  agentId: AGENT_ID,
                  surfaceId,
                  clientId: "phone",
                  seq: (seq += 1),
                  ops: [],
                  sourceComponentId: target.id,
                  scopePath: where.scopePath,
                  indexStack: [...where.indexStack],
                  seenRevision: fake.surface(surfaceId).revision,
                });
              let outcome = await submit();
              if (!outcome.ok && outcome.code === "review") {
                acknowledgedFirst.push(`turn ${turnIndex}`);
                await acknowledgeChanges(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId, seenRevision: fake.surface(surfaceId).revision });
                outcome = await submit();
              }
              expect(outcome, `turn ${turnIndex} gesture`).toMatchObject({ ok: true });
            }
          }
          for (const [surfaceId, model] of Object.entries((turn.expectDataModel ?? {}) as Record<string, unknown>)) {
            expect(fake.surface(surfaceId).dataModel, `turn ${turnIndex} data model`).toEqual(model);
          }
          const outbound = ((turn.expectOutbound ?? []) as Scenario[]).filter((message) => message.action);
          if (outbound.length > 0) {
            const sent = actionIn(fake.sent[fake.sent.length - 1]!.text);
            const valid = validatorFor(RENDERER_TO_AGENT_ID);
            expect(valid(sent), JSON.stringify(valid.errors)).toBe(true);
            expect(matches(outbound[outbound.length - 1], sent), `turn ${turnIndex}: sent ${JSON.stringify(sent)}`).toBe(true);
            if (fake.surface(Object.keys(turn.expectDataModel ?? { [(sent as Scenario).action.surfaceId]: 1 })[0]!).sendDataModel) {
              expect(fake.sent[fake.sent.length - 1]!.text).toContain("a2uiRendererDataModel");
            }
          }
        }
        // Informational: where the plugin's acknowledge gate (not part of A2UI) stood in the way.
        expect(Array.isArray(acknowledgedFirst)).toBe(true);
      });
    });
  }
}
