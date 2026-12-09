import { describe, expect, it } from "vitest";
import type { AgentToolDefinition } from "@getpaseo/plugin/server";
import { compileExpress, expressIssuePath, stripFence } from "../server/formats/express";
import { toMessages } from "../server/formats/input";
import type { PaseoApi } from "../server/surfaces/record";
import { SurfaceStore } from "../server/surfaces/store";
import { createRenderTool } from "../server/tool/render-tool";
import { validateBatch } from "../server/validation/validate";
import { surfaceRowDataSchema } from "../shared/protocol/timeline";
import reviewExpress from "./fixtures/decision-review.express.txt?raw";
import reviewForm from "./fixtures/decision-review.json";

async function compiled(source: string): Promise<unknown[]> {
  const outcome = await compileExpress(source);
  if (!outcome.ok) throw new Error(outcome.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
  return outcome.messages;
}

async function issuesOf(source: string): Promise<string[]> {
  const outcome = await compileExpress(source);
  return outcome.ok ? [] : outcome.issues.map((issue) => `${issue.path}: ${issue.message}`);
}

function fakePaseo() {
  const rows: { id: string; kind: string; data: unknown }[] = [];
  const api = {
    agents: {
      ref: () => ({
        timeline: {
          async append(item: { id: string; kind: string; data: unknown }) {
            const existing = rows.find((row) => row.id === item.id);
            if (existing) existing.data = item.data;
            else rows.push({ ...item });
            return { seq: rows.length, epoch: "e" };
          },
          async refetch() {
            return { entries: rows.map((row) => ({ item: { type: "plugin", ...row } })), hasOlder: false, startCursor: null };
          },
        },
        async send() {},
      }),
    },
  };
  return { paseo: api as unknown as PaseoApi, rows };
}

const agent = { id: "agent-1", workspaceId: null, parentAgentId: null, provider: "x", cwd: "/", title: null, background: false, metadata: {} };

function call(tool: AgentToolDefinition, paseo: PaseoApi, input: Record<string, unknown>) {
  return tool.execute(input as never, { agent, paseo, signal: new AbortController().signal } as never);
}

describe("Express compilation", () => {
  it("compiles the decision review to exactly the JSON fixture", async () => {
    expect(await compiled(reviewExpress)).toEqual(reviewForm);
  });

  it("accepts <a2ui> tags and a Markdown fence around the program", async () => {
    const program = 'surface("s")\nroot = Text("hi")';
    const plain = await compiled(program);
    expect(await compiled(`<a2ui>\n${program}\n</a2ui>`)).toEqual(plain);
    expect(await compiled(`\`\`\`a2ui\n${program}\n\`\`\``)).toEqual(plain);
    expect(stripFence(program)).toBe(program);
  });

  it("flattens inline children and folds data assignments into createSurface", async () => {
    const [message] = (await compiled('surface("s")\n$/ok = false\nroot = Card(Column([CheckBox("Agree", $/ok), Button(Text("Send"), action=Event("send", {ok: $/ok}))]))')) as any[];
    expect(message.createSurface.dataModel).toEqual({ ok: false });
    expect(message.createSurface.components.map((component: any) => component.component)).toEqual(["Card", "Column", "CheckBox", "Button", "Text"]);
    expect(validateBatch([message], {}).issues).toEqual([]);
  });

  it("compiles an update (no root) to updateComponents and per-path updateDataModel", async () => {
    const messages = await compiled('surface("feature_review")\ntitle = Text("## Review the v2.1 scope")\n$/features/1/include = true\n$/release = ["next"]');
    expect(messages).toEqual([
      { version: "1.0", updateComponents: { surfaceId: "feature_review", components: [{ id: "title", component: "Text", text: "## Review the v2.1 scope" }] } },
      { version: "1.0", updateDataModel: { surfaceId: "feature_review", path: "/features/1/include", value: true } },
      { version: "1.0", updateDataModel: { surfaceId: "feature_review", path: "/release", value: ["next"] } },
    ]);
  });
});

describe("Express errors", () => {
  it("locates a syntax error by line and column and quotes the line", async () => {
    const issues = await issuesOf('surface("s")\nroot = Column([a, b]\na = Text("x")');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/^\/express line 3, column 1: syntax error: mismatched input 'a'/);
    expect(issues[0]).toContain('in: a = Text("x")');
    expect(issues[0]).not.toContain("Please correct");
  });

  it("names an unknown component and the line that uses it", async () => {
    const issues = await issuesOf('surface("s")\nroot = Column([a])\na = Checkbox("x", $/x)');
    expect(issues).toEqual([expect.stringMatching(/^\/express line 3: Function 'Checkbox' is not defined in the catalog.* — in: a = Checkbox\("x", \$\/x\)$/)]);
    const misspelled = await issuesOf('surface("s")\nroot = Colum([a])\na = Text("x")');
    expect(misspelled).toEqual([expect.stringMatching(/^\/express line 2: Component 'Colum' is not defined in the catalog/)]);
  });

  it("lists the valid properties for an unknown property", async () => {
    const issues = await issuesOf('surface("s")\nroot = Column([a])\na = Text("x", colour="red")');
    expect(issues).toEqual([expect.stringContaining("/express line 3: Property 'colour' is not a valid property of component 'Text'. Component 'Text' accepts properties: text, variant, weight.")]);
  });

  it("reports a missing required property and a bad enum value", async () => {
    expect(await issuesOf('surface("s")\nroot = CheckBox("x")')).toEqual([expect.stringContaining("/express line 2: Component 'CheckBox' is missing required property 'value'")]);
    expect((await issuesOf('surface("s")\nroot = Text("x", "huge")'))[0]).toContain("Allowed values are: ['caption', 'body']");
  });

  it("requires a surface line, some content and a sane size", async () => {
    expect(await issuesOf('root = Text("a")')).toEqual([expect.stringContaining('/express line 1: start the program with surface("<id>")')]);
    expect(await issuesOf("  \n")).toEqual(["/express: is empty"]);
    expect((await issuesOf("x".repeat(70_000)))[0]).toContain("the limit is 65536");
  });

  it("maps validation paths in the compiled JSON back to Express variables", async () => {
    const messages = await compiled('surface("s")\nroot = Column([memo])\nmemo = TextField("Memo", $memo)');
    expect(expressIssuePath("/compiled/0/createSurface/components/1/value", messages)).toBe('/express component "memo" (TextField)/value');
    expect(expressIssuePath("/compiled", messages)).toBe("/express");
    expect(expressIssuePath("/compiled/0", messages)).toBe("/express");
    expect(expressIssuePath("/compiled/0/createSurface/catalogId", messages)).toBe("/express/createSurface/catalogId");
  });
});

