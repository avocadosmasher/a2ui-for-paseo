/**
 * Offline measurement of the two taught input formats (not part of the plugin bundles).
 *
 *   npm run measure
 *
 * 1. Writes the prompts to `out/prompts/` (`<format>.<turn>.txt`, `comprehension.txt`).
 * 2. Scores the model replies stored under `runs/<model>/<format>/<turn>.<attempt>.md` by
 *    running them through the real render tool (compile + validate + apply) with an
 *    in-memory Paseo. A rejected reply produces `out/feedback/<model>.<format>.<turn>.txt`,
 *    the text to send back to the model for the next attempt (at most two retries).
 *    `runs/<model>/<format>/meta.json` holds the wall time and the provider's output token
 *    counts per attempt, e.g. {"a.1": {"seconds": 4.3, "outputTokens": 752, "thinkingTokens": 0}} (`collect.mjs`
 *    writes both the replies and this file from a provider transcript).
 * 3. Scores `runs/<model>/comprehension.md` against the known answers.
 * 4. Writes `results/results.json` and `results/results.md`.
 *
 * How the replies are obtained is up to the operator. The committed runs come from short-lived
 * Paseo agents that were told to print the payload and call no tools; `collect.mjs` copied
 * their replies out of the provider transcripts.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentToolDefinition } from "@getpaseo/plugin/server";
import { it } from "vitest";
import { toMessages, type PromptFormat } from "../../server/formats/input";
import { renderToolDescription, systemPromptHint } from "../../server/prompt/tool-description";
import type { PaseoApi } from "../../server/surfaces/record";
import { SurfaceStore } from "../../server/surfaces/store";
import { submitSurface } from "../../server/surfaces/submit";
import { createRenderTool } from "../../server/tool/render-tool";
import { summarizeInputs } from "../../shared/action/summary";
import { FUNCTIONS } from "../../shared/functions/registry";
import { isJsonObject } from "../../shared/model/json";
import type { SurfaceState } from "../../shared/surface/state";
import reviewForm from "../../test/fixtures/decision-review.json";
import { comprehensionPrompt, firstPrompt, nextPrompt, retryPrompt } from "./prompts";
import { COMPREHENSION, DEFAULT_TURN_IDS, TURNS, type Turn } from "./tasks";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = join(HERE, "runs");
const OUT = join(HERE, "out");
const RESULTS = join(HERE, "results");
const MAX_ATTEMPTS = 3;
const FORMATS: PromptFormat[] = ["json", "express"];
const AGENT = { id: "measure", workspaceId: null, parentAgentId: null, provider: "x", cwd: "/", title: null, background: false, metadata: {} };

function fakePaseo() {
  const rows: { id: string; kind: string; data: unknown }[] = [];
  const sent: string[] = [];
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
        async send(text: string) {
          sent.push(text);
        },
      }),
    },
  };
  return { paseo: api as unknown as PaseoApi, sent };
}

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text.endsWith("\n") ? text : `${text}\n`);
}

/** Rough token estimate for code-like text: words, numbers and single punctuation marks. */
export function approxTokens(text: string): number {
  return text.match(/[A-Za-z]+|\d+|[^\sA-Za-z\d]/g)?.length ?? 0;
}

function fencedBlock(reply: string): string {
  const blocks = [...reply.matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g)].map((match) => match[1]!);
  return (blocks[blocks.length - 1] ?? reply).trim();
}

type Parsed = { ok: true; input: Record<string, unknown>; payload: string } | { ok: false; error: string };

/** Turns a printed reply into the tool input, as the model's tool call would carry it. */
function parseReply(format: PromptFormat, reply: string): Parsed {
  const block = fencedBlock(reply);
  if (format === "express") {
    let program = block;
    if (block.startsWith("{")) {
      try {
        const object = JSON.parse(block) as { express?: unknown };
        if (typeof object.express === "string") program = object.express;
      } catch {
        // Not JSON: treat the block as the program.
      }
    }
    return { ok: true, input: { express: program }, payload: JSON.stringify({ express: program }) };
  }
  try {
    const value: unknown = JSON.parse(block);
    const input = Array.isArray(value) ? { messages: value } : (value as Record<string, unknown>);
    return { ok: true, input, payload: JSON.stringify(input) };
  } catch (error) {
    return { ok: false, error: `The tool input is not valid JSON: ${(error as Error).message}` };
  }
}

interface AttemptResult {
  attempt: number;
  valid: boolean;
  category: "ok" | "malformed-json" | "compile" | "validation";
  payloadChars: number;
  payloadTokens: number;
  seconds: number | null;
  /** Provider-reported output tokens of the reply, without reasoning tokens. */
  outputTokens: number | null;
  /** Provider-reported reasoning tokens spent before the reply. */
  thinkingTokens: number | null;
  error?: string;
}

