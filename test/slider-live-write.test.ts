/**
 * A Slider writes its value to the data model while the user drags (A2UI v1.0: the renderer
 * "immediately updates the value at the bound path"; basic catalog: "updating the numeric
 * value path as the user drags the slider"), and one drag is still ONE edit for everything
 * built on edits: one outbox entry, one save request after the release, one draft with the
 * value the form showed before the drag as its base.
 */
import { describe, expect, it } from "vitest";
import { dragTo, endDrag, startDrag } from "../client/components/slider-math";
import sliderSource from "../client/components/Slider.tsx?raw";
import { applyEdits, DRAG_SAVE_DELAY_MS, SAVE_DELAY_MS, SurfaceOutbox, type OutboxTimers, type SendDrafts } from "../client/state/outbox";
import { applyUserOps } from "../shared/changes/drafts";

describe("what a drag writes", () => {
  it("writes each change of the snapped value, and nothing while it stays the same", () => {
    const drag = startDrag(3);
    const writes = [3, 3, 4, 4, 4, 5, 4, 4].map((snapped) => dragTo(drag, snapped));
    expect(writes).toEqual([null, null, 4, null, null, 5, 4, null]);
  });

  it("writes the first value when the model holds none", () => {
    const drag = startDrag(null);
    expect(dragTo(drag, 0)).toBe(0);
    expect(dragTo(drag, 0)).toBeNull();
  });

  it("never writes a value that is not a finite number", () => {
    const drag = startDrag(3);
    for (const bad of [null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) expect(dragTo(drag, bad)).toBeNull();
    // The bad positions changed nothing: 3 is still what the model holds.
    expect(dragTo(drag, 3)).toBeNull();
    expect(endDrag(drag, Number.NaN)).toBeNull();
  });

  it("the release commits the last value once when the drag wrote anything", () => {
    const drag = startDrag(3);
    dragTo(drag, 4);
    dragTo(drag, 5);
    expect(endDrag(drag, 5)).toBe(5);
  });

  it("a drag back to where it started is still committed, so the held edits are saved", () => {
    const drag = startDrag(3);
    dragTo(drag, 4);
    dragTo(drag, 3);
    expect(endDrag(drag, 3)).toBe(3);
  });

  it("a drag that never left the model's value commits nothing", () => {
    const drag = startDrag(3);
    dragTo(drag, 3);
    expect(endDrag(drag, 3)).toBeNull();
    expect(endDrag(startDrag(3), null)).toBeNull();
  });

  it("a release without a move writes the value under the finger", () => {
    expect(endDrag(startDrag(3), 7)).toBe(7);
  });

  it("a release at a position that is not a number commits the last value written", () => {
    const drag = startDrag(3);
    dragTo(drag, 6);
    expect(endDrag(drag, null)).toBe(6);
  });
});

function manualTimers() {
  let nextId = 0;
  const pending = new Map<number, { run: () => void; ms: number }>();
  const timers: OutboxTimers = {
    set(run, ms) {
      nextId += 1;
      pending.set(nextId, { run, ms });
      return nextId;
    },
    clear(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    delays: () => [...pending.values()].map((timer) => timer.ms),
    async fire() {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, timer] of due) timer.run();
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    },
  };
}

function outbox() {
  const calls: Parameters<SendDrafts>[0][] = [];
  const clock = manualTimers();
  const box = new SurfaceOutbox(clock.timers, SAVE_DELAY_MS);
  box.send = async (input) => {
    calls.push(input);
    return { ok: true };
  };
  let published = 0;
  box.subscribe(() => {
    published += 1;
  });
  let seq = 0;
  const write = (path: string, value: number | string, options: { transient?: boolean; rowModel?: unknown; applied?: number } = {}) =>
    box.edit({
      seq: (seq += 1),
      path,
      value,
      rowModel: (options.rowModel ?? { level: 3, memo: "" }) as never,
      applied: options.applied ?? 0,
      ...(options.transient ? { transient: true } : {}),
    });
  return { box, clock, calls, write, published: () => published };
}

