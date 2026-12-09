/** The agent tool: validates A2UI messages (JSON or compiled Express) and renders them as timeline rows. */
import { defineAgentTool, type AgentToolDefinition } from "@getpaseo/plugin/server";
import type { SurfaceMessage } from "../../shared/a2ui/types";
import { errorMessage } from "../../shared/eval/errors";
import { RENDERED_COMPONENT_SET, isRenderedComponent } from "../../shared/protocol/capabilities";
import { expressIssuePath, normalizeMixedCatalogs } from "../formats/express";
import { renderToolInput, toMessages, type PromptFormat } from "../formats/input";
import { RENDER_TOOL_NAME, renderToolDescription } from "../prompt/tool-description";
import { applyAgentBatch, type SurfaceChange } from "../surfaces/agent-updates";
import { clearPasswordsBeforeAgent, surfaceIdsOf } from "../surfaces/passwords";
import { reopenSurface } from "../surfaces/reopen";
import { agentSurfaceMapOf, surfaceMapOf, type SurfaceStore } from "../surfaces/store";
import { formatIssues, validateBatch, type Issue } from "../validation/validate";

function successText(changes: SurfaceChange[], placeholders: string[], warnings: Issue[], notes: Issue[] = []): string {
  const lines = changes.map((change) => {
    if (change.kind === "deleted") return `Deleted surface "${change.surfaceId}".`;
    const verb = change.kind === "created" ? "Rendered" : "Updated";
    const unlock = change.unlocked ? " It was submitted before and is open for input again." : "";
    const note = change.note ? ` ${change.note}` : "";
    return `${verb} surface "${change.surfaceId}" (revision ${change.revision}) in the chat.${unlock}${note}`;
  });
  if (placeholders.length) {
    lines.push(
      `Note: this renderer does not draw ${placeholders.join(", ")} yet; those show as placeholders. Prefer ${[...RENDERED_COMPONENT_SET].join(", ")}.`,
    );
  }
  if (warnings.length) {
    // The form is shown; these parts of it are not (the user sees a warning mark there).
    lines.push(
      `Warning: ${warnings.length === 1 ? "an expression" : "some expressions"} failed with the current data and show as an error mark in the form. Fix with updateComponents or updateDataModel:`,
      formatIssues(warnings),
    );
  }
  if (notes.length) {
    // The form is shown and nothing failed; the data is only not what the component would write.
    lines.push("Note: the form is shown, but data you set is not in the shape the component writes:", formatIssues(notes));
  }
  if (changes.some((change) => change.kind !== "deleted")) {
    lines.push(
      "The user answers by pressing a button in the form; the answer arrives as your next user message. End your turn now unless other work remains; do not poll or wait.",
    );
  }
  return lines.join("\n");
}

const EXPRESS_UPDATE_HINT =
  'To change a form that is already shown, write surface("<its id>") followed only by the changed components and $/path = value lines, without root (or surface("<id>", update=true) when root changes too).';

function rejection(format: PromptFormat | null, issues: Issue[], compiled: unknown[] = []): string {
  if (format === "express") {
    const located = issues.map((issue) => ({ ...issue, path: expressIssuePath(issue.path, compiled) }));
    const lines = [`A2UI Express was rejected; nothing was rendered. Fix these and call ${RENDER_TOOL_NAME} again with the corrected express:`, formatIssues(located)];
    if (issues.some((issue) => issue.message.includes("already exists"))) lines.push(EXPRESS_UPDATE_HINT);
    return lines.join("\n");
  }
  return `A2UI validation failed; nothing was rendered. Fix these and call ${RENDER_TOOL_NAME} again with the corrected messages:\n${formatIssues(issues)}`;
}

/**
 * Builds the tool for one taught format. Both variants accept both input fields and share
 * the same execution; only the description differs.
 */