interface TurnResult {
  model: string;
  format: PromptFormat;
  turn: string;
  attempts: AttemptResult[];
  valid: boolean;
  retries: number;
  taskProblems: string[];
  updatedInPlace: boolean | null;
  guidelines: Record<string, boolean> | null;
}

function buttonEvent(state: SurfaceState): Record<string, unknown> | null {
  for (const component of Object.values(state.components)) {
    if (component.component !== "Button") continue;
    const action = component.action;
    if (isJsonObject(action) && isJsonObject(action.event)) return action.event;
  }
  return null;
}

function guidelineChecks(state: SurfaceState, summary: string[]): Record<string, boolean> {
  const event = buttonEvent(state);
  const optionValues = Object.values(state.components)
    .filter((component) => component.component === "ChoicePicker" && Array.isArray(component.options))
    .flatMap((component) => (component.options as { value?: unknown }[]).map((option) => option.value));
  return {
    userMessage: !!event && event.userMessage !== undefined && event.userMessage !== "",
    context: !!event && isJsonObject(event.context) && Object.keys(event.context).length > 0,
    itemHeadings: !summary.some((line) => /^\s*- item \d+$/.test(line)),
    optionIds: optionValues.every((value) => typeof value === "string" && /^[a-z][a-z0-9_]*$/.test(value)),
  };
}

async function scoreSession(model: string, format: PromptFormat, dir: string): Promise<TurnResult[]> {
  const files = readdirSync(dir);
  const meta = existsSync(join(dir, "meta.json")) ? (JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as Record<string, { seconds?: number; outputTokens?: number | null; thinkingTokens?: number | null }>) : {};
  const store = new SurfaceStore();
  const { paseo } = fakePaseo();
  const tool: AgentToolDefinition = createRenderTool(store, format);
  const results: TurnResult[] = [];
  for (const turn of TURNS) {
    const attemptFiles = files.filter((file) => new RegExp(`^${turn.id}\\.\\d+\\.md$`).test(file)).sort();
    if (attemptFiles.length === 0) continue;
    const result: TurnResult = { model, format, turn: turn.id, attempts: [], valid: false, retries: 0, taskProblems: [], updatedInPlace: null, guidelines: null };
    let lastError = "";
    for (const file of attemptFiles.slice(0, MAX_ATTEMPTS)) {
      const attempt = Number(file.split(".")[1]);
      const parsed = parseReply(format, readFileSync(join(dir, file), "utf8"));
      const timing = meta[`${turn.id}.${attempt}`];
      const thinkingTokens = timing?.thinkingTokens ?? null;
      const outputTokens = typeof timing?.outputTokens === "number" ? timing.outputTokens - (thinkingTokens ?? 0) : null;
      const base = { attempt, seconds: timing?.seconds ?? null, outputTokens, thinkingTokens };
      if (!parsed.ok) {
        lastError = parsed.error;
        result.attempts.push({ ...base, valid: false, category: "malformed-json", payloadChars: 0, payloadTokens: 0, error: parsed.error });
        continue;
      }
      const sizes = { payloadChars: parsed.payload.length, payloadTokens: approxTokens(parsed.payload) };
      const before = new Set(store.peek(AGENT.id)?.surfaces.keys() ?? []);
      const resolved = await toMessages(parsed.input as never);
      const output = await tool.execute(parsed.input as never, { agent: AGENT, paseo, signal: new AbortController().signal } as never);
      if (output.isError) {
        lastError = output.text ?? "";
        result.attempts.push({ ...base, ...sizes, valid: false, category: resolved.ok ? "validation" : format === "express" ? "compile" : "validation", error: lastError });
        continue;
      }
      result.attempts.push({ ...base, ...sizes, valid: true, category: "ok" });
      result.valid = true;
      const surfaceId = /surface "([^"]+)"/.exec(output.text ?? "")?.[1];
      const record = surfaceId ? store.peek(AGENT.id)?.surfaces.get(surfaceId) : undefined;
      if (record) {
        const summary = summarizeInputs(record.state, FUNCTIONS);
        result.taskProblems = turn.check(record.state, summary);
        result.guidelines = guidelineChecks(record.state, summary);
        if (turn.update) result.updatedInPlace = before.has(surfaceId!) && (store.peek(AGENT.id)?.surfaces.size ?? 0) === before.size;
      }
      break;
    }
    result.retries = result.attempts.length - 1;
    if (!result.valid && result.attempts.length < MAX_ATTEMPTS) {
      write(join(OUT, "feedback", `${model}.${format}.${turn.id}.txt`), retryPrompt(format, lastError));
    }
    results.push(result);
  }
  return results;
}

