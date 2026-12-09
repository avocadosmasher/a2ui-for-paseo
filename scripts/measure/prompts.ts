/** Prompt texts given to the measured models. They embed the exact shipped tool text. */
import { z } from "zod";
import { renderToolInput, type PromptFormat } from "../../server/formats/input";
import { RENDER_TOOL_NAME, renderToolDescription, systemPromptHint } from "../../server/prompt/tool-description";
import { COMPREHENSION, type Turn } from "./tasks";

const NO_TOOLS = "This is a dry run for a text benchmark. Do not call any tools, do not read or write files, and do not ask questions. Reply with text only.";

const REPLY_FORMAT: Record<PromptFormat, string> = {
  json: "Reply with exactly the tool input you would send, as one JSON object in one fenced code block, and nothing else.",
  express:
    'Reply with exactly the value of the "express" field you would send (the program text itself, not wrapped in JSON), in one fenced code block, and nothing else.',
};

/** First turn of a session: the tool as an agent sees it, plus the first task. */
export function firstPrompt(format: PromptFormat, turn: Turn): string {
  return [
    NO_TOOLS,
    "",
    "Assume you have this additional tool, shown exactly as an agent sees it:",
    "",
    `<tool name="${RENDER_TOOL_NAME}">`,
    "<description>",
    renderToolDescription(format),
    "</description>",
    `<input_schema>${JSON.stringify(z.toJSONSchema(renderToolInput))}</input_schema>`,
    "</tool>",
    "",
    `Your system prompt also contains: "${systemPromptHint(format)}"`,
    "",
    `Task: ${turn.task}`,
    "",
    REPLY_FORMAT[format],
  ].join("\n");
}

/** Later turn in the same session. */
export function nextPrompt(format: PromptFormat, turn: Turn): string {
  return [`Next task, same tool, still no tool calls. ${turn.task}`, "", REPLY_FORMAT[format]].join("\n");
}

/** Sent when the real tool code rejected the previous reply (at most two times per turn). */
export function retryPrompt(format: PromptFormat, toolError: string): string {
  return [`The tool returned this error:`, "", toolError, "", `Send the corrected input. ${REPLY_FORMAT[format]}`].join("\n");
}

export function comprehensionPrompt(submitPrompt: string): string {
  return [NO_TOOLS, "", COMPREHENSION.question, "", "<message>", submitPrompt, "</message>"].join("\n");
}
