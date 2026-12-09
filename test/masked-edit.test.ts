/**
 * An edit typed into an `obscured` input is never worded as text, also when the server can no
 * longer see the input. The device says so with `masked: true` on the draft operation
 * (`DraftOp.masked`); the server remembers it on the draft entry (`DraftEntry.masked`) and
 * uses the hidden token wherever it would otherwise quote the value: the notice of a removed
 * edit, the change log, the conflict list and the orphan notice.
 *
 * - the late edit of a field the agent replaced meanwhile (the `no-input` path);
 * - a conflict on a field without an input, an edit dropped by a later update, a conflict
 *   kept with "Keep mine", and a restart in between;
 * - the same flows without the flag behave as before; old rows and operations still work;
 * - the flag changes nothing about validation or about the value that is stored;
 * - the outbox keeps the flag through coalescing and retries.
 */
import { describe, expect, it } from "vitest";
import { SurfaceOutbox, toOps, type OutboxTimers, type SendDrafts } from "../client/state/outbox";
import { saveDraft } from "../server/surfaces/drafts";
import { resolveFieldConflict } from "../server/surfaces/review";
import { submitSurface } from "../server/surfaces/submit";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { hashJson } from "../shared/changes/hash";
import { renderLogEntry, renderNotice } from "../shared/i18n/render";
import { HIDDEN, type Notice } from "../shared/i18n/text";
import { draftOpSchema, saveDraftRpc, submitRpc, type DraftOp } from "../shared/protocol/rpc";
import { draftEntrySchema, surfaceRowSchema, type SurfaceRow } from "../shared/protocol/timeline";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SURFACE = "login";
const PATH = "/login/secret";
const SECRET = "correct-horse-battery-staple-9137";
const FRAGMENT = "horse-battery";

const data = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: SURFACE, path, value } });
const components = (list: Record<string, unknown>[]) => ({ version: "1.0", updateComponents: { surfaceId: SURFACE, components: list } });
/** The agent replaces the password input with plain text bound to the same path. */
const replaced = () => components([{ id: "secret", component: "Text", text: { "@path": PATH } }]);

const form = [
  {
    version: "1.0",
    createSurface: {
      surfaceId: SURFACE,
      catalogId: BASIC_CATALOG_ID,
      components: [
        { id: "root", component: "Column", children: ["user", "secret", "go_label", "go"] },
        { id: "user", component: "TextField", label: "User", variant: "shortText", value: { "@path": "/user" } },
        { id: "secret", component: "TextField", label: "Password", variant: "obscured", value: { "@path": PATH } },
        { id: "go_label", component: "Text", text: "Sign in" },
        {
          id: "go",
          component: "Button",
          child: "go_label",
          variant: "primary",
          action: { event: { name: "sign_in" } },
          "@checks": [{ condition: { "@call": "required", args: { value: { "@path": PATH } } }, message: "Enter the password." }],
        },
      ],
      dataModel: { user: "", login: { secret: "" } },
    },
  },
];

async function shown() {
  const fake = fakePaseo();
  const app = fake.connect();
  expect((await app.render(form)).isError).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  const ref = { agentId: AGENT_ID, surfaceId: SURFACE };
  const api = {
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops }),
    submit: (ops: DraftOp[], seenRevision: number) =>
      submitSurface(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops, sourceComponentId: "go", scopePath: "/", indexStack: [], seenRevision }),
    resolve: (choice: "mine" | "theirs", theirs: unknown) => resolveFieldConflict(app.store, fake.paseo, { ...ref, path: PATH, choice, theirsHash: hashJson(theirs) }),
  };
  return { fake, app, ...api, row: () => fake.surface(SURFACE) };
}

/** Every string anywhere in `value`, keys included. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      out.push(key);
      strings(item, out);
    }
  }
  return out;
}
const leaks = (value: unknown): string[] => strings(value).filter((text) => text.includes(FRAGMENT));
/** The row without the data model, which holds the user's value as the value (so "Keep mine" can keep it). */
const withoutData = (row: SurfaceRow) => ({ ...row, dataModel: null });

