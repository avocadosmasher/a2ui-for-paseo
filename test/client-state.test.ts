/**
 * The client's decisions that do not need a renderer: what happens to unsaved edits when the
 * server answers or cannot be reached (outbox, save policy), and when a device reports a
 * form as drawn (seen). The hook `useSurfaceSession` only wires these to React.
 */
import { describe, expect, it } from "vitest";
import { msg, say } from "../client/message";
import { applyEdits, SurfaceOutbox, toOps, type OutboxTimers, type SendDrafts } from "../client/state/outbox";
import { refusalMessage } from "../client/state/rpc-message";
import { MAX_UNATTENDED_RETRIES, retryDelayMs, saveLabel, saveOutcome, submitOutcome } from "../client/state/save-policy";
import { needsSeenReport, reportSeen, seenKey, SeenRegistry } from "../client/state/seen";
import { RESULT_CODES, type SurfaceRpcResult } from "../shared/protocol/rpc";
import { en, inEnglish, ko, sentences } from "./helpers/translate";

/** Timers that fire only when the test says so. */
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
    /** Fires the pending timers and lets the requests they start finish. */
    async fire() {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, timer] of due) timer.run();
      await settle();
    },
  };
}

async function settle() {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

/** A server that records what it is sent and answers what the test queued. */
function server(...answers: (SurfaceRpcResult | Error)[]) {
  const calls: { seq: number; ops: { path: string; value: unknown; base?: unknown }[] }[] = [];
  const send: SendDrafts = async (input) => {
    calls.push(input);
    const answer = answers.shift() ?? { ok: true };
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { calls, send };
}

function outbox(send: SendDrafts) {
  const clock = manualTimers();
  const box = new SurfaceOutbox(clock.timers, 700);
  box.send = send;
  const detach = box.subscribe(() => undefined);
  let seq = 0;
  const type = (path: string, value: string, rowModel: unknown = { memo: "" }, applied = 0) =>
    box.edit({ seq: (seq += 1), path, value, rowModel: rowModel as never, applied });
  return { box, clock, type, detach };
}

describe("save policy", () => {
  it("a refused save removes its edits from the screen; an accepted one waits for the row", () => {
    expect(saveOutcome({ ok: true, revision: 1 })).toEqual({ dropEdits: false, message: null });
    for (const code of ["locked", "not_found", "invalid", "too_large"] as const) {
      const outcome = saveOutcome({ ok: false, code, error: "why" });
      expect(outcome.dropEdits, code).toBe(true);
      expect(outcome.message, code).toHaveLength(1);
    }
    // What is said is a message chosen by the code, so the form words it in the app's language.
    expect(saveOutcome({ ok: false, code: "locked", error: "why" }).message).toEqual([msg("error.locked")]);
    expect(sentences(saveOutcome({ ok: false, code: "locked", error: "why" }).message)).toBe("This form was already submitted. Press “Edit again” to change it.");
    expect(sentences(saveOutcome({ ok: false, code: "too_large" }).message)).toBe("This form cannot hold more text. Shorten your notes.");
    expect(sentences(saveOutcome({ ok: false, code: "too_large" }).message, ko)).toBe("양식에 글을 더 담을 수 없습니다. 메모를 줄이세요.");
    // An error of the daemon is not the plugin's wording: it is shown as it is.
    expect(sentences(saveOutcome({ ok: false, code: "invalid", detail: "Invalid JSON Pointer", error: "Invalid JSON Pointer" }).message, ko)).toBe("Invalid JSON Pointer");
    expect(sentences(saveOutcome({ ok: false }).message)).toBe("Your change was not saved.");
  });

  it("words a refusal from its code and reason, and falls back to what the daemon said", () => {
    const refused = (result: Partial<SurfaceRpcResult>, t = en) => say(t, refusalMessage({ ok: false, ...result }, "error.notSent"));
    expect(refused({ code: "stale", reason: "stale_review", error: "x" })).toBe(
      "The agent changed this form while you were answering, so nothing was sent. Check the highlighted changes, acknowledge them and submit again.",
    );
    expect(refused({ code: "stale", reason: "stale_updated" })).toBe("The agent updated this form while you were answering, so nothing was sent. Check it and submit again.");
    expect(refused({ code: "stale", reason: "stale_acknowledge" })).toBe("The agent changed this form again. Check the latest changes, then acknowledge.");
    expect(refused({ code: "stale", reason: "stale_conflict" })).toBe("The agent proposed a newer value for this field. Check it and choose again.");
    expect(refused({ code: "review" })).toBe("The agent changed this form. Acknowledge the changes and resolve the fields marked as conflicts, then submit again.");
    expect(refused({ code: "not_found" })).toBe("This form no longer exists.");
    expect(refused({ code: "invalid", reason: "no_action" })).toBe("This button has no agent action.");
    expect(refused({ code: "invalid", reason: "bad_values", detail: "boom" })).toBe("Could not read the form values: boom");
    expect(refused({ code: "invalid", reason: "schema" })).toBe("Internal error: the answer did not match the A2UI schema.");
    expect(refused({ code: "send_failed", detail: "agent is gone" })).toBe("Could not send the answer to the agent: agent is gone");
    // A failed check shows the message the agent wrote for it, in every language; without one, a general sentence.
    expect(refused({ code: "checks", detail: "Accept the fare rules first.", error: "Accept the fare rules first." })).toBe("Accept the fare rules first.");
    expect(refused({ code: "checks", detail: "Accept the fare rules first." }, ko)).toBe("Accept the fare rules first.");
    expect(refused({ code: "checks", error: "A check failed." })).toBe("Some entries do not pass the checks of this form, so nothing was sent. Check the marked fields.");
    expect(refused({ code: "send_failed", detail: "agent is gone" }, ko)).toBe("에이전트에게 답변을 보내지 못했습니다: agent is gone");
    expect(refused({ code: "review" }, ko)).toBe("에이전트가 양식을 바꿨습니다. “변경 사항 확인”을 누르고 충돌로 표시된 입력란의 값을 선택한 뒤 다시 제출하세요.");
    // A reason this device does not know (a newer daemon): the daemon's own sentence.
    expect(refused({ code: "stale", reason: "stale_something_new", error: "Told by the daemon." }, ko)).toBe("Told by the daemon.");
    expect(refused({})).toBe("The answer was not sent.");
  });

  it("decides for every rejection code of a submit whether the edits sent with it were stored", () => {
    const stored = ["stale", "review", "checks", "send_failed"];
    const notStored = ["not_found", "locked", "invalid", "too_large"];
    // A new code must be sorted into one of the two groups here.
    expect([...stored, ...notStored].sort()).toEqual([...RESULT_CODES].sort());
    for (const code of RESULT_CODES) {
      const outcome = submitOutcome({ ok: false, code, error: "why" }, true);
      expect(outcome.sent, code).toBe(false);
      expect(outcome.dropEdits, code).toBe(notStored.includes(code));
      // The reason, and for edits that were not stored also that they are lost.
      expect(outcome.message, code).toHaveLength(notStored.includes(code) ? 2 : 1);
      expect(sentences(outcome.message).endsWith("The changes you had just made were not saved."), code).toBe(notStored.includes(code));
    }
    expect(sentences(submitOutcome({ ok: false, code: "not_found", error: "why" }, true).message)).toBe(
      "This form no longer exists. The changes you had just made were not saved.",
    );
    expect(sentences(submitOutcome({ ok: false, code: "not_found", error: "why" }, true).message, ko)).toBe("이 양식은 더 이상 없습니다. 방금 입력한 내용은 저장되지 않았습니다.");
    // Nothing was typed since the last save: nothing was lost, so nothing is said about it.
    expect(submitOutcome({ ok: false, code: "locked", error: "Already submitted." }, false)).toEqual({ sent: false, dropEdits: true, message: [msg("error.locked")] });
    expect(submitOutcome({ ok: true }, true)).toEqual({ sent: true, dropEdits: false, message: null });
    expect(sentences(submitOutcome({ ok: false }, false).message)).toBe("The answer was not sent.");
  });

  it("retries with a growing delay that stays bounded", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50].map(retryDelayMs)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
    expect(retryDelayMs(0)).toBe(1000);
  });

  it("names the state under the form without alarming for a save that is being retried", () => {
    expect(saveLabel("idle", false)).toBeNull();
    expect(inEnglish(saveLabel("idle", true))).toBe("Draft saved");
    // The dots after it are drawn by the view, one to three, so the words do not move.
    expect(inEnglish(saveLabel("pending", true))).toBe("Saving");
    expect(inEnglish(saveLabel("saving", false))).toBe("Saving");
    expect(inEnglish(saveLabel("retrying", true))).toBe("Not saved yet; trying again…");
    expect(inEnglish(saveLabel("error", true))).toBe("Not saved");
    expect(say(ko, saveLabel("retrying", true)!)).toBe("아직 저장되지 않았습니다. 다시 시도하는 중…");
  });
});

