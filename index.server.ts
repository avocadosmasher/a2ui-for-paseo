import type { PluginServerContext } from "@getpaseo/plugin/server";
import { acknowledgeRpc, resolveConflictRpc, saveDraftRpc, seenRpc, submitRpc, unlockRpc } from "./shared/protocol/rpc";
import { registerHooks } from "./server/hooks";
import { registerPromptSettings } from "./server/settings";
import { saveDraft } from "./server/surfaces/drafts";
import { acknowledgeChanges, markSeen, resolveFieldConflict } from "./server/surfaces/review";
import { SurfaceStore } from "./server/surfaces/store";
import { submitSurface, unlockSurface } from "./server/surfaces/submit";
import { createRenderTool } from "./server/tool/render-tool";
import { getAjv } from "./server/validation/schemas";
import { timePickerTrialSettings } from "./shared/time-picker-trial";

export default function contribute(server: PluginServerContext) {
  getAjv();
  const store = new SurfaceStore();
  const settings = registerPromptSettings(server);
  // TRIAL: Paseo serves a settings document only if the server registers it.
  server.registerSettings(timePickerTrialSettings);
  const tools = { json: createRenderTool(store, "json"), express: createRenderTool(store, "express") };
  registerHooks(server, store, tools, settings.source);
  server.handle(saveDraftRpc, (input, { paseo }) => saveDraft(store, paseo, input));
  server.handle(submitRpc, (input, { paseo }) => submitSurface(store, paseo, input));
  server.handle(unlockRpc, (input, { paseo }) => unlockSurface(store, paseo, input));
  server.handle(seenRpc, (input, { paseo }) => markSeen(store, paseo, input));
  server.handle(acknowledgeRpc, (input, { paseo }) => acknowledgeChanges(store, paseo, input));
  server.handle(resolveConflictRpc, (input, { paseo }) => resolveFieldConflict(store, paseo, input));
  return () => {
    settings.dispose();
  };
}