export function createRenderTool(store: SurfaceStore, format: PromptFormat = "json"): AgentToolDefinition {
  return defineAgentTool({
    name: RENDER_TOOL_NAME,
    title: "Show A2UI form",
    description: renderToolDescription(format),
    input: renderToolInput,
    async execute(input, { agent, paseo }) {
      try {
        if (input.reopen !== undefined) {
          if (input.messages !== undefined || input.express !== undefined) {
            return { isError: true, text: 'Give "reopen" alone: it brings a form back as it is. To change a form, send only the changed values in a separate call.' };
          }
          const surfaceId = input.reopen;
          return await store.run(paseo, agent.id, async (surfaces) => {
            const result = await reopenSurface(paseo, surfaces, surfaceId);
            if (!result.ok) {
              const known = result.known.length ? `Forms in this chat: ${result.known.map((id) => `"${id}"`).join(", ")}.` : "No form has been shown in this chat yet.";
              return { isError: true, text: `There is no form "${surfaceId}" to reopen. ${known}` };
            }
            console.log(`[a2ui-for-paseo] agent ${agent.id}: reopened ${surfaceId} r${result.revision}${result.wasSubmitted ? " (was submitted)" : ""}`);
            return {
              text: `Reopened form "${surfaceId}" at the end of the chat${result.wasSubmitted ? "; it was submitted before and is open for input again" : ""}. Its values are exactly as the user left them; nothing was changed.\nThe user edits it and presses its button; the answer arrives as your next user message. End your turn now unless other work remains; do not poll or wait.`,
            };
          });
        }
        // No await for JSON: the call must reach the serial queue in arrival order.
        const pending = toMessages(input);
        const resolved = pending instanceof Promise ? await pending : pending;
        if (!resolved.ok) {
          console.log(`[a2ui-for-paseo] agent ${agent.id}: rejected ${resolved.format ?? "input"}; first: ${formatIssues(resolved.issues, 1)}`);
          return { isError: true, text: rejection(resolved.format, resolved.issues) };
        }
        const basePath = resolved.format === "express" ? "/compiled" : "/messages";
        return await store.run(paseo, agent.id, async (surfaces) => {
          // First, before anything looks at the forms this call addresses: passwords submitted
          // to them go back to the agent's values (`passwords.ts`).
          await clearPasswordsBeforeAgent(paseo, surfaces, surfaceIdsOf(resolved.messages));
          // Express compiled with both catalogs: an update's catalog stamps are settled here,
          // where the default catalog of the surface it addresses is known.
          const messages = resolved.mixedCatalogs
            ? normalizeMixedCatalogs(resolved.messages, (surfaceId) => surfaces.surfaces.get(surfaceId)?.state.catalogId)
            : resolved.messages;
          // Checked on what will be drawn (the user's edits included); what the result says
          // about data is worded on the agent's own data (`agentSurfaceMapOf`).
          const validation = validateBatch(messages, surfaceMapOf(surfaces), basePath, agentSurfaceMapOf(surfaces));
          if (!validation.result) {
            console.log(`[a2ui-for-paseo] agent ${agent.id}: rejected ${messages.length} ${resolved.format} message(s), ${validation.issues.length} issue(s); first: ${formatIssues(validation.issues, 1)}`);
            return { isError: true, text: rejection(resolved.format, validation.issues, messages) };
          }
          const applied: SurfaceMessage[] = validation.messages ?? (messages as SurfaceMessage[]);
          const changes = await applyAgentBatch(paseo, surfaces, applied, validation.result);
          console.log(`[a2ui-for-paseo] agent ${agent.id} (${resolved.format}): ${changes.map((change) => `${change.kind} ${change.surfaceId} r${change.revision}`).join(", ")}`);
          const placeholders = new Set<string>();
          for (const change of changes) {
            const record = surfaces.surfaces.get(change.surfaceId);
            for (const component of Object.values(record?.state.components ?? {})) {
              // Drawn or not is decided in the catalog the component resolves to, as on the client.
              if (!isRenderedComponent(component, record!.state.catalogId)) placeholders.add(component.component);
            }
          }
          return { text: successText(changes, [...placeholders], validation.warnings, validation.notes) };
        });
      } catch (error) {
        console.error("[a2ui-for-paseo] render failed:", error);
        return { isError: true, text: `Rendering failed: ${errorMessage(error)}` };
      }
    },
  });
}