type Dropped = Extract<Notice, { code: "dropped" }>;
const droppedOf = (row: SurfaceRow): Dropped[] => row.notices.filter((notice): notice is Dropped => typeof notice !== "string" && notice.code === "dropped");

describe("a late edit of a replaced password field (no-input)", () => {
  it("with the flag: the notice and the log say hidden, and nothing of the text is stored", async () => {
    const t = await shown();
    await t.app.render([replaced()]);
    expect(await t.draft([{ path: PATH, value: SECRET, masked: true }])).toMatchObject({ ok: true });
    const row = t.row();
    expect(leaks(row)).toEqual([]);
    expect(row.dataModel).toMatchObject({ login: { secret: "" } });
    expect(row.drafts).toEqual({});
    const [notice, ...others] = droppedOf(row);
    expect(others).toEqual([]);
    expect(notice).toMatchObject({ code: "dropped", reason: "no-input", mine: HIDDEN });
    expect(notice!.full).toBeUndefined();
    expect(notice!.part).toBeUndefined();
    expect(renderNotice(notice!)).toContain("(hidden)");
    const entry = row.changeLog.entries.find((candidate) => candidate.kind === "dropped");
    expect(entry).toMatchObject({ from: HIDDEN, to: "" });
    expect(renderLogEntry(entry!)).not.toContain(FRAGMENT);
    expect(row.conflictInfo).toEqual({});
  });

  it("without the flag: the same flow quotes the text as it always did", async () => {
    const t = await shown();
    await t.app.render([replaced()]);
    expect(await t.draft([{ path: PATH, value: SECRET }])).toMatchObject({ ok: true });
    const row = t.row();
    const [notice] = droppedOf(row);
    expect(notice).toMatchObject({ code: "dropped", reason: "no-input", mine: SECRET });
    expect(notice!.full).toBeUndefined();
    expect(row.changeLog.entries.find((candidate) => candidate.kind === "dropped")).toMatchObject({ from: SECRET });
    expect(row.dataModel).toMatchObject({ login: { secret: "" } });
  });

  it("a long password is not cut into the notice either", async () => {
    const t = await shown();
    await t.app.render([replaced()]);
    const long = `${SECRET} `.repeat(30);
    await t.draft([{ path: PATH, value: long, masked: true }]);
    expect(leaks(t.row())).toEqual([]);
    expect(droppedOf(t.row())[0]).toMatchObject({ mine: HIDDEN });
  });

  it("the same request can carry a masked and an ordinary edit; only the masked one is hidden", async () => {
    const t = await shown();
    await t.app.render([replaced(), components([{ id: "user", component: "Text", text: { "@path": "/user" } }])]);
    await t.draft([
      { path: PATH, value: SECRET, masked: true },
      { path: "/user", value: "kim" },
    ]);
    const notices = droppedOf(t.row());
    expect(notices).toHaveLength(2);
    expect(notices.map((notice) => notice.mine)).toContainEqual(HIDDEN);
    expect(notices.map((notice) => notice.mine)).toContain("kim");
    expect(leaks(t.row())).toEqual([]);
  });
});