describe("outbox: this device's unsaved edits", () => {
  it("shows an edit at once and saves the last value per field after a pause", async () => {
    const api = server();
    const { box, clock, type } = outbox(api.send);
    type("/memo", "v");
    type("/memo", "ve");
    type("/memo", "veg");
    expect(box.getSnapshot()).toMatchObject({ saveState: "pending", error: null });
    expect(applyEdits({ memo: "" }, box.getSnapshot().edits)).toEqual({ memo: "veg" });
    expect(clock.delays()).toEqual([700]);
    expect(api.calls).toEqual([]);
    await clock.fire();
    // One request, the last value, the value the row showed before the first edit.
    expect(api.calls).toEqual([{ seq: 3, ops: [{ path: "/memo", value: "veg", base: { value: "" } }] }]);
    expect(box.getSnapshot().saveState).toBe("idle");
    // Still drawn on top of the row until the row reports them applied.
    expect(box.getSnapshot().edits).toHaveLength(3);
    box.markApplied(3);
    expect(box.getSnapshot().edits).toEqual([]);
    expect(box.empty).toBe(true);
  });

  it("a save that did not reach the server keeps the edit on screen and is sent again", async () => {
    const api = server(new Error("offline"), new Error("offline"), { ok: true });
    const { box, clock, type } = outbox(api.send);
    type("/memo", "vegetarian");
    await clock.fire();
    expect(box.getSnapshot()).toMatchObject({ saveState: "retrying", error: null });
    expect(box.getSnapshot().edits).toHaveLength(1);
    expect(clock.delays()).toEqual([1000]);
    await clock.fire();
    expect(clock.delays()).toEqual([2000]);
    await clock.fire();
    expect(api.calls).toHaveLength(3);
    expect(api.calls[2]).toEqual({ seq: 1, ops: [{ path: "/memo", value: "vegetarian", base: { value: "" } }] });
    expect(box.getSnapshot().saveState).toBe("idle");
    expect(clock.delays()).toEqual([]);
  });

  it("typing during a failed save sends everything in one later request, in order", async () => {
    const api = server(new Error("offline"), { ok: true });
    const { box, clock, type } = outbox(api.send);
    type("/memo", "a");
    await clock.fire();
    type("/name", "Kim", { memo: "", name: "" });
    expect(box.getSnapshot().saveState).toBe("pending");
    await clock.fire();
    expect(api.calls[1]).toEqual({
      seq: 2,
      ops: [
        { path: "/memo", value: "a", base: { value: "" } },
        { path: "/name", value: "Kim", base: { value: "" } },
      ],
    });
  });

  it("a refused save takes the edits off the screen and says why", async () => {
    const api = server({ ok: false, code: "locked", error: "This form was already submitted." });
    const { box, clock, type } = outbox(api.send);
    type("/memo", "late");
    await clock.fire();
    expect(box.getSnapshot()).toEqual({ edits: [], saveState: "error", error: [msg("error.locked")] });
    expect(clock.delays()).toEqual([]);
    // The next edit clears the message.
    type("/memo", "again");
    expect(box.getSnapshot()).toMatchObject({ saveState: "pending", error: null });
  });

  it("flushes at once when the row unmounts or the app goes to the background", async () => {
    const api = server();
    const { box, clock, type } = outbox(api.send);
    type("/memo", "typed just before leaving");
    await box.flush();
    expect(api.calls).toHaveLength(1);
    expect(clock.delays()).toEqual([]);
    // Nothing waiting: a flush sends nothing.
    await box.flush();
    expect(api.calls).toHaveLength(1);
  });

  it("keeps trying for a while with no row on screen, then waits until the form is shown again", async () => {
    const api = server(...Array.from({ length: 20 }, () => new Error("offline")));
    const { box, clock, type, detach } = outbox(api.send);
    type("/memo", "memo");
    detach();
    await box.flush();
    let fired = 0;
    while (clock.delays().length > 0 && fired < 50) {
      await clock.fire();
      fired += 1;
    }
    expect(fired).toBe(MAX_UNATTENDED_RETRIES);
    expect(box.hasUnsent).toBe(true);
    expect(box.empty).toBe(false);
    // The form's row mounts again (or its new row after the turn ended): same outbox.
    api.calls.length = 0;
    box.subscribe(() => undefined);
    expect(box.getSnapshot().edits).toHaveLength(1);
    box.resume();
    await settle();
    expect(api.calls).toHaveLength(1);
    expect(clock.delays()).toEqual([1000]);
  });

  it("a submit takes the waiting edits with it; what it did not deliver is saved on its own", async () => {
    const api = server({ ok: true });
    const { box, clock, type } = outbox(api.send);
    type("/memo", "with the answer");
    const order: string[] = [];
    // What the hook does for a submit whose request fails.
    await box.run(async () => {
      const batch = box.take();
      order.push(`submit carries ${toOps(batch).length}`);
      expect(clock.delays()).toEqual([]);
      box.restore(batch);
      box.retryLater();
    });
    expect(box.getSnapshot().saveState).toBe("retrying");
    expect(clock.delays()).toEqual([1000]);
    await clock.fire();
    expect(api.calls).toEqual([{ seq: 1, ops: [{ path: "/memo", value: "with the answer", base: { value: "" } }] }]);
    // A submit the server refused because the form is locked: the edits are dropped.
    const edit = type("/memo", "too late");
    await box.run(async () => {
      const batch = box.take();
      expect(batch).toEqual([edit]);
      box.drop(batch);
      box.settle();
    });
    expect(box.getSnapshot().edits.map((entry) => entry.value)).toEqual(["with the answer"]);
    expect(box.getSnapshot().saveState).toBe("idle");
    expect(order).toEqual(["submit carries 1"]);
  });

  it("requests run one after another", async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { box, type } = outbox(async () => {
      order.push("save starts");
      await gate;
      order.push("save ends");
      return { ok: true };
    });
    type("/memo", "x");
    const saved = box.flush();
    const resolved = box.enqueue(async () => void order.push("resolve conflict"));
    await settle();
    expect(order).toEqual(["save starts"]);
    release();
    await Promise.all([saved, resolved]);
    expect(order).toEqual(["save starts", "save ends", "resolve conflict"]);
  });

  it("names the value the row showed before this device's first unsaved edit", () => {
    const { box, type } = outbox(server().send);
    type("/memo", "a", { memo: "agent" });
    // The row has changed meanwhile (the agent wrote "agent 2"); the base stays what the user saw.
    const second = type("/memo", "ab", { memo: "agent 2" });
    expect(second.base).toEqual({ value: "agent" });
    // After the first edits were applied, a new edit starts from the row again.
    const third = box.edit({ seq: 9, path: "/memo", value: "abc", rowModel: { memo: "ab" }, applied: 2 });
    expect(third.base).toEqual({ value: "ab" });
    expect(box.edit({ seq: 10, path: "/new/field", value: 1, rowModel: {}, applied: 2 }).base).toEqual({ value: undefined });
  });
});

