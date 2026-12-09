/** What the client derives from a row for the review UI (no rendering involved). */
import { describe, expect, it } from "vitest";
import { NO_REVIEW, reviewInfoOf, withRowDefaults } from "../client/state/review";
import { boundDataPath, displayText, displayValue } from "../shared/changes/display";
import { matchesHash } from "../shared/changes/hash";
import { nodeKey } from "../shared/changes/keys";
import { createScope, itemScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import type { SurfaceRow } from "../shared/protocol/timeline";
import { fakePaseo } from "./helpers/fake-paseo";
import flightForm from "./fixtures/flight-booking.json";

const data = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: "flight", path, value } });

describe("client review info", () => {
  it("is empty for a row with nothing to review, and tolerates rows without the new fields", () => {
    expect(reviewInfoOf({ pending: {}, drafts: { "/a": { base: 1 } }, notices: [] })).toBe(NO_REVIEW);
    const old = { type: "surface", surfaceId: "s", components: [], dataModel: {} } as unknown as SurfaceRow;
    const filled = withRowDefaults(old);
    expect(filled).toMatchObject({ drafts: {}, pending: {}, notices: [], changeLog: { entries: [], omitted: 0 }, lastSubmission: null });
    expect(reviewInfoOf(filled).required).toBe(false);
    expect(withRowDefaults(filled)).toBe(filled);
  });

  it("finds the changes of a drawn component by the key the renderer computes for it", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render(flightForm);
    await app.endTurn();
    await app.render([data("/price/amount", "345,000"), data("/legs/1/time", "20:05"), data("/seat", ["aisle"])]);
    const row = fake.surface("flight");
    const review = reviewInfoOf(row);
    expect(review).toMatchObject({ required: true, needsAcknowledge: true, conflictCount: 0 });
    expect(review.pending).toHaveLength(3);

    // What `Node` does for a component: key from its id and scope, then old -> new texts.
    const components = Object.fromEntries(row.components.map((component) => [component.id as string, component])) as Record<string, any>;
    const root = createScope(row.dataModel as never, FUNCTIONS);
    const price = review.changesByNode.get(nodeKey("price", root.scopePath))!;
    expect(price).toHaveLength(1);
    const { text, shown } = displayValue(components.price, price[0]!.propPath, root);
    expect([price[0]!.entry.from, shown]).toEqual(["320,000원", "345,000원"]);
    expect(matchesHash(text, price[0]!.entry.fromHash)).toBe(false);
    expect(matchesHash("320,000원", price[0]!.entry.fromHash)).toBe(true);

    // A list item is drawn with its item scope, exactly like `renderChildList` passes it.
    const item = itemScope(root, "/legs/1", 1);
    const time = review.changesByNode.get(nodeKey("leg_time", item.scopePath))!;
    expect(time[0]).toMatchObject({ propPath: "text", entry: { from: "18:40" } });
    expect(displayText(components.leg_time, "text", item)).toBe("20:05");
    expect(review.changesByNode.get(nodeKey("leg_time", "/legs/0"))).toBeUndefined();

    // An input's change names the path the input writes to.
    expect(review.changesByNode.get("seat@/")![0]!.entry.path).toBe(boundDataPath(components.seat.value, "/"));
  });

  it("lists conflicts by the data path an input is bound to", () => {
    const review = reviewInfoOf({
      pending: {},
      notices: [],
      drafts: { "/legs/1/meal": { base: "standard", conflict: true }, "/passenger/name": { base: "" } },
    });
    expect(review).toMatchObject({ required: true, needsAcknowledge: false, conflictCount: 1 });
    expect(review.conflicts[boundDataPath({ "@path": "meal" }, "/legs/1")!]).toEqual({ base: "standard", conflict: true });
    expect(boundDataPath("literal", "/")).toBeNull();
  });
});
