/**
 * Server flows behind the state-logic fixes: list items keep their edits, a recreated form
 * is an update, state and row change together, generations continue, a restart inside a
 * turn, the `seen` report, changed actions, and conflicts on fields without an input.
 * (`test/review/state-logic.test.ts` holds the reviewer's reproductions.)
 */
import { describe, expect, it } from "vitest";
import { reviewInfoOf } from "../client/state/review";
import { saveDraft } from "../server/surfaces/drafts";
import { acknowledgeChanges, markSeen, resolveFieldConflict } from "../server/surfaces/review";
import { submitSurface, unlockSurface } from "../server/surfaces/submit";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { formatLogEntry } from "../shared/changes/diff";
import { hashJson } from "../shared/changes/hash";
import { renderNotice } from "../shared/i18n/render";
import { EMPTY, type Notice } from "../shared/i18n/text";
import { jsonByteLength } from "../shared/model/json";
import { getAt } from "../shared/model/pointer";
import type { DraftOp } from "../shared/protocol/rpc";
import { MAX_ROW_BYTES } from "../shared/protocol/timeline";
import flightForm from "./fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SURFACE = "flight";
/** The notices of a row as English sentences (a row stores them as codes). */
const said = (row: { notices: Notice[] }) => row.notices.map((notice) => renderNotice(notice));
const data = (path: string, value: unknown, surfaceId = SURFACE) => ({ version: "1.0", updateDataModel: { surfaceId, path, value } });
const components = (list: Record<string, unknown>[], surfaceId = SURFACE) => ({ version: "1.0", updateComponents: { surfaceId, components: list } });
const remove = (surfaceId = SURFACE) => ({ version: "1.0", deleteSurface: { surfaceId } });

function harness(fake = fakePaseo()) {
  let app = fake.connect();
  let seq = 0;
  const ref = (surfaceId: string) => ({ agentId: AGENT_ID, surfaceId });
  return {
    fake,
    get app() {
      return app;
    },
    restart() {
      app = fake.connect();
    },
    draft: (ops: DraftOp[], clientId = "phone", surfaceId = SURFACE) =>
      saveDraft(app.store, fake.paseo, { ...ref(surfaceId), clientId, seq: (seq += 1), ops }),
    submit: (seenRevision: number, sourceComponentId = "book", surfaceId = SURFACE) =>
      submitSurface(app.store, fake.paseo, { ...ref(surfaceId), clientId: "phone", seq: (seq += 1), ops: [], sourceComponentId, scopePath: "/", indexStack: [], seenRevision }),
    ack: (seenRevision: number, surfaceId = SURFACE) => acknowledgeChanges(app.store, fake.paseo, { ...ref(surfaceId), seenRevision }),
    seen: (revision: number, surfaceId = SURFACE) => markSeen(app.store, fake.paseo, { ...ref(surfaceId), revision }),
    resolve: (path: string, choice: "mine" | "theirs", theirs: unknown, surfaceId = SURFACE) =>
      resolveFieldConflict(app.store, fake.paseo, { ...ref(surfaceId), path, choice, theirsHash: hashJson(theirs) }),
    unlock: (surfaceId = SURFACE) => unlockSurface(app.store, fake.paseo, ref(surfaceId)),
    row: (surfaceId = SURFACE) => fake.surface(surfaceId),
  };
}

/** A form shown in an earlier turn. */
async function shownForm(form: unknown[] = flightForm) {
  const t = harness();
  expect((await t.app.render(form)).isError).toBeFalsy();
  await t.app.endTurn();
  return t;
}

const LEGS = [
  { id: "out", from: "ICN", to: "NRT", time: "09:10", meal: "" },
  { id: "back", from: "NRT", to: "ICN", time: "18:40", meal: "" },
];

function flightWithIds(): unknown[] {
  const form = JSON.parse(JSON.stringify(flightForm)) as { createSurface: { dataModel: { legs: unknown } } }[];
  form[0]!.createSurface.dataModel.legs = LEGS;
  return form;
}