describe("a draft that is remembered as masked", () => {
  it("is stored with the flag, next to the value that is stored as typed", async () => {
    const t = await shown();
    expect(await t.draft([{ path: PATH, value: SECRET, masked: true }, { path: "/user", value: "kim" }])).toMatchObject({ ok: true });
    const row = t.row();
    expect(row.drafts).toEqual({ [PATH]: { base: "", masked: true }, "/user": { base: "" } });
    // The flag is about display: the value is stored exactly as typed.
    expect(row.dataModel).toMatchObject({ user: "kim", login: { secret: SECRET } });
    // A later edit of the field without the flag keeps it.
    await t.draft([{ path: PATH, value: `${SECRET}!` }]);
    expect(t.row().drafts[PATH]).toEqual({ base: "", masked: true });
  });

  it("an edit that gives the agent's value back leaves no draft, and so no flag", async () => {
    const t = await shown();
    await t.draft([{ path: PATH, value: SECRET, masked: true }]);
    await t.draft([{ path: PATH, value: "", masked: true }]);
    expect(t.row().drafts).toEqual({});
  });

  it("a late edit that crossed an agent change becomes a conflict that is listed hidden", async () => {
    const t = await shown();
    await t.app.render([data(PATH, "agent-default"), replaced()]);
    expect(await t.draft([{ path: PATH, value: SECRET, base: { value: "" }, masked: true }])).toMatchObject({ ok: true });
    const row = t.row();
    expect(row.drafts[PATH]).toEqual({ base: "agent-default", conflict: true, masked: true });
    expect(row.conflictInfo?.[PATH]).toMatchObject({ mine: HIDDEN, theirs: HIDDEN, orphan: true });
    expect(row.notices).toContainEqual(expect.objectContaining({ code: "orphan", path: PATH, mine: HIDDEN, theirs: HIDDEN }));
    expect(row.changeLog.entries.find((candidate) => candidate.kind === "conflict")).toMatchObject({ from: HIDDEN, to: HIDDEN });
    // The user's value stays in the data, so "Keep mine" can keep it; nothing else has it.
    expect(row.dataModel).toMatchObject({ login: { secret: SECRET } });
    expect(leaks(withoutData(row))).toEqual([]);
  });

  it("the same conflict without the flag is listed as it was", async () => {
    const t = await shown();
    await t.app.render([data(PATH, "agent-default"), replaced()]);
    await t.draft([{ path: PATH, value: SECRET, base: { value: "" } }]);
    const row = t.row();
    expect(row.drafts[PATH]).toEqual({ base: "agent-default", conflict: true });
    expect(row.conflictInfo?.[PATH]).toMatchObject({ mine: SECRET, theirs: "agent-default", orphan: true });
  });

  it("stays hidden when the agent proposes another value, when the user keeps theirs, and when the edit is dropped", async () => {
    const t = await shown();
    await t.app.render([data(PATH, "agent-default"), replaced()]);
    await t.draft([{ path: PATH, value: SECRET, base: { value: "" }, masked: true }]);

    // The agent changes its proposal: a new conflict on the same field.
    await t.app.render([data(PATH, "agent-two")]);
    let row = t.row();
    expect(row.drafts[PATH]).toEqual({ base: "agent-two", conflict: true, masked: true });
    expect(row.conflictInfo?.[PATH]).toMatchObject({ mine: HIDDEN, theirs: HIDDEN });
    expect(leaks(withoutData(row))).toEqual([]);

    // "Keep mine": the entry is a plain draft again, and still masked.
    expect(await t.resolve("mine", "agent-two")).toMatchObject({ ok: true });
    row = t.row();
    expect(row.drafts[PATH]).toEqual({ base: "agent-two", masked: true });
    expect(row.conflictInfo).toEqual({});

    // The agent changes the field again: the conflict comes back, hidden.
    await t.app.render([data(PATH, "agent-three")]);
    row = t.row();
    expect(row.drafts[PATH]).toEqual({ base: "agent-three", conflict: true, masked: true });
    expect(row.conflictInfo?.[PATH]).toMatchObject({ mine: HIDDEN, theirs: HIDDEN });
    expect(leaks(withoutData(row))).toEqual([]);

    // The agent removes the object that held the field: the edit is dropped, worded hidden.
    await t.app.render([data("/login", "n/a")]);
    row = t.row();
    expect(row.drafts).toEqual({});
    expect(row.dataModel).toMatchObject({ login: "n/a" });
    expect(droppedOf(row).map((notice) => notice.mine)).toEqual([HIDDEN]);
    expect(row.changeLog.entries.filter((candidate) => candidate.kind === "dropped").map((candidate) => candidate.from)).toEqual([HIDDEN]);
    expect(leaks(row)).toEqual([]);
  });

  it("is remembered across a restart", async () => {
    const t = await shown();
    await t.app.render([data(PATH, "agent-default"), replaced()]);
    await t.draft([{ path: PATH, value: SECRET, base: { value: "" }, masked: true }]);
    const restarted = t.fake.connect();
    await restarted.render([data("/login", "n/a")]);
    const row = t.row();
    expect(droppedOf(row).map((notice) => notice.mine)).toEqual([HIDDEN]);
    expect(leaks(row)).toEqual([]);
  });

  it("an ordinary text field next to it is worded as before", async () => {
    const t = await shown();
    await t.draft([{ path: "/user", value: "kim" }]);
    await t.app.render([data("/user", "lee")]);
    expect(t.row().drafts["/user"]).toEqual({ base: "lee", conflict: true });
    expect(t.row().conflictInfo?.["/user"]).toMatchObject({ mine: "kim", theirs: "lee" });
  });
});

