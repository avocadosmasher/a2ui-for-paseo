/**
 * Server flows for agent updates on a form the user is working on, with the fake SDK:
 * acknowledgement, conflicts, stale submits, the marker at the old position, restart and
 * several devices.
 */
import { describe, expect, it } from "vitest";
import { saveDraft } from "../server/surfaces/drafts";
import { acknowledgeChanges, resolveFieldConflict } from "../server/surfaces/review";
import { submitSurface, unlockSurface } from "../server/surfaces/submit";
import { formatLogEntry } from "../shared/changes/diff";
import { hashJson } from "../shared/changes/hash";
import { renderNotice } from "../shared/i18n/render";
import { EMPTY } from "../shared/i18n/text";
import { jsonByteLength } from "../shared/model/json";
import { getAt } from "../shared/model/pointer";
import type { DraftOp } from "../shared/protocol/rpc";
import { MAX_ROW_BYTES, SURFACE_ROW_KIND, surfaceRowDataSchema } from "../shared/protocol/timeline";
import flightForm from "./fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SURFACE = "flight";
const ref = { agentId: AGENT_ID, surfaceId: SURFACE };
const PRICE = "price@/#text";

const data = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: SURFACE, path, value } });

/** A form the agent showed in an earlier turn (it sits below that turn's reply, generation 1). */
async function setup() {
  const fake = fakePaseo();
  const app = fake.connect();
  const created = await app.render(flightForm);
  expect(created.isError).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  const api = {
    draft: (clientId: string, ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId, seq: (seq += 1), ops }),
    submit: (clientId: string, seenRevision: number, ops: DraftOp[] = []) =>
      submitSurface(app.store, fake.paseo, {
        ...ref,
        clientId,
        seq: (seq += 1),
        ops,
        sourceComponentId: "book",
        scopePath: "/",
        indexStack: [],
        seenRevision,
      }),
    ack: (seenRevision: number) => acknowledgeChanges(app.store, fake.paseo, { ...ref, seenRevision }),
    resolve: (path: string, choice: "mine" | "theirs", theirs: unknown) =>
      resolveFieldConflict(app.store, fake.paseo, { ...ref, path, choice, theirsHash: hashJson(theirs) }),
    unlock: () => unlockSurface(app.store, fake.paseo, ref),
  };
  return { fake, app, ...api, row: () => fake.surface(SURFACE) };
}