describe("list items keep the user's edits (ids)", () => {
  it("an edit and a highlight move with their item when the agent reorders the list", async () => {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian", base: { value: "" } }]);
    await t.app.render([data("/legs/1/time", "19:00")]);
    expect(Object.keys(t.row().pending)).toEqual(["leg_time@/legs/1#text"]);

    const update = await t.app.render([data("/legs", [{ ...LEGS[1], time: "19:00" }, LEGS[0]])]);
    expect(update.isError).toBeFalsy();
    const row = t.row();
    expect(row.drafts).toEqual({ "/legs/0/meal": { base: "" } });
    expect(getAt(row.dataModel as never, "/legs/0/meal")).toBe("vegetarian");
    expect(getAt(row.dataModel as never, "/legs/1/meal")).toBe("");
    // The highlight follows the item; the same number of items in another order is a notice.
    expect(row.pending["leg_time@/legs/0#text"]).toMatchObject({ from: "18:40" });
    expect(row.pending["leg_time@/legs/1#text"]).toBeUndefined();
    expect(row.notices).toContainEqual({ code: "order", label: "Legs" });
    expect(said(row)).toContain("Legs: the agent changed the order of the items.");
    // The headings count positions, so they read differently now: a real change on screen.
    expect(row.pending["leg_title@/legs/0#text"]).toMatchObject({ from: "2. NRT - ICN" });
    expect(await t.submit(row.revision)).toMatchObject({ ok: false, code: "review" });
  });

  it("an edit on a removed item is dropped with a notice that quotes it", async () => {
    const t = await shownForm(flightWithIds());
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian" }]);
    const update = await t.app.render([data("/legs", [LEGS[0], { id: "late", from: "NRT", to: "ICN", time: "21:00", meal: "" }])]);
    expect(update.text).toContain("1 unsubmitted user edit(s)");
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(JSON.stringify(row.dataModel)).not.toContain("vegetarian");
    expect(said(row).join("\n")).toContain("Your edit of “2. NRT - ICN › Meal” (vegetarian) was removed because the agent removed that list item.");
    expect(row.changeLog.entries.map(formatLogEntry)).toContain("2. NRT - ICN › Meal: your edit (vegetarian) was removed with the field");
    expect(await t.submit(row.revision)).toMatchObject({ ok: false, code: "review" });
    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    expect(await t.submit(row.revision)).toMatchObject({ ok: true });
  });

  it("items that cannot be told apart lose the edit instead of getting it on the wrong one", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian" }]);
    // No ids, and the agent changes every field of both legs.
    await t.app.render([
      data("/legs", [
        { from: "GMP", to: "HND", time: "08:00", meal: "" },
        { from: "HND", to: "GMP", time: "20:00", meal: "" },
      ]),
    ]);
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(said(row).join("\n")).toMatch(/Your edit of “2\. NRT - ICN › Meal” \(vegetarian\) was removed: .*cannot be told apart/);
  });

  it("an update of one position keeps positions (the agent named it)", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian" }]);
    await t.app.render([data("/legs/2", { from: "ICN", to: "PUS", time: "22:00", meal: "" })]);
    const row = t.row();
    expect(row.drafts).toEqual({ "/legs/1/meal": { base: "" } });
    expect(getAt(row.dataModel as never, "/legs/1/meal")).toBe("vegetarian");
  });
});

