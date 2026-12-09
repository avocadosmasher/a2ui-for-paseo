/** Plugin settings, stored on the daemon host and shared by every connected app. */
import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const PROMPT_FORMATS = ["json", "express"] as const;
export type PromptFormatSetting = (typeof PROMPT_FORMATS)[number];

/** Default taught format; see ARCHITECTURE.md ("Prompt format") for the measurement behind it. */
export const DEFAULT_PROMPT_FORMAT: PromptFormatSetting = "json";

/**
 * What an agent that another agent started gets (see ARCHITECTURE.md, "Sub-agents"):
 * `noTool` neither the tool nor the system prompt paragraph, like an opted-out agent;
 * `hint` the tool, the paragraph and the sentence asking it to use a form only when told to.
 */
export const SUB_AGENT_MODES = ["noTool", "hint"] as const;
export type SubAgentMode = (typeof SUB_AGENT_MODES)[number];

/** The plugin must never disturb orchestration, so a sub-agent gets nothing unless asked for. */
export const DEFAULT_SUB_AGENT_MODE: SubAgentMode = "noTool";

/**
 * `version` stays 1 on purpose: adding a field with a default needs no migration, because a
 * stored document that lacks it parses with the default (`schema.parse({ format })`), and a
 * document written by this version still carries version 1 for an older plugin build to read.
 */
export const promptSettings = defineSettings({
  id: "prompt",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Which format the tool description and system prompt teach. The tool accepts both. */
    format: z.enum(PROMPT_FORMATS).default(DEFAULT_PROMPT_FORMAT),
    /** What agents started by another agent get. The label `a2ui-for-paseo/enabled` overrides it per agent. */
    subAgents: z.enum(SUB_AGENT_MODES).default(DEFAULT_SUB_AGENT_MODE),
  }),
});

export type PromptValues = z.infer<typeof promptSettings.schema>;
