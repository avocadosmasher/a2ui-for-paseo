/**
 * Review: sequences on the plugin's own state logic (shared/changes, server/surfaces) that lose
 * or misattribute user input, bypass the acknowledge gate, or leave a surface stuck.
 * Every test states the behaviour a user doing decision review would need; a failing test is
 * a finding (see the review report). Nothing here changes source code.
 */
import { describe, expect, it } from "vitest";
import { saveDraft } from "../../server/surfaces/drafts";
import { acknowledgeChanges } from "../../server/surfaces/review";
import { submitSurface } from "../../server/surfaces/submit";
import { hashText } from "../../shared/changes/hash";
import { renderNotice } from "../../shared/i18n/render";
import { jsonByteLength } from "../../shared/model/json";
import { getAt } from "../../shared/model/pointer";
import type { DraftOp } from "../../shared/protocol/rpc";
import { BASIC_CATALOG_ID } from "../../shared/a2ui/spec";
import flightForm from "../fixtures/flight-booking.json";
import { AGENT_ID, fakePaseo } from "../helpers/fake-paseo";

const SURFACE = "flight";
const ref = { agentId: AGENT_ID, surfaceId: SURFACE };
const data = (path: string, value: unknown, surfaceId = SURFACE) => ({ version: "1.0", updateDataModel: { surfaceId, path, value } });

function harness(fake = fakePaseo()) {
  let app = fake.connect();
  let seq = 0;
  return {
    fake,
    get app() {
      return app;
    },
    restart() {
      app = fake.connect();
    },
    draft: (ops: DraftOp[], clientId = "phone", surfaceId = SURFACE) =>
      saveDraft(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId, clientId, seq: (seq += 1), ops }),
    submit: (seenRevision: number, sourceComponentId = "book", surfaceId = SURFACE) =>
      submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId, clientId: "phone", seq: (seq += 1), ops: [], sourceComponentId, scopePath: "/", indexStack: [], seenRevision }),
    ack: (seenRevision: number, surfaceId = SURFACE) => acknowledgeChanges(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId, seenRevision }),
    row: (surfaceId = SURFACE) => fake.surface(surfaceId),
  };
}

async function shownForm() {
  const t = harness();
  expect((await t.app.render(flightForm)).isError).toBeFalsy();
  await t.app.endTurn();
  return t;
}

describe("B-1 user edits are keyed by list position", () => {
  it("a memo written on one list item stays on that item when the agent inserts an item before it", async () => {
    const t = await shownForm();
    // The user asks for a vegetarian meal on the return leg (NRT -> ICN, position 1).
    expect(await t.draft([{ path: "/legs/1/meal", value: "vegetarian", base: { value: "" } }])).toMatchObject({ ok: true });

    // The agent adds a feeder leg in front and re-sends the list as it knows it (no meals).
    const update = await t.app.render([
      data("/legs", [
        { from: "PUS", to: "ICN", time: "06:30", meal: "" },
        { from: "ICN", to: "NRT", time: "09:10", meal: "" },
        { from: "NRT", to: "ICN", time: "18:40", meal: "" },
      ]),
    ]);
    expect(update.isError).toBeFalsy();
    const legs = getAt(t.row().dataModel as never, "/legs") as { from: string; to: string; meal: string }[];
    const mealOf = (from: string) => legs.find((leg) => leg.from === from)?.meal;
    // Wanted: the meal is still on NRT -> ICN (or the edit is flagged for the user to re-place).
    // Actual: it silently moved to ICN -> NRT, the item now at position 1.
    expect({ "ICN->NRT": mealOf("ICN"), "NRT->ICN": mealOf("NRT") }).toEqual({ "ICN->NRT": "", "NRT->ICN": "vegetarian" });
  });

  it("the misplaced memo reaches the agent under the wrong item heading after a plain acknowledge", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/legs/1/meal", value: "vegetarian", base: { value: "" } }]);
    await t.app.render([
      data("/legs", [
        { from: "PUS", to: "ICN", time: "06:30", meal: "" },
        { from: "ICN", to: "NRT", time: "09:10", meal: "" },
        { from: "NRT", to: "ICN", time: "18:40", meal: "" },
      ]),
    ]);
    // The only thing the user is asked to acknowledge is "Legs: 2 items -> 3 items".
    expect(
      t
        .row()
        .notices.map((notice) => renderNotice(notice))
        .join(" "),
    ).toMatch(/2 items → 3 items/);
    expect(await t.ack(t.row().revision)).toMatchObject({ ok: true });
    await t.draft([{ path: "/agree", value: true }]);
    expect(await t.submit(t.row().revision)).toMatchObject({ ok: true });
    const prompt = t.fake.sent[0]!.text;
    const lines = prompt.split("\n");
    const heading = (needle: string) => lines.findIndex((line) => line.includes(needle));
    const memoLine = lines.findIndex((line) => line.includes("Meal: vegetarian"));
    // Wanted: "Meal: vegetarian" is listed under "3. NRT - ICN".
    expect(memoLine).toBeGreaterThan(heading("NRT - ICN"));
  });
});