describe("deleteSurface and createSurface", () => {
  it("in one call: a different form replaces the one in use as an update, on the same row", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }, { path: "/agree", value: true }]);
    expect(await t.submit(1)).toMatchObject({ ok: true });
    const before = t.row();
    const other = [
      remove(),
      {
        version: "1.0",
        createSurface: {
          surfaceId: SURFACE,
          catalogId: BASIC_CATALOG_ID,
          dataModel: { passenger: { name: "" }, note: "" },
          components: [
            { id: "root", component: "Column", children: ["name", "note", "book"] },
            { id: "name", component: "TextField", label: "Passenger name", value: { "@path": "/passenger/name" } },
            { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } },
            { id: "book_label", component: "Text", text: "Book" },
            { id: "book", component: "Button", child: "book_label", action: { event: { name: "book" } } },
          ],
        },
      },
    ];
    const result = await t.app.render(other);
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("handled as an update of the same form");
    expect(result.text).toContain("open for input again");
    const row = t.row();
    expect(row).toMatchObject({ generation: before.generation, revision: before.revision + 1, status: "open" });
    expect(t.fake.markers(SURFACE).filter((marker) => marker.reason === "deleted")).toEqual([]);
    expect(said(row).join("\n")).toMatch(/form layout/);
    expect(await t.submit(row.revision)).toMatchObject({ ok: false, code: "review" });
  });

  it("in separate calls: a new form at the end of the timeline with nothing carried over", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }]);
    await t.app.render([remove()]);
    expect(t.fake.markers(SURFACE).map((marker) => [marker.generation, marker.reason])).toEqual([
      [0, "updated-below"],
      [1, "deleted"],
    ]);
    await t.app.render(flightForm);
    let row = t.row();
    expect(row).toMatchObject({ generation: 2, revision: 1, drafts: {}, pending: {}, notices: [], seenRevision: 0 });
    expect(t.fake.rowIds()).toEqual(["flight~0", "flight~1", "flight~2"]);
    await t.app.endTurn();
    expect(t.fake.rowIds()).toEqual(["flight~0", "flight~1", "flight~2", "flight~3"]);

    // Numbering also continues when the plugin restarts between the two calls.
    await t.app.render([remove()]);
    t.restart();
    await t.app.render(flightForm);
    row = t.row();
    expect(row.generation).toBe(4);
    expect(t.fake.rowIds()[t.fake.rowIds().length - 1]).toBe("flight~4");
  });

  it("reads a form that an older version stored under an old marker's generation", async () => {
    const t = await shownForm();
    await t.app.render([remove()]);
    // What the old numbering wrote for a form created again: generation 0, in the slot of the first marker.
    const fresh = harness();
    await fresh.app.render(flightForm);
    const legacy: Record<string, unknown> = { ...(fresh.fake.rows[0]!.data as Record<string, unknown>), updatedAt: "2999-01-01T00:00:00.000Z" };
    delete legacy.inTurn;
    delete legacy.seenRevision;
    t.fake.rows[0]!.data = legacy;
    t.restart();
    expect(await t.draft([{ path: "/passenger/name", value: "Kim" }])).toMatchObject({ ok: true });
    await t.app.endTurn();
    // It leaves the old slot for a generation no marker uses.
    expect(t.row().generation).toBe(2);
  });

  it("does not bring back a leftover copy of a form that was deleted", async () => {
    const t = harness();
    await t.app.render(flightForm);
    const leftover = JSON.parse(JSON.stringify(t.fake.rows[0]!.data)) as Record<string, unknown>;
    await t.app.endTurn();
    await t.app.render([remove()]);
    // The marker of generation 0 was never written: its row still holds the form.
    t.fake.rows[0]!.data = leftover;
    t.restart();
    expect(await t.draft([{ path: "/passenger/name", value: "Kim" }])).toMatchObject({ ok: false, code: "not_found" });
  });
});

function bigForm(count: number, valueLength: number, surfaceId = "big") {
  const ids = Array.from({ length: count }, (_, index) => `t${index}`);
  const values = (letter: string) => Object.fromEntries(ids.map((id, index) => [id, `${String(index).padStart(4, "0")} ${letter.repeat(valueLength)}`]));
  return {
    message: {
      version: "1.0",
      createSurface: {
        surfaceId,
        catalogId: BASIC_CATALOG_ID,
        dataModel: { v: values("가"), memo: "" },
        components: [
          { id: "root", component: "Column", children: [...ids, "memo", "ok"] },
          ...ids.map((id) => ({ id, component: "Text", text: { "@path": `/v/${id}` } })),
          { id: "memo", component: "TextField", label: "Memo", value: { "@path": "/memo" } },
          { id: "ok_label", component: "Text", text: "OK" },
          { id: "ok", component: "Button", child: "ok_label", action: { event: { name: "ok" } } },
        ],
      },
    },
    changed: values("나"),
  };
}

