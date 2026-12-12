/**
 * Voice typing on the plugin's server: the setting, the requests and the subscription of
 * `shared/protocol/dictation.ts`, the sessions (`./sessions.ts`) and Paseo's dictation
 * (`./daemon-link.ts`). Nothing runs and no connection to the daemon is opened until a device
 * asks while the setting is on.
 */
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { dictationAudioRpc, dictationCancelRpc, dictationChunkRpc, dictationEvents, dictationFinishRpc, dictationHeldRpc, dictationResolveRpc, dictationStartRpc, dictationStatusRpc } from "../../shared/protocol/dictation";
import { voiceTypingSettings } from "../../shared/voice-typing-settings";
import type { AttachmentStore } from "../attachments/store";
import type { SurfaceStore } from "../surfaces/store";
import { DaemonDictation } from "./daemon-link";
import { recordingSink } from "./recordings";
import { DictationSessions } from "./sessions";

const SWEEP_MS = 15_000;
/** Longest a request waits for the first settings read. */
const FIRST_READ_WAIT_MS = 2000;

export function registerDictation(server: PluginServerContext, surfaces: SurfaceStore, files: AttachmentStore): () => void {
  // Paseo serves a settings document only if the server registers it.
  const settings = server.registerSettings(voiceTypingSettings);
  let enabled = false;
  const loaded = settings
    .read()
    .then((state) => {
      if (state.status === "ready") enabled = state.values.enabled;
    })
    .catch((error) => console.error("[a2ui-for-paseo] could not read the voice typing setting:", error));
  const unsubscribe = settings.subscribe((state) => {
    if (state.status !== "ready" || state.values.enabled === enabled) return;
    enabled = state.values.enabled;
    console.log(`[a2ui-for-paseo] voice typing: ${enabled ? "on" : "off"}`);
  });
  const settled = () => Promise.race([loaded, new Promise<void>((resolve) => setTimeout(() => resolve(), FIRST_READ_WAIT_MS))]);

  const engine = new DaemonDictation();
  const sessions = new DictationSessions(engine, () => enabled);
  const sweeper = setInterval(() => sessions.sweep(), SWEEP_MS);

  server.handle(dictationStatusRpc, async () => {
    await settled();
    return sessions.availability();
  });
  server.handle(dictationStartRpc, async (input, { paseo }) => {
    await settled();
    return sessions.start(input.sessionId, input.target, input.target.kind === "voice" ? recordingSink(surfaces, paseo, files) : undefined, input.continueFrom);
  });
  server.handle(dictationChunkRpc, (input) => sessions.chunk(input));
  server.handle(dictationFinishRpc, (input) => sessions.finish(input.sessionId, input.finalSeq, input.hold === true, input.review === true));
  server.handle(dictationResolveRpc, (input) => sessions.resolve(input.sessionId, input.use));
  server.handle(dictationHeldRpc, (input) => ({ held: sessions.heldOf(input.agentId, input.surfaceId) }));
  server.handle(dictationAudioRpc, (input) => sessions.heldAudio(input.sessionId, { agentId: input.agentId, surfaceId: input.surfaceId }, input.offset, input.length));
  server.handle(dictationCancelRpc, (input) => {
    sessions.cancel(input.sessionId);
    return { ok: true };
  });
  server.handle(dictationEvents, (input, { push, signal }) => {
    const stop = sessions.watch(input.sessionId, (snapshot) => {
      push(snapshot).catch(() => undefined);
    });
    signal.addEventListener("abort", () => stop(), { once: true });
  });

  return () => {
    clearInterval(sweeper);
    void unsubscribe();
    sessions.dispose();
    engine.close();
  };
}