describe("agent updates a form the user is working on", () => {
  it("rule 1: an update after submit unlocks; rule 2/5: changes must be acknowledged before the next submit", async () => {
    const t = await setup();
    await t.draft("pc", [{ path: "/passenger/name", value: "Kim" }]);
    expect(await t.submit("pc", 1)).toMatchObject({ ok: true });
    expect(t.row()).toMatchObject({ status: "submitted", drafts: {}, pending: {} });
    expect(await t.draft("pc", [{ path: "/passenger/name", value: "Lee" }])).toMatchObject({ ok: false, code: "locked" });

    // The agent finds the price changed and updates only the price on the same surface.
    const update = await t.app.render([data("/price/amount", "345,000")]);
    expect(update.text).toContain("revision 2");
    expect(update.text).toContain("open for input again");
    expect(update.text).toContain("must acknowledge it before they can submit");
    let row = t.row();
    expect(row.status).toBe("open");
    expect(row.pending[PRICE]).toMatchObject({ label: "Price", from: "320,000원" });
    expect(row.changeLog.entries.map(formatLogEntry)).toEqual(["Price: 320,000원 → 345,000원"]);
    // The answer the user gave is still there and still theirs to change.
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");

    // Pressing "book" again without acknowledging is refused on the server, edits are kept.
    expect(await t.submit("pc", 2, [{ path: "/agree", value: true }])).toMatchObject({ ok: false, code: "review" });
    expect(t.fake.sent).toHaveLength(1);
    expect(getAt(t.row().dataModel as never, "/agree")).toBe(true);

    expect(await t.ack(2)).toMatchObject({ ok: true });
    row = t.row();
    expect(row.pending).toEqual({});
    expect(row.changeLog.entries).toHaveLength(1);
    expect(await t.ack(2)).toMatchObject({ ok: true });

    expect(await t.submit("pc", 2)).toMatchObject({ ok: true });
    expect(t.fake.sent).toHaveLength(2);
    const prompt = t.fake.sent[1]!.text;
    // Rule 8: the answer names the acknowledged (latest) values and says they were acknowledged.
    expect(prompt).toContain('"price":"345,000"');
    expect(prompt).toContain("the user acknowledged all of them before submitting");
    expect(prompt).toContain("- Price: 320,000원 → 345,000원");
    expect(prompt).toContain("[x] I accept the fare rules");
    // The first answer was given on the form as first shown: nothing to list.
    expect(t.fake.sent[0]!.text).not.toContain("acknowledged");
  });

  it("rule 2: a second change before acknowledging shows acknowledged -> latest; a revert shows nothing", async () => {
    const t = await setup();
    await t.app.render([data("/price/amount", "345,000")]);
    await t.app.render([data("/price/amount", "360,000")]);
    let row = t.row();
    expect(row.revision).toBe(3);
    expect(row.pending[PRICE]).toMatchObject({ from: "320,000원" });
    expect(getAt(row.dataModel as never, "/price/amount")).toBe("360,000");
    expect(row.changeLog.entries.map(formatLogEntry)).toEqual([
      "Price: 320,000원 → 345,000원",
      "Price: 345,000원 → 360,000원",
    ]);

    await t.app.render([data("/price/amount", "320,000")]);
    row = t.row();
    expect(row.pending).toEqual({});
    expect(row.changeLog.entries).toHaveLength(3);
    // Nothing to acknowledge: the user can submit what they see.
    expect(await t.submit("pc", 4)).toMatchObject({ ok: true });
  });

  it("rule 3: an edited field the agent also changes becomes a conflict; keep mine", async () => {
    const t = await setup();
    await t.draft("pc", [{ path: "/passenger/name", value: "Kim" }, { path: "/legs/0/meal", value: "vegan" }]);
    expect(t.row().drafts).toEqual({ "/passenger/name": { base: "" }, "/legs/0/meal": { base: "" } });

    const update = await t.app.render([data("/passenger/name", "KIM HANA"), data("/price/amount", "345,000")]);
    expect(update.text).toContain("1 field(s) you changed hold an unsubmitted edit by the user");
    let row = t.row();
    // Not overwritten; the untouched edit is untouched; the price is a normal change.
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");
    expect(getAt(row.dataModel as never, "/legs/0/meal")).toBe("vegan");
    expect(row.drafts["/passenger/name"]).toEqual({ base: "KIM HANA", conflict: true });
    expect(row.drafts["/legs/0/meal"]).toEqual({ base: "" });
    expect(Object.keys(row.pending)).toEqual([PRICE]);
    expect(row.changeLog.entries.map(formatLogEntry)).toContain("Passenger name: yours Kim ↔ agent's KIM HANA");

    // Acknowledging the price does not resolve the conflict; the submit stays blocked.
    await t.ack(2);
    expect(await t.submit("pc", 2)).toMatchObject({ ok: false, code: "review" });
    // A choice made on an older proposal is refused.
    expect(await t.resolve("/passenger/name", "theirs", "SOMETHING OLD")).toMatchObject({ ok: false, code: "stale" });
    expect(await t.resolve("/passenger/name", "mine", "KIM HANA")).toMatchObject({ ok: true });
    row = t.row();
    expect(row.drafts["/passenger/name"]).toEqual({ base: "KIM HANA" });
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");
    expect(await t.submit("pc", 2)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).toContain('"name":"Kim"');
  });

  it("rule 3: apply the agent's value; a later agent update of that field is then a normal change", async () => {
    const t = await setup();
    await t.draft("phone", [{ path: "/seat", value: ["aisle"] }]);
    await t.app.render([data("/seat", ["window"]), data("/description", "Economy, no bag")]);
    // The agent set the value the field had before the edit; for the user it is still a proposal.
    let row = t.row();
    expect(row.drafts["/seat"]).toEqual({ base: ["window"] });
    expect(getAt(row.dataModel as never, "/seat")).toEqual(["aisle"]);

    await t.app.render([data("/seat", [])]);
    row = t.row();
    expect(row.drafts["/seat"]).toEqual({ base: [], conflict: true });
    expect(await t.resolve("/seat", "theirs", [])).toMatchObject({ ok: true });
    row = t.row();
    expect(row.drafts).toEqual({});
    expect(getAt(row.dataModel as never, "/seat")).toEqual([]);

    await t.ack(row.revision);
    await t.app.render([data("/seat", ["window"])]);
    row = t.row();
    expect(row.drafts).toEqual({});
    expect(row.pending["seat@/#value"]).toMatchObject({ from: EMPTY, path: "/seat" });
    // The user picks a seat themselves: that input is no longer an unseen agent change.
    await t.draft("phone", [{ path: "/seat", value: ["aisle"] }]);
    expect(t.row().pending).toEqual({});
  });

  it("rule 5: a submit made on an older revision is not forwarded; the changes wait for acknowledgement", async () => {
    const t = await setup();
    // The agent update lands while the user presses the button (the client still shows r1).
    await t.app.render([data("/price/amount", "345,000")]);
    const stale = await t.submit("pc", 1, [{ path: "/passenger/name", value: "Kim" }]);
    expect(stale).toMatchObject({ ok: false, code: "stale", revision: 2 });
    expect(stale.error).toContain("nothing was sent");
    expect(t.fake.sent).toHaveLength(0);
    const row = t.row();
    expect(row.status).toBe("open");
    expect(row.pending[PRICE]).toMatchObject({ from: "320,000원" });
    // What was typed with the refused submit is saved.
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");

    // An acknowledgement of an older revision is refused the same way.
    await t.app.render([data("/price/amount", "360,000")]);
    expect(await t.ack(2)).toMatchObject({ ok: false, code: "stale", revision: 3 });
    expect(t.row().pending[PRICE]).toMatchObject({ from: "320,000원" });
    expect(await t.ack(3)).toMatchObject({ ok: true });
    expect(await t.submit("pc", 3)).toMatchObject({ ok: true });
    expect(t.fake.sent).toHaveLength(1);
    expect(t.fake.sent[0]!.text).toContain('"price":"360,000"');
  });

  it("rule 3 race: an edit typed on the old form that arrives after the agent's change is a conflict", async () => {
    const t = await setup();
    await t.app.render([data("/passenger/name", "KIM HANA")]);
    // The device showed "" under the field when the user typed.
    await t.draft("phone", [{ path: "/passenger/name", value: "Kim", base: { value: "" } }]);
    const row = t.row();
    expect(row.drafts["/passenger/name"]).toEqual({ base: "KIM HANA", conflict: true });
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");
    // The agent's prefill was overwritten by the user's own edit: not shown as an unseen change.
    expect(row.pending).toEqual({});
  });

  it("rule 7: a layout change needs acknowledgement too", async () => {
    const t = await setup();
    await t.app.render([
      {
        version: "1.0",
        updateComponents: {
          surfaceId: SURFACE,
          components: [
            { id: "body", component: "Column", children: ["title", "price_row", "summary", "legs", "seat", "name", "agree", "baggage", "book"] },
            { id: "baggage", component: "CheckBox", label: "Add a checked bag", value: { "@path": "/baggage" } },
          ],
        },
      },
    ]);
    const row = t.row();
    expect(row.pending).toEqual({});
    expect(row.notices).toEqual([{ code: "layout", added: 1, removed: 0, changed: 1 }]);
    expect(row.notices.map((notice) => renderNotice(notice))).toEqual(["The agent changed the form layout: 1 added, 1 changed."]);
    expect(await t.submit("pc", 2)).toMatchObject({ ok: false, code: "review" });
    await t.ack(2);
    expect(t.row().notices).toEqual([]);
    expect(await t.submit("pc", 2)).toMatchObject({ ok: true });
  });

  it("rule 6: the old position keeps a marker with the answer given there; the latest form is at the bottom", async () => {
    const t = await setup();
    expect(t.fake.rowIds()).toEqual(["flight~0", "flight~1"]);
    expect(t.fake.markers(SURFACE)[0]).toMatchObject({ generation: 0, reason: "updated-below", submission: null });

    await t.draft("pc", [{ path: "/passenger/name", value: "Kim" }, { path: "/agree", value: true }]);
    await t.submit("pc", 1);
    await t.app.endTurn();
    // Nothing changed in that turn: the submitted form stays where it is.
    expect(t.fake.rowIds()).toEqual(["flight~0", "flight~1"]);

    await t.app.render([data("/price/amount", "345,000")]);
    await t.app.endTurn();
    expect(t.fake.rowIds()).toEqual(["flight~0", "flight~1", "flight~2"]);
    const marker = t.fake.markers(SURFACE).find((entry) => entry.generation === 1)!;
    expect(marker.submission).toMatchObject({ action: "book", revision: 1, generation: 1, omitted: 0 });
    expect(marker.submission!.answers).toContain("- Passenger name: Kim");
    expect(marker.submission!.answers).toContain("- [x] I accept the fare rules");
    const row = t.row();
    expect(row).toMatchObject({ generation: 2, status: "open" });
    expect(row.pending[PRICE]).toMatchObject({ from: "320,000원" });

    // A later move does not repeat the old answer on the newer marker.
    await t.ack(2);
    await t.app.render([data("/description", "Economy, no bag")]);
    await t.app.endTurn();
    expect(t.fake.markers(SURFACE).find((entry) => entry.generation === 2)!.submission).toBeNull();
  });

  it("rebuilds everything from the timeline after a restart", async () => {
    const t = await setup();
    await t.draft("pc", [{ path: "/passenger/name", value: "Kim" }, { path: "/agree", value: true }]);
    await t.submit("pc", 1);
    await t.app.render([data("/price/amount", "345,000")]);
    await t.draft("pc", [{ path: "/legs/1/meal", value: "kosher" }]);
    await t.app.render([data("/legs/1/meal", "standard")]);
    await t.app.endTurn();
    const before = t.row();
    expect(before.drafts["/legs/1/meal"]).toEqual({ base: "standard", conflict: true });

    // Plugin or daemon restart: a new store, the same timeline.
    const restarted = t.fake.connect();
    const again = await restarted.render([data("/price/amount", "360,000")]);
    expect(again.text).toContain("revision 4");
    const row = t.row();
    expect(row.generation).toBe(before.generation);
    // Still relative to what was acknowledged before the restart, not to the last value.
    expect(row.pending[PRICE]).toMatchObject({ from: "320,000원" });
    expect(row.drafts).toEqual(before.drafts);
    expect(getAt(row.dataModel as never, "/legs/1/meal")).toBe("kosher");
    expect(row.lastSubmission).toMatchObject({ action: "book", revision: 1 });
    expect(row.changeLog.entries.map(formatLogEntry)).toEqual([
      "Price: 320,000원 → 345,000원",
      "2. NRT - ICN › Meal: yours kosher ↔ agent's standard",
      "Price: 345,000원 → 360,000원",
    ]);
    const submit = (seenRevision: number) =>
      submitSurface(restarted.store, t.fake.paseo, {
        ...ref,
        clientId: "phone",
        seq: 1,
        ops: [],
        sourceComponentId: "book",
        scopePath: "/",
        indexStack: [],
        seenRevision,
      });
    expect(await submit(4)).toMatchObject({ ok: false, code: "review" });
    expect(await acknowledgeChanges(restarted.store, t.fake.paseo, { ...ref, seenRevision: 4 })).toMatchObject({ ok: true });
    expect(
      await resolveFieldConflict(restarted.store, t.fake.paseo, { ...ref, path: "/legs/1/meal", choice: "theirs", theirsHash: hashJson("standard") }),
    ).toMatchObject({ ok: true });
    expect(await submit(4)).toMatchObject({ ok: true });
    expect(t.fake.sent[1]!.text).toContain("Meal: standard");
  });

  it("reads rows written before change tracking existed (Phase A)", async () => {
    const t = await setup();
    const stored = t.fake.rows[t.fake.rows.length - 1]!;
    const { drafts: _d, pending: _p, notices: _n, changeLog: _c, lastSubmission: _l, ...old } = stored.data as Record<string, unknown>;
    stored.data = { ...old, dataModel: { ...(old.dataModel as object), passenger: { name: "Kim" } }, userEditedPaths: ["/passenger/name"] };
    const restarted = t.fake.connect();
    await restarted.render([data("/passenger/name", "KIM HANA")]);
    const row = t.row();
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");
    expect(row.drafts["/passenger/name"]).toEqual({ base: "KIM HANA", conflict: true });
  });
});