describe("old rows and old operations", () => {
  it("a draft entry without the flag still parses, and one with it round-trips", () => {
    expect(draftEntrySchema.parse({ base: "x" })).toEqual({ base: "x" });
    expect(draftEntrySchema.parse({ base: "x", conflict: true })).toEqual({ base: "x", conflict: true });
    expect(draftEntrySchema.parse({ base: "x", masked: true })).toEqual({ base: "x", masked: true });
    expect(draftEntrySchema.safeParse({ masked: "yes" }).success).toBe(false);
  });

  it("a stored row of an older version (no flag anywhere) parses and keeps working", async () => {
    const t = await shown();
    await t.draft([{ path: "/user", value: "kim" }]);
    // Rows already stored never have the key.
    expect(JSON.stringify(t.fake.rows)).not.toContain("masked");
    const stored = t.fake.rows.find((row) => (row.data as { type?: string }).type === "surface")!;
    expect(surfaceRowSchema.parse(stored.data).drafts).toEqual({ "/user": { base: "" } });
    // After a restart the draft is still reconciled as before.
    const restarted = t.fake.connect();
    await restarted.render([data("/user", "lee")]);
    expect(t.row().conflictInfo?.["/user"]).toMatchObject({ mine: "kim", theirs: "lee" });
  });

  it("an obscured field whose edit came without the flag (an older device) is still hidden while its input is known", async () => {
    const t = await shown();
    await t.draft([{ path: PATH, value: SECRET }]);
    // The server flags it: the path is what an obscured TextField writes.
    expect(t.row().drafts[PATH]).toEqual({ base: "", masked: true });
    await t.app.render([replaced()]);
    const row = t.row();
    expect(droppedOf(row)[0]).toMatchObject({ reason: "no-input", mine: HIDDEN });
    expect(leaks(row)).toEqual([]);
  });

  it("an operation without the flag parses; the flag must be a boolean", () => {
    expect(draftOpSchema.parse({ path: "/a", value: 1 })).toEqual({ path: "/a", value: 1 });
    expect(draftOpSchema.parse({ path: "/a", value: 1, masked: true })).toEqual({ path: "/a", value: 1, masked: true });
    expect(draftOpSchema.safeParse({ path: "/a", value: 1, masked: "yes" }).success).toBe(false);
    // Both requests that carry operations accept it (they share the schema).
    const input = { agentId: "a", surfaceId: "s", clientId: "c", seq: 1, ops: [{ path: "/a", value: 1, masked: true }] };
    expect(saveDraftRpc.input.parse(input).ops[0]).toMatchObject({ masked: true });
    expect(
      submitRpc.input.parse({ ...input, sourceComponentId: "go", scopePath: "/", indexStack: [], seenRevision: 1 }).ops[0],
    ).toMatchObject({ masked: true });
  });
});

describe("the flag is for hiding only", () => {
  it("a masked edit is still validated as any other: a path that cannot be written is refused", async () => {
    const t = await shown();
    // The password is text: nothing can be written below it.
    expect(await t.draft([{ path: `${PATH}/x`, value: SECRET, masked: true }])).toMatchObject({ ok: false, code: "invalid" });
    expect(await t.draft([{ path: `${PATH}/x`, value: SECRET }])).toMatchObject({ ok: false, code: "invalid" });
    expect(t.row().drafts).toEqual({});
    expect(leaks(t.row())).toEqual([]);
  });

  it("a submit carrying masked edits still runs the checks, and stores the value as typed", async () => {
    const t = await shown();
    const revision = t.row().revision;
    expect(await t.submit([{ path: PATH, value: "", masked: true }], revision)).toMatchObject({ ok: false, code: "checks" });
    expect(t.row().status).toBe("open");
    expect(await t.submit([{ path: PATH, value: SECRET, masked: true }], revision)).toMatchObject({ ok: true });
    expect(t.fake.sent).toHaveLength(1);
    expect(t.row()).toMatchObject({ status: "submitted", drafts: {} });
    expect(t.row().dataModel).toMatchObject({ login: { secret: SECRET } });
  });

  it("a flagged edit on a field the agent has not touched changes no notice, log or conflict", async () => {
    const t = await shown();
    await t.draft([{ path: PATH, value: SECRET, masked: true }]);
    const row = t.row();
    expect(row.notices).toEqual([]);
    expect(row.changeLog.entries).toEqual([]);
    expect(row.conflictInfo).toEqual({});
  });
});