/** The submit prompt of a filled-in decision review, produced by the real submit path. */
async function comprehensionSubmitPrompt(): Promise<string> {
  const form = JSON.parse(JSON.stringify(reviewForm)) as { createSurface: { dataModel: { features: unknown[] } } }[];
  form[0]!.createSurface.dataModel.features.push({ name: "Offline mode", include: false, memo: "" });
  const store = new SurfaceStore();
  const { paseo, sent } = fakePaseo();
  await createRenderTool(store, "json").execute({ messages: form } as never, { agent: AGENT, paseo, signal: new AbortController().signal } as never);
  const submitted = await submitSurface(store, paseo, {
    agentId: AGENT.id,
    surfaceId: "feature_review",
    clientId: "measure",
    seq: 1,
    ops: COMPREHENSION.edits,
    sourceComponentId: "submit",
    scopePath: "/",
    indexStack: [],
    seenRevision: 1,
  } as never);
  if (!submitted.ok || !sent[0]) throw new Error(`could not build the submit prompt: ${JSON.stringify(submitted)}`);
  return sent[0].replace(/"timestamp": "[^"]+"/, '"timestamp": "2026-01-01T00:00:00.000Z"');
}

/** Feature names as shown in the summary carry a "1. " prefix; accept them with or without it. */
const plainName = (name: unknown) => String(name).replace(/^\d+\.\s*/, "");
const sameSet = (a: unknown, b: string[]) => Array.isArray(a) && a.length === b.length && b.every((entry) => a.map(plainName).includes(entry));

function scoreComprehension(reply: string): { score: number; of: number; wrong: string[] } {
  const expected = COMPREHENSION.expected;
  let answer: Record<string, unknown>;
  try {
    answer = JSON.parse(fencedBlock(reply)) as Record<string, unknown>;
  } catch {
    return { score: 0, of: 6, wrong: ["reply is not JSON"] };
  }
  const requests = Object.fromEntries(Object.entries(isJsonObject(answer.change_requests) ? answer.change_requests : {}).map(([name, text]) => [plainName(name), text]));
  const checks: Record<string, boolean> = {
    included: sameSet(answer.included, expected.included),
    excluded: sameSet(answer.excluded, expected.excluded),
    undecided: Array.isArray(answer.undecided) && answer.undecided.length === 0,
    change_requests:
      sameSet(Object.keys(requests), Object.keys(expected.change_requests)) &&
      Object.entries(expected.change_requests).every(([name, text]) => String(requests[name] ?? "").includes(text)),
    release: String(answer.release ?? "").toLowerCase() === expected.release.toLowerCase(),
    overall_note: String(answer.overall_note ?? "").includes(expected.overall_note),
  };
  const wrong = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => `${name}=${JSON.stringify(answer[name])}`);
  return { score: Object.values(checks).filter(Boolean).length, of: Object.keys(checks).length, wrong };
}

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round(((sorted[mid - 1]! + sorted[mid]!) / 2) * 10) / 10;
};

