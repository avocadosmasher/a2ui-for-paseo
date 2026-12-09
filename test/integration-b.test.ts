/**
 * Cross-package checks after merging B-1/B-2/B-3: an agent that rewrites a whole array
 * (what models do in practice) must not silently drop the user's unsent edits inside it,
 * and the same holds when the update is written in Express.
 */
import { describe, expect, it } from "vitest";
import { saveDraft } from "../server/surfaces/drafts";
import { getAt } from "../shared/model/pointer";
import reviewForm from "./fixtures/decision-review.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const messages = reviewForm as unknown as Array<{ createSurface: { surfaceId: string; dataModel: { features: Array<Record<string, unknown>> } } }>;
const SURFACE = messages[0]!.createSurface.surfaceId;
const features = () => JSON.parse(JSON.stringify(messages[0]!.createSurface.dataModel.features)) as Array<Record<string, unknown>>;
const noteKey = "memo";
const NOTE_PATH = "/features/1/memo";

async function setup() {
  const fake = fakePaseo();
  const app = fake.connect();
  expect((await app.render(messages)).isError).toBeFalsy();
  await app.endTurn();
  await saveDraft(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: SURFACE, clientId: "phone", seq: 1, ops: [{ path: NOTE_PATH, value: "mine" }] });
  return { fake, app, row: () => fake.surface(SURFACE) };
}

describe("agent rewrites the whole list while the user has an unsent edit in it", () => {
  it("keeps the edit when the agent left that field as it was", async () => {
    const t = await setup();
    const next = features();
    next[0]!.name = "Dark mode (beta)";
    const result = await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/features", value: next } }]);
    expect(result.isError).toBeFalsy();
    expect(getAt(t.row().dataModel as never, NOTE_PATH)).toBe("mine");
    expect(t.row().drafts[NOTE_PATH]?.conflict).toBeFalsy();
  });

  it("raises a conflict instead of overwriting when the agent changed that field too", async () => {
    const t = await setup();
    const next = features();
    next[1]![noteKey] = "agent's";
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/features", value: next } }]);
    expect(getAt(t.row().dataModel as never, NOTE_PATH)).toBe("mine");
    expect(t.row().drafts[NOTE_PATH]?.conflict).toBeTruthy();
  });

  it("behaves the same for an Express update", async () => {
    const t = await setup();
    const next = features();
    next[0]!.name = "Dark mode (beta)";
    const express = `surface("${SURFACE}")\n$/features = ${JSON.stringify(next)}`;
    const result = await t.app.renderExpress(express);
    expect(result.isError, result.text).toBeFalsy();
    expect(getAt(t.row().dataModel as never, NOTE_PATH)).toBe("mine");
    expect(getAt(t.row().dataModel as never, "/features/0/name")).toBe("Dark mode (beta)");
  });
});
