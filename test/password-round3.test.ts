/**
 * Third review round on passwords:
 * 1. the answer summary words everything (values, labels, option labels, Question titles,
 *    list headings) on a model in which every password path reads the agent's own value, and
 *    hides an input whose value expression reads one;
 * 2. the clearing rebuilds drafts that overlap a cleared path (ancestor or descendant);
 * 3. the data-free media check survives a template path with a forbidden segment;
 * 4. an unflagged edit is recorded only at the exact path an obscured TextField writes;
 * 5. an older device's edit of an obscured field is flagged on the server, and a password set
 *    back to the agent's original value after "Edit again" leaves no draft.
 */
import { describe, expect, it } from "vitest";
import { saveDraft } from "../server/surfaces/drafts";
import { submitSurface, unlockSurface } from "../server/surfaces/submit";
import { validateBatch } from "../server/validation/validate";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import type { DraftOp } from "../shared/protocol/rpc";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SECRET = "Hunter2Secret";
const FRAGMENT = "Hunter2";

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) out.push(key, ...strings(item));
  return out;
}
const leaks = (value: unknown) => strings(value).filter((text) => text.includes(FRAGMENT));

async function setup(components: unknown[], dataModel: Record<string, unknown>) {
  const fake = fakePaseo();
  const app = fake.connect();
  const created = await app.render([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel } }]);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  const ref = { agentId: AGENT_ID, surfaceId: "s" };
  return {
    fake,
    app,
    row: () => fake.surface("s"),
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops }),
    submit: (seenRevision: number, ops: DraftOp[] = []) =>
      submitSurface(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops, sourceComponentId: "go", scopePath: "/", indexStack: [], seenRevision }),
    unlock: () => unlockSurface(app.store, fake.paseo, ref),
  };
}
const go = [
  { id: "go_text", component: "Text", text: "Send" },
  { id: "go", component: "Button", child: "go_text", action: { event: { name: "send" } } },
];
const fmt = (value: string) => ({ "@call": "formatString", args: { value } });