const bigFormMessages = (surfaceId: string) => [bigForm(3, 5, surfaceId).message];

/** A Paseo whose timeline refuses every write while `control.reject` is set. */
function rejectingPaseo() {
  const fake = fakePaseo();
  const control = { reject: false };
  const realRef = fake.paseo.agents.ref.bind(fake.paseo.agents);
  (fake.paseo.agents as { ref: unknown }).ref = (id: string) => {
    const agent = realRef(id);
    const append = agent.timeline.append.bind(agent.timeline);
    (agent.timeline as { append: unknown }).append = async (item: never) => {
      if (control.reject) throw new Error("timeline is not available");
      return append(item);
    };
    return agent;
  };
  return { fake, control };
}

describe("state and row change together", () => {
  it("many changed values become one notice that still has to be acknowledged", async () => {
    const t = harness();
    const form = bigForm(300, 30);
    await t.app.render([form.message]);
    await t.app.endTurn();
    const update = await t.app.render([data("/v", form.changed, "big")]);
    expect(update.isError).toBeFalsy();
    expect(update.text).toContain("must acknowledge");
    const row = t.row("big");
    expect(jsonByteLength(t.fake.rows.find((stored) => (stored.data as { type?: string }).type === "surface")!.data)).toBeLessThanOrEqual(MAX_ROW_BYTES);
    const marked = Object.keys(row.pending).length;
    expect(marked).toBeLessThan(300);
    // The row holds the notice as a code with its count (found again by its code, not by its text).
    expect(row.notices).toContainEqual({ code: "collapsed", count: 300 - marked, some: marked > 0 });
    expect(said(row).join("\n")).toMatch(new RegExp(`^${300 - marked} (more )?values changed and are not marked one by one\\.`, "m"));
    expect(await t.submit(row.revision, "ok", "big")).toMatchObject({ ok: false, code: "review" });

    // Memory holds exactly what the row holds: a restart changes nothing.
    t.restart();
    await t.draft([{ path: "/memo", value: "seen" }], "phone", "big");
    expect(t.row("big").pending).toEqual(row.pending);
    expect(t.row("big").notices).toEqual(row.notices);
    expect(await t.ack(row.revision, "big")).toMatchObject({ ok: true });
    expect(await t.submit(row.revision, "ok", "big")).toMatchObject({ ok: true });
  });

  it("an update that cannot be stored with the user's edits fails the tool call and changes nothing", async () => {
    // The form alone passes the validator's size check; the agent's value kept under the
    // user's edit (needed to tell the two apart later) is what no longer fits.
    const t = harness();
    await t.app.render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "big",
          catalogId: BASIC_CATALOG_ID,
          dataModel: { text: "a".repeat(50000), memo: "m".repeat(3000) },
          components: [
            { id: "root", component: "Column", children: ["text", "memo", "ok"] },
            { id: "text", component: "Text", text: { "@path": "/text" } },
            { id: "memo", component: "TextField", label: "Memo", value: { "@path": "/memo" } },
            { id: "ok_label", component: "Text", text: "OK" },
            { id: "ok", component: "Button", child: "ok_label", action: { event: { name: "ok" } } },
          ],
        },
      },
    ]);
    await t.app.endTurn();
    expect(await t.draft([{ path: "/memo", value: "mine" }], "phone", "big")).toMatchObject({ ok: true });
    const shown = t.row("big");
    const update = await t.app.render([data("/text", "b".repeat(58200), "big")]);
    expect(update.isError).toBe(true);
    expect(update.text).toMatch(/Surface "big" would need \d+ KiB, but one form can hold at most 60 KiB/);
    expect(update.text).toContain("Nothing was changed");
    expect(t.row("big")).toEqual(shown);
    // The same call with a second surface in it: nothing of the batch is applied.
    const both = await t.app.render([data("/text", "b".repeat(58200), "big"), ...bigFormMessages("other")]);
    expect(both.isError).toBe(true);
    expect(t.fake.rows.some((stored) => stored.id.startsWith("other~"))).toBe(false);
    expect(await t.submit(shown.revision, "ok", "big")).toMatchObject({ ok: true });
    expect((await t.app.render(bigFormMessages("other"))).isError).toBeFalsy();
    expect(t.row("other").generation).toBe(0);
  });

  it("a row write that Paseo refuses leaves the server where every device is", async () => {
    const { fake, control } = rejectingPaseo();
    const t = harness(fake);
    await t.app.render(flightForm);
    await t.app.endTurn();
    await t.draft([{ path: "/passenger/name", value: "Kim" }], "phone");
    const shown = t.row();

    control.reject = true;
    const update = await t.app.render([data("/price/amount", "990,000")]);
    expect(update.isError).toBe(true);
    // The save of an edit fails too; the same batch is sent again by the device.
    const retry = { agentId: AGENT_ID, surfaceId: SURFACE, clientId: "phone", seq: 50, ops: [{ path: "/agree", value: true }] };
    await expect(saveDraft(t.app.store, fake.paseo, retry)).rejects.toThrow("timeline is not available");
    await expect(t.ack(shown.revision)).resolves.toMatchObject({ ok: true }); // nothing to acknowledge, no write
    await expect(t.app.endTurn()).resolves.toBeUndefined();
    control.reject = false;

    expect(t.row()).toEqual(shown);
    expect(await saveDraft(t.app.store, fake.paseo, retry)).toMatchObject({ ok: true });
    expect(getAt(t.row().dataModel as never, "/agree")).toBe(true);
    expect(await t.submit(shown.revision)).toMatchObject({ ok: true });
    expect(fake.sent[0]!.text).toContain('"price":"320,000"');
  });

  it("a user edit that does not fit is refused without touching the form", async () => {
    const t = harness();
    const form = bigForm(300, 30);
    await t.app.render([form.message]);
    await t.app.endTurn();
    const shown = t.row("big");
    expect(await t.draft([{ path: "/memo", value: "라".repeat(5000) }], "phone", "big")).toMatchObject({ ok: false, code: "too_large" });
    expect(t.row("big")).toEqual(shown);
    expect(await t.draft([{ path: "/memo", value: "short" }], "phone", "big")).toMatchObject({ ok: true });
  });
});