describe("B-2 deleteSurface + createSurface with the same id", () => {
  it("does not silently discard the user's unsubmitted edits and the acknowledge gate", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim Hana", base: { value: "" } }]);
    const recreated = JSON.parse(JSON.stringify(flightForm)) as typeof flightForm;
    (recreated[0]!.createSurface.dataModel as { price: { amount: string } }).price.amount = "990,000";
    const result = await t.app.render([{ version: "1.0", deleteSurface: { surfaceId: SURFACE } }, ...recreated]);
    expect(result.isError).toBeFalsy();
    const row = t.row();
    // The price the user had read (320,000) is now 990,000 and the typed name is gone.
    expect(getAt(row.dataModel as never, "/price/amount")).toBe("990,000");
    const userIsTold = Object.keys(row.pending).length > 0 || row.notices.length > 0 || getAt(row.dataModel as never, "/passenger/name") === "Kim Hana";
    // Wanted: the change is shown for acknowledgement (or the edit survives). Actual: neither.
    expect(userIsTold).toBe(true);
  });

  it("an answer cannot be sent on the recreated form without any acknowledgement", async () => {
    const t = await shownForm();
    const recreated = JSON.parse(JSON.stringify(flightForm)) as typeof flightForm;
    (recreated[0]!.createSurface.dataModel as { price: { amount: string } }).price.amount = "990,000";
    await t.app.render([{ version: "1.0", deleteSurface: { surfaceId: SURFACE } }, ...recreated]);
    // The phone redraws with the new row; the user taps "Book" on what looks like the same form.
    const outcome = await t.submit(t.row().revision);
    expect(outcome).toMatchObject({ ok: false, code: "review" });
  });
});

describe("B-3 a surface id reused after deleteSurface (separate tool calls)", () => {
  it("appears at the end of the timeline, not in the slot of an old marker", async () => {
    const t = await shownForm(); // row flight~1 is live, flight~0 is the "updated below" marker
    await t.app.render([{ version: "1.0", deleteSurface: { surfaceId: SURFACE } }]);
    expect((await t.app.render(flightForm)).isError).toBeFalsy();
    const ids = t.fake.rowIds();
    const live = t.fake.rows.findIndex((row) => (row.data as { type?: string }).type === "surface");
    // Wanted: the new form is the newest row. Actual: it replaced the first row (flight~0) in place.
    expect(live).toBe(ids.length - 1);
  });

  it("survives a daemon or plugin restart", async () => {
    const t = await shownForm();
    await t.app.render([{ version: "1.0", deleteSurface: { surfaceId: SURFACE } }]);
    await t.app.render(flightForm);
    t.restart();
    // Wanted: the form still accepts input. Actual: rebuild sees the "deleted" marker of a
    // higher generation and drops the live form: "This form no longer exists."
    expect(await t.draft([{ path: "/passenger/name", value: "Kim" }])).toMatchObject({ ok: true });
  });
});

describe("B-4 a conflict on a field that is no longer drawn", () => {
  it("can still be resolved, so the form does not stay un-submittable", async () => {
    const t = await shownForm();
    await t.draft([{ path: "/passenger/name", value: "Kim", base: { value: "" } }]);
    // The agent fills the name itself and turns the input into read-only text.
    const update = await t.app.render([
      data("/passenger/name", "LEE/MINSU"),
      { version: "1.0", updateComponents: { surfaceId: SURFACE, components: [{ id: "name", component: "Text", text: { "@path": "/passenger/name" } }] } },
    ]);
    expect(update.isError).toBeFalsy();
    let row = t.row();
    expect(row.drafts["/passenger/name"]).toMatchObject({ conflict: true });
    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    row = t.row();
    // "Keep mine / Use agent's" is drawn only around a component whose `value` is bound to the
    // path (client/renderer/Node.tsx). No such component exists any more.
    const inputs = row.components.filter((component) => JSON.stringify(component.value) === JSON.stringify({ "@path": "/passenger/name" }));
    const stuck = inputs.length === 0 && (await t.submit(row.revision)).code === "review";
    expect(stuck).toBe(false);
  });
});

describe("B-5 plugin restart in the middle of the creating turn", () => {
  it("still moves the form below the reply when the turn ends", async () => {
    const t = harness();
    await t.app.render(flightForm);
    t.restart(); // plugin reload / daemon restart while the agent is still in its turn
    await t.app.endTurn();
    // Wanted: generation 1 below the reply. Actual: the hook only looks at surfaces already in
    // memory (store.peek), so the row stays inside the folded turn.
    expect(t.row().generation).toBe(1);
  });
});