describe("1: the answer summary never words a password", () => {
  it("in an interpolated value, a label, an option label, a Question title or a list heading", async () => {
    const components = [
      { id: "root", component: "Column", children: ["pw", "echo", "labelled", "pick", "ask", "list", "go"] },
      { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/secret" } },
      { id: "echo", component: "TextField", label: "Echo", value: fmt("${/secret}") },
      { id: "labelled", component: "TextField", label: fmt("Note for ${/secret}"), value: { "@path": "/note" } },
      { id: "pick", component: "ChoicePicker", label: "Pick", options: [{ label: fmt("Use ${/secret}"), value: "use" }], value: { "@path": "/pick" } },
      { id: "ask", component: "Question", "@catalogId": PASEO_CATALOG_ID, title: fmt("About ${/secret}"), child: "inner" },
      { id: "inner", component: "ChoicePicker", options: [{ label: "I", value: "i" }], value: { "@path": "/inner" } },
      { id: "list", component: "List", children: { componentId: "item", path: "/items" } },
      { id: "item", component: "Column", children: ["heading", "memo"] },
      { id: "heading", component: "Text", text: fmt("Item for ${/secret}") },
      { id: "memo", component: "TextField", label: "Memo", value: { "@path": "memo" } },
      ...go,
    ];
    const t = await setup(components, { secret: "", note: "n", pick: ["use"], inner: ["i"], items: [{ memo: "m" }] });
    expect(await t.submit(1, [{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    const row = t.row();
    expect(leaks(row.lastSubmission)).toEqual([]);
    expect(leaks(t.fake.sent[0]!.text)).toEqual([]);
    const answers = row.lastSubmission!.answers;
    expect(answers).toContain("- Echo: (hidden)");
    expect(answers).toContain("- Note for : n");
    expect(answers).toContain("- Pick: Use ");
    expect(answers).toContain("- About: I");
    expect(answers).toContain("- Item for");
  });

  it("a form without a password-style field reads as before", async () => {
    const t = await setup([{ id: "root", component: "Column", children: ["echo", "go"] }, { id: "echo", component: "TextField", label: "Echo", value: fmt("${/a}") }, ...go], { a: "x" });
    expect(await t.submit(1)).toMatchObject({ ok: true });
    expect(t.row().lastSubmission!.answers).toEqual(["- Echo: x"]);
  });
});

/** An obscured field on `/arr/0` and a choice on `/arr`. */
const overlapping = (variant: "mutuallyExclusive" | "multipleSelection") => [
  { id: "root", component: "Column", children: ["pw", "pick", "go"] },
  { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/arr/0" } },
  { id: "pick", component: "ChoicePicker", label: "Pick", variant, options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], value: { "@path": "/arr" } },
  ...go,
];

describe("2: clearing with a draft that overlaps a cleared path", () => {
  it("a choice on the ancestor after Edit again is kept, and no draft base holds the password", async () => {
    const t = await setup(overlapping("mutuallyExclusive"), { arr: ["a"] });
    expect(await t.submit(1, [{ path: "/arr/0", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    expect(await t.unlock()).toMatchObject({ ok: true });
    expect(await t.draft([{ path: "/arr", value: ["b"] }])).toMatchObject({ ok: true });
    const result = await t.app.render([{ version: "1.0", updateComponents: { surfaceId: "s", components: [{ id: "go_text", component: "Text", text: fmt("${/arr/0}") }] } }]);
    expect(result.text).not.toContain(FRAGMENT);
    const row = t.row();
    expect(row.dataModel).toEqual({ arr: ["b"] });
    expect(leaks(row)).toEqual([]);
    expect(row.drafts["/arr"]).toMatchObject({ base: ["a"] });
  });

  it("with several choices, the submitted password inside the user's array is cleared and the new choice kept", async () => {
    const t = await setup(overlapping("multipleSelection"), { arr: ["a"] });
    expect(await t.submit(1, [{ path: "/arr/0", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    expect(await t.unlock()).toMatchObject({ ok: true });
    expect(await t.draft([{ path: "/arr", value: [SECRET, "b"] }])).toMatchObject({ ok: true });
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/other", value: 1 } }]);
    const row = t.row();
    expect(row.dataModel).toMatchObject({ arr: ["a", "b"] });
    expect(leaks(row)).toEqual([]);
  });

  it("an entry on an ancestor with a new password typed below it", async () => {
    const components = [
      { id: "root", component: "Column", children: ["pw", "go"] },
      { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/login/secret" } },
      ...go,
    ];
    const t = await setup(components, { login: { secret: "" } });
    // An older device edits the whole object (no flag): recorded at the field's exact path only.
    expect(await t.submit(1, [{ path: "/login/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    expect(await t.unlock()).toMatchObject({ ok: true });
    expect(await t.draft([{ path: "/login/secret", value: "second", masked: true }])).toMatchObject({ ok: true });
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/other", value: 1 } }]);
    const row = t.row();
    expect(row.dataModel).toMatchObject({ login: { secret: "second" } });
    expect(row.drafts["/login/secret"]).toMatchObject({ base: "", masked: true });
    expect(leaks(row)).toEqual([]);
  });
});

describe("3: a template path with a forbidden segment", () => {
  it("is accepted as an empty list, as before the data-free media check", () => {
    const messages = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "s",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "Column", children: ["pw", "list"] },
            { id: "pw", component: "TextField", label: "Name", value: { "@path": "/name" } },
            { id: "list", component: "List", children: { componentId: "item", path: "/__proto__" } },
            { id: "item", component: "Text", text: "x" },
          ],
          dataModel: {},
        },
      },
    ];
    expect(() => validateBatch(messages, {})).not.toThrow();
    expect(validateBatch(messages, {}).issues).toEqual([]);
  });
});

describe("4: an unflagged edit is recorded only at the exact path of an obscured field", () => {
  it("changing only the choice on the ancestor records nothing", async () => {
    const t = await setup(overlapping("mutuallyExclusive"), { arr: ["a"] });
    expect(await t.submit(1, [{ path: "/arr", value: ["b"] }])).toMatchObject({ ok: true });
    expect(t.row().clearAtUpdate).toBeUndefined();
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/other", value: 1 } }]);
    expect(t.row().dataModel).toMatchObject({ arr: ["b"] });
  });
});

describe("5: older devices and a password set back", () => {
  it("an edit of an obscured field without the flag is flagged on the server", async () => {
    const t = await setup(overlapping("mutuallyExclusive"), { arr: ["a"] });
    expect(await t.draft([{ path: "/arr/0", value: SECRET }])).toMatchObject({ ok: true });
    expect(t.row().drafts["/arr/0"]).toMatchObject({ masked: true });
  });

  it("a password set back to the agent's value after Edit again leaves no draft, so no false conflict follows", async () => {
    const components = [
      { id: "root", component: "Column", children: ["pw", "go"] },
      { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/secret" } },
      ...go,
    ];
    const t = await setup(components, { secret: "agent" });
    expect(await t.submit(1, [{ path: "/secret", value: SECRET, masked: true }])).toMatchObject({ ok: true });
    expect(await t.unlock()).toMatchObject({ ok: true });
    expect(await t.draft([{ path: "/secret", value: "agent", masked: true }])).toMatchObject({ ok: true });
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/other", value: 1 } }]);
    expect(t.row().drafts).toEqual({});
    await t.app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/secret", value: "new agent" } }]);
    const row = t.row();
    expect(row.drafts).toEqual({});
    expect(row.conflictInfo).toEqual({});
    expect(row.dataModel).toMatchObject({ secret: "new agent" });
  });
});
