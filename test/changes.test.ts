import { describe, expect, it } from "vitest";
import type { ComponentDef, SurfaceMessage } from "../shared/a2ui/types";
import { fitRowToBudget, rowBytes } from "../shared/changes/budget";
import {
  addNotices,
  appendLog,
  applyAgentChange,
  emptyChangeState,
  formatLogEntry,
  logEntry,
  prunePending,
  type ChangeState,
} from "../shared/changes/diff";
import { displayValue } from "../shared/changes/display";
import { agentModelOf, applyUserOps, reconcileDrafts, resolveConflict, type Drafts } from "../shared/changes/drafts";
import { digestText, hashJson, hashText, matchesHash, matchesJsonHash } from "../shared/changes/hash";
import { nodeKey, slotKey, splitSlotKey } from "../shared/changes/keys";
import { MAX_LOG_ENTRIES, MAX_NOTICES } from "../shared/changes/limits";
import { slotPaths, slotPatterns } from "../shared/changes/slots";
import { computeView, humanizeId, slotForPath, slotTextWith } from "../shared/changes/view";
import { createScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { renderLabel, renderNotice } from "../shared/i18n/render";
import { EMPTY, HIDDEN, NO, type Notice } from "../shared/i18n/text";
import type { JsonValue } from "../shared/model/json";
import { getAt } from "../shared/model/pointer";
import type { SurfaceRow } from "../shared/protocol/timeline";
import { applyMessages } from "../shared/surface/reducer";
import type { SurfaceState } from "../shared/surface/state";
import flightForm from "./fixtures/flight-booking.json";

const ID = "flight";

function initial(): SurfaceState {
  return applyMessages({}, flightForm as unknown as SurfaceMessage[]).surfaces[ID]!;
}

function agent(state: SurfaceState, ...messages: Record<string, unknown>[]): SurfaceState {
  const result = applyMessages(
    { [ID]: state },
    messages.map((message) => ({ version: "1.0", ...message })) as unknown as SurfaceMessage[],
  );
  expect(result.issues).toEqual([]);
  return result.surfaces[ID]!;
}

const setData = (path: string, value: JsonValue) => ({ updateDataModel: { surfaceId: ID, path, value } });
const setComponents = (...components: Record<string, unknown>[]) => ({ updateComponents: { surfaceId: ID, components } });

/** One agent update with change tracking, like the server does it (without drafts). */
function step(tracked: ChangeState, before: SurfaceState, after: SurfaceState, revision: number): ChangeState {
  return applyAgentChange(tracked, computeView(before, FUNCTIONS), computeView(after, FUNCTIONS), {
    revision,
    at: `2026-01-01T00:00:0${revision}.000Z`,
  });
}

const PRICE = slotKey(nodeKey("price", "/"), "text");

describe("display slots (read from the catalog schema)", () => {
  it("lists properties that show a value, not styling or structure", () => {
    expect(slotPatterns("Text")).toEqual(["text"]);
    expect(new Set(slotPatterns("ChoicePicker"))).toEqual(new Set(["label", "options/*/label", "value"]));
    expect(new Set(slotPatterns("TextField"))).toEqual(new Set(["label", "value", "placeholder"]));
    expect(slotPatterns("Button")).toEqual([]);
    expect(slotPatterns("Column")).toEqual([]);
    expect(slotPatterns("Tabs")).toEqual(["tabs/*/title"]);
    expect(slotPatterns("NotInTheCatalog")).toBeNull();
  });

  it("covers every catalog component that is not drawn yet (no per-component code needed)", () => {
    for (const type of ["Image", "Icon", "Video", "AudioPlayer", "Slider", "DateTimeInput", "Modal", "Tabs"]) {
      expect(slotPatterns(type), type).not.toBeNull();
    }
    expect(slotPatterns("Slider")).toContain("value");
    expect(slotPatterns("DateTimeInput")).toContain("value");
    expect(slotPatterns("Image")).toContain("url");
  });

  it("expands array patterns on a definition and skips absent properties", () => {
    const picker = initial().components.seat!;
    expect(new Set(slotPaths(picker))).toEqual(new Set(["label", "options/0/label", "options/1/label", "value"]));
    expect(slotPaths({ id: "t", component: "TextField", label: "A", value: { "@path": "/a" } })).toEqual(["label", "value"]);
  });

  it("falls back to bindings and common text properties for unknown components", () => {
    const def: ComponentDef = { id: "x", component: "Custom", title: "T", variant: "big", amount: { "@path": "/a" }, child: "y" };
    expect(slotPaths(def)).toEqual(["title", "amount"]);
  });
});

describe("view (what the user reads)", () => {
  it("keys slots by component and collection scope, with readable labels", () => {
    const view = computeView(initial(), FUNCTIONS);
    const price = view.slots.get(PRICE)!;
    // The sibling caption names a value that has no label of its own.
    expect(price).toMatchObject({ label: "Price", shown: "320,000원", path: null });
    const meal = view.slots.get("leg_meal@/legs/1#value")!;
    // An empty value and a boolean are tokens: the plugin's wording, not text of the form.
    expect(meal).toMatchObject({ label: "2. NRT - ICN › Meal", path: "/legs/1/meal", shown: EMPTY, text: "" });
    expect(view.slots.get("leg_time@/legs/0#text")).toMatchObject({ shown: "09:10", path: "/legs/0/time" });
    expect(view.slots.get("seat@/#value")).toMatchObject({ label: "Seat", shown: "Window", path: "/seat" });
    expect(view.slots.get("agree@/#value")).toMatchObject({ label: "I accept the fare rules", shown: NO, text: "No" });
    expect(view.lists.get("legs@/#children")).toMatchObject({ count: 2, label: "Legs" });
    expect(view.nodes.get("leg@/legs/1")!.lists).toEqual(["legs@/#children"]);
    expect(splitSlotKey("leg_meal@/legs/1#value")).toEqual({ node: "leg_meal@/legs/1", propPath: "value" });
  });

  it("compares the text a function produces, not its inputs", () => {
    const a = initial();
    // Same text from a different raw value (number instead of string): not a change.
    const sameText = agent(a, setData("/legs/0/time", "09:10"), setData("/agree", false));
    expect(step(emptyChangeState(), a, sameText, 2).pending).toEqual({});
    // Styling only (markdown markers): not a change.
    const restyled = agent(a, setComponents({ id: "title", component: "Text", text: "# **Seoul to Tokyo**" }));
    expect(step(emptyChangeState(), a, restyled, 2)).toMatchObject({ pending: {}, notices: [] });
  });

  it("names values without label or caption after their id", () => {
    expect(humanizeId("totalPrice_text")).toBe("Total price text");
    const view = computeView(initial(), FUNCTIONS);
    expect(view.slots.get("summary@/#text")!.label).toBe("Summary");
    // "(option)" and "(label)" are the plugin's words: stored as a token, English for the agent.
    const option = view.slots.get("seat@/#options/1/label")!.label;
    expect(option).toEqual([{ t: "part", name: "Seat", part: "option" }]);
    expect(renderLabel(option)).toBe("Seat (option)");
    expect(renderLabel(view.slots.get("name@/#label")!.label)).toBe("Name (label)");
  });

  it("never stores or shows the text of an obscured input", () => {
    const def: ComponentDef = { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/pw" } };
    const scope = createScope({ pw: "hunter2" }, FUNCTIONS);
    expect(displayValue(def, "value", scope)).toEqual({ text: "hunter2", shown: HIDDEN });
    const state: SurfaceState = { ...initial(), components: { root: { ...def, id: "root" } }, dataModel: { pw: "a" } };
    const changed: SurfaceState = { ...state, dataModel: { pw: "b" } };
    const tracked = step(emptyChangeState(), state, changed, 2);
    expect(tracked.pending["root@/#value"]).toMatchObject({ from: HIDDEN });
    expect(JSON.stringify(tracked)).not.toMatch(/"a"|"b"/);
  });
});

describe("rule 2: last acknowledged value -> latest value", () => {
  it("one change: highlighted with the previous text, logged", () => {
    const a = initial();
    const b = agent(a, setData("/price/amount", "345,000"));
    const tracked = step(emptyChangeState(), a, b, 2);
    expect(tracked.pending).toEqual({ [PRICE]: { label: "Price", from: "320,000원", fromHash: digestText("320,000원") } });
    expect(tracked.changeLog.entries.map(formatLogEntry)).toEqual(["Price: 320,000원 → 345,000원"]);
    expect(tracked.notices).toEqual([]);
  });

  it("changed again before acknowledging: shows acknowledged -> latest, logs both steps", () => {
    const a = initial();
    const b = agent(a, setData("/price/amount", "345,000"));
    const c = agent(b, setData("/price/amount", "360,000"));
    const tracked = step(step(emptyChangeState(), a, b, 2), b, c, 3);
    expect(tracked.pending[PRICE]).toMatchObject({ from: "320,000원", fromHash: digestText("320,000원") });
    expect(computeView(c, FUNCTIONS).slots.get(PRICE)!.shown).toBe("360,000원");
    expect(tracked.changeLog.entries.map(formatLogEntry)).toEqual([
      "Price: 320,000원 → 345,000원",
      "Price: 345,000원 → 360,000원",
    ]);
  });

  it("returns to the acknowledged value before acknowledging: no highlight, both steps logged", () => {
    const a = initial();
    const b = agent(a, setData("/price/amount", "345,000"));
    const c = agent(b, setData("/price/amount", "320,000"));
    const tracked = step(step(emptyChangeState(), a, b, 2), b, c, 3);
    expect(tracked.pending).toEqual({});
    expect(tracked.changeLog.entries).toHaveLength(2);
  });

  it("after acknowledging, the next change starts from the acknowledged (latest) value", () => {
    const a = initial();
    const b = agent(a, setData("/price/amount", "345,000"));
    const c = agent(b, setData("/price/amount", "360,000"));
    const acknowledged: ChangeState = { ...step(emptyChangeState(), a, b, 2), pending: {}, notices: [] };
    const tracked = step(acknowledged, b, c, 3);
    expect(tracked.pending[PRICE]).toMatchObject({ from: "345,000원" });
  });

  it("tracks each value on its own and leaves unchanged ones alone", () => {
    const a = initial();
    const b = agent(a, setData("/price/amount", "345,000"), setData("/description", "Economy, no bag"));
    const c = agent(b, setData("/description", "Economy, 1 checked bag"));
    const first = step(emptyChangeState(), a, b, 2);
    expect(Object.keys(first.pending).sort()).toEqual([PRICE, "summary@/#text"].sort());
    const second = step(first, b, c, 3);
    expect(Object.keys(second.pending)).toEqual([PRICE]);
  });

  it("a replaced root with the same texts is not a change; an agent-set input value is", () => {
    const a = initial();
    const same = agent(a, setData("/", a.dataModel));
    expect(step(emptyChangeState(), a, same, 2).pending).toEqual({});
    const prefilled = agent(a, setData("/seat", ["aisle"]));
    const tracked = step(emptyChangeState(), a, prefilled, 2);
    expect(tracked.pending["seat@/#value"]).toEqual({ label: "Seat", from: "Window", fromHash: digestText("Window"), path: "/seat" });
    expect(formatLogEntry(tracked.changeLog.entries[0]!)).toBe("Seat: Window → Aisle");
  });

  it("a literal changed through updateComponents is a value change, not a layout change", () => {
    const a = initial();
    const b = agent(a, setComponents({ id: "price_caption", component: "Text", variant: "caption", text: "Total price" }));
    const tracked = step(emptyChangeState(), a, b, 2);
    expect(tracked.notices).toEqual([]);
    expect(tracked.pending["price_caption@/#text"]).toMatchObject({ from: "Price" });
  });
});

describe("list templates", () => {
  it("highlights a value of one item (relative path) under that item's key", () => {
    const a = initial();
    const b = agent(a, setData("/legs/1/time", "20:05"));
    const tracked = step(emptyChangeState(), a, b, 2);
    expect(Object.keys(tracked.pending)).toEqual(["leg_time@/legs/1#text"]);
    expect(formatLogEntry(tracked.changeLog.entries[0]!)).toBe("2. NRT - ICN › Leg time: 18:40 → 20:05");
    // A heading built with formatString changes when the item data changes.
    const c = agent(b, setData("/legs/0/to", "HND"));
    expect(step(tracked, b, c, 3).pending["leg_title@/legs/0#text"]).toMatchObject({ from: "1. ICN - NRT" });
  });

  it("a list that grows or shrinks is one notice; shifted items are not highlighted one by one", () => {
    const a = initial();
    const legs = getAt(a.dataModel, "/legs") as JsonValue[];
    const b = agent(a, setData("/legs", [{ from: "GMP", to: "ICN", time: "07:00", meal: "" }, ...legs]));
    const tracked = step(emptyChangeState(), a, b, 2);
    expect(tracked.pending).toEqual({});
    // Stored without words; the English wording is what it always was.
    expect(tracked.notices).toEqual([{ code: "list", label: "Legs", from: 2, to: 3 }]);
    expect(tracked.notices.map((notice) => renderNotice(notice))).toEqual(["Legs: 2 items → 3 items."]);
    expect(tracked.changeLog.entries[0]).toMatchObject({ kind: "list", label: "Legs", from: { t: "items", n: 2 }, to: { t: "items", n: 3 } });
    expect(tracked.changeLog.entries.map(formatLogEntry)).toEqual(["Legs: 2 items → 3 items"]);
  });

  it("drops a pending highlight inside a list that is resized afterwards", () => {
    const a = initial();
    const b = agent(a, setData("/legs/1/time", "20:05"));
    const c = agent(b, setData("/legs", [(getAt(b.dataModel, "/legs") as JsonValue[])[0]!]));
    const tracked = step(step(emptyChangeState(), a, b, 2), b, c, 3);
    expect(tracked.pending).toEqual({});
    expect(tracked.notices.map((notice) => renderNotice(notice))).toEqual(["Legs: 2 items → 1 item."]);
  });
});

describe("rule 7: layout changes are a notice", () => {
  it("added, removed and retyped components", () => {
    const a = initial();
    const b = agent(
      a,
      setComponents(
        { id: "body", component: "Column", children: ["title", "price_row", "tax", "legs", "seat", "name", "agree", "book"] },
        { id: "tax", component: "Text", text: "Tax included" },
        { id: "name", component: "CheckBox", label: "Passenger name", value: { "@path": "/agree" } },
      ),
    );
    const tracked = step(emptyChangeState(), a, b, 2);
    // tax added; summary removed; name retyped; nothing else moved (same positions).
    expect(tracked.notices).toEqual([{ code: "layout", added: 1, removed: 1, changed: 1 }]);
    expect(tracked.notices.map((notice) => renderNotice(notice))).toEqual(["The agent changed the form layout: 1 added, 1 removed, 1 changed."]);
    const layout = tracked.changeLog.entries.filter((entry) => entry.kind === "layout");
    expect(layout.map(formatLogEntry)).toEqual(["Form layout: 3 parts of the form changed (1 added, 1 removed, 1 changed)"]);
  });

  it("is not raised by data-only updates, and repeats are not duplicated", () => {
    const a = initial();
    const b = agent(a, setData("/price/amount", "1"));
    expect(step(emptyChangeState(), a, b, 2).notices).toEqual([]);
    expect(addNotices(["x"], ["x", "y"])).toEqual(["x", "y"]);
  });
});

describe("rule 3: user edits against agent updates (data level)", () => {
  const model: JsonValue = { price: 1, memo: "agent", list: [{ note: "" }, { note: "" }] };

  it("records the agent's value under an edit and rebuilds the agent's model", () => {
    const edited = applyUserOps(model, {}, [{ path: "/memo", value: "mine" }, { path: "//list/1/note/", value: "n" }, { path: "/extra", value: 1 }]);
    expect(edited.drafts).toEqual({ "/memo": { base: "agent" }, "/list/1/note": { base: "" }, "/extra": {} });
    expect(edited.editedPaths).toEqual(["/memo", "/list/1/note", "/extra"]);
    expect(agentModelOf(edited.model, edited.drafts)).toEqual(model);
    // Typing the agent's value back removes the draft.
    const reverted = applyUserOps(edited.model, edited.drafts, [{ path: "/memo", value: "agent" }]);
    expect(reverted.drafts["/memo"]).toBeUndefined();
    // An edit equal to the current value is not a draft at all.
    expect(applyUserOps(model, {}, [{ path: "/price", value: 1 }]).drafts).toEqual({});
  });

  function update(agentAfter: JsonValue, drafts: Drafts, effectiveBefore: JsonValue) {
    return reconcileDrafts({ effectiveBefore, agentBefore: agentModelOf(effectiveBefore, drafts), agentAfter, drafts });
  }

  it("keeps an edit the agent did not touch, also when the agent replaces the whole model", () => {
    const edited = applyUserOps(model, {}, [{ path: "/memo", value: "mine" }]);
    const result = update({ ...(model as object), price: 2 } as JsonValue, edited.drafts, edited.model);
    expect(result.model).toEqual({ price: 2, memo: "mine", list: [{ note: "" }, { note: "" }] });
    expect(result.drafts).toEqual({ "/memo": { base: "agent" } });
    expect(result.conflicts).toEqual([]);
  });

  it("conflict: the agent changed an edited field; the user's value stays, the proposal is kept", () => {
    const edited = applyUserOps(model, {}, [{ path: "/memo", value: "mine" }]);
    const result = update({ ...(model as object), memo: "agent 2" } as JsonValue, edited.drafts, edited.model);
    expect(getAt(result.model, "/memo")).toBe("mine");
    expect(result.drafts).toEqual({ "/memo": { base: "agent 2", conflict: true } });
    expect(result.conflicts).toEqual([{ path: "/memo", mine: "mine", theirs: "agent 2" }]);

    // The agent changes it again: still one conflict, with the newest proposal.
    const again = update({ ...(model as object), memo: "agent 3" } as JsonValue, result.drafts, result.model);
    expect(again.drafts).toEqual({ "/memo": { base: "agent 3", conflict: true } });
    // An unrelated update leaves the conflict as it is and does not report it again.
    const other = update({ ...(model as object), memo: "agent 3", price: 9 } as JsonValue, again.drafts, again.model);
    expect(other.drafts).toEqual(again.drafts);
    expect(other.conflicts).toEqual([]);
    // The agent now proposes exactly what the user typed: resolved by itself.
    const agreed = update({ ...(model as object), memo: "mine" } as JsonValue, again.drafts, again.model);
    expect(agreed.drafts).toEqual({});
    expect(getAt(agreed.model, "/memo")).toBe("mine");
  });

  it("keep mine / use the agent's", () => {
    const drafts: Drafts = { "/memo": { base: "agent 2", conflict: true } };
    const effective: JsonValue = { memo: "mine" };
    expect(resolveConflict(effective, drafts, "/memo", "mine")).toEqual({ model: effective, drafts: { "/memo": { base: "agent 2" } } });
    expect(resolveConflict(effective, drafts, "/memo", "theirs")).toEqual({ model: { memo: "agent 2" }, drafts: {} });
    expect(resolveConflict(effective, {}, "/memo", "mine")).toBeNull();
    // The agent removed the value: "theirs" removes it.
    expect(resolveConflict(effective, { "/memo": { conflict: true } }, "/memo", "theirs")).toEqual({ model: {}, drafts: {} });
  });

  it("drops an edit whose field the agent removed, and keeps one on a path the user created", () => {
    const edited = applyUserOps(model, {}, [{ path: "/list/1/note", value: "n" }, { path: "/contact/name", value: "Kim" }]);
    const result = update({ price: 1, memo: "agent", list: [{ note: "" }] }, edited.drafts, edited.model);
    expect(result.dropped).toEqual([{ path: "/list/1/note", mine: "n" }]);
    expect(result.model).toEqual({ price: 1, memo: "agent", list: [{ note: "" }], contact: { name: "Kim" } });
    expect(Object.keys(result.drafts)).toEqual(["/contact/name"]);
  });

  it("an edit made on an outdated form (agent change crossed it in flight) becomes a conflict", () => {
    // The device showed "agent" when the user typed; the agent has set "agent 2" meanwhile.
    const crossed = applyUserOps({ memo: "agent 2" }, {}, [{ path: "/memo", value: "mine", base: { value: "agent" } }]);
    expect(crossed.drafts).toEqual({ "/memo": { base: "agent 2", conflict: true } });
    expect(crossed.conflicts).toEqual([{ path: "/memo", mine: "mine", theirs: "agent 2" }]);
    expect(crossed.model).toEqual({ memo: "mine" });
    // Up-to-date base, or a field that is already a draft: a plain edit.
    expect(applyUserOps({ memo: "agent" }, {}, [{ path: "/memo", value: "mine", base: { value: "agent" } }]).conflicts).toEqual([]);
    expect(applyUserOps({ memo: "m" }, { "/memo": { base: "agent" } }, [{ path: "/memo", value: "m2", base: { value: "old" } }]).conflicts).toEqual([]);
    // Absent on the device and absent now.
    expect(applyUserOps({}, {}, [{ path: "/memo", value: "mine", base: {} }]).drafts).toEqual({ "/memo": {} });
  });
});

describe("user edits and pending highlights", () => {
  it("an input the user overwrites, or a value that reads as acknowledged again, is no longer pending", () => {
    const a = initial();
    const b = agent(a, setData("/seat", ["aisle"]), setData("/price/amount", "345,000"));
    const tracked = step(emptyChangeState(), a, b, 2);
    expect(Object.keys(tracked.pending)).toHaveLength(2);
    const view = computeView(b, FUNCTIONS);
    expect(Object.keys(prunePending(tracked.pending, view, new Set(["/seat"])))).toEqual([PRICE]);
    const back = computeView(agent(b, setData("/price/amount", "320,000")), FUNCTIONS);
    expect(Object.keys(prunePending(tracked.pending, back))).toEqual(["seat@/#value"]);
  });

  it("describes both sides of a conflict as the field would show them", () => {
    const state = initial();
    const view = computeView(state, FUNCTIONS);
    const slot = slotForPath(view, "/seat")!;
    expect(slot.key).toBe("seat@/#value");
    expect(slotTextWith(state, FUNCTIONS, slot, "/seat", ["aisle"])).toBe("Aisle");
    expect(slotTextWith(state, FUNCTIONS, slot, "/seat", undefined)).toEqual(EMPTY);
    expect(slotForPath(view, "/nothing")).toBeNull();
  });
});

describe("bounds (the row is limited to 64 KiB)", () => {
  const stamp = { revision: 1, at: "t" };

  it("caps the change log and counts what was dropped", () => {
    let log = emptyChangeState().changeLog;
    for (let i = 0; i < MAX_LOG_ENTRIES + 12; i += 1) log = appendLog(log, [logEntry("value", "Price", String(i), String(i + 1), stamp)]);
    expect(log.entries).toHaveLength(MAX_LOG_ENTRIES);
    expect(log.omitted).toBe(12);
    expect(log.entries[log.entries.length - 1]!.to).toBe(String(MAX_LOG_ENTRIES + 12));
    expect(logEntry("value", "L", "x".repeat(500), "y", stamp).from.length).toBeLessThanOrEqual(80);
  });

  it("caps notices", () => {
    let notices: Notice[] = [];
    for (let i = 0; i < 20; i += 1) notices = addNotices(notices, [{ code: "order", label: `List ${i}` }]);
    expect(notices).toHaveLength(MAX_NOTICES);
    expect(notices[notices.length - 1]).toEqual({ code: "more" });
    expect(renderNotice(notices[notices.length - 1]!)).toMatch(/More changes/);
    // The same notice is not listed twice, whatever the order of its values.
    expect(addNotices([{ code: "list", label: "Legs", from: 2, to: 3 }], [{ code: "list", to: 3, from: 2, label: "Legs" }])).toHaveLength(1);
  });

  it("keeps a long acknowledged text short but still detects the revert by hash", () => {
    const a = initial();
    const long = "word ".repeat(400).trim();
    const withLong = agent(a, setData("/description", long));
    const b = agent(withLong, setData("/description", "short"));
    const tracked = step(emptyChangeState(), withLong, b, 2);
    expect(tracked.pending["summary@/#text"]!.from.length).toBeLessThanOrEqual(240);
    expect(step(tracked, b, withLong, 3).pending).toEqual({});
  });

  it("trims bookkeeping, never the form, when a row is too large", () => {
    const entries = Array.from({ length: 30 }, (_, i) => logEntry("value", "L".repeat(80), "a".repeat(80), `${i}`, stamp));
    const row: SurfaceRow = {
      type: "surface",
      surfaceId: "s",
      generation: 0,
      catalogId: null,
      sendDataModel: false,
      components: [{ id: "root", component: "Text", text: "x".repeat(3000) }],
      dataModel: { note: "y".repeat(2000) },
      revision: 3,
      status: "open",
      submittedAt: null,
      submittedAction: null,
      clientSeqs: {},
      updatedAt: "t",
      drafts: { "/note": { base: "" } },
      pending: { "root@/#text": { label: "Root", from: "z".repeat(200), fromHash: "h" } },
      notices: [],
      changeLog: { entries, omitted: 0 },
      lastSubmission: { at: "t", action: "go", revision: 1, generation: 0, answers: Array.from({ length: 40 }, () => "a".repeat(160)), omitted: 0 },
    };
    expect(fitRowToBudget(row)).toBe(row);
    const budget = rowBytes(row) - 4000;
    const fitted = fitRowToBudget(row, budget);
    expect(rowBytes(fitted)).toBeLessThanOrEqual(budget);
    expect(fitted.changeLog.entries.length).toBeLessThan(30);
    expect(fitted.changeLog.entries.length + fitted.changeLog.omitted).toBe(30);
    expect(fitted.changeLog.entries[fitted.changeLog.entries.length - 1]!.to).toBe("29");
    const floor = rowBytes({
      ...row,
      changeLog: { entries: [], omitted: 30 },
      lastSubmission: { ...row.lastSubmission!, answers: [], omitted: 40 },
    });
    const tight = fitRowToBudget(row, floor - 50);
    expect(tight.components).toBe(row.components);
    expect(tight.dataModel).toBe(row.dataModel);
    expect(tight.drafts).toBe(row.drafts);
    expect(tight.lastSubmission).toMatchObject({ answers: [], omitted: 40 });
    expect(tight.pending["root@/#text"]).toMatchObject({ fromHash: "h" });
    expect(tight.pending["root@/#text"]!.from.length).toBeLessThanOrEqual(24);
  });

  it("hashes values stably", () => {
    expect(hashJson({ a: 1, b: [2] })).toBe(hashJson({ b: [2], a: 1 }));
    expect(hashJson(undefined)).not.toBe(hashJson(null));
    expect(hashText("320,000원")).not.toBe(hashText("345,000원"));
  });

  it("stores 128-bit SHA-256 digests and still reads the 32-bit hashes of older rows", () => {
    // First 16 bytes of SHA-256 over the UTF-16 code units (big-endian), computed with
    // node:crypto. 27 and 28 characters sit on both sides of the one-block padding limit.
    const reference: [string, string][] = [
      ["", "e3b0c44298fc1c149afbf4c8996fb924"],
      ["a", "022a6979e6dab7aa5ae4c3e5e45f7e97"],
      ["320,000원", "4d4163fab82a24a8f79d2216961ab0c3"],
      ["x".repeat(27), "737635e0da51a4caa0bd35cee027c397"],
      ["y".repeat(28), "8d9b13611807fd91618feea9952b073d"],
      ["가".repeat(1000), "4dcac9df15bf55bff70871549e826947"],
    ];
    for (const [text, hex] of reference) expect(digestText(text), JSON.stringify(text.slice(0, 12))).toBe(`s1:${hex}`);
    expect(matchesHash("320,000원", digestText("320,000원"))).toBe(true);
    expect(matchesHash("345,000원", digestText("320,000원"))).toBe(false);
    // A row written before the digest existed.
    expect(matchesHash("320,000원", hashText("320,000원"))).toBe(true);
    expect(matchesHash("345,000원", hashText("320,000원"))).toBe(false);
    expect(hashJson(["aisle"])).toMatch(/^s1:[0-9a-f]{32}$/);
    expect(matchesJsonHash({ b: 1, a: 2 }, hashJson({ a: 2, b: 1 }))).toBe(true);
    expect(matchesJsonHash("standard", hashText('"standard"'))).toBe(true);
  });
});
