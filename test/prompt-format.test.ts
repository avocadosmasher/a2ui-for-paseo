import { describe, expect, it } from "vitest";
import type { AgentToolDefinition, PluginServerContext } from "@getpaseo/plugin/server";
import { compileExpress } from "../server/formats/express";
import { PARENT_AGENT_LABEL, registerHooks, startedByAgent } from "../server/hooks";
import { ANSWER_LEGEND, buildSubmitPrompt, STALE_VALUES_INSTRUCTION } from "../server/prompt/submit-prompt";
import { REOPEN_RULE, RENDER_TOOL_NAME } from "../server/prompt/tool-description";
import {
  ATTACHMENT_RULE,
  DATE_RANGE_RULE,
  VOICE_RULE,
  EXPRESS_EXAMPLE,
  JSON_EXAMPLE,
  MIX_IN_CATALOG_RULE,
  OPEN_CHOICE_RULE,
  QUESTION_RULE,
  STYLE_PREVIEW_RULE,
  SUB_AGENT_RULE,
  CLAUDE_HINT_SUFFIX,
  CLAUDE_TOOL_NAME,
  expressComponentSignatures,
  renderToolDescription,
  systemPromptHint,
} from "../server/prompt/tool-description";
import { fixedPromptSettings, registerPromptSettings } from "../server/settings";
import { SurfaceStore } from "../server/surfaces/store";
import { createRenderTool } from "../server/tool/render-tool";
import { catalogSchema, paseoCatalogSchema } from "../server/validation/schemas";
import { validateBatch } from "../server/validation/validate";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { summarizeInputs } from "../shared/action/summary";
import { FUNCTIONS } from "../shared/functions/registry";
import { RENDERED_COMPONENTS } from "../shared/protocol/capabilities";
import { DEFAULT_PROMPT_FORMAT, DEFAULT_SUB_AGENT_MODE, promptSettings, type PromptValues } from "../shared/settings";

type Hook = (payload: { request: Record<string, unknown> }) => Promise<Record<string, unknown> | undefined>;
type SettingsState = { status: "ready"; revision: string; values: PromptValues } | { status: "invalid"; revision: string; error: string };

/** A stored document as Paseo hands it over: parsed with the schema, so missing fields take their defaults. */
function ready(stored: Record<string, unknown>): SettingsState {
  return { status: "ready", revision: "r1", values: promptSettings.schema.parse(stored) };
}