function markdown(turns: TurnResult[], comprehension: { model: string; score: number; of: number; wrong: string[] }[]): string {
  const provenance = join(RUNS, "provenance.txt");
  const lines = ["# Prompt format measurement", "", ...(existsSync(provenance) ? [readFileSync(provenance, "utf8").trim(), ""] : []), "## Prompt sizes (current text)", "", "| Text | chars | approx tokens |", "| --- | ---: | ---: |"];
  for (const format of FORMATS) {
    lines.push(`| tool description (${format}) | ${renderToolDescription(format).length} | ${approxTokens(renderToolDescription(format))} |`);
    lines.push(`| system prompt hint (${format}) | ${systemPromptHint(format).length} | ${approxTokens(systemPromptHint(format))} |`);
  }
  lines.push("", "## Generations", "", "| model | format | turn | valid 1st try | valid in the end | retries | error category (1st) | task ok | in place | guidelines | payload chars | approx tokens | reply tokens | thinking tokens | seconds |", "| --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const turn of turns) {
    const first = turn.attempts[0]!;
    const last = turn.attempts[turn.attempts.length - 1]!;
    const guidelines = turn.guidelines ? Object.entries(turn.guidelines).map(([name, ok]) => `${ok ? "+" : "-"}${name}`).join(" ") : "";
    lines.push(
      `| ${turn.model} | ${turn.format} | ${turn.turn} | ${first.valid ? "yes" : "no"} | ${turn.valid ? "yes" : "no"} | ${turn.retries} | ${first.category} | ${turn.valid ? (turn.taskProblems.length ? `no: ${turn.taskProblems.join("; ")}` : "yes") : ""} | ${turn.updatedInPlace === null ? "" : turn.updatedInPlace ? "yes" : "no"} | ${guidelines} | ${last.payloadChars} | ${last.payloadTokens} | ${last.outputTokens ?? ""} | ${last.thinkingTokens ?? ""} | ${last.seconds ?? ""} |`,
    );
  }
  lines.push("", "## Per format", "", "| format | generations | valid 1st try | valid in the end | total retries | task ok | median payload chars | median approx tokens | median reply tokens | median seconds |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const format of FORMATS) {
    const rows = turns.filter((turn) => turn.format === format);
    if (rows.length === 0) continue;
    const finals = rows.filter((turn) => turn.valid).map((turn) => turn.attempts[turn.attempts.length - 1]!);
    lines.push(
      `| ${format} | ${rows.length} | ${rows.filter((turn) => turn.attempts[0]!.valid).length} | ${rows.filter((turn) => turn.valid).length} | ${rows.reduce((sum, turn) => sum + turn.retries, 0)} | ${rows.filter((turn) => turn.valid && turn.taskProblems.length === 0).length} | ${median(finals.map((entry) => entry.payloadChars)) ?? ""} | ${median(finals.map((entry) => entry.payloadTokens)) ?? ""} | ${median(finals.map((entry) => entry.outputTokens).filter((value): value is number => value !== null)) ?? ""} | ${median(finals.map((entry) => entry.seconds).filter((value): value is number => value !== null)) ?? ""} |`,
    );
  }
  lines.push("", "## Per format and turn (median over models, final valid attempt)", "", "| turn | json chars | express chars | json reply tokens | express reply tokens | json seconds | express seconds |", "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const turn of TURNS) {
    const cell = (format: PromptFormat, pick: (entry: AttemptResult) => number | null) =>
      median(
        turns
          .filter((row) => row.turn === turn.id && row.format === format && row.valid)
          .map((row) => pick(row.attempts[row.attempts.length - 1]!))
          .filter((value): value is number => value !== null),
      ) ?? "";
    if (!turns.some((row) => row.turn === turn.id)) continue;
    lines.push(`| ${turn.id} | ${cell("json", (e) => e.payloadChars)} | ${cell("express", (e) => e.payloadChars)} | ${cell("json", (e) => e.outputTokens)} | ${cell("express", (e) => e.outputTokens)} | ${cell("json", (e) => e.seconds)} | ${cell("express", (e) => e.seconds)} |`);
  }
  lines.push("", "## Comprehension of the submit prompt", "", "| model | score | wrong |", "| --- | --- | --- |");
  for (const entry of comprehension) lines.push(`| ${entry.model} | ${entry.score}/${entry.of} | ${entry.wrong.join("; ")} |`);
  const errors = turns.flatMap((turn) => turn.attempts.filter((attempt) => !attempt.valid).map((attempt) => `- ${turn.model} ${turn.format} ${turn.turn}.${attempt.attempt} (${attempt.category}): ${(attempt.error ?? "").split("\n").slice(1, 4).join(" | ")}`));
  if (errors.length) lines.push("", "## Rejected attempts", "", ...errors);
  return lines.join("\n");
}

it("writes prompts and scores stored runs", async () => {
  const turns = TURNS.filter((turn: Turn) => DEFAULT_TURN_IDS.includes(turn.id) || process.env.MEASURE_ALL_TURNS);
  for (const format of FORMATS) {
    turns.forEach((turn, index) => write(join(OUT, "prompts", `${format}.${turn.id}.txt`), index === 0 ? firstPrompt(format, turn) : nextPrompt(format, turn)));
  }
  write(join(OUT, "prompts", "comprehension.txt"), comprehensionPrompt(await comprehensionSubmitPrompt()));

  const results: TurnResult[] = [];
  const comprehension: { model: string; score: number; of: number; wrong: string[] }[] = [];
  const models = existsSync(RUNS) ? readdirSync(RUNS, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : [];
  for (const model of models) {
    for (const format of FORMATS) {
      const dir = join(RUNS, model, format);
      if (existsSync(dir)) results.push(...(await scoreSession(model, format, dir)));
    }
    const answer = join(RUNS, model, "comprehension.md");
    if (existsSync(answer)) comprehension.push({ model, ...scoreComprehension(readFileSync(answer, "utf8")) });
  }
  write(join(RESULTS, "results.json"), JSON.stringify({ turns: results, comprehension }, null, 2));
  write(join(RESULTS, "results.md"), markdown(results, comprehension));
  console.log(markdown(results, comprehension));
});
