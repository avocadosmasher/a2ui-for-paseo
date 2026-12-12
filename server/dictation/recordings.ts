/**
 * Where a `VoiceInput` recording made with voice typing goes: the form's attachment store, as a
 * WAV file of the PCM the device streamed, with the transcript in its `meta.json`. The same rules
 * as an upload (`../attachments/rpc.ts`): the form exists and is open, the component is a
 * `VoiceInput` of it, the file within the size limit and the form's total. Checked before the
 * recording starts and again when it is saved (the form may have been submitted meanwhile).
 */
import { isVoiceInput } from "../../shared/a2ui/catalogs";
import { MAX_SURFACE_BYTES, voiceRefusal, voiceSeconds, type AttachmentRef } from "../../shared/attachments";
import { pcmOfWav } from "../../shared/pcm";
import { AttachmentError, type AttachmentStore } from "../attachments/store";
import type { PaseoApi } from "../surfaces/record";
import type { SurfaceStore } from "../surfaces/store";
import { DictationFailure } from "./engine";
import type { RecordingCheck, RecordingSink, VoiceTarget } from "./sessions";

/** `voice-2026-12-12-153012.wav`, from this computer's clock. */
export function recordingName(at: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `voice-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.wav`;
}

export function recordingSink(surfaces: SurfaceStore, paseo: PaseoApi, files: AttachmentStore): RecordingSink {
  const check = (target: VoiceTarget): Promise<RecordingCheck> =>
    surfaces.run(paseo, target.agentId, async (agent): Promise<RecordingCheck> => {
      const record = agent.surfaces.get(target.surfaceId);
      if (!record) return { ok: false, problem: { reason: "not_stored", detail: "This form no longer exists." } };
      if (record.status !== "open") return { ok: false, problem: { reason: "not_stored", detail: "This form was submitted." } };
      const component = record.state.components[target.componentId];
      if (!component || !isVoiceInput(component, record.state.catalogId)) return { ok: false, problem: { reason: "not_stored", detail: "This form has no such voice field (the agent may have changed it)." } };
      // The length the form allows, read here: the device's `maxSeconds` is not trusted.
      return { ok: true, maxSeconds: voiceSeconds(component) };
    });
  return {
    check,
    async save(target, wav, durationMs, transcript): Promise<AttachmentRef> {
      const checked = await check(target);
      if (!checked.ok) throw new DictationFailure(checked.problem);
      const tooBig = voiceRefusal({ mimeType: "audio/wav", size: wav.length });
      if (tooBig) throw new DictationFailure({ reason: "not_stored", detail: "The recording is larger than a voice field takes." });
      try {
        const ref = await files.saveFile(
          { agentId: target.agentId, surfaceId: target.surfaceId, name: recordingName(new Date()), mimeType: "audio/wav", size: wav.length, kind: "audio", durationMs },
          wav,
          MAX_SURFACE_BYTES,
          transcript,
        );
        console.log(`[a2ui-for-paseo] agent ${target.agentId}: stored a voice-typed recording ${ref.id} (${wav.length} bytes${transcript === null ? ", no transcript" : ""}) for ${target.surfaceId}`);
        return ref;
      } catch (error) {
        if (error instanceof AttachmentError) throw new DictationFailure({ reason: "not_stored", detail: error.message });
        throw error;
      }
    },
    async remove(target, id): Promise<void> {
      await files.remove(target.agentId, target.surfaceId, id);
    },
    async read(target, id) {
      // Only an id this store gave for this agent and form, only audio, only a WAV of voice typing's format.
      const stored = await files.lookup(target.agentId, target.surfaceId, id);
      if (!stored || stored.meta.kind !== "audio") return null;
      const pcm = pcmOfWav(await files.bytesOf(stored));
      return pcm ? { pcm: pcm.slice(), transcript: typeof stored.meta.transcript === "string" ? stored.meta.transcript : null } : null;
    },
  };
}