describe("a restart inside a turn", () => {
  it("still moves a form that was updated (not created) in that turn", async () => {
    const t = await shownForm();
    await t.app.render([data("/price/amount", "345,000")]);
    expect(t.row()).toMatchObject({ generation: 1, inTurn: true });
    t.restart();
    await t.app.endTurn();
    expect(t.row()).toMatchObject({ generation: 2, inTurn: false });
    expect(t.row().pending["price@/#text"]).toMatchObject({ from: "320,000원" });
    // The next turn end has nothing to move.
    t.restart();
    await t.app.endTurn();
    expect(t.fake.rowIds()).toEqual(["flight~0", "flight~1", "flight~2"]);
  });

  it("keeps a form that nobody has seen untracked across the restart", async () => {
    const t = harness();
    await t.app.render(flightForm);
    t.restart();
    await t.app.render([data("/price/amount", "345,000")]);
    expect(t.row()).toMatchObject({ revision: 2, pending: {}, notices: [], seenRevision: 0 });
  });
});

describe("surface.seen: when updates start to count as changes", () => {
  it("an update in the creating turn is a change once a device has drawn the form", async () => {
    const t = harness();
    await t.app.render(flightForm);
    expect(t.row().seenRevision).toBe(0);
    expect(await t.seen(1)).toEqual({ ok: true, revision: 1 });
    expect(t.row().seenRevision).toBe(1);
    const update = await t.app.render([data("/price/amount", "345,000")]);
    expect(update.text).toContain("must acknowledge");
    expect(t.row().pending["price@/#text"]).toMatchObject({ from: "320,000원" });
    expect(await t.submit(2)).toMatchObject({ ok: false, code: "review" });
  });

  it("is idempotent and writes nothing for a second device or a repeat", async () => {
    const t = harness();
    await t.app.render(flightForm);
    await t.seen(1);
    const stored = JSON.stringify(t.fake.rows);
    expect(await t.seen(1)).toEqual({ ok: true, revision: 1 });
    await t.app.render([data("/price/amount", "345,000")]);
    const afterUpdate = JSON.stringify(t.fake.rows);
    expect(await t.seen(2)).toEqual({ ok: true, revision: 2 });
    expect(await t.seen(99)).toEqual({ ok: true, revision: 2 });
    expect(await t.seen(0)).toEqual({ ok: true, revision: 2 });
    expect(JSON.stringify(t.fake.rows)).toBe(afterUpdate);
    expect(afterUpdate).not.toBe(stored);
    expect(await markSeen(t.app.store, t.fake.paseo, { agentId: AGENT_ID, surfaceId: "nope", revision: 1 })).toMatchObject({ ok: false, code: "not_found" });
  });

  it("a report that arrives after the agent's next update shows what changed since the reported revision", async () => {
    const t = harness();
    await t.app.render(flightForm);
    await t.app.render([data("/price/amount", "345,000")]);
    await t.app.render([data("/description", "Economy, no bag")]);
    expect(t.row()).toMatchObject({ revision: 3, pending: {}, seenRevision: 0 });
    // The phone had drawn revision 2 when the third arrived.
    await t.seen(2);
    let row = t.row();
    expect(row.seenRevision).toBe(2);
    expect(Object.keys(row.pending)).toEqual(["summary@/#text"]);
    expect(row.pending["summary@/#text"]).toMatchObject({ from: "Economy, 1 checked bag" });
    // The desktop had drawn revision 1: it also saw the old price.
    await t.seen(1);
    row = t.row();
    expect(row.seenRevision).toBe(1);
    expect(Object.keys(row.pending).sort()).toEqual(["price@/#text", "summary@/#text"]);
    expect(row.pending["price@/#text"]).toMatchObject({ from: "320,000원" });
    expect(await t.submit(3)).toMatchObject({ ok: false, code: "review" });
    expect(await t.ack(3)).toMatchObject({ ok: true });
    expect(await t.submit(3)).toMatchObject({ ok: true });
  });

  it("without the earlier version (restart) the user is told to check the whole form", async () => {
    const t = harness();
    await t.app.render(flightForm);
    await t.app.render([data("/price/amount", "345,000")]);
    t.restart();
    await t.seen(1);
    expect(t.row().notices).toEqual([{ code: "unseen" }]);
    expect(said(t.row())).toEqual(["The agent changed this form after a device had started to show it. Check the whole form before you answer."]);
    expect(await t.submit(2)).toMatchObject({ ok: false, code: "review" });
  });

  it("a submit on an unseen form names the revision the user saw", async () => {
    const t = harness();
    await t.app.render(flightForm);
    await t.app.render([data("/price/amount", "345,000")]);
    // The report was lost; the user presses the button on revision 1.
    expect(await t.submit(1)).toMatchObject({ ok: false, code: "stale" });
    expect(t.row().pending["price@/#text"]).toMatchObject({ from: "320,000원" });
  });

  it("rows written before the field existed count as shown", async () => {
    const t = harness();
    await t.app.render(flightForm);
    const stored = t.fake.rows[0]!.data as Record<string, unknown>;
    delete stored.seenRevision;
    delete stored.inTurn;
    t.restart();
    await t.app.render([data("/price/amount", "345,000")]);
    expect(t.row().pending["price@/#text"]).toMatchObject({ from: "320,000원" });
  });
});