describe("the first version of a form", () => {
  it("updates in the turn that creates the form are part of it, not changes to acknowledge", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render(flightForm);
    // The agent keeps building: fills in data and adds a field before its turn ends.
    const update = await app.render([
      data("/price/amount", "345,000"),
      { version: "1.0", updateComponents: { surfaceId: SURFACE, components: [{ id: "summary", component: "Text", text: "Economy" }] } },
    ]);
    expect(update.text).not.toContain("acknowledge");
    let row = fake.surface(SURFACE);
    expect(row).toMatchObject({ revision: 2, pending: {}, notices: [], changeLog: { entries: [], omitted: 0 } });
    await app.endTurn();
    // From the next turn on, an update is a change.
    await app.render([data("/price/amount", "360,000")]);
    row = fake.surface(SURFACE);
    expect(row.pending[PRICE]).toMatchObject({ from: "345,000원" });
  });

  it("once the user has touched the form, an update in the same turn is a change", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render(flightForm);
    await saveDraft(app.store, fake.paseo, { ...ref, clientId: "pc", seq: 1, ops: [{ path: "/agree", value: true }] });
    await app.render([data("/price/amount", "345,000")]);
    expect(fake.surface(SURFACE).pending[PRICE]).toMatchObject({ from: "320,000원" });
  });
});

