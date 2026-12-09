/**
 * The readable answer list hides every input that reads a path the user filled through an
 * obscured input (an obscured TextField's binding, or an edit flagged `masked`), not only the
 * obscured field itself: a plain field bound to the same path would otherwise quote the
 * password in the prompt and in the copy of the answer kept in the chat. A form without an
 * obscured field reads as before.
 */
import { describe, expect, it } from "vitest";
import { submitSurface } from "../server/surfaces/submit";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { summarizeAnswers, summarizeInputs } from "../shared/action/summary";
import { FUNCTIONS } from "../shared/functions/registry";
import type { DraftOp } from "../shared/protocol/rpc";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const SECRET = "Hunter2Secret!";

function form() {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "login",
        catalogId: BASIC_CATALOG_ID,
        components: [
          { id: "root", component: "Column", children: ["user", "pw", "mirror", "go"] },
          { id: "user", component: "TextField", label: "User", value: { "@path": "/user" } },
          { id: "pw", component: "TextField", label: "Password", variant: "obscured", value: { "@path": "/secret" } },
          { id: "mirror", component: "TextField", label: "Mirror", value: { "@path": "/secret" } },
          { id: "go_text", component: "Text", text: "Sign in" },
          { id: "go", component: "Button", child: "go_text", action: { event: { name: "sign_in", context: { user: { "@path": "/user" } } } } },
        ],
        dataModel: { user: "" },
      },
    },
  ];
}

async function submitted(ops: DraftOp[]) {
  const fake = fakePaseo();
  const app = fake.connect();
  expect((await app.render(form())).isError).toBeFalsy();
  await app.endTurn();
  const result = await submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "login", clientId: "phone", seq: 1, ops, sourceComponentId: "go", scopePath: "/", indexStack: [], seenRevision: 1 });
  expect(result).toMatchObject({ ok: true });
  return { fake, row: fake.surface("login") };
}

describe("the answer summary of a form with a password-style field", () => {
  it("hides a plain field bound to the password's path, in the prompt and in the kept answer", async () => {
    const { fake, row } = await submitted([
      { path: "/user", value: "ada" },
      { path: "/secret", value: SECRET, masked: true },
    ]);
    expect(row.lastSubmission!.answers).toEqual(["- User: ada", "- Password: (hidden)", "- Mirror: (hidden)"]);
    expect(fake.sent[0]!.text).toContain("- Mirror: (hidden)");
    expect(fake.sent[0]!.text).not.toContain(SECRET);
  });

  it("also for an edit from an older device that sent no flag", async () => {
    const { row } = await submitted([{ path: "/secret", value: SECRET }]);
    expect(row.lastSubmission!.answers).toContain("- Mirror: (hidden)");
  });

  it("an input inside the password's path is hidden too; other inputs read as before", () => {
    const state = {
      surfaceId: "s",
      catalogId: BASIC_CATALOG_ID,
      sendDataModel: false,
      metadata: null,
      components: {
        root: { id: "root", component: "Column", children: ["a", "b"] },
        a: { id: "a", component: "TextField", label: "Name", value: { "@path": "/a" } },
        b: { id: "b", component: "TextField", label: "Login", value: { "@path": "/login" } },
      },
      dataModel: { a: "Ada", login: { secret: SECRET } },
    };
    // Without a password path nothing changes.
    expect(summarizeInputs(state as never, FUNCTIONS)).toEqual(["- Name: Ada", '- Login: {"secret":"Hunter2Secret!"}']);
    // With one inside what an input writes, that input is hidden; the others are not.
    expect(summarizeAnswers(state as never, FUNCTIONS, ["/login/secret"]).lines).toEqual(["- Name: Ada", "- Login: (hidden)"]);
  });
});