describe("a changed action or check needs acknowledgement", () => {
  const approval = [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "pay",
        catalogId: BASIC_CATALOG_ID,
        dataModel: { total: "320,000", account: "A-1" },
        components: [
          { id: "root", component: "Column", children: ["total", "ok"] },
          { id: "total", component: "Text", text: { "@path": "/total" } },
          { id: "ok_label", component: "Text", text: "Approve payment" },
          { id: "ok", component: "Button", child: "ok_label", action: { event: { name: "approve", context: { total: { "@path": "/total" } } } } },
        ],
      },
    },
  ];
  const button = (action: unknown, checks?: unknown) => ({
    id: "ok",
    component: "Button",
    child: "ok_label",
    action,
    ...(checks ? { "@checks": checks } : {}),
  });

  it("a button-only form: the same button sending something else is not accepted silently", async () => {
    const t = harness();
    await t.app.render(approval);
    await t.seen(1, "pay");
    const update = await t.app.render([components([button({ event: { name: "approve_all", context: { account: { "@path": "/account" } } } })], "pay")]);
    expect(update.text).toContain("must acknowledge");
    const row = t.row("pay");
    expect(row.pending).toEqual({});
    expect(row.notices).toEqual([{ code: "action", label: "Approve payment" }]);
    expect(said(row)).toEqual(["The agent changed what “Approve payment” sends or does when pressed."]);
    expect(await t.submit(2, "ok", "pay")).toMatchObject({ ok: false, code: "review" });
    expect(await t.ack(2, "pay")).toMatchObject({ ok: true });
    expect(await t.submit(2, "ok", "pay")).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).toContain("- Approve payment: what it sends or does when pressed was changed");
  });

  it("changed checks are a notice; an unchanged definition sent again is not", async () => {
    const t = await shownForm(approval);
    const same = approval[0]!.createSurface.components[3]!;
    await t.app.render([components([same], "pay")]);
    expect(t.row("pay").notices).toEqual([]);
    const required = [{ condition: { "@call": "required", args: { value: { "@path": "/account" } } }, message: "Account missing" }];
    await t.app.render([components([button(same.action, required)], "pay")]);
    expect(said(t.row("pay"))).toEqual(["The agent changed the checks on “Approve payment”."]);
  });
});

