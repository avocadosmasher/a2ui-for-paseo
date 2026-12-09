/** Server side of the plugin settings: keeps the values the hooks need (taught format, sub-agent mode) readable. */
import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  DEFAULT_PROMPT_FORMAT,
  DEFAULT_SUB_AGENT_MODE,
  promptSettings,
  type PromptFormatSetting,
  type PromptValues,
  type SubAgentMode,
} from "../shared/settings";
import { preloadExpressCompiler } from "./formats/express";

/** Longest a session open waits for the first settings read before using the cached value. */
const FIRST_READ_WAIT_MS = 2000;

/** The settings the `agent.open.before` hook reads. */
export interface PromptSettingsValues {
  format: PromptFormatSetting;
  subAgents: SubAgentMode;
}

export interface PromptSettingsSource {
  /** The settings to apply to the agent whose session opens now. */
  current(): Promise<PromptSettingsValues>;
}

/** Fixed settings, for tests and as a fallback. */
export function fixedPromptSettings(values: Partial<PromptSettingsValues> = {}): PromptSettingsSource {
  const fixed = { format: DEFAULT_PROMPT_FORMAT, subAgents: DEFAULT_SUB_AGENT_MODE, ...values };
  return { current: async () => ({ ...fixed }) };
}

/**
 * Registers the settings document and caches its value. A change reaches agents whose
 * session opens after it (new agents, and existing ones when Paseo reopens their session,
 * e.g. after a plugin reload). Sessions already open keep the text they were given; the tool
 * accepts both formats, so they keep working.
 */
export function registerPromptSettings(server: PluginServerContext): { source: PromptSettingsSource; dispose(): void } {
  const settings = server.registerSettings(promptSettings);
  let current: PromptSettingsValues = { format: DEFAULT_PROMPT_FORMAT, subAgents: DEFAULT_SUB_AGENT_MODE };
  const apply = (next: PromptValues) => {
    if (next.format !== current.format) console.log(`[a2ui-for-paseo] taught input format: ${next.format}`);
    if (next.subAgents !== current.subAgents) console.log(`[a2ui-for-paseo] agents started by another agent: ${next.subAgents}`);
    current = { format: next.format, subAgents: next.subAgents };
    if (current.format === "express") preloadExpressCompiler();
  };
  const loaded = settings
    .read()
    .then((state) => {
      if (state.status === "ready") apply(state.values);
      else console.error(`[a2ui-for-paseo] settings are invalid (${state.error}); using the defaults`);
    })
    .catch((error) => console.error("[a2ui-for-paseo] could not read settings:", error));
  const unsubscribe = settings.subscribe((state) => {
    if (state.status === "ready") apply(state.values);
  });
  return {
    source: {
      async current() {
        // Session opens wait on this hook (30 s limit): never let a slow settings read block them.
        await Promise.race([loaded, new Promise<void>((resolve) => setTimeout(() => resolve(), FIRST_READ_WAIT_MS))]);
        return { ...current };
      },
    },
    dispose: () => {
      void unsubscribe();
    },
  };
}