/** Stand-in for the parts of the server context the settings and hooks use. */
function fakeServer(initial: SettingsState) {
  const hooks = new Map<string, Hook>();
  const listeners = new Set<(state: SettingsState) => void>();
  let state = initial;
  const server = {
    addHook: (name: string, handler: Hook) => void hooks.set(name, handler),
    registerSettings: (definition: unknown) => {
      expect(definition).toBe(promptSettings);
      return {
        read: async () => state,
        subscribe: (listener: (next: SettingsState) => void) => {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
      };
    },
  };
  return {
    server: server as unknown as PluginServerContext,
    hooks,
    save(stored: Record<string, unknown>) {
      state = { status: "ready", revision: "r2", values: promptSettings.schema.parse(stored) };
      listeners.forEach((listener) => listener(state));
    },
  };
}

const openRequest = { background: false, purpose: "interactive", labels: {}, tools: [], appendSystemPrompt: ["existing"] };

async function opened(hooks: Map<string, Hook>, request: Record<string, unknown> = openRequest) {
  const result = await hooks.get("agent.open.before")!({ request });
  if (!result) return null;
  const tools = result.tools as AgentToolDefinition[];
  return { description: tools[0]!.description, toolCount: tools.length, prompts: result.appendSystemPrompt as string[] };
}

function setup(initial: SettingsState) {
  const fake = fakeServer(initial);
  const store = new SurfaceStore();
  const settings = registerPromptSettings(fake.server);
  registerHooks(fake.server, store, { json: createRenderTool(store, "json"), express: createRenderTool(store, "express") }, settings.source);
  return fake;
}

describe("prompt format setting", () => {
  it("defaults to JSON and parses an empty document", () => {
    expect(DEFAULT_PROMPT_FORMAT).toBe("json");
    expect(DEFAULT_SUB_AGENT_MODE).toBe("noTool");
    expect(promptSettings.schema.parse({})).toEqual({ format: "json", subAgents: "noTool" });
    expect(promptSettings.scope).toBe("host");
  });

  it("parses a document stored before the sub-agent setting existed (only format) with the default, and keeps its version", () => {
    expect(promptSettings.schema.parse({ format: "express" })).toEqual({ format: "express", subAgents: "noTool" });
    expect(promptSettings.schema.parse({ format: "json" })).toEqual({ format: "json", subAgents: "noTool" });
    expect(promptSettings.schema.parse({ format: "json", subAgents: "hint" }).subAgents).toBe("hint");
    expect(promptSettings.schema.safeParse({ format: "json", subAgents: "always" }).success).toBe(false);
    // A default needs no migration, so the stored version stays the one older documents carry.
    expect(promptSettings.version).toBe(1);
  });

  it("selects the tool description and system prompt hint taught to a new session", async () => {
    const json = await opened(setup(ready({ format: "json" })).hooks);
    expect(json).toEqual({ description: renderToolDescription("json"), toolCount: 1, prompts: ["existing", systemPromptHint("json")] });
    const express = await opened(setup(ready({ format: "express" })).hooks);
    expect(express).toEqual({ description: renderToolDescription("express"), toolCount: 1, prompts: ["existing", systemPromptHint("express")] });
  });

  it("adds the Claude sentence for a Claude agent only, before the sub-agent rule", async () => {
    for (const format of ["json", "express"] as const) {
      const fake = setup(ready({ format, subAgents: "hint" }));
      const claude = await opened(fake.hooks, { ...openRequest, provider: "claude" });
      expect(claude).toEqual({ description: renderToolDescription(format), toolCount: 1, prompts: ["existing", `${systemPromptHint(format)} ${CLAUDE_HINT_SUFFIX}`] });
      for (const provider of ["codex", "antigravity"]) {
        expect((await opened(fake.hooks, { ...openRequest, provider }))!.prompts, provider).toEqual(["existing", systemPromptHint(format)]);
      }
      const sub = await opened(fake.hooks, { ...openRequest, provider: "claude", labels: { [PARENT_AGENT_LABEL]: "parent-agent-1" } });
      expect(sub!.prompts).toEqual(["existing", `${systemPromptHint(format)} ${CLAUDE_HINT_SUFFIX} ${SUB_AGENT_RULE}`]);
    }
  });

  it("applies a saved change to sessions opened afterwards", async () => {
    const fake = setup(ready({ format: "json" }));
    expect((await opened(fake.hooks))!.description).toBe(renderToolDescription("json"));
    fake.save({ format: "express" });
    expect((await opened(fake.hooks))!.description).toBe(renderToolDescription("express"));
    fake.save({ format: "json" });
    expect((await opened(fake.hooks))!.prompts).toEqual(["existing", systemPromptHint("json")]);
  });

  it("falls back to the default when stored settings are invalid, and skips non-interactive sessions", async () => {
    const fake = setup({ status: "invalid", revision: "r1", error: "bad" });
    expect((await opened(fake.hooks))!.description).toBe(renderToolDescription(DEFAULT_PROMPT_FORMAT));
    expect(await opened(fake.hooks, { ...openRequest, background: true })).toBeNull();
    expect(await opened(fake.hooks, { ...openRequest, labels: { "a2ui-for-paseo/enabled": "false" } })).toBeNull();
  });

  it("with subAgents=hint, tells an agent that another agent started to ask that agent in prose, and leaves every other hint as it was", async () => {
    for (const format of ["json", "express"] as const) {
      const fake = setup(ready({ format, subAgents: "hint" }));
      const top = await opened(fake.hooks);
      // A top-level agent: the hint byte for byte as before, the tool attached.
      expect(top).toEqual({ description: renderToolDescription(format), toolCount: 1, prompts: ["existing", systemPromptHint(format)] });
      expect(top!.prompts[1]).not.toContain(SUB_AGENT_RULE);
      // Labels that do not name a parent change nothing.
      for (const labels of [{ "some.label": "x" }, { [PARENT_AGENT_LABEL]: "" }, { [PARENT_AGENT_LABEL]: "  " }]) {
        expect((await opened(fake.hooks, { ...openRequest, labels }))!.prompts).toEqual(["existing", systemPromptHint(format)]);
      }
      // A sub-agent keeps the tool and gets one more sentence, on every kind of open.
      for (const reason of ["create", "resume", "refresh", "import"]) {
        const sub = await opened(fake.hooks, { ...openRequest, reason, labels: { [PARENT_AGENT_LABEL]: "parent-agent-1", "paseo.parent-server-id": "srv" } });
        expect(sub).toEqual({ description: renderToolDescription(format), toolCount: 1, prompts: ["existing", `${systemPromptHint(format)} ${SUB_AGENT_RULE}`] });
      }
    }
    expect(SUB_AGENT_RULE).toBe("If another agent started you, ask that agent in prose instead of showing a form, unless your instructions say to show the user a form.");
    // The top-level hint, byte for byte: candidate B of the 56-run measurement, with the
    // sentence for visual changes adopted after the S5 re-measurement.
    expect(systemPromptHint("json")).toBe(
      'Default to a form whenever you need the user\'s answer: call a2ui_render (written as A2UI JSON in "messages") for any question with options, even one; approval of a plan before you proceed; feedback per item on a review or list; 2+ decisions; or a visual value (size, colour, opacity; preview it live with StylePreview). Before applying a visual change whose value you would have to guess (size, colour, weight, opacity, spacing), show candidates with StylePreview and a control, and apply the user\'s choice. Then end your turn; the answer arrives as the next user message. Prose is right only for open questions without options, updates that need no answer, and yes/no questions with an obvious answer (just proceed). If something changes afterwards, update the same form and ask again instead of proceeding. To show a form again, call it with only {"reopen":"<its surfaceId>"}; never retype the user\'s answers into it.',
    );
    expect(systemPromptHint("express")).toBe(systemPromptHint("json").replace('A2UI JSON in "messages"', 'A2UI Express in "express"'));
  });

  it("reads the parent the way Paseo does: the label the daemon derives an agent's parentAgentId from", async () => {
    const labels = await import("@getpaseo/protocol/agent-labels");
    expect(PARENT_AGENT_LABEL).toBe(labels.PARENT_AGENT_ID_LABEL);
    for (const value of [undefined, "", "  ", "agent-1", " agent-1 "]) {
      const set: Record<string, string> = value === undefined ? {} : { [PARENT_AGENT_LABEL]: value };
      expect(startedByAgent(set), String(value)).toBe(labels.isDelegatedAgent({ labels: set }));
    }
  });

  it("offers a fixed source for tests and fallbacks", async () => {
    expect(await fixedPromptSettings({ format: "express" }).current()).toEqual({ format: "express", subAgents: "noTool" });
    expect(await fixedPromptSettings().current()).toEqual({ format: "json", subAgents: "noTool" });
  });
});

describe("sub-agent setting", () => {
  const subLabels = { [PARENT_AGENT_LABEL]: "parent-agent-1", "paseo.parent-server-id": "srv" };
  const subRequest = { ...openRequest, labels: subLabels };
  const withLabel = (labels: Record<string, string>, value: string) => ({ ...openRequest, labels: { ...labels, "a2ui-for-paseo/enabled": value } });
  const topLevel = (format: "json" | "express") => ({ description: renderToolDescription(format), toolCount: 1, prompts: ["existing", systemPromptHint(format)] });
  const subWithTool = (format: "json" | "express") => ({
    description: renderToolDescription(format),
    toolCount: 1,
    prompts: ["existing", `${systemPromptHint(format)} ${SUB_AGENT_RULE}`],
  });

  it("noTool (the default) gives an agent another agent started neither the tool nor the paragraph", async () => {
    for (const format of ["json", "express"] as const) {
      // The stored document has no subAgents field: the default applies.
      const fake = setup(ready({ format }));
      for (const reason of ["create", "resume", "refresh", "import"]) {
        expect(await opened(fake.hooks, { ...subRequest, reason }), reason).toBeNull();
      }
      // The same as an opted-out agent: the request is left alone.
      expect(await fake.hooks.get("agent.open.before")!({ request: subRequest })).toBeUndefined();
    }
  });

  it("noTool also applies while the stored settings cannot be read", async () => {
    expect(await opened(setup({ status: "invalid", revision: "r1", error: "bad" }).hooks, subRequest)).toBeNull();
  });

  it("hint gives an agent another agent started the tool, the paragraph and the sub-agent sentence", async () => {
    for (const format of ["json", "express"] as const) {
      expect(await opened(setup(ready({ format, subAgents: "hint" })).hooks, subRequest)).toEqual(subWithTool(format));
    }
  });

  it("the label a2ui-for-paseo/enabled=true gives a sub-agent the tool even under noTool, with the sub-agent sentence", async () => {
    for (const format of ["json", "express"] as const) {
      const fake = setup(ready({ format, subAgents: "noTool" }));
      expect(await opened(fake.hooks, withLabel(subLabels, "true"))).toEqual(subWithTool(format));
    }
    // Under hint it changes nothing.
    expect(await opened(setup(ready({ subAgents: "hint" })).hooks, withLabel(subLabels, "true"))).toEqual(subWithTool("json"));
  });

  it("the label a2ui-for-paseo/enabled=false wins over everything", async () => {
    for (const subAgents of ["noTool", "hint"] as const) {
      const fake = setup(ready({ subAgents }));
      expect(await opened(fake.hooks, withLabel(subLabels, "false")), `sub-agent, ${subAgents}`).toBeNull();
      expect(await opened(fake.hooks, withLabel({}, "false")), `top-level, ${subAgents}`).toBeNull();
    }
  });

  it("leaves a top-level agent exactly as it was under both values, byte for byte", async () => {
    for (const format of ["json", "express"] as const) {
      for (const subAgents of ["noTool", "hint"] as const) {
        const fake = setup(ready({ format, subAgents }));
        expect(await opened(fake.hooks), `${format}/${subAgents}`).toEqual(topLevel(format));
        // The label `true` means nothing to an agent nobody started: no sentence is added.
        expect(await opened(fake.hooks, withLabel({}, "true"))).toEqual(topLevel(format));
        for (const labels of [{ "some.label": "x" }, { [PARENT_AGENT_LABEL]: "" }, { [PARENT_AGENT_LABEL]: "  " }]) {
          expect(await opened(fake.hooks, { ...openRequest, labels })).toEqual(topLevel(format));
        }
      }
    }
  });

  it("skips background and non-interactive sessions under both values", async () => {
    for (const subAgents of ["noTool", "hint"] as const) {
      const fake = setup(ready({ subAgents }));
      expect(await opened(fake.hooks, { ...subRequest, background: true })).toBeNull();
      expect(await opened(fake.hooks, { ...subRequest, purpose: "other" })).toBeNull();
    }
  });

  it("a change applies to the next session, and sessions opened before keep their result", async () => {
    const fake = setup(ready({ format: "json" }));
    expect(await opened(fake.hooks, subRequest)).toBeNull();
    fake.save({ format: "json", subAgents: "hint" });
    expect(await opened(fake.hooks, subRequest)).toEqual(subWithTool("json"));
    fake.save({ format: "json", subAgents: "noTool" });
    expect(await opened(fake.hooks, subRequest)).toBeNull();
    // A document saved by an older plugin version (only format) means noTool again.
    fake.save({ format: "express", subAgents: "hint" });
    expect(await opened(fake.hooks, subRequest)).toEqual(subWithTool("express"));
    fake.save({ format: "express" });
    expect(await opened(fake.hooks, subRequest)).toBeNull();
  });

  it("reads the settings once per open, and not at all for an opted-out agent", async () => {
    let reads = 0;
    const slow = { current: async () => (reads++, { format: "json" as const, subAgents: "noTool" as const }) };
    const store = new SurfaceStore();
    const hooks = new Map<string, Hook>();
    registerHooks({ addHook: (name: string, handler: Hook) => void hooks.set(name, handler) } as unknown as PluginServerContext, store, { json: createRenderTool(store, "json"), express: createRenderTool(store, "express") }, slow);
    await hooks.get("agent.open.before")!({ request: subRequest });
    expect(reads).toBe(1);
    // An opted-out agent needs no settings at all.
    await hooks.get("agent.open.before")!({ request: withLabel(subLabels, "false") });
    expect(reads).toBe(1);
  });
});

describe("prompt texts", () => {
  it("teach one format each and stay within the size budget", () => {
    const json = renderToolDescription("json");
    const express = renderToolDescription("express");
    expect(json).toContain('"createSurface"');
    expect(json).not.toContain("_template(");
    expect(express).toContain("_template($/features, item)");
    expect(express).not.toContain('"@path"');
    expect(systemPromptHint("json")).toContain('A2UI JSON in "messages"');
    expect(systemPromptHint("express")).toContain('A2UI Express in "express"');
    // The description is sent with every request: fail loudly when it grows.
    // Budgets cover the full basic catalog (18 components, 14 functions).
    // Raised from 4400 and 4100 for the longText rule (89 characters) and the example's
    // `variant` (21 and 20), then by the reopen rule (206 characters with its line break):
    // and by "a different question is a new form" (57): 4727 and 4433 characters then.
    // Raised by the rule for OpenChoicePicker, the one component of the plugin's own catalog
    // (268 characters in JSON, where it also names the catalog id, and 198 in Express, each
    // with its line break: +269 and +199): 4996 and 4632 characters then.
    // Raised by 4 and 8 when that rule began to say "add no "other" option" and to teach
    // otherLabel="..." as a named argument in Express (the rule is 272 and 206 characters,
    // +273 and +207 with its line break): 5000 and 4640 characters then.
    // Raised by the rule for Question, the second component of that catalog (356 characters
    // in JSON and 255 in Express, +357 and +256 with the line break). The JSON rule now ends
    // with the catalog id both components need, which the OpenChoicePicker rule no longer
    // repeats (272 -> 201 characters): +286 and +256, 5286 and 4896 characters then.
    // JSON: the catalog id moved to a line of its own before both rules (98 characters, +99
    // with its line break; the Question rule is 259 now), so a model that reads only the
    // OpenChoicePicker rule meets it too: +2, 5288 characters then; Express unchanged (4896).
    // After a repeat test (3 models x 10 runs): the catalog line shows a component carrying
    // the id and says the surface keeps the basic catalog (98 -> 189); the OpenChoicePicker
    // rule says to use it whenever the user may want an answer that is not listed (201 -> 194,
    // 206 -> 199 in Express); the Question rule says one Question per input, not per option
    // (259 -> 332, 255 -> 328): +157 and +66, 5445 and 4962 characters then.
    // Raised by the rule for StylePreview, the third component of that catalog (437
    // characters in JSON, 119 of them the fragment that carries the catalog id, and 373 in
    // Express, +438 and +374 with the line break); the catalog line names it too
    // ("OpenChoicePicker and every Question" -> "OpenChoicePicker, Question and
    // StylePreview", 189 -> 197): +446 and +374, 5891 and 5336 characters then.
    // Raised by the rule for DateRangeInput, the fourth component of that catalog (335
    // characters in JSON, 128 of them the fragment that carries the catalog id, and 235 in
    // Express, +336 and +236 with the line break); the catalog line names it too
    // ("Question and StylePreview" -> "Question, StylePreview and DateRangeInput",
    // 197 -> 213): +352 and +236, 6243 and 5572 characters then.
    // Raised by the rules for AttachmentInput and VoiceInput, the fifth and sixth components
    // (325 and 273 characters in JSON, each with a fragment that carries the catalog id; 222
    // and 177 in Express; +1 each for the line break); the catalog line names both
    // ("StylePreview and DateRangeInput" -> "StylePreview, DateRangeInput, AttachmentInput and
    // VoiceInput", 213 -> 242): +629 and +401, 6872 and 5973 characters then.
    // Raised when the StylePreview rule began to name the weights it takes ("size, weight,
    // colour or opacity"; fontWeight "regular", "medium", "bold" or 100 to 900: 437 -> 499,
    // 373 -> 438): +62 and +65, 6934 and 6038 characters then.
    // Raised when the first line (PURPOSE) began to name every case a form is for, as the hint
    // does since the 56-run measurement (a question with options, a plan to approve, per-item
    // feedback, several decisions, a visual value): +112, 7046 and 6150 characters now.
    expect(json.length).toBe(7046);
    expect(express.length).toBe(6150);
    expect(MIX_IN_CATALOG_RULE.length).toBe(242);
    expect(OPEN_CHOICE_RULE.json.length).toBe(194);
    expect(OPEN_CHOICE_RULE.express.length).toBe(199);
    expect(QUESTION_RULE.json.length).toBe(332);
    expect(QUESTION_RULE.express.length).toBe(328);
    expect(STYLE_PREVIEW_RULE.json.length).toBe(499);
    expect(STYLE_PREVIEW_RULE.express.length).toBe(438);
    expect(DATE_RANGE_RULE.json.length).toBe(335);
    expect(DATE_RANGE_RULE.express.length).toBe(235);
    expect(json).toContain(`\n${MIX_IN_CATALOG_RULE}\n${OPEN_CHOICE_RULE.json}\n${QUESTION_RULE.json}\n${STYLE_PREVIEW_RULE.json}\n${DATE_RANGE_RULE.json}\n`);
    expect(express).toContain(`\n${OPEN_CHOICE_RULE.express}\n${QUESTION_RULE.express}\n${STYLE_PREVIEW_RULE.express}\n${DATE_RANGE_RULE.express}\n`);
    // Without these rules each text is what it was before the plugin's catalog existed.
    // (4727 and 4433 until the first line named every case a form is for: +112.)
    expect(json.replace(`${MIX_IN_CATALOG_RULE}\n`, "").replace(`${OPEN_CHOICE_RULE.json}\n`, "").replace(`${QUESTION_RULE.json}\n`, "").replace(`${STYLE_PREVIEW_RULE.json}\n`, "").replace(`${DATE_RANGE_RULE.json}\n`, "").replace(`${ATTACHMENT_RULE.json}\n`, "").replace(`${VOICE_RULE.json}\n`, "").length).toBe(4839);
    expect(express.replace(`${OPEN_CHOICE_RULE.express}\n`, "").replace(`${QUESTION_RULE.express}\n`, "").replace(`${STYLE_PREVIEW_RULE.express}\n`, "").replace(`${DATE_RANGE_RULE.express}\n`, "").replace(`${ATTACHMENT_RULE.express}\n`, "").replace(`${VOICE_RULE.express}\n`, "").length).toBe(4545);
    expect(json).toContain(REOPEN_RULE);
    expect(express).toContain(REOPEN_RULE);
    // The hint names the tool: 498 and 500 characters (JSON, Express) as a2ui_review_render,
    // 491 and 493 since it is a2ui_render. The description does not name the tool and kept
    // its length (5000 and 4640). Candidate B of the 56-run measurement, which names every
    // case a form is for and when prose is right: 731 and 733. With the sentence for a
    // visual change whose value would be guessed (187 characters, +188 with the space): 919
    // and 921.
    expect(systemPromptHint("json").length).toBe(919);
    expect(systemPromptHint("express").length).toBe(921);
    // An agent started by another agent gets one more sentence (134 characters, +135 with the
    // space): 1054 and 1056.
    expect(SUB_AGENT_RULE.length).toBe(134);
    for (const format of ["json", "express"] as const) {
      expect(systemPromptHint(format, { subAgent: true })).toBe(`${systemPromptHint(format)} ${SUB_AGENT_RULE}`);
    }
    expect(systemPromptHint("json", { subAgent: true }).length).toBe(1054);
    expect(systemPromptHint("express", { subAgent: true }).length).toBe(1056);
    // A Claude agent gets the tool's name there (141 characters, +142 with the space): 1061 and
    // 1063; a Claude sub-agent both sentences, the sub-agent rule last: 1196 and 1198.
    expect(CLAUDE_HINT_SUFFIX.length).toBe(141);
    for (const format of ["json", "express"] as const) {
      expect(systemPromptHint(format, { provider: "claude" })).toBe(`${systemPromptHint(format)} ${CLAUDE_HINT_SUFFIX}`);
      expect(systemPromptHint(format, { provider: "claude", subAgent: true })).toBe(`${systemPromptHint(format)} ${CLAUDE_HINT_SUFFIX} ${SUB_AGENT_RULE}`);
    }
    expect(systemPromptHint("json", { provider: "claude" }).length).toBe(1061);
    expect(systemPromptHint("json", { provider: "claude", subAgent: true }).length).toBe(1196);
  });

  it("name the tool as Claude Code lists it, for Claude agents only", () => {
    expect(CLAUDE_TOOL_NAME).toBe("mcp__paseo__a2ui_render");
    expect(CLAUDE_HINT_SUFFIX).toBe(
      "Here the tool is mcp__paseo__a2ui_render; if it is listed without a schema, load it with ToolSearch first. Use it instead of AskUserQuestion.",
    );
    for (const format of ["json", "express"] as const) {
      for (const provider of [undefined, "codex", "antigravity", "opencode", "Claude", "claude-acp"]) {
        expect(systemPromptHint(format, { provider }), String(provider)).toBe(systemPromptHint(format));
        expect(systemPromptHint(format, { provider })).not.toContain("mcp__paseo__");
        expect(systemPromptHint(format, { provider })).not.toContain("AskUserQuestion");
      }
    }
  });

  it("name the tool a2ui_render and never its former name", () => {
    expect(RENDER_TOOL_NAME).toBe("a2ui_render");
    for (const format of ["json", "express"] as const) {
      expect(systemPromptHint(format)).toContain("Default to a form whenever you need the user's answer: call a2ui_render (");
      for (const text of [renderToolDescription(format), systemPromptHint(format)]) {
        expect(text).not.toContain("a2ui_review");
        expect(text).not.toContain("a2ui-review");
      }
    }
  });

  it("carry the decision-review guidance in both formats", () => {
    for (const format of ["json", "express"] as const) {
      const text = renderToolDescription(format);
      expect(text).toContain("distinct label");
      expect(text).toContain("bound to the item's name");
      expect(text).toContain("userMessage is one sentence");
      expect(text).toContain("context lists every answer path");
      expect(text).toContain('read as "excluded"');
      expect(text).toContain("value is a short id");
      expect(text).toContain("end your turn; do not wait or poll");
      expect(text).toContain("instead of creating a new form");
      expect(text).toContain("Ask in prose only for open questions without options.");
      expect(text.split("\n")[0]).toBe(
        "Show a form in the chat whenever the user has to choose: a question with options (even one), approving a plan before you proceed, feedback per item (reviews, lists), several decisions at once, or a visual value (size, colour, opacity) previewed live with StylePreview. The user taps instead of typing a reply. Ask in prose only for open questions without options.",
      );
      expect(text).toContain('"longText" for notes and comments, "shortText" for one-line values');
      expect(systemPromptHint(format)).toContain("update the same form and ask again");
    }
  });

  it("list every rendered component and implemented function", () => {
    for (const format of ["json", "express"] as const) {
      const text = renderToolDescription(format);
      for (const name of RENDERED_COMPONENTS) expect(text).toContain(`${name}(`);
      for (const name of FUNCTIONS.keys()) expect(text).toContain(name);
    }
  });

  it("use the positional order of the official Express prompt generator", async () => {
    const lib = await import("@a2ui/agent");
    const catalog = new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(catalogSchema))).load();
    const official = new lib.A2uiRequestProcessor([catalog]).promptSnippet;
    for (const signature of expressComponentSignatures().split("; ")) {
      const name = signature.slice(0, signature.indexOf("("));
      const ours = signature
        .slice(name.length + 1, -1)
        .split(", ")
        .filter(Boolean)
        .map((part) => part.replace(/=.*$/, ""));
      const line = official.split("\n").find((entry) => entry.startsWith(`• ${name}(`));
      expect(line, name).toBeDefined();
      const theirs = line!
        .slice(line!.indexOf("(") + 1, line!.lastIndexOf(")"))
        .split(", ")
        .map((part) => part.replace(" (static)", ""))
        .filter((part) => !part.startsWith("weight") && !part.startsWith("checks"));
      expect(ours, name).toEqual(theirs);
    }
  });

  it("teach the plugin's own component in both formats: when to use it, and that it draws the free-text row itself", () => {
    for (const format of ["json", "express"] as const) {
      const text = renderToolDescription(format);
      // Whenever the user may want an answer that is not listed, also when they only hint at it.
      expect(text).toContain("- Whenever the user may want an answer you did not list, use OpenChoicePicker (");
      expect(text).toContain("the label of its free-text row");
      // The component draws that row: no option of the form's own for "other", no text field next to it.
      expect(text).toContain('add no "other" option and no TextField.');
    }
    // JSON has to name the catalog on the component (the surface default is the basic one),
    // also in an update, on both components; Express finds the catalog by the component's name.
    expect(renderToolDescription("json")).toContain(
      `- Tag every OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput and VoiceInput, in updates too: {"id":"q","component":"Question","@catalogId":"${PASEO_CATALOG_ID}",...}; createSurface keeps the basic catalogId.\n`,
    );
    expect(renderToolDescription("json")).toContain("ChoicePicker's properties plus otherLabel,");
    expect(renderToolDescription("express")).not.toContain(PASEO_CATALOG_ID);
    expect(renderToolDescription("express")).not.toContain("@catalogId");
    // Express: otherLabel is taught as a named argument, never as "the next positional one".
    expect(renderToolDescription("express")).toContain('ChoicePicker\'s arguments plus otherLabel="...",');
    expect(OPEN_CHOICE_RULE.express).not.toMatch(/then otherLabel|otherLabel\?/);
  });

  it("Express: otherLabel works as the named argument the text teaches; right after value it would be displayStyle", async () => {
    const picker = (rest: string) => `surface("s")\n$/x = []\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x${rest})`;
    const named = await compileExpress(picker(', otherLabel="Another one"'));
    expect(named.ok).toBe(true);
    const root = (named.ok ? named.messages : []).flatMap((message) => (message as { createSurface: { components: Record<string, unknown>[] } }).createSurface.components)[0]!;
    expect(root).toMatchObject({ component: "OpenChoicePicker", otherLabel: "Another one" });
    expect(root.displayStyle).toBeUndefined();
    // The mistake the earlier wording invited: a fifth positional argument is displayStyle.
    const positional = await compileExpress(picker(', "Another one"'));
    expect(positional.ok).toBe(false);
    expect(positional.ok ? "" : positional.issues[0]!.message).toContain("displayStyle");
  });

  it("describe OpenChoicePicker truthfully: ChoicePicker's arguments, then otherLabel, by the official prompt generator", async () => {
    const lib = await import("@a2ui/agent");
    const load = (document: unknown) => new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(document))).load();
    const official = new lib.A2uiRequestProcessor([load(catalogSchema), load(paseoCatalogSchema)]).promptSnippet;
    const parameters = (name: string) => {
      const line = official.split("\n").find((entry) => entry.startsWith(`• ${name}(`));
      expect(line, name).toBeDefined();
      return line!
        .slice(line!.indexOf("(") + 1, line!.lastIndexOf(")"))
        .split(", ")
        .map((part) => part.replace(" (static)", ""))
        .filter((part) => !part.startsWith("weight") && !part.startsWith("checks"));
    };
    expect(parameters("OpenChoicePicker")).toEqual([...parameters("ChoicePicker"), "otherLabel?"]);
    // The basic signatures the texts list are unchanged by the second catalog.
    expect(expressComponentSignatures()).toContain(`ChoicePicker(${parameters("ChoicePicker").map((part) => (part === "variant?" ? "variant?=multipleSelection|mutuallyExclusive" : part === "displayStyle?" ? "displayStyle?=checkbox|chips" : part)).join(", ")})`);
  });

  it("the component as each format teaches it is valid, equivalent, and reports a typed answer", async () => {
    const options = [
      { label: "This sprint", value: "this_sprint" },
      { label: "Later", value: "later" },
    ];
    const jsonMessages = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "timing",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "Column", children: ["when"] },
            { id: "when", component: "OpenChoicePicker", "@catalogId": PASEO_CATALOG_ID, label: "Release timing", variant: "mutuallyExclusive", options, value: { "@path": "/release" }, otherLabel: "Another date" },
          ],
          dataModel: { release: [] },
        },
      },
    ];
    const compiled = await compileExpress(
      [
        'surface("timing")',
        "$/release = []",
        "root = Column([when])",
        'when = OpenChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Later", value: "later"}], $/release, otherLabel="Another date")',
      ].join("\n"),
    );
    expect(compiled.ok).toBe(true);
    const expressMessages = compiled.ok ? compiled.messages : [];
    // The same messages, key for key: Express is normalised to what an agent writes in JSON.
    expect(JSON.stringify(expressMessages)).toBe(JSON.stringify(jsonMessages));
    const fromJson = validateBatch(jsonMessages, {});
    expect(fromJson.issues).toEqual([]);
    const state = fromJson.result!.surfaces.timing!;
    expect(summarizeInputs(state, FUNCTIONS)).toEqual(["- Release timing: (none selected)"]);
    expect(summarizeInputs({ ...state, dataModel: { release: ["after the audit"] } }, FUNCTIONS)).toEqual(['- Release timing: Another date (typed by the user): "after the audit"']);
    expect(summarizeInputs({ ...state, dataModel: { release: ["later"] } }, FUNCTIONS)).toEqual(["- Release timing: Later"]);
  });

  it("teach Question in both formats: when to use it, where the explanation goes, and that a repeated label is not drawn twice", () => {
    for (const format of ["json", "express"] as const) {
      const text = renderToolDescription(format);
      expect(text).toContain("For a question that needs explaining use Question");
      expect(text).toContain("instead of a Text before the input");
      expect(text).toContain('summary is a short explanation, details longer background behind "More", child the input');
      expect(text).toContain("(a label equal to title is not shown again)");
      // A Question explains one input as a whole; text about each option goes in its label.
      expect(text).toContain("One Question per input, not per option; explain options in their labels.\n");
    }
    expect(QUESTION_RULE.json).toContain("Question (title*, child*:id, summary, details)");
    expect(QUESTION_RULE.express).toContain("Question(title, child, summary?, details?)");
    expect(QUESTION_RULE.express).not.toContain(PASEO_CATALOG_ID);
  });

  it("describe Question truthfully: the positional order of the official prompt generator", async () => {
    const lib = await import("@a2ui/agent");
    const load = (document: unknown) => new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(document))).load();
    const official = new lib.A2uiRequestProcessor([load(catalogSchema), load(paseoCatalogSchema)]).promptSnippet;
    const line = official.split("\n").find((entry) => entry.startsWith("• Question("));
    expect(line).toBeDefined();
    const parameters = line!
      .slice(line!.indexOf("(") + 1, line!.lastIndexOf(")"))
      .split(", ")
      .filter((part) => !part.startsWith("weight"));
    // The generator marks a child reference; the rule says "child the input" instead.
    expect(parameters).toEqual(["title", "child (component ID)", "summary?", "details?"]);
    parameters[1] = "child";
    expect(QUESTION_RULE.express).toContain(`Question(${parameters.join(", ")})`);
  });

  it("the question as each format teaches it is valid, equivalent, and names its input by the title", async () => {
    const options = [
      { label: "This sprint", value: "this_sprint" },
      { label: "Later", value: "later" },
    ];
    const jsonMessages = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "timing",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "Column", children: ["ask"] },
            { id: "ask", component: "Question", "@catalogId": PASEO_CATALOG_ID, title: "Release timing", child: "when", summary: "When the feature ships.", details: "This sprint needs **QA** by Friday." },
            { id: "when", component: "ChoicePicker", variant: "mutuallyExclusive", options, value: { "@path": "/release" } },
          ],
          dataModel: { release: [] },
        },
      },
    ];
    const compiled = await compileExpress(
      [
        'surface("timing")',
        "$/release = []",
        "root = Column([ask])",
        'ask = Question("Release timing", when, "When the feature ships.", "This sprint needs **QA** by Friday.")',
        'when = ChoicePicker(_, "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Later", value: "later"}], $/release)',
      ].join("\n"),
    );
    expect(compiled.ok).toBe(true);
    const expressMessages = compiled.ok ? compiled.messages : [];
    // The same messages, key for key: Express is normalised to what an agent writes in JSON.
    expect(JSON.stringify(expressMessages)).toBe(JSON.stringify(jsonMessages));
    const fromJson = validateBatch(jsonMessages, {});
    expect(fromJson.issues).toEqual([]);
    expect(fromJson.warnings).toEqual([]);
    const state = fromJson.result!.surfaces.timing!;
    expect(summarizeInputs(state, FUNCTIONS)).toEqual(["- Release timing: (none selected)"]);
    expect(summarizeInputs({ ...state, dataModel: { release: ["later"] } }, FUNCTIONS)).toEqual(["- Release timing: Later"]);
  });

  it("show examples that are valid and equivalent in both formats", async () => {
    const jsonMessages = (JSON.parse(JSON_EXAMPLE) as { messages: unknown[] }).messages;
    const compiled = await compileExpress(EXPRESS_EXAMPLE);
    expect(compiled.ok).toBe(true);
    const expressMessages = compiled.ok ? compiled.messages : [];
    const fromJson = validateBatch(jsonMessages, {});
    const fromExpress = validateBatch(expressMessages, {});
    expect(fromJson.issues).toEqual([]);
    expect(fromExpress.issues).toEqual([]);
    const jsonState = fromJson.result!.surfaces.scope!;
    const expressState = fromExpress.result!.surfaces.scope!;
    expect(expressState.dataModel).toEqual(jsonState.dataModel);
    const types = (state: typeof jsonState) => Object.values(state.components).map((component) => component.component).sort();
    expect(types(expressState)).toEqual(types(jsonState));
    // The per-item note is a multi-line field in both: agents copy the example.
    expect(jsonState.components.note).toMatchObject({ component: "TextField", variant: "longText" });
    const expressNotes = Object.values(expressState.components).filter((component) => component.component === "TextField");
    expect(expressNotes).toHaveLength(1);
    expect(expressNotes[0]).toMatchObject({ label: "Note", variant: "longText" });
    expect(renderToolDescription("json")).toContain('"label":"Note","variant":"longText"');
    expect(renderToolDescription("express")).toContain('TextField("Note", $note, variant="longText")');
    const summary = summarizeInputs(jsonState, FUNCTIONS);
    expect(summarizeInputs(expressState, FUNCTIONS)).toEqual(summary);
    // Indentation belongs to the summary builder; the content is what the examples promise.
    expect(summary.map((line) => line.trim())).toEqual([
      "- Dark mode",
      "- [x] Include",
      "- Note: (empty)",
      "- CSV export",
      "- [ ] Include",
      "- Note: (empty)",
      "- Release timing: (none selected)",
    ]);
  });
});

describe("submit prompt", () => {
  it("explains how to read the answers before listing them", () => {
    const prompt = buildSubmitPrompt({
      action: { version: "1.0", action: { name: "submit", surfaceId: "scope", sourceComponentId: "send", timestamp: "2026-01-01T00:00:00.000Z", context: {}, userMessage: "Chose which features ship and when" } } as never,
      summaryLines: ["- Dark mode", "  - [ ] Include"],
      dataModel: null,
    });
    expect(prompt.startsWith("[A2UI form submitted] Chose which features ship and when")).toBe(true);
    expect(prompt.indexOf(STALE_VALUES_INSTRUCTION)).toBeGreaterThan(0);
    expect(prompt.indexOf(ANSWER_LEGEND)).toBeGreaterThan(prompt.indexOf(STALE_VALUES_INSTRUCTION));
    expect(prompt.indexOf("Answers:")).toBeGreaterThan(prompt.indexOf(ANSWER_LEGEND));
    expect(ANSWER_LEGEND).toContain('[ ] = excluded / no (a decision, not "undecided")');
    expect(ANSWER_LEGEND).toContain("(empty) = no comment");
  });
});
