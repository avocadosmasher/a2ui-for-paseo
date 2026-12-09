/** Where a list item is after the agent replaced or edited its list (shared/changes/rebase.ts). */
import { describe, expect, it } from "vitest";
import { rebasePending } from "../shared/changes/diff";
import { agentModelOf, applyUserOps, reconcileDrafts } from "../shared/changes/drafts";
import { createRebaser, matchItems } from "../shared/changes/rebase";
import type { JsonValue } from "../shared/model/json";
import { getAt, setAt } from "../shared/model/pointer";

const A = { name: "Dark mode", note: "" };
const B = { name: "CSV export", note: "" };
const C = { name: "Offline", note: "" };

describe("matching the items of a replaced list", () => {
  it("keeps positions when nothing but edited fields differs", () => {
    expect(matchItems([A, B], [A, B])).toEqual([0, 1]);
    // The agent re-sends the list with its own text in a field the user has edited.
    expect(matchItems([A, B], [A, { ...B, note: "agent" }], [["note"]])).toEqual([0, 1]);
    // Identical items are told apart by position only as long as the list is the same.
    expect(matchItems([{ note: "" }, { note: "" }], [{ note: "" }, { note: "x" }], [["note"]])).toEqual([0, 1]);
  });

  it("follows an item by its id, wherever it moved and whatever else changed in it", () => {
    const a = [{ id: "dark", name: "Dark mode" }, { id: "csv", name: "CSV export" }];
    const b = [{ id: "new", name: "Offline" }, { id: "csv", name: "CSV export (beta)" }, { id: "dark", name: "Dark mode" }];
    expect(matchItems(a, b)).toEqual([2, 1]);
    // `key` is read when there is no `id`; numbers and strings are different ids.
    expect(matchItems([{ key: 1 }, { key: "1" }], [{ key: "1" }, { key: 1 }])).toEqual([1, 0]);
  });

  it("an id that is gone means the item was removed; an id used twice is not guessed", () => {
    const a = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(matchItems(a, [{ id: "c" }, { id: "a" }])).toEqual([1, "gone", 0]);
    expect(matchItems(a, [{ id: "a" }, { id: "a" }, { id: "c" }])).toEqual(["ambiguous", "gone", 2]);
  });

  it("without ids, a value that occurs once on both sides is the same item", () => {
    expect(matchItems([A, B], [C, A, B])).toEqual([1, 2]);
    expect(matchItems([A, B, C], [C, A])).toEqual([1, "gone", 0]);
    // The field the user edited is left out of the comparison.
    expect(matchItems([A, B], [C, { ...A, note: "agent says" }, B], [["note"]])).toEqual([1, 2]);
  });

  it("an item edited in place is found between its unchanged neighbours", () => {
    expect(matchItems([A, B, C], [A, { ...B, name: "CSV export (beta)" }, C])).toEqual([0, 1, 2]);
    expect(matchItems([A, B], [{ ...A, name: "Dark theme" }, B])).toEqual([0, 1]);
  });

  it("finds items the agent changed all at once by the field that names them", () => {
    // Every item got a new field and one was inserted: the names still tell them apart.
    const b = [{ ...C, estimate: 1 }, { ...B, estimate: 3 }, { ...A, estimate: 2 }];
    expect(matchItems([A, B], b)).toEqual([2, 1]);
    // A field that repeats (a status) names nothing; here only `name` does.
    const tasks = [{ name: "a", status: "todo" }, { name: "b", status: "todo" }, { name: "c", status: "done" }];
    const next = [{ name: "c", status: "todo" }, { name: "a", status: "done" }, { name: "b", status: "done" }];
    expect(matchItems(tasks, next)).toEqual([1, 2, 0]);
    // Two naming fields that disagree: no guess.
    const legs = [{ from: "ICN", to: "NRT", gate: 1 }, { from: "NRT", to: "ICN", gate: 2 }];
    const swapped = [{ from: "ICN", to: "ICN", gate: 3 }, { from: "NRT", to: "NRT", gate: 4 }];
    expect(matchItems(legs, swapped)).toEqual(["ambiguous", "ambiguous"]);
  });

  it("does not guess: duplicates and several candidates are ambiguous", () => {
    const blank = { note: "" };
    // Two identical rows, a third one added: which is which cannot be known.
    expect(matchItems([blank, blank], [blank, blank, blank])).toEqual(["ambiguous", "ambiguous"]);
    // An inserted item next to an edited one.
    expect(matchItems([A, B], [C, { ...A, name: "Dark theme" }, B])).toEqual(["ambiguous", 2]);
    // Everything changed and nothing to hold on to.
    expect(matchItems([A, B], [{ name: "x" }, { name: "y" }])).toEqual(["ambiguous", "ambiguous"]);
  });

  it("matches a list that gets ids for the first time by the rest of each item", () => {
    expect(matchItems([A, B], [{ id: "csv", ...B }, { id: "dark", ...A }])).toEqual([1, 0]);
  });
});