describe("the outbox keeps the flag", () => {
  function manualTimers() {
    let nextId = 0;
    const pending = new Map<number, () => void>();
    const timers: OutboxTimers = {
      set(run) {
        nextId += 1;
        pending.set(nextId, run);
        return nextId;
      },
      clear(handle) {
        pending.delete(handle as number);
      },
    };
    return {
      timers,
      async fire() {
        const due = [...pending.values()];
        pending.clear();
        for (const run of due) run();
        for (let i = 0; i < 20; i += 1) await Promise.resolve();
      },
    };
  }

  function outbox(...answers: ({ ok: boolean } | Error)[]) {
    const calls: { seq: number; ops: DraftOp[] }[] = [];
    const send: SendDrafts = async (input) => {
      calls.push(input);
      const answer = answers.shift() ?? { ok: true };
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const clock = manualTimers();
    const box = new SurfaceOutbox(clock.timers, 700);
    box.send = send;
    box.subscribe(() => undefined);
    let seq = 0;
    const type = (path: string, value: string, masked?: boolean) =>
      box.edit({ seq: (seq += 1), path, value, rowModel: { secret: "", memo: "" } as never, applied: 0, ...(masked === undefined ? {} : { masked }) });
    return { box, clock, calls, type };
  }

  it("an edit has the flag only when it was given, and no key otherwise", () => {
    const { type } = outbox();
    expect(type("/secret", "a", true).masked).toBe(true);
    expect("masked" in type("/memo", "a")).toBe(false);
    expect("masked" in type("/memo", "b", false)).toBe(false);
  });

  it("toOps merges the edits of a path into one operation that keeps the flag", () => {
    const base = { value: "" };
    const ops = toOps([
      { seq: 1, path: "/secret", value: "a", base, masked: true },
      { seq: 2, path: "/memo", value: "m", base },
      { seq: 3, path: "/secret", value: "ab", base, masked: true },
      // A later edit of the same path without the flag cannot take it off again.
      { seq: 4, path: "/secret", value: "abc", base },
    ]);
    expect(ops).toEqual([
      { path: "/secret", value: "abc", base, masked: true },
      { path: "/memo", value: "m", base },
    ]);
    expect("masked" in ops[1]!).toBe(false);
  });

  it("a save that did not reach the server is sent again with the flag", async () => {
    const { box, clock, calls, type } = outbox(new Error("offline"), { ok: true });
    type("/secret", "p", true);
    type("/secret", "pw", true);
    await clock.fire();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.ops).toEqual([{ path: "/secret", value: "pw", base: { value: "" }, masked: true }]);
    expect(box.hasUnsent).toBe(true);
    // Typed while the retry waits: still one operation, still flagged.
    type("/secret", "pwd", true);
    await clock.fire();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.ops).toEqual([{ path: "/secret", value: "pwd", base: { value: "" }, masked: true }]);
    expect(box.hasUnsent).toBe(false);
  });

  it("what a failed submit puts back is saved with the flag", async () => {
    const { box, clock, calls, type } = outbox({ ok: true });
    type("/secret", "pw", true);
    type("/memo", "note");
    // What the hook does for a submit whose request does not get through.
    await box.run(async () => {
      const batch = box.take();
      expect(toOps(batch).map((op) => op.masked)).toEqual([true, undefined]);
      box.restore(batch);
      box.retryLater();
    });
    await clock.fire();
    expect(calls[0]!.ops).toEqual([
      { path: "/secret", value: "pw", base: { value: "" }, masked: true },
      { path: "/memo", value: "note", base: { value: "" } },
    ]);
  });
});
