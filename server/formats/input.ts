/**
 * Tool input formats. The tool always accepts both, whichever one the agent was taught:
 * - `messages`: A2UI v1.0 agent -> renderer messages as JSON,
 * - `express`: an A2UI Express program, compiled on the server (`express.ts`) to the same
 *   message array.
 * Both continue through the same validation and rendering path.
 */
import { z } from "zod";
import { compileExpress } from "./express";
import type { Issue } from "../validation/validate";

/** Which input format the tool description and system prompt hint teach. */
export type PromptFormat = "json" | "express";

export const renderToolInput = z.object({
  messages: z
    .array(z.record(z.string(), z.unknown()))
    .optional()
    .describe("A2UI v1.0 messages as JSON. Give this or express."),
  express: z.string().optional().describe("A2UI Express program text. Give this or messages."),
  reopen: z
    .string()
    .optional()
    .describe("surfaceId of a form already shown: opens it for input again at the end of the chat, values untouched. Give this alone."),
});

export type RenderToolInput = z.output<typeof renderToolInput>;

export type ResolvedInput =
  | {
      ok: true;
      format: PromptFormat;
      messages: unknown[];
      /** Express compiled with both catalogs: see `normalizeMixedCatalogs` in `express.ts`. */
      mixedCatalogs?: boolean;
    }
  | { ok: false; format: PromptFormat | null; issues: Issue[] };

/**
 * Converts the tool input to A2UI messages, compiling Express when given.
 * JSON input resolves synchronously so that a JSON call joins the agent's serial queue in
 * arrival order; only Express (which has to be compiled) returns a promise.
 */
export function toMessages(input: RenderToolInput): ResolvedInput | Promise<ResolvedInput> {
  const hasMessages = input.messages !== undefined;
  const hasExpress = input.express !== undefined;
  if (hasMessages && hasExpress) {
    return { ok: false, format: null, issues: [{ path: "/", message: 'give either "messages" (JSON) or "express", not both' }] };
  }
  if (hasExpress) {
    return compileExpress(input.express!).then(
      (compiled): ResolvedInput =>
        compiled.ok
          ? { ok: true, format: "express", messages: compiled.messages, ...(compiled.mixedCatalogs ? { mixedCatalogs: true } : {}) }
          : { ok: false, format: "express", issues: compiled.issues },
    );
  }
  if (!hasMessages) {
    return { ok: false, format: null, issues: [{ path: "/", message: 'give "messages" (A2UI v1.0 JSON messages) or "express" (an A2UI Express program)' }] };
  }
  if (input.messages!.length === 0) return { ok: false, format: "json", issues: [{ path: "/messages", message: "send at least one message" }] };
  return { ok: true, format: "json", messages: input.messages! };
}
