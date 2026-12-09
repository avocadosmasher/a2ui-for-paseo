import { describe, expect, it } from "vitest";
import type { ComponentDef, SurfaceMessage } from "../shared/a2ui/types";
import { inputLabel, joinLabel, walkLabels } from "../shared/changes/labels";
import { computeView } from "../shared/changes/view";
import { createScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import type { JsonValue } from "../shared/model/json";
import { applyMessages } from "../shared/surface/reducer";
import type { SurfaceState } from "../shared/surface/state";
import reviewForm from "./fixtures/decision-review.json";
import flightForm from "./fixtures/flight-booking.json";

function surface(messages: unknown, id: string): SurfaceState {
  return applyMessages({}, messages as SurfaceMessage[]).surfaces[id]!;
}

function components(...defs: Record<string, unknown>[]): Record<string, ComponentDef> {
  return Object.fromEntries(defs.map((def) => [def.id as string, def as ComponentDef]));
}

describe("input labels (the editor title uses the change log's names)", () => {
  it("names a field inside a list template by its item heading and its own label", () => {
    const state = surface(reviewForm, "feature_review");
    const label = inputLabel(state.components, state.dataModel, FUNCTIONS, "feature_memo", "/features/1");
    expect(label).not.toBeNull();
    expect(label!.label).toBe("Memo");
    expect(label!.prefix).toMatch(/^2\. /);
    expect(joinLabel(label!.prefix, label!.label)).toBe(`${label!.prefix} › Memo`);
  });

  it("gives every bound input exactly the label of its change-log slot", () => {
    for (const [messages, id] of [
      [reviewForm, "feature_review"],
      [flightForm, "flight"],
    ] as const) {
      const state = surface(messages, id);
      const view = computeView(state, FUNCTIONS);
      let compared = 0;
      for (const slot of view.slots.values()) {
        if (slot.propPath !== "value") continue;
        const label = inputLabel(state.components, state.dataModel, FUNCTIONS, slot.componentId, slot.scopePath);
        expect(label, slot.key).not.toBeNull();
        expect(joinLabel(label!.prefix, label!.label), slot.key).toBe(slot.label);
        compared += 1;
      }
      expect(compared).toBeGreaterThan(0);
    }
  });

  it("falls back to the caption before the field, then to its id, and to `Item N` for an item without a heading", () => {
    const defs = components(
      { id: "root", component: "Column", children: ["caption", "plain", "list"] },
      { id: "caption", component: "Text", text: "Reason:" },
      { id: "plain", component: "TextField", value: { "@path": "/reason" } },
      { id: "list", component: "List", children: { componentId: "row_note", path: "/rows" } },
      { id: "row_note", component: "TextField", value: { "@path": "note" } },
    );
    const data: JsonValue = { reason: "", rows: [{ note: "" }, { note: "" }] };
    expect(inputLabel(defs, data, FUNCTIONS, "plain", "/")).toEqual({ prefix: "", prefixParts: [], label: "Reason" });
    // "Item 2" is the plugin's wording: English where names are compared, a token for display.
    expect(inputLabel(defs, data, FUNCTIONS, "row_note", "/rows/1")).toEqual({ prefix: "Item 2", prefixParts: [{ t: "item", n: 2 }], label: "Row note" });
  });

  it("joins the headings of nested lists, outermost first", () => {
    const defs = components(
      { id: "root", component: "List", children: { componentId: "group", path: "/groups" } },
      { id: "group", component: "Column", children: ["group_name", "tasks"] },
      { id: "group_name", component: "Text", text: { "@path": "name" } },
      { id: "tasks", component: "List", children: { componentId: "task", path: "tasks" } },
      { id: "task", component: "Column", children: ["task_name", "note"] },
      { id: "task_name", component: "Text", text: { "@path": "title" } },
      { id: "note", component: "TextField", label: "Note", variant: "longText", value: { "@path": "note" } },
    );
    const data: JsonValue = {
      groups: [
        { name: "Backend", tasks: [{ title: "API", note: "" }] },
        { name: "Frontend", tasks: [{ title: "Login", note: "" }, { title: "Settings", note: "" }] },
      ],
    };
    expect(inputLabel(defs, data, FUNCTIONS, "note", "/groups/1/tasks/1")).toEqual({ prefix: "Frontend › Settings", prefixParts: ["Frontend", "Settings"], label: "Note" });
  });

  it("returns null for a field the form does not draw", () => {
    const state = surface(reviewForm, "feature_review");
    const count = (state.dataModel as { features: unknown[] }).features.length;
    // An item past the end of the list, an unknown component, and a component nothing refers to.
    expect(inputLabel(state.components, state.dataModel, FUNCTIONS, "feature_memo", `/features/${count}`)).toBeNull();
    expect(inputLabel(state.components, state.dataModel, FUNCTIONS, "feature_memo", "/features/x")).toBeNull();
    expect(inputLabel(state.components, state.dataModel, FUNCTIONS, "nope", "/")).toBeNull();
    const orphaned = { ...state.components, lost: { id: "lost", component: "TextField", label: "Lost", value: { "@path": "/lost" } } as ComponentDef };
    expect(inputLabel(orphaned, state.dataModel, FUNCTIONS, "lost", "/")).toBeNull();
  });

  it("walks only the list item on the way to the field, whatever the length of the list", () => {
    const defs = components(
      { id: "root", component: "List", children: { componentId: "item", path: "/items" } },
      { id: "item", component: "Column", children: ["name", "note"] },
      { id: "name", component: "Text", text: { "@path": "name" } },
      { id: "note", component: "TextField", label: "Note", value: { "@path": "note" } },
    );
    const items = Array.from({ length: 5000 }, (_, index) => ({ name: `Feature ${index + 1}`, note: "" }));
    let read = 0;
    const counting = new Proxy(items, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) read += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    const label = inputLabel(defs, { items: counting } as unknown as JsonValue, FUNCTIONS, "note", "/items/4321");
    expect(label).toEqual({ prefix: "Feature 4322", prefixParts: ["Feature 4322"], label: "Note" });
    expect(read).toBeLessThan(50);
  });

  it("cuts reference cycles and reports every drawn component once per scope", () => {
    const defs = components(
      { id: "root", component: "Column", children: ["a"] },
      { id: "a", component: "Card", child: "root" },
    );
    const seen: string[] = [];
    walkLabels(defs, createScope({}, FUNCTIONS), {
      enter(node) {
        seen.push(node.key);
        return true;
      },
    });
    expect(seen).toEqual(["root@/", "a@/"]);
  });
});
