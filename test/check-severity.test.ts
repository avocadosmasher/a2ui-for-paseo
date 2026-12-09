/** Checks with severity warning/info are shown but must not block a submit; errors do. */
import { describe, expect, it } from "vitest";
import { submitSurface } from "../server/surfaces/submit";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

function form(severity: "warning" | "info" | "error") {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "sev",
        catalogId: BASIC_CATALOG_ID,
        dataModel: { check: { valid: false, message: "Could be stronger.", severity } },
        components: [
          { id: "root", component: "Button", child: "label", action: { event: { name: "go" } }, "@checks": [{ condition: { "@path": "/check" }, message: "Could be stronger." }] },
          { id: "label", component: "Text", text: "Go" },
        ],
      },
    },
  ];
}

async function submit(severity: "warning" | "info" | "error") {
  const fake = fakePaseo();
  const app = fake.connect();
  const rendered = await app.render(form(severity));
  expect(rendered.isError, rendered.text).toBeFalsy();
  await app.endTurn();
  return submitSurface(app.store, fake.paseo, {
    agentId: AGENT_ID,
    surfaceId: "sev",
    clientId: "pc",
    seq: 1,
    ops: [],
    sourceComponentId: "root",
    scopePath: "/",
    indexStack: [],
    seenRevision: fake.surface("sev").revision,
  });
}

describe("check severity", () => {
  it("warning and info do not block the action", async () => {
    expect(await submit("warning")).toMatchObject({ ok: true });
    expect(await submit("info")).toMatchObject({ ok: true });
  });
  it("error blocks it", async () => {
    expect(await submit("error")).toMatchObject({ ok: false, code: "checks" });
  });
});
