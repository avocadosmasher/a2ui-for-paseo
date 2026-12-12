import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  acknowledgeRpc,
  attachmentAudioRpc,
  attachmentBeginRpc,
  attachmentChunkRpc,
  attachmentFinishRpc,
  attachmentPreviewRpc,
  attachmentRemoveRpc,
  resolveConflictRpc,
  saveDraftRpc,
  seenRpc,
  submitRpc,
  unlockRpc,
} from "./shared/protocol/rpc";
import { beginAttachment, chunkAttachment, finishAttachment, previewAttachment, readAudioPart, removeAttachment } from "./server/attachments/rpc";
import { AttachmentStore, SWEEP_INTERVAL_MS, dataRoot } from "./server/attachments/store";
import { registerDictation } from "./server/dictation/rpc";
import { registerCameraDiag } from "./server/diag/camera-log";
import { registerHooks } from "./server/hooks";
import { registerPromptSettings } from "./server/settings";
import { saveDraft } from "./server/surfaces/drafts";
import { acknowledgeChanges, markSeen, resolveFieldConflict } from "./server/surfaces/review";
import { AnsweredJournal } from "./server/surfaces/answered";
import { SurfaceStore } from "./server/surfaces/store";
import { submitSurface, unlockSurface } from "./server/surfaces/submit";
import { createRenderTool } from "./server/tool/render-tool";
import { getAjv } from "./server/validation/schemas";
import { timePickerSettings } from "./shared/time-picker-settings";

export default function contribute(server: PluginServerContext) {
  getAjv();
  // Answers sent whose row could not be written stay answered across a restart (a note in the plugin's folder).
  const store = new SurfaceStore(new AnsweredJournal(dataRoot()));
  const settings = registerPromptSettings(server);
  // Paseo serves a settings document only if the server registers it.
  server.registerSettings(timePickerSettings);
  const tools = { json: createRenderTool(store, "json"), express: createRenderTool(store, "express") };
  // Files of AttachmentInput and VoiceInput: on this machine only, under the plugin's data folder.
  const files = new AttachmentStore(dataRoot());
  const sweep = () => {
    files.sweep().catch((error) => console.error("[a2ui-for-paseo] could not clean up attachments:", error));
  };
  sweep();
  const sweeper = setInterval(sweep, SWEEP_INTERVAL_MS);
  registerHooks(server, store, tools, settings.source, files);
  server.handle(saveDraftRpc, (input, { paseo }) => saveDraft(store, paseo, input));
  server.handle(submitRpc, (input, { paseo }) => submitSurface(store, paseo, input, files));
  server.handle(unlockRpc, (input, { paseo }) => unlockSurface(store, paseo, input));
  server.handle(seenRpc, (input, { paseo }) => markSeen(store, paseo, input));
  server.handle(acknowledgeRpc, (input, { paseo }) => acknowledgeChanges(store, paseo, input));
  server.handle(resolveConflictRpc, (input, { paseo }) => resolveFieldConflict(store, paseo, input));
  server.handle(attachmentBeginRpc, (input, { paseo }) => beginAttachment(store, files, paseo, input));
  server.handle(attachmentChunkRpc, (input) => chunkAttachment(files, input));
  server.handle(attachmentFinishRpc, (input) => finishAttachment(files, input));
  server.handle(attachmentRemoveRpc, (input) => removeAttachment(files, input));
  server.handle(attachmentPreviewRpc, (input) => previewAttachment(files, input));
  server.handle(attachmentAudioRpc, (input) => readAudioPart(files, input));
  // Voice typing (experimental, off by default): registers its setting, requests and subscription.
  const disposeDictation = registerDictation(server, store, files);
  // DIAG (temporary): the camera's diagnostics trail, `diag/camera.log` under the plugin's data folder.
  registerCameraDiag(server, dataRoot());
  return () => {
    disposeDictation();
    clearInterval(sweeper);
    settings.dispose();
  };
}
