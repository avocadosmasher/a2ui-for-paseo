/**
 * `{"reopen": "<surfaceId>"}`: the agent brings a shown form back without sending a value.
 * A submitted form unlocks, the form moves below the reply when the turn ends, and nothing
 * the user entered changes, so there is nothing to acknowledge.
 */
import { describe, expect, it } from "vitest";
import { saveDraft } from "../server/surfaces/drafts";
import { submitSurface } from "../server/surfaces/submit";
import { getAt } from "../shared/model/pointer";
import flightForm from "./fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SURFACE = "flight";
const ref = { agentId: AGENT_ID, surfaceId: SURFACE };
const LONG_NAME = `Kim  ${"a".repeat(60)}\nsecond line`;

async function submittedForm() {
  const fake = fakePaseo();
  const app = fake.connect();
  expect((await app.render(flightForm)).isError).toBeFalsy();
  await app.endTurn();
  await saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: 1, ops: [{ path: "/passenger/name", value: LONG_NAME }] });
  const submit = (seq: number) =>
    submitSurface(app.store, fake.paseo, { ...ref, clientId: "phone", seq, ops: [], sourceComponentId: "book", scopePath: "/", indexStack: [], seenRevision: fake.surface(SURFACE).revision });
  expect(await submit(2)).toMatchObject({ ok: true });
  expect(fake.surface(SURFACE).status).toBe("submitted");
  return { fake, app, submit, row: () => fake.surface(SURFACE) };
}

describe("reopen: bring a form back without sending values", () => {
  it("unlocks a submitted form and changes nothing the user entered", async () => {
    const t = await submittedForm();
    const before = t.row();
    const result = await t.app.reopen(SURFACE);
    expect(result.isError, result.text).toBeFalsy();
    expect(result.text).toContain(`Reopened form "${SURFACE}"`);
    expect(result.text).toContain("nothing was changed");
    const after = t.row();
    expect(after.status).toBe("open");
    expect(after.revision).toBe(before.revision);
    expect(after.dataModel).toEqual(before.dataModel);
    expect(getAt(after.dataModel as never, "/passenger/name")).toBe(LONG_NAME);
    // Nothing to acknowledge, nothing logged as a change of the agent's.
    expect(after.pending).toEqual({});
    expect(after.notices).toEqual([]);
    expect(after.changeLog).toEqual(before.changeLog);
  });

  it("moves the form below the reply when the turn ends and keeps the old answer at the old position", async () => {
    const t = await submittedForm();
    const generation = t.row().generation;
    await t.app.reopen(SURFACE);
    await t.app.endTurn();
    expect(t.row().generation).toBe(generation + 1);
    expect(t.row().status).toBe("open");
    expect(getAt(t.row().dataModel as never, "/passenger/name")).toBe(LONG_NAME);
    const marker = t.fake.rows.map((row) => row.data as { type?: string; submission?: { answers: string[] } }).find((data) => data.type === "moved" && data.submission);
    expect(marker?.submission?.answers.length).toBeGreaterThan(0);
  });

  it("lets the user answer again at once, on the revision the form already had", async () => {
    const t = await submittedForm();
    await t.app.reopen(SURFACE);
    expect(await t.submit(3)).toMatchObject({ ok: true });
    expect(t.fake.sent).toHaveLength(2);
  });

  it("also brings back a form that was never submitted", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render(flightForm);
    await app.endTurn();
    const generation = fake.surface(SURFACE).generation;
    expect((await app.reopen(SURFACE)).isError).toBeFalsy();
    await app.endTurn();
    expect(fake.surface(SURFACE)).toMatchObject({ status: "open", generation: generation + 1 });
  });

  it("names the forms that exist when the id is unknown", async () => {
    const t = await submittedForm();
    const result = await t.app.reopen("fligth");
    expect(result.isError).toBe(true);
    expect(result.text).toContain('There is no form "fligth" to reopen');
    expect(result.text).toContain(`"${SURFACE}"`);
    expect(t.row().status).toBe("submitted");
  });

  it("is refused together with messages, so values cannot ride along", async () => {
    const t = await submittedForm();
    const result = await t.app.reopen(SURFACE, { messages: [{ version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/passenger/name", value: "retyped" } }] });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('Give "reopen" alone');
    expect(getAt(t.row().dataModel as never, "/passenger/name")).toBe(LONG_NAME);
    expect(t.row().status).toBe("submitted");
  });
});

describe("a different question is a new form", () => {
  it("a new surfaceId creates a second form and leaves the answered one as it was", async () => {
    const t = await submittedForm();
    const before = t.row();
    const second = JSON.parse(JSON.stringify(flightForm).split(`"${SURFACE}"`).join('"flight_return"')) as unknown[];
    const result = await t.app.render(second);
    expect(result.isError, result.text).toBeFalsy();
    expect(t.fake.surface("flight_return")).toMatchObject({ status: "open", revision: 1 });
    // The second form starts from its own data, not from the first form's answers.
    expect(getAt(t.fake.surface("flight_return").dataModel as never, "/passenger/name")).not.toBe(LONG_NAME);
    expect(t.row()).toMatchObject({ status: "submitted", revision: before.revision });
    expect(t.row().dataModel).toEqual(before.dataModel);
  });

  it("recreating under the same id is refused and says what to do instead", async () => {
    const t = await submittedForm();
    const result = await t.app.render(flightForm);
    expect(result.isError).toBe(true);
    expect(result.text).toContain(`{"reopen":"${SURFACE}"}`);
    expect(result.text).toContain("create a form with a new surfaceId");
    expect(getAt(t.row().dataModel as never, "/passenger/name")).toBe(LONG_NAME);
  });
});