describe("B-6 row size after an agent update", () => {
  function bigForm(count: number, valueLength: number) {
    const ids = Array.from({ length: count }, (_, index) => `t${index}`);
    const values: Record<string, string> = {};
    ids.forEach((id, index) => (values[id] = `${String(index).padStart(4, "0")} ${"가".repeat(valueLength)}`));
    return {
      message: {
        version: "1.0",
        createSurface: {
          surfaceId: "big",
          catalogId: BASIC_CATALOG_ID,
          dataModel: { v: values },
          components: [
            { id: "root", component: "Column", children: [...ids, "ok"] },
            ...ids.map((id) => ({ id, component: "Text", text: { "@path": `/v/${id}` } })),
            { id: "ok_label", component: "Text", text: "OK" },
            { id: "ok", component: "Button", child: "ok_label", action: { event: { name: "ok" } } },
          ],
        },
      },
      changed: Object.fromEntries(ids.map((id, index) => [id, `${String(index).padStart(4, "0")} ${"나".repeat(valueLength)}`])),
    };
  }

  it("keeps the row under Paseo's 64 KiB limit when the agent changes many displayed values", async () => {
    const t = harness();
    const form = bigForm(300, 30);
    expect((await t.app.render([form.message])).isError).toBeFalsy();
    await t.app.endTurn();
    expect((await t.app.render([data("/v", form.changed, "big")])).isError).toBeFalsy();
    const stored = t.fake.rows.find((row) => (row.data as { type?: string }).type === "surface")!;
    expect(jsonByteLength(stored.data)).toBeLessThanOrEqual(64 * 1024);
  });

  it("a rejected row write does not leave the server ahead of what every device shows", async () => {
    const fake = fakePaseo();
    const realRef = fake.paseo.agents.ref.bind(fake.paseo.agents);
    // Paseo: "Row data is limited to 64 KiB" - model the rejection. Since the fix this update
    // is shrunk to fit (see the test above), so the refusal is forced for the one write that
    // carries the update; what is under test is the state after a refused write.
    let refuse = false;
    (fake.paseo.agents as { ref: unknown }).ref = (id: string) => {
      const agent = realRef(id);
      const append = agent.timeline.append.bind(agent.timeline);
      (agent.timeline as { append: unknown }).append = async (item: { data: unknown }) => {
        if (refuse || jsonByteLength(item.data) > 64 * 1024) throw new Error("plugin timeline row data exceeds 64 KiB");
        return append(item as never);
      };
      return agent;
    };
    const t = harness(fake);
    const form = bigForm(300, 30);
    await t.app.render([form.message]);
    await t.app.endTurn();
    const shownRevision = t.row("big").revision;
    refuse = true;
    const update = await t.app.render([data("/v", form.changed, "big")]);
    refuse = false;
    expect(update.isError).toBe(true); // the agent is told "Rendering failed"
    // Every device still shows the old row. Wanted: the user can answer on it.
    // Actual: the in-memory record already moved to the next revision -> "stale" on every try.
    expect(t.row("big").revision).toBe(shownRevision);
    expect(await t.submit(shownRevision, "ok", "big")).toMatchObject({ ok: true });
  });
});

describe("C-5 change detection compares 32-bit hashes of the displayed text", () => {
  it("highlights a changed price even when the agent picked texts with equal hashes", async () => {
    // Two different visible totals padded with zero-width characters (invisible on screen, not
    // collapsed by normalizeText). A birthday search over 2^17 paddings per side finds a pair
    // with the same FNV-1a hash and length in well under a second.
    const pad = (bits: number) => Array.from({ length: 20 }, (_, i) => ((bits >> i) & 1 ? "​" : "‌")).join("");
    const before = new Map<string, string>();
    for (let i = 0; i < 1 << 17; i += 1) {
      const text = `Total: 320,000원${pad(i)}`;
      before.set(hashText(text), text);
    }
    let pair: [string, string] | null = null;
    for (let i = 0; i < 1 << 19 && !pair; i += 1) {
      const text = `Total: 990,000원${pad(i)}`;
      const match = before.get(hashText(text));
      if (match) pair = [match, text];
    }
    expect(pair, "no colliding pair found (unlucky search, not a pass)").not.toBeNull();
    const [shown, swapped] = pair!;

    const t = harness();
    await t.app.render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "pay",
          catalogId: BASIC_CATALOG_ID,
          dataModel: { total: shown },
          components: [
            { id: "root", component: "Column", children: ["total", "ok"] },
            { id: "total", component: "Text", text: { "@path": "/total" } },
            { id: "ok_label", component: "Text", text: "Approve payment" },
            { id: "ok", component: "Button", child: "ok_label", action: { event: { name: "approve", context: { total: { "@path": "/total" } } } } },
          ],
        },
      },
    ]);
    await t.app.endTurn();
    await t.app.render([data("/total", swapped, "pay")]);
    const row = t.row("pay");
    expect(String(getAt(row.dataModel as never, "/total")).startsWith("Total: 990,000원")).toBe(true);
    // Wanted: the user must acknowledge 320,000 -> 990,000 before "Approve payment" is accepted.
    expect(Object.keys(row.pending)).toContain("total@/#text");
  });
});