describe("reporting a form as drawn", () => {
  it("only while the row says that no device has shown it", () => {
    expect(needsSeenReport({ seenRevision: 0 })).toBe(true);
    expect(needsSeenReport({ seenRevision: 1 })).toBe(false);
    // Rows written before the field existed.
    expect(needsSeenReport({})).toBe(false);
  });

  it("once per revision for this app instance, however often the row renders or mounts", () => {
    const registry = new SeenRegistry(3);
    const key = seenKey("agent", "flight", 1);
    expect(registry.claim(key)).toBe(true);
    expect(registry.claim(key)).toBe(false);
    expect(registry.claim(seenKey("agent", "flight", 2))).toBe(true);
    expect(registry.claim(seenKey("agent-2", "flight", 1))).toBe(true);
    // A failed report may be tried again by a later draw.
    registry.release(key);
    expect(registry.claim(key)).toBe(true);
    // Bounded: the oldest key is forgotten first.
    expect(registry.claim(seenKey("agent", "other", 1))).toBe(true);
    expect(registry.claim(seenKey("agent", "flight", 2))).toBe(true);
  });

  it("retries a report that did not get through, then gives up quietly", async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    let calls = 0;
    const flaky = async () => {
      calls += 1;
      if (calls < 3) throw new Error("offline");
    };
    expect(await reportSeen(flaky, wait)).toBe(true);
    expect([calls, waits]).toEqual([3, [1000, 4000]]);
    calls = 0;
    expect(
      await reportSeen(async () => {
        calls += 1;
        throw new Error("offline");
      }, wait),
    ).toBe(false);
    expect(calls).toBe(3);
    // Any answer of the server ends it (a form that is gone needs no report).
    expect(await reportSeen(async () => ({ ok: false, code: "not_found" }), wait)).toBe(true);
  });
});