describe("several devices", () => {
  it("edits from two devices converge on the server row; the later save of a field wins", async () => {
    const t = await setup();
    await Promise.all([
      t.draft("pc", [{ path: "/passenger/name", value: "Kim" }, { path: "/legs/0/meal", value: "vegan" }]),
      t.draft("phone", [{ path: "/passenger/name", value: "Kim Y." }, { path: "/agree", value: true }]),
    ]);
    const row = t.row();
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim Y.");
    expect(getAt(row.dataModel as never, "/legs/0/meal")).toBe("vegan");
    expect(getAt(row.dataModel as never, "/agree")).toBe(true);
    expect(Object.keys(row.clientSeqs).sort()).toEqual(["pc", "phone"]);
    expect(row.drafts["/passenger/name"]).toEqual({ base: "" });
  });

  it("two submits at once: one answer is sent, the other device is told the form is submitted", async () => {
    const t = await setup();
    const results = await Promise.all([t.submit("pc", 1), t.submit("phone", 1)]);
    expect(results.map((result) => result.ok)).toEqual([true, false]);
    expect(results[1]).toMatchObject({ code: "locked" });
    expect(t.fake.sent).toHaveLength(1);
  });

  it("a submit on one device and an agent update at the same time: whichever comes second sees the other", async () => {
    const t = await setup();
    const [update, submit] = await Promise.all([t.app.render([data("/price/amount", "345,000")]), t.submit("phone", 1)]);
    expect(update.isError).toBeFalsy();
    expect(submit).toMatchObject({ ok: false, code: "stale" });
    expect(t.fake.sent).toHaveLength(0);

    const u = await setup();
    const [submitFirst, updateAfter] = await Promise.all([u.submit("phone", 1), u.app.render([data("/price/amount", "345,000")])]);
    expect(submitFirst).toMatchObject({ ok: true });
    expect(updateAfter.text).toContain("open for input again");
    expect(u.row()).toMatchObject({ status: "open", revision: 2 });
    expect(u.row().pending[PRICE]).toBeDefined();
  });

  it("two devices resolve the same conflict differently: the first choice stands", async () => {
    const t = await setup();
    await t.draft("pc", [{ path: "/passenger/name", value: "Kim" }]);
    await t.app.render([data("/passenger/name", "KIM HANA")]);
    const results = await Promise.all([
      t.resolve("/passenger/name", "theirs", "KIM HANA"),
      t.resolve("/passenger/name", "mine", "KIM HANA"),
    ]);
    expect(results).toEqual([{ ok: true, revision: 2 }, { ok: true, revision: 2 }]);
    expect(getAt(t.row().dataModel as never, "/passenger/name")).toBe("KIM HANA");
    expect(t.row().drafts).toEqual({});
  });

  it("one device acknowledges while the agent updates again: the newer change stays highlighted", async () => {
    const t = await setup();
    await t.app.render([data("/price/amount", "345,000")]);
    const [, ack] = await Promise.all([t.app.render([data("/description", "Economy, no bag")]), t.ack(2)]);
    expect(ack).toMatchObject({ ok: false, code: "stale" });
    expect(Object.keys(t.row().pending).sort()).toEqual([PRICE, "summary@/#text"].sort());
  });
});

