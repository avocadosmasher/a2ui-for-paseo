/**
 * The readable answer list sent to the agent: a multi-line text answer is written as a
 * block under its label, each line behind "| ", so the lines the user typed are kept and
 * nothing in the text can be mistaken for a line break or for another entry.
 */
import { describe, expect, it } from "vitest";
import { submitSurface } from "../server/surfaces/submit";
import { ANSWER_LEGEND } from "../server/prompt/submit-prompt";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

function form(dataModel: Record<string, unknown>) {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "notes",
        catalogId: BASIC_CATALOG_ID,
        dataModel,
        components: [
          { id: "root", component: "Column", children: ["list", "summary", "send"] },
          { id: "list", component: "List", children: { componentId: "item", path: "/features" } },
          { id: "item", component: "Column", children: ["name", "include", "note"] },
          { id: "name", component: "Text", text: { "@path": "name" } },
          { id: "include", component: "CheckBox", label: "Include", value: { "@path": "include" } },
          { id: "note", component: "TextField", label: "Note", value: { "@path": "note" }, variant: "longText" },
          { id: "summary", component: "TextField", label: "Summary", value: { "@path": "/summary" }, variant: "longText" },
          { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit", context: { summary: { "@path": "/summary" } } } } },
          { id: "send_text", component: "Text", text: "Submit" },
        ],
      },
    },
  ];
}

/** The "Answers:" lines of the prompt the agent receives for this data. */
async function answers(dataModel: Record<string, unknown>): Promise<string[]> {
  const fake = fakePaseo();
  const app = fake.connect();
  const rendered = await app.render(form(dataModel));
  expect(rendered.isError, rendered.text).toBeFalsy();
  await app.endTurn();
  const result = await submitSurface(app.store, fake.paseo, {
    agentId: AGENT_ID,
    surfaceId: "notes",
    clientId: "pc",
    seq: 1,
    ops: [],
    sourceComponentId: "send",
    scopePath: "/",
    indexStack: [],
    seenRevision: fake.surface("notes").revision,
  });
  expect(result).toMatchObject({ ok: true });
  const text = fake.sent[0]!.text;
  const start = text.indexOf("Answers:\n") + "Answers:\n".length;
  return text.slice(start, text.indexOf("\n\nA2UI action message:")).split("\n");
}

describe("multi-line answers in the readable list", () => {
  it("keeps a one-line answer on its label's line, slash and all", async () => {
    expect(await answers({ features: [], summary: "plan A / plan B" })).toEqual(["- Summary: plan A / plan B"]);
  });

  it("writes a multi-line answer as a block, one prefixed line per line typed", async () => {
    expect(await answers({ features: [], summary: "plan A\nplan B / C\n\nlast" })).toEqual([
      "- Summary:",
      "    | plan A",
      "    | plan B / C",
      "    |",
      "    | last",
    ]);
  });

  it("indents the block under its entry inside a list item", async () => {
    const lines = await answers({ features: [{ name: "Dark mode", include: true, note: "first\nsecond" }], summary: "" });
    expect(lines).toEqual(["- Dark mode", "    - [x] Include", "    - Note:", "        | first", "        | second", "- Summary: (empty)"]);
  });

  it("a line of the user's text cannot read as another entry", async () => {
    const lines = await answers({ features: [], summary: "ok\n- [x] Include\n| already prefixed\nAnswers:" });
    expect(lines).toEqual(["- Summary:", "    | ok", "    | - [x] Include", "    | | already prefixed", "    | Answers:"]);
    // Every line after the entry carries the prefix; none starts a list entry.
    expect(lines.slice(1).every((line) => line.startsWith("    | "))).toBe(true);
  });

  it("treats every kind of line break alike and drops trailing empty lines", async () => {
    expect(await answers({ features: [], summary: `a\r\nb\rc${String.fromCharCode(0x2028)}d\n\n` })).toEqual(["- Summary:", "    | a", "    | b", "    | c", "    | d"]);
    expect(await answers({ features: [], summary: "only one\n" })).toEqual(["- Summary: only one"]);
  });

  it("tells the agent how to read the block", () => {
    expect(ANSWER_LEGEND).toContain('Lines starting with "| " under a label are the user\'s multi-line text');
  });
});
