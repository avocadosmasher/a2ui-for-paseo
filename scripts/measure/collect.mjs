/**
 * Copies the replies of one benchmark session from the provider's own transcript into
 * `runs/<model>/<format>/` (verbatim, with wall time and the provider's token counts).
 *
 *   node scripts/measure/collect.mjs <transcript.jsonl> <model> <json|express|comprehension>
 *
 * Reads Claude Code transcripts (~/.claude/projects/<cwd>/<session>.jsonl) and Codex
 * rollouts (~/.codex/sessions/<date>/rollout-*.jsonl). Turn order follows tasks.ts; a user
 * message that starts with "The tool returned this error:" is a retry of the same turn.
 * `seconds` runs from the prompt entering the session to the end of the reply.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [transcript, model, format] = process.argv.slice(2);
if (!transcript || !model || !format) throw new Error("usage: collect.mjs <transcript.jsonl> <model> <json|express|comprehension>");
const TURN_IDS = ["a", "b", "c", "d"];
const PROMPT_STARTS = ["This is a dry run for a text benchmark.", "Next task, same tool", "The tool returned this error:"];
const here = dirname(fileURLToPath(import.meta.url));
const lines = readFileSync(transcript, "utf8").trim().split("\n").map((line) => JSON.parse(line));

/** Normalised events: {role, text, at, outputTokens?, thinkingTokens?}. */
const events = [];
for (const line of lines) {
  const at = Date.parse(line.timestamp);
  if ((line.type === "user" || line.type === "assistant") && line.message) {
    // Claude Code: one line per content block; usage repeats on every line of a message.
    const content = line.message.content;
    const text = typeof content === "string" ? content : content.filter((part) => part.type === "text").map((part) => part.text).join("");
    const usage = line.message.usage;
    events.push({ role: line.type, text, at, outputTokens: usage?.output_tokens, thinkingTokens: usage?.output_tokens_details?.thinking_tokens });
  } else if (line.type === "response_item" && line.payload?.type === "message" && ["user", "assistant"].includes(line.payload.role)) {
    events.push({ role: line.payload.role, text: (line.payload.content ?? []).map((part) => part.text ?? "").join(""), at });
  } else if (line.type === "event_msg" && line.payload?.type === "token_count") {
    const usage = line.payload.info?.last_token_usage;
    const last = events[events.length - 1];
    if (usage && last?.role === "assistant") Object.assign(last, { outputTokens: usage.output_tokens, thinkingTokens: usage.reasoning_output_tokens });
  }
}

const outDir = format === "comprehension" ? join(here, "runs", model) : join(here, "runs", model, format);
mkdirSync(outDir, { recursive: true });
const meta = {};
let turnIndex = -1;
let attempt = 0;
let open = null;

function flush() {
  if (!open || !open.reply) return;
  const seconds = Math.round((open.end - open.start) / 100) / 10;
  const stats = { seconds, outputTokens: open.outputTokens ?? null, thinkingTokens: open.thinkingTokens ?? null };
  if (format === "comprehension") {
    writeFileSync(join(outDir, "comprehension.md"), `${open.reply}\n`);
    console.log(`${model}/comprehension: ${JSON.stringify(stats)}`);
  } else {
    const key = `${TURN_IDS[turnIndex]}.${attempt}`;
    writeFileSync(join(outDir, `${key}.md`), `${open.reply}\n`);
    meta[key] = stats;
    console.log(`${model}/${format}/${key}: ${JSON.stringify(stats)}, ${open.reply.length} chars`);
  }
  open = null;
}

for (const event of events) {
  if (event.role === "user") {
    if (!PROMPT_STARTS.some((start) => event.text.startsWith(start))) continue; // harness context, not a prompt
    flush();
    if (event.text.startsWith(PROMPT_STARTS[2])) attempt += 1;
    else {
      turnIndex += 1;
      attempt = 1;
    }
    open = { start: event.at, end: event.at, reply: "" };
  } else if (open) {
    open.reply += event.text;
    open.end = event.at;
    if (event.outputTokens !== undefined) Object.assign(open, { outputTokens: event.outputTokens, thinkingTokens: event.thinkingTokens });
  }
}
flush();
if (format !== "comprehension") writeFileSync(join(outDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