describe("rebasing paths through agent writes", () => {
  const before: JsonValue = { legs: [A, B], other: { list: [1, 2] } };

  it("moves a path with its item when the agent replaced the list", () => {
    const after = setAt(before, "/legs", [C, A, B]);
    const rebaser = createRebaser([{ before, after, write: "/legs" }], ["/legs/1/note"]);
    expect(rebaser.identity).toBe(false);
    expect(rebaser.map("/legs/1/note")).toEqual({ kind: "ok", path: "/legs/2/note" });
    expect(rebaser.map("/legs/0")).toEqual({ kind: "ok", path: "/legs/1" });
    expect(rebaser.map("/other/list/1")).toEqual({ kind: "ok", path: "/other/list/1" });
    expect(rebaser.map("/legs/7/note")).toEqual({ kind: "ok", path: "/legs/7/note" });
  });

  it("keeps positions in a list the agent wrote into (it named the position itself)", () => {
    const blanks: JsonValue = { rows: [{ note: "" }, { note: "" }] };
    const appended = setAt(blanks, "/rows/2", { note: "" });
    expect(createRebaser([{ before: blanks, after: appended, write: "/rows/2" }]).identity).toBe(true);
    const edited = setAt(before, "/legs/0/name", "Dark theme");
    expect(createRebaser([{ before, after: edited, write: "/legs/0/name" }]).identity).toBe(true);
  });

  it("a replaced root is matched list by list", () => {
    const after: JsonValue = { legs: [B, A], other: { list: [1, 2] } };
    const rebaser = createRebaser([{ before, after, write: "/" }]);
    expect(rebaser.map("/legs/0/note")).toEqual({ kind: "ok", path: "/legs/1/note" });
  });

  it("follows nested lists level by level", () => {
    const groups: JsonValue = {
      groups: [
        { id: "g1", items: [{ id: "a", note: "" }, { id: "b", note: "" }] },
        { id: "g2", items: [{ id: "c", note: "" }] },
      ],
    };
    const after: JsonValue = {
      groups: [
        { id: "g0", items: [] },
        { id: "g2", items: [{ id: "d", note: "" }, { id: "c", note: "" }] },
        { id: "g1", items: [{ id: "b", note: "" }, { id: "x", note: "" }, { id: "a", note: "" }] },
      ],
    };
    const rebaser = createRebaser([{ before: groups, after, write: "/groups" }], ["/groups/0/items/1/note"]);
    expect(rebaser.map("/groups/0/items/1/note")).toEqual({ kind: "ok", path: "/groups/2/items/0/note" });
    expect(rebaser.map("/groups/0/items/0/note")).toEqual({ kind: "ok", path: "/groups/2/items/2/note" });
    expect(rebaser.map("/groups/1/items/0/note")).toEqual({ kind: "ok", path: "/groups/1/items/1/note" });
    // Only the inner list of one group was replaced: the outer positions stay.
    const inner = setAt(groups, "/groups/0/items", [{ id: "b", note: "" }]);
    const innerOnly = createRebaser([{ before: groups, after: inner, write: "/groups/0/items" }]);
    expect(innerOnly.map("/groups/0/items/1/note")).toEqual({ kind: "ok", path: "/groups/0/items/0/note" });
    expect(innerOnly.map("/groups/0/items/0/note")).toEqual({ kind: "gone" });
    expect(innerOnly.map("/groups/1/items/0/note")).toEqual({ kind: "ok", path: "/groups/1/items/0/note" });
  });

  it("composes several writes of one batch", () => {
    const first = setAt(before, "/legs", [C, A, B]);
    const second = setAt(first, "/legs", [B, C, A]);
    const rebaser = createRebaser(
      [
        { before, after: first, write: "/legs" },
        { before: first, after: second, write: "/legs" },
      ],
      ["/legs/1/note"],
    );
    expect(rebaser.map("/legs/1/note")).toEqual({ kind: "ok", path: "/legs/0/note" });
    expect(rebaser.map("/legs/0/note")).toEqual({ kind: "ok", path: "/legs/2/note" });
  });
});

