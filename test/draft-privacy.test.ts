/**
 * What the user typed and did not submit, and what the user typed into an `obscured` field,
 * never reaches a tool result, a stored display text, the change log or a prompt.
 *
 * - The tool result is computed on the agent's own data (drafts replayed out), so its notes
 *   neither quote an unsubmitted edit nor blame the agent for the user's data.
 * - A component other than the obscured input that reads the obscured path (a `Text`, a
 *   `Question` summary) is compared with the agent's value there, never with the password.
 * - A masked edit whose field is not obscured any more is removed like an edit without an
 *   input; un-obscuring a field is a change to review; and a password that was submitted is
 *   set back before the agent's next update (`test/password-clearing.test.ts`), so it is not
 *   quoted in later change lines.
 */
import { describe, expect, it } from "vitest";
import { saveDraft } from "../server/surfaces/drafts";
import { acknowledgeChanges } from "../server/surfaces/review";
import { submitSurface } from "../server/surfaces/submit";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { HIDDEN } from "../shared/i18n/text";
import { surfaceRowSchema, type SurfaceRow } from "../shared/protocol/timeline";
import type { DraftOp } from "../shared/protocol/rpc";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SECRET = "Hunter2Secret!";
const PRIVATE = "private unsubmitted draft";

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) out.push(key, ...strings(item));
  return out;
}
const leaks = (value: unknown, fragment: string) => strings(value).filter((text) => text.includes(fragment));
/** The row without its data model (which holds the user's value as the value). */
const shownParts = (row: SurfaceRow) => ({ ...row, dataModel: null });

async function setup(surfaceId: string, form: unknown[]) {
  const fake = fakePaseo();
  const app = fake.connect();
  const created = await app.render(form);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  const ref = { agentId: AGENT_ID, surfaceId };
  return {
    fake,
    app,
    row: () => fake.surface(surfaceId),
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops }),
    submit: (sourceComponentId: string, seenRevision: number, ops: DraftOp[] = []) =>
      submitSurface(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops, sourceComponentId, scopePath: "/", indexStack: [], seenRevision }),
    ack: (seenRevision: number) => acknowledgeChanges(app.store, fake.paseo, { ...ref, seenRevision }),
  };
}

describe("finding 1: the tool result is computed on the agent's own data", () => {
  const picker = (extra: Record<string, unknown> = {}) => ({
    id: "pick",
    component: "OpenChoicePicker",
    "@catalogId": PASEO_CATALOG_ID,
    label: "Pick",
    variant: "multipleSelection",
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    value: { "@path": "/x" },
    ...extra,
  });
  const form = [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Column", children: ["pick"] }, picker()], dataModel: { x: [] } } }];
  const update = (extra: Record<string, unknown>) => [{ version: "1.0", updateComponents: { surfaceId: "s", components: [picker(extra)] } }];

  it("switching to a single choice does not quote the user's unsubmitted text", async () => {
    const t = await setup("s", form);
    expect(await t.draft([{ path: "/x", value: ["a", PRIVATE] }])).toMatchObject({ ok: true });
    const result = await t.app.render(update({ variant: "mutuallyExclusive" }));
    expect(result.isError, result.text).toBeFalsy();
    expect(result.text).not.toContain(PRIVATE);
    expect(result.text).not.toContain("not in the shape");
  });

  it("removing an option the user picked does not quote or blame the user's data either", async () => {
    const t = await setup("s", form);
    expect(await t.draft([{ path: "/x", value: ["a", PRIVATE] }])).toMatchObject({ ok: true });
    const result = await t.app.render(update({ options: [{ label: "B", value: "b" }] }));
    expect(result.isError, result.text).toBeFalsy();
    expect(result.text).not.toContain(PRIVATE);
    expect(result.text).not.toContain("not in the shape");
  });

  it("the agent's own data in that state is still noted, as before", async () => {
    const t = await setup("s", form);
    const result = await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/x", value: ["one", "two"] } }]);
    expect(result.text).toContain("not in the shape");
  });
});

/** An obscured field, a Text that reads the same path, a Question whose summary reads it, and a button. */
function loginForm(textValue = "A: ${/secret}") {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "login",
        catalogId: BASIC_CATALOG_ID,
        components: [
          { id: "root", component: "Column", children: ["pw", "echo", "ask", "go"] },
          { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/secret" } },
          { id: "echo", component: "Text", text: { "@call": "formatString", args: { value: textValue } } },
          { id: "ask", component: "Question", "@catalogId": PASEO_CATALOG_ID, title: "Note", child: "note", summary: { "@call": "formatString", args: { value: "S: ${/secret}" } } },
          { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } },
          { id: "go_text", component: "Text", text: "Sign in" },
          { id: "go", component: "Button", child: "go_text", action: { event: { name: "sign_in" } } },
        ],
        dataModel: { secret: "", note: "" },
      },
    },
  ];
}
const textUpdate = (value: string) => ({ version: "1.0", updateComponents: { surfaceId: "login", components: [{ id: "echo", component: "Text", text: { "@call": "formatString", args: { value } } }] } });
const summaryUpdate = (value: string) => ({
  version: "1.0",
  updateComponents: { surfaceId: "login", components: [{ id: "ask", component: "Question", "@catalogId": PASEO_CATALOG_ID, title: "Note", child: "note", summary: { "@call": "formatString", args: { value } } }] },
});
const fieldUpdate = (extra: Record<string, unknown>) => ({ version: "1.0", updateComponents: { surfaceId: "login", components: [{ id: "pw", component: "TextField", label: "Password", value: { "@path": "/secret" }, ...extra }] } });

