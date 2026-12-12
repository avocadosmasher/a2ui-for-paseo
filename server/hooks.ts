/** Lifecycle hooks: attach the tool to interactive agents and settle rows when turns end. */
import type { AgentToolDefinition, PluginServerContext } from "@getpaseo/plugin/server";
import type { AttachmentStore } from "./attachments/store";
import type { PromptFormat } from "./formats/input";
import { systemPromptHint } from "./prompt/tool-description";
import type { PromptSettingsSource } from "./settings";
import type { SurfaceStore } from "./surfaces/store";
import { moveBelowReply } from "./surfaces/timeline-sync";

/** `a2ui-for-paseo/enabled=false` turns the plugin off for an agent; `=true` gives a sub-agent the tool. */
export const OPT_OUT_LABEL = "a2ui-for-paseo/enabled";

/**
 * The label Paseo puts on an agent that another agent created: the parent's id
 * (`PARENT_AGENT_ID_LABEL` of `@getpaseo/protocol/agent-labels`; a test compares them). The
 * plugin SDK documents the parent only as `parentAgentId` of the agent in event hooks, which
 * the daemon reads from this label; the `agent.open.before` request carries the labels but no
 * `parentAgentId`, and on creation the agent record does not exist yet when the hook runs.
 */
export const PARENT_AGENT_LABEL = "paseo.parent-agent-id";

/** Whether another agent started this one (read as `getParentAgentIdFromLabels` reads it). */
export function startedByAgent(labels: Readonly<Record<string, string>>): boolean {
  const parent = labels[PARENT_AGENT_LABEL];
  return typeof parent === "string" && parent.trim() !== "";
}

/**
 * `tools` holds one definition per taught format (same name and behaviour, different
 * description); the current setting picks the one attached when a session opens.
 *
 * Which agents get the tool: `a2ui-for-paseo/enabled=false` none; a top-level agent always;
 * an agent another agent started only when the setting `subAgents` is `hint` or the agent is
 * labelled `a2ui-for-paseo/enabled=true`. Such an agent's hint ends with `SUB_AGENT_RULE`. A
 * Claude agent's hint names the tool as Claude Code lists it (`CLAUDE_HINT_SUFFIX`).
 */
export function registerHooks(
  server: PluginServerContext,
  store: SurfaceStore,
  tools: Record<PromptFormat, AgentToolDefinition>,
  promptSettings: PromptSettingsSource,
  /** The files of attachment fields: an archived agent's go with it. */
  attachments?: AttachmentStore,
): void {
  server.addHook("agent.open.before", async ({ request }) => {
    if (request.background || request.purpose !== "interactive") return undefined;
    if (request.labels[OPT_OUT_LABEL] === "false") return undefined;
    const { format, subAgents } = await promptSettings.current();
    const subAgent = startedByAgent(request.labels);
    // A sub-agent gets nothing, like an opted-out agent, unless the setting or its own label asks for the tool.
    if (subAgent && subAgents === "noTool" && request.labels[OPT_OUT_LABEL] !== "true") return undefined;
    const hint = systemPromptHint(format, { subAgent, provider: request.provider });
    return {
      ...request,
      tools: [...request.tools, tools[format]],
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), hint],
    };
  });

  server.addHook("agent.turn.after", async ({ agent }, { paseo }) => {
    // An agent that is loaded and has nothing changed needs no work. An agent that is not
    // loaded is read back from its timeline first (once per plugin start): the plugin or the
    // daemon may have restarted in the middle of the turn that created or changed a form,
    // and the row says so (`inTurn`), so the form still moves below the reply.
    const loaded = store.peek(agent.id);
    if (loaded && ![...loaded.surfaces.values()].some((record) => record.changedInTurn)) return;
    await store.run(paseo, agent.id, async (surfaces) => {
      for (const record of surfaces.surfaces.values()) {
        if (!record.changedInTurn) continue;
        try {
          await moveBelowReply(paseo, record, surfaces);
        } catch (error) {
          console.error(`[a2ui-for-paseo] could not move surface ${record.state.surfaceId} below the reply:`, error);
        }
      }
    });
  });

  server.addHook("agent.archive.after", async ({ agent }) => {
    store.forget(agent.id);
    await store.journal?.removeAgent(agent.id).catch((error) => console.error(`[a2ui-for-paseo] could not remove the answered notes of agent ${agent.id}:`, error));
    await attachments?.removeAgent(agent.id).catch((error) => console.error(`[a2ui-for-paseo] could not remove the attachments of agent ${agent.id}:`, error));
  });
}