describe("edits and conflicts on a field that is no longer an input", () => {
  const nameAsText = components([{ id: "name", component: "Text", text: { "@path": "/passenger/name" } }]);

  it("an edit is removed with a notice when the agent replaces its input", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }]);
    const update = await t.app.render([nameAsText]);
    expect(update.text).toContain("1 unsubmitted user edit(s)");
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("");
    expect(said(row).join("\n")).toContain("Your edit of “Passenger name” (Kim) was removed because the agent removed its input field.");
  });

  it("an input that moves to another component keeps the edit", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }]);
    await t.app.render([
      components([
        { id: "name", component: "Text", text: "Passenger" },
        { id: "agree", component: "TextField", label: "Name on passport", value: { "@path": "/passenger/name" } },
      ]),
    ]);
    expect(t.row().drafts).toEqual({ "/passenger/name": { base: "" } });
    expect(getAt(t.row().dataModel as never, "/passenger/name")).toBe("Kim");
  });

  it("a conflict is listed with its texts, and acknowledging takes the agent's value", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }]);
    await t.app.render([data("/passenger/name", "LEE/MINSU"), nameAsText]);
    let row = t.row();
    expect(row.drafts).toEqual({ "/passenger/name": { base: "LEE/MINSU", conflict: true } });
    expect(row.conflictInfo).toEqual({ "/passenger/name": { label: "Passenger name", mine: "Kim", theirs: "LEE/MINSU", orphan: true } });
    expect(said(row).join("\n")).toContain("“Passenger name” can no longer be edited in this form.");
    // What the panel under the form draws, on any device.
    expect(reviewInfoOf(row).conflictItems).toEqual([{ path: "/passenger/name", label: "Passenger name", mine: "Kim", theirs: "LEE/MINSU", orphan: true }]);

    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    row = t.row();
    expect(row).toMatchObject({ drafts: {}, conflictInfo: {}, notices: [] });
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("LEE/MINSU");
    expect(await t.submit(row.revision)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).toContain('"name":"LEE/MINSU"');
  });

  it("“Keep mine” from the panel keeps the user's value through the acknowledgement", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim" }]);
    await t.app.render([data("/passenger/name", "LEE/MINSU"), nameAsText]);
    expect(await t.resolve("/passenger/name", "mine", "LEE/MINSU")).toMatchObject({ ok: true });
    let row = t.row();
    expect(row.drafts).toEqual({ "/passenger/name": { base: "LEE/MINSU" } });
    expect(row.conflictInfo).toEqual({});
    expect(said(row).join("\n")).not.toContain("can no longer be edited");
    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    // A later, unrelated update does not take the kept value away.
    await t.app.render([data("/price/amount", "345,000")]);
    row = t.row();
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("Kim");
    await t.ack(row.revision);
    expect(await t.submit(row.revision)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).toContain('"name":"Kim"');
  });

  it("a conflict on a field that is still an input carries its texts too and is not settled by acknowledging", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/seat", value: ["aisle"] }, { path: "/legs/1/meal", value: "kosher" }]);
    await t.app.render([data("/seat", []), data("/legs/1/meal", "standard")]);
    let row = t.row();
    expect(row.conflictInfo).toEqual({
      "/seat": { label: "Seat", mine: "Aisle", theirs: EMPTY },
      "/legs/1/meal": { label: "2. NRT - ICN › Meal", mine: "kosher", theirs: "standard" },
    });
    await t.ack(row.revision);
    expect(await t.submit(row.revision)).toMatchObject({ ok: false, code: "review" });
    // The user keeps typing on the conflicting field: the listed text follows.
    await t.draft([{ path: "/legs/1/meal", value: "kosher, no nuts" }]);
    row = t.row();
    expect(row.conflictInfo!["/legs/1/meal"]).toMatchObject({ mine: "kosher, no nuts", theirs: "standard" });
    await t.resolve("/seat", "theirs", []);
    await t.resolve("/legs/1/meal", "mine", "standard");
    expect(t.row().conflictInfo).toEqual({});
    expect(await t.submit(row.revision)).toMatchObject({ ok: true });
  });

  it("an edit typed into a field the agent has just replaced is not stored silently", async () => {
    const t = await shownForm();
    await t.app.render([nameAsText]);
    await t.ack(t.row().revision);
    expect(await t.draft([{ path: "/passenger/name", value: "Kim", base: { value: "" } }])).toMatchObject({ ok: true });
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(getAt(row.dataModel as never, "/passenger/name")).toBe("");
    expect(said(row).join("\n")).toContain("(Kim) was removed because the agent removed its input field.");
  });

  it("rows of the previous version list their conflicts without prepared texts", () => {
    const review = reviewInfoOf({
      pending: {},
      notices: [],
      drafts: { "/passenger/name": { base: "LEE/MINSU", conflict: true }, "/seat": { conflict: true } },
      dataModel: { passenger: { name: "Kim" }, seat: ["aisle", "window"] },
    });
    expect(review.conflictItems).toEqual([
      { path: "/passenger/name", label: "/passenger/name", mine: "Kim", theirs: "LEE/MINSU", orphan: false },
      { path: "/seat", label: "/seat", mine: "aisle, window", theirs: EMPTY, orphan: false },
    ]);
  });
});
