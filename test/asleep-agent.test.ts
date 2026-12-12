/**
 * The daemon closes the runtime of an agent that has been idle for an hour (Paseo's idle
 * runtime cleanup) and forgets it until something loads it again. A form waiting for an
 * answer is exactly such an agent. Its rows can then not be written ("Unknown agent"), but
 * sending it a prompt loads it. So a submit delivers the answer first and marks the form
 * after; an answer is never held back by the mark, and edits are never dropped.
 */
import { describe, expect, it } from "vitest";
import { submitOutcome } from "../client/state/save-policy";
import { saveDraft } from "../server/surfaces/drafts";
import { submitSurface } from "../server/surfaces/submit";
import { AgentAsleepError, asAgentAsleep } from "../server/surfaces/timeline-sync";
import { getAt } from "../shared/model/pointer";
import type { DraftOp } from "../shared/protocol/rpc";
import flightForm from "./fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SURFACE = "flight";
const ref = { agentId: AGENT_ID, surfaceId: SURFACE };

async function setup() {
  const fake = fakePaseo();
  const app = fake.connect();
  expect((await app.render(flightForm)).isError).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  return {
    fake,
    app,
    row: () => fake.surface(SURFACE),
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops }),
    submit: (seenRevision: number, ops: DraftOp[] = []) =>
      submitSurface(app.store, fake.paseo, {
        ...ref,
        clientId: "phone",
        seq: (seq += 1),
        ops,
        sourceComponentId: "book",
        scopePath: "/",
        indexStack: [],
        seenRevision,
      }),
  };
}

describe("an agent whose idle runtime the daemon collected", () => {
  it("gets the answer: the prompt wakes it, then the form is marked as answered", async () => {
    const t = await setup();
    t.fake.control.asleep = true;
    t.fake.calls.length = 0;

    const result = await t.submit(1, [{ path: "/passenger/name", value: "Kim" }]);

    expect(result).toEqual({ ok: true, revision: 1 });
    expect(t.fake.sent).toHaveLength(1);
    expect(t.fake.sent[0]!.text).toContain("Kim");
    // The answer goes first; the row that locks the form follows.
    expect(t.fake.calls[0]).toBe("send");
    expect(t.fake.calls.slice(1).every((call) => call.startsWith("append:"))).toBe(true);
    expect(t.row()).toMatchObject({ status: "submitted", drafts: {} });
    expect(getAt(t.row().dataModel as never, "/passenger/name")).toBe("Kim");
  });

  it("keeps the edits and sends nothing when the answer cannot be delivered either", async () => {
    const t = await setup();
    const before = JSON.stringify(t.row());
    t.fake.control.asleep = true;
    t.fake.control.failSend = true;

    // A thrown request: the device keeps the edits and saves them again later.
    await expect(t.submit(1, [{ path: "/passenger/name", value: "Kim" }])).rejects.toThrow(/not sent.*agent is gone/i);
    expect(t.fake.sent).toHaveLength(0);
    expect(JSON.stringify(t.row())).toBe(before);

    // Once the agent can be reached, the same answer goes through.
    t.fake.control.failSend = false;
    expect(await t.submit(1, [{ path: "/passenger/name", value: "Kim" }])).toEqual({ ok: true, revision: 1 });
    expect(t.fake.sent).toHaveLength(1);
    expect(t.row().status).toBe("submitted");
  });

  it("refused edits of a draft save say why, and the save goes through once the agent is awake", async () => {
    const t = await setup();
    t.fake.control.asleep = true;
    const failure = await t.draft([{ path: "/passenger/name", value: "Kim" }]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AgentAsleepError);
    expect((failure as Error).message).toMatch(/idle/i);
    expect(t.row().drafts).toEqual({});

    t.fake.control.asleep = false;
    expect(await t.draft([{ path: "/passenger/name", value: "Kim" }])).toMatchObject({ ok: true });
    expect(t.row().drafts).toHaveProperty(["/passenger/name"]);
  });
});

describe("submit robustness", () => {
  it("an answer that was delivered stays delivered when the form cannot be marked", async () => {
    const t = await setup();
    t.fake.control.failAppend = true;

    const result = await t.submit(1, [{ path: "/passenger/name", value: "Kim" }]);
    expect(result).toMatchObject({ ok: true, revision: 1, reason: "not_marked" });
    expect(result.detail).toContain("timeline is gone");
    expect(t.fake.sent).toHaveLength(1);

    // The form counts as answered: pressing again does not send the answer a second time.
    t.fake.control.failAppend = false;
    expect(await t.submit(1)).toMatchObject({ ok: false, code: "locked" });
    expect(t.fake.sent).toHaveLength(1);
  });

  it("the device tells the user that the answer went out but the form was not marked", () => {
    const outcome = submitOutcome({ ok: true, revision: 1, reason: "not_marked", detail: "timeline is gone" }, true);
    expect(outcome.sent).toBe(true);
    expect(outcome.dropEdits).toBe(false);
    expect(outcome.message).toEqual([{ key: "error.notMarked", values: { detail: "timeline is gone" } }]);
    expect(submitOutcome({ ok: true, revision: 1 }, true).message).toBeNull();
  });

  it("a send failure on an awake agent still saves the edits that came with the submit", async () => {
    const t = await setup();
    t.fake.control.failSend = true;
    expect(await t.submit(1, [{ path: "/passenger/name", value: "Kim" }])).toMatchObject({ ok: false, code: "send_failed" });
    expect(t.row()).toMatchObject({ status: "open", lastSubmission: null });
    expect(t.row().drafts).toHaveProperty(["/passenger/name"]);
  });
});

describe("recognising the daemon's answer for a collected agent", () => {
  it("turns only the 'Unknown agent' failure into a clear error", () => {
    const daemon = new Error(`Request failed: Unknown agent '${AGENT_ID}' requestType=agent.timeline.append.request code=handler_error`);
    const asleep = asAgentAsleep(daemon);
    expect(asleep).toBeInstanceOf(AgentAsleepError);
    expect((asleep as Error).message).toMatch(/idle/i);
    expect((asleep as AgentAsleepError).cause).toBe(daemon);

    const other = new Error("socket closed");
    expect(asAgentAsleep(other)).toBe(other);
    expect(asAgentAsleep("text")).toBe("text");
  });
});