describe("drafts follow their item", () => {
  function update(model: JsonValue, ops: { path: string; value: JsonValue }[], agentAfter: JsonValue, write: string) {
    const edited = applyUserOps(model, {}, ops);
    const agentBefore = agentModelOf(edited.model, edited.drafts);
    const rebaser = createRebaser([{ before: agentBefore, after: agentAfter, write }], Object.keys(edited.drafts));
    return reconcileDrafts({ effectiveBefore: edited.model, agentBefore, agentAfter, drafts: edited.drafts, rebase: rebaser.map });
  }

  it("re-applies the edit on the item, not on the position", () => {
    const model: JsonValue = { legs: [A, B] };
    const result = update(model, [{ path: "/legs/1/note", value: "mine" }], { legs: [C, A, B] }, "/legs");
    expect(result.drafts).toEqual({ "/legs/2/note": { base: "" } });
    expect(result.origins).toEqual({ "/legs/2/note": "/legs/1/note" });
    expect(getAt(result.model, "/legs")).toEqual([C, A, { ...B, note: "mine" }]);
    expect(result.dropped).toEqual([]);
  });

  it("raises the conflict on the moved item when the agent also changed the edited field", () => {
    const model: JsonValue = { legs: [A, B] };
    const result = update(model, [{ path: "/legs/1/note", value: "mine" }], { legs: [C, A, { ...B, note: "agent" }] }, "/legs");
    expect(result.drafts).toEqual({ "/legs/2/note": { base: "agent", conflict: true } });
    expect(result.conflicts).toEqual([{ path: "/legs/2/note", mine: "mine", theirs: "agent" }]);
    expect(getAt(result.model, "/legs/2/note")).toBe("mine");
  });

  it("drops the edit with its reason when the item is gone or cannot be told apart", () => {
    const model: JsonValue = { legs: [A, B] };
    const gone = update(model, [{ path: "/legs/1/note", value: "mine" }], { legs: [A] }, "/legs");
    expect(gone.dropped).toEqual([{ path: "/legs/1/note", mine: "mine", reason: "item-removed" }]);
    expect(gone.model).toEqual({ legs: [A] });
    const blanks: JsonValue = { rows: [{ note: "" }, { note: "" }] };
    const unclear = update(blanks, [{ path: "/rows/1/note", value: "mine" }], { rows: [{ note: "" }, { note: "" }, { note: "" }] }, "/rows");
    expect(unclear.dropped).toEqual([{ path: "/rows/1/note", mine: "mine", reason: "unmatched" }]);
    expect(unclear.drafts).toEqual({});
  });
});

describe("pending highlights follow their item", () => {
  it("moves the slot key and the data path, and drops what has no item any more", () => {
    const pending = {
      "price@/#text": { label: "Price", from: "1", fromHash: "h" },
      "leg_time@/legs/1#text": { label: "Time", from: "18:40", fromHash: "h" },
      "leg_meal@/legs/0#value": { label: "Meal", from: "", fromHash: "h", path: "/legs/0/meal" },
    };
    const moved = rebasePending(pending, (path) => (path.startsWith("/legs/1") ? path.replace("/legs/1", "/legs/2") : null));
    expect(moved).toEqual({
      "price@/#text": { label: "Price", from: "1", fromHash: "h" },
      "leg_time@/legs/2#text": { label: "Time", from: "18:40", fromHash: "h" },
    });
  });
});