describe("robustness", () => {
  it("restores the drafts when the answer cannot be delivered", async () => {
    const t = await setup();
    await t.draft("pc", [{ path: "/passenger/name", value: "Kim" }]);
    t.fake.control.failSend = true;
    expect(await t.submit("pc", 1)).toMatchObject({ ok: false, code: "send_failed" });
    expect(t.row()).toMatchObject({ status: "open", lastSubmission: null, drafts: { "/passenger/name": { base: "" } } });
  });

  it("keeps the row within the size limit over many updates", async () => {
    const t = await setup();
    const long = (n: number) => `${n} ${"가나다라마바사 ".repeat(60)}`;
    for (let i = 0; i < 45; i += 1) {
      await t.app.render([data("/price/amount", `${400 + i},000`), data("/description", long(i)), data("/legs/0/time", `0${i % 10}:00`)]);
    }
    const stored = t.fake.rows[t.fake.rows.length - 1]!;
    expect(stored.kind).toBe(SURFACE_ROW_KIND);
    expect(jsonByteLength(stored.data)).toBeLessThan(MAX_ROW_BYTES);
    const row = t.row();
    expect(row.changeLog.entries).toHaveLength(30);
    expect(row.changeLog.omitted).toBe(45 * 3 - 30);
    expect(Object.keys(row.pending)).toHaveLength(3);
    // Bookkeeping stays small next to the form itself.
    const bookkeeping = jsonByteLength({ pending: row.pending, changeLog: row.changeLog, notices: row.notices });
    expect(bookkeeping).toBeLessThan(12 * 1024);
    expect(surfaceRowDataSchema.safeParse(stored.data).success).toBe(true);
  });

  it("unlocking by hand keeps the answer snapshot and needs no acknowledgement", async () => {
    const t = await setup();
    await t.submit("pc", 1);
    expect(await t.unlock()).toMatchObject({ ok: true });
    expect(t.row()).toMatchObject({ status: "open", pending: {}, notices: [] });
    expect(t.row().lastSubmission).toMatchObject({ action: "book" });
    expect(await t.submit("pc", 1)).toMatchObject({ ok: true });
  });
});