describe("outbox: a drag is one edit", () => {
  it("draws every value of the drag at once", () => {
    const { box, write, published } = outbox();
    write("/level", 4, { transient: true });
    expect(applyEdits({ level: 3 }, box.getSnapshot().edits)).toEqual({ level: 4 });
    write("/level", 5, { transient: true });
    expect(applyEdits({ level: 3 }, box.getSnapshot().edits)).toEqual({ level: 5 });
    // Every write reaches the components that read the path.
    expect(published()).toBe(2);
  });

  it("keeps one entry for the whole drag, with the value the row showed before it", () => {
    const { box, write } = outbox();
    for (const value of [4, 5, 6, 7, 8]) write("/level", value, { transient: true });
    expect(box.getSnapshot().edits).toHaveLength(1);
    expect(box.getSnapshot().edits[0]).toMatchObject({ seq: 5, path: "/level", value: 8, base: { value: 3 } });
    write("/level", 9);
    expect(box.getSnapshot().edits).toHaveLength(1);
    expect(box.getSnapshot().edits[0]).toMatchObject({ seq: 6, value: 9, base: { value: 3 } });
  });

  it("sends nothing during the drag and one request after the release", async () => {
    const { box, clock, calls, write } = outbox();
    for (const value of [4, 5, 6]) write("/level", value, { transient: true });
    // No save after the usual pause in typing: only the long safety delay is armed.
    expect(clock.delays()).toEqual([DRAG_SAVE_DELAY_MS]);
    expect(DRAG_SAVE_DELAY_MS).toBeGreaterThan(SAVE_DELAY_MS * 5);
    expect(box.getSnapshot().saveState).toBe("pending");
    expect(calls).toEqual([]);
    write("/level", 7);
    expect(clock.delays()).toEqual([SAVE_DELAY_MS]);
    await clock.fire();
    expect(calls).toEqual([{ seq: 4, ops: [{ path: "/level", value: 7, base: { value: 3 } }] }]);
    expect(box.getSnapshot().saveState).toBe("idle");
  });

  it("a drag puts off the save of an edit typed just before it, and both go in one request", async () => {
    const { clock, calls, write } = outbox();
    write("/memo", "hi");
    write("/level", 4, { transient: true });
    expect(clock.delays()).toEqual([DRAG_SAVE_DELAY_MS]);
    write("/level", 5);
    await clock.fire();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.ops).toEqual([
      { path: "/memo", value: "hi", base: { value: "" } },
      { path: "/level", value: 5, base: { value: 3 } },
    ]);
  });

  it("a drag that is never released is saved by the safety delay or a flush, not lost", async () => {
    const first = outbox();
    first.write("/level", 4, { transient: true });
    await first.clock.fire();
    expect(first.calls).toEqual([{ seq: 1, ops: [{ path: "/level", value: 4, base: { value: 3 } }] }]);

    const second = outbox();
    second.write("/level", 6, { transient: true });
    await second.box.flush();
    expect(second.calls).toEqual([{ seq: 1, ops: [{ path: "/level", value: 6, base: { value: 3 } }] }]);
    expect(second.box.hasUnsent).toBe(false);
    // The drag goes on after that save: a new entry, the earlier one stays until the row shows it.
    second.write("/level", 7, { transient: true });
    expect(second.box.getSnapshot().edits.map((edit) => edit.value)).toEqual([6, 7]);
  });

  it("only merges into the drag's own entry: other fields and typed edits stay apart", () => {
    const { box, write } = outbox();
    write("/level", 4, { transient: true });
    write("/other", 1, { transient: true });
    write("/level", 5, { transient: true });
    expect(box.getSnapshot().edits.map((edit) => [edit.path, edit.value])).toEqual([["/level", 4], ["/other", 1], ["/level", 5]]);
    write("/memo", "a");
    write("/memo", "ab");
    expect(box.getSnapshot().edits).toHaveLength(5);
  });

  it("an agent change of the field during the drag becomes one conflict against the value before the drag", async () => {
    const { clock, calls, write } = outbox();
    write("/level", 4, { transient: true });
    // The agent's update arrives mid-drag: the row now says 9, the drag goes on.
    write("/level", 5, { transient: true, rowModel: { level: 9 } });
    write("/level", 6, { rowModel: { level: 9 } });
    await clock.fire();
    expect(calls).toHaveLength(1);
    const result = applyUserOps({ level: 9 }, {}, calls[0]!.ops);
    expect(result.model).toEqual({ level: 6 });
    expect(result.drafts).toEqual({ "/level": { base: 9, conflict: true } });
    expect(result.conflicts).toEqual([{ path: "/level", mine: 6, theirs: 9 }]);
  });

  it("a drag back to the start leaves no draft on the server", async () => {
    const { clock, calls, write } = outbox();
    write("/level", 4, { transient: true });
    write("/level", 3, { transient: true });
    write("/level", 3);
    await clock.fire();
    expect(calls).toHaveLength(1);
    expect(applyUserOps({ level: 3 }, {}, calls[0]!.ops).drafts).toEqual({});
  });
});

describe("the Slider component", () => {
  it("writes while dragging through the drag helpers, as a transient edit", () => {
    expect(sliderSource).toContain("dragTo(");
    expect(sliderSource).toContain("endDrag(");
    expect(sliderSource).toContain("{ transient: true }");
  });

  it("does not describe writing on release any more", () => {
    expect(sliderSource).not.toMatch(/written once, when the finger lifts/);
  });
});