describe("tool input formats", () => {
  it("rejects both fields and neither field with a clear message", async () => {
    const both = await toMessages({ messages: reviewForm as never, express: reviewExpress });
    expect(both).toMatchObject({ ok: false, issues: [{ message: expect.stringContaining("not both") }] });
    const neither = await toMessages({});
    expect(neither).toMatchObject({ ok: false, issues: [{ message: expect.stringContaining('give "messages"') }] });
    expect(await toMessages({ messages: [] })).toMatchObject({ ok: false, issues: [{ path: "/messages" }] });
  });

  it("renders Express through the same path and stores plain A2UI JSON", async () => {
    const fromExpress = fakePaseo();
    const fromJson = fakePaseo();
    const expressResult = await call(createRenderTool(new SurfaceStore(), "express"), fromExpress.paseo, { express: reviewExpress });
    const jsonResult = await call(createRenderTool(new SurfaceStore(), "json"), fromJson.paseo, { messages: reviewForm });
    expect(expressResult.isError).toBeFalsy();
    expect(expressResult.text).toBe(jsonResult.text);
    const strip = (data: unknown) => {
      const { updatedAt, ...rest } = surfaceRowDataSchema.parse(data) as Record<string, unknown>;
      return rest;
    };
    expect(strip(fromExpress.rows[0]!.data)).toEqual(strip(fromJson.rows[0]!.data));
  });

  it("a tool taught JSON still accepts Express, and the other way round", async () => {
    const one = fakePaseo();
    expect((await call(createRenderTool(new SurfaceStore(), "json"), one.paseo, { express: reviewExpress })).isError).toBeFalsy();
    const two = fakePaseo();
    expect((await call(createRenderTool(new SurfaceStore(), "express"), two.paseo, { messages: reviewForm })).isError).toBeFalsy();
  });

  it("returns tool errors for bad input without rendering", async () => {
    const { paseo, rows } = fakePaseo();
    const tool = createRenderTool(new SurfaceStore(), "express");
    const none = await call(tool, paseo, {});
    expect(none.isError).toBe(true);
    expect(none.text).toContain('give "messages"');
    const both = await call(tool, paseo, { messages: reviewForm, express: reviewExpress });
    expect(both.isError).toBe(true);
    const syntax = await call(tool, paseo, { express: 'surface("s")\nroot = Text("a"' });
    expect(syntax.isError).toBe(true);
    expect(syntax.text).toContain("A2UI Express was rejected; nothing was rendered.");
    expect(syntax.text).toMatch(/- \/express line \d+/);
    // Compiles, but the validator rejects it: the error names the Express variable.
    const dangling = await call(tool, paseo, { express: 'surface("s")\nroot = Column([memo, missing])\nmemo = TextField("Memo", "plain text")' });
    expect(dangling.isError).toBe(true);
    expect(dangling.text).toMatch(/\/express component "memo" \(TextField\)\/value|references missing component "missing"/);
    expect(rows).toHaveLength(0);
  });

  it("explains how to update when Express recreates an existing surface", async () => {
    const { paseo } = fakePaseo();
    const tool = createRenderTool(new SurfaceStore(), "express");
    await call(tool, paseo, { express: reviewExpress });
    const again = await call(tool, paseo, { express: reviewExpress });
    expect(again.isError).toBe(true);
    expect(again.text).toContain("already exists");
    expect(again.text).toContain("without root");
    const update = await call(tool, paseo, { express: 'surface("feature_review")\n$/release = ["next"]' });
    expect(update.isError).toBeFalsy();
    expect(update.text).toContain('Updated surface "feature_review" (revision 2)');
  });
});