describe("finding 2: other components that read an obscured path compare the agent's value", () => {
  it("a Text and a Question summary changed by the agent quote neither the password nor a piece of it", async () => {
    const t = await setup("login", loginForm());
    expect(await t.draft([{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    const result = await t.app.render([textUpdate("B: ${/secret}"), summaryUpdate("T: ${/secret}")]);
    expect(result.isError, result.text).toBeFalsy();
    const row = t.row();
    expect(Object.keys(row.pending).sort()).toEqual(["ask@/#summary", "echo@/#text"]);
    expect(leaks(shownParts(row), "Hunter2")).toEqual([]);
    expect(result.text).not.toContain("Hunter2");
    // The obscured field itself still holds what the user typed.
    expect(row.dataModel).toMatchObject({ secret: SECRET });
    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    expect(await t.submit("go", row.revision)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).not.toContain("Hunter2");
  });
});

describe("finding 3c: un-obscuring a field", () => {
  it("removes a masked edit: the agent's value comes back, and the notice says hidden", async () => {
    const t = await setup("login", loginForm());
    expect(await t.draft([{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    const result = await t.app.render([fieldUpdate({ variant: "shortText" })]);
    expect(result.isError, result.text).toBeFalsy();
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(row.dataModel).toMatchObject({ secret: "" });
    expect(leaks(row, "Hunter2")).toEqual([]);
    expect(row.notices).toContainEqual(expect.objectContaining({ code: "dropped", mine: HIDDEN }));
  });

  it("also when the agent sets a new value in the same batch (no conflict shows the password)", async () => {
    const t = await setup("login", loginForm());
    expect(await t.draft([{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    await t.app.render([fieldUpdate({ variant: "shortText" }), { version: "1.0", updateDataModel: { surfaceId: "login", path: "/secret", value: "visible" } }]);
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(row.dataModel).toMatchObject({ secret: "visible" });
    expect(leaks(row, "Hunter2")).toEqual([]);
  });

  it("a late masked edit for a field that is not obscured any more is removed the same way", async () => {
    const t = await setup("login", loginForm());
    await t.app.render([fieldUpdate({ variant: "shortText" })]);
    expect(await t.draft([{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(row.dataModel).toMatchObject({ secret: "" });
    expect(leaks(row, "Hunter2")).toEqual([]);
  });

  it("is a change to review, also with no edit at all; making a field obscured is one too", async () => {
    const t = await setup("login", loginForm());
    await t.app.render([fieldUpdate({ variant: "shortText" })]);
    let row = t.row();
    expect(row.notices).toContainEqual(expect.objectContaining({ code: "layout", changed: 1 }));
    expect(await t.ack(row.revision)).toMatchObject({ ok: true });
    await t.app.render([fieldUpdate({ variant: "obscured" })]);
    row = t.row();
    expect(row.notices).toContainEqual(expect.objectContaining({ code: "layout", changed: 1 }));
  });

  it("a submitted password is not quoted when the agent later changes what reads it (it is cleared first)", async () => {
    const t = await setup("login", loginForm());
    expect(await t.submit("go", 1, [{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    // The agent changes the text that reads it, un-obscures the field and writes another value.
    await t.app.render([textUpdate("B: ${/secret}")]);
    expect(leaks(t.row(), "Hunter2")).toEqual([]);
    await t.app.render([fieldUpdate({ variant: "shortText" })]);
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "login", path: "/secret", value: "agent value" } }]);
    expect(leaks(t.row(), "Hunter2")).toEqual([]);
    await t.app.render([textUpdate("C: ${/secret}")]);
    expect(JSON.stringify(t.row().changeLog.entries)).toContain("C: agent value");
  });

  it("an older device that sent no flag: the obscured field's value is cleared too", async () => {
    const t = await setup("login", loginForm());
    expect(await t.submit("go", 1, [{ path: "/secret", value: SECRET }])).toMatchObject({ ok: true });
    expect(Object.keys(t.row().clearAtUpdate ?? {})).toEqual(["/secret"]);
    await t.app.render([textUpdate("B: ${/secret}")]);
    expect(leaks(t.row(), "Hunter2")).toEqual([]);
  });

  it("rows without the field parse, a row with an unknown maskedPaths key parses, and a form without an obscured field records nothing", async () => {
    const t = await setup("login", loginForm());
    const row = t.row();
    expect(row.clearAtUpdate).toBeUndefined();
    expect(surfaceRowSchema.safeParse(row).success).toBe(true);
    expect(surfaceRowSchema.safeParse({ ...row, maskedPaths: ["/secret"] }).success).toBe(true);
  });
});
