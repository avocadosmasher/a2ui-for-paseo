/**
 * The upload requests (`attachment.begin`, `.chunk`, `.finish`, `.remove`). A device uploads a
 * file in chunks of `CHUNK_BYTES`, then writes the reference `finish` returns into the field's
 * value like any other edit (draft, conflict and change tracking are those of that one path).
 */
import type { RpcInput } from "@getpaseo/plugin";
import { isAttachmentInput, isVoiceInput } from "../../shared/a2ui/catalogs";
import { AUDIO_PART_BYTES, MAX_ATTACHMENT_BYTES, MAX_SURFACE_BYTES, attachRefusal, attachmentLimits, bytesToBase64, formatBytes, kindOfMime, mimeOfName, voiceRefusal, type AttachRefusal } from "../../shared/attachments";
import type { attachmentAudioRpc, attachmentBeginRpc, attachmentFinishRpc, attachmentPreviewRpc, attachmentRemoveRpc, AudioRpcResult, PreviewRpcResult, UploadRpcResult } from "../../shared/protocol/rpc";
import type { PaseoApi } from "../surfaces/record";
import type { SurfaceStore } from "../surfaces/store";
import { AttachmentError, type AttachmentStore } from "./store";

function failure(error: unknown): UploadRpcResult {
  if (error instanceof AttachmentError) return { ok: false, code: error.code, reason: error.reason, error: error.message };
  console.error("[a2ui-for-paseo] attachment request failed:", error);
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, code: "invalid", detail: message, error: `The daemon could not store the file: ${message}` };
}

function refused(refusal: AttachRefusal, name: string): UploadRpcResult {
  switch (refusal.why) {
    case "type":
      return { ok: false, code: "invalid", reason: "attachment_type", detail: name, error: `"${name}" is not a type this field takes.` };
    case "size":
      return { ok: false, code: "invalid", reason: "attachment_size", detail: formatBytes(refusal.maxBytes), error: `"${name}" is larger than ${formatBytes(refusal.maxBytes)}.` };
    case "count":
      return { ok: false, code: "invalid", reason: "attachment_count", detail: String(refusal.maxCount), error: `This field holds at most ${refusal.maxCount} files.` };
    case "empty":
      return { ok: false, code: "invalid", reason: "attachment_size", detail: name, error: `"${name}" is empty.` };
  }
}

export async function beginAttachment(surfaces: SurfaceStore, files: AttachmentStore, paseo: PaseoApi, input: RpcInput<typeof attachmentBeginRpc>): Promise<UploadRpcResult> {
  const checked = await surfaces.run(paseo, input.agentId, async (agent): Promise<UploadRpcResult | null> => {
    const record = agent.surfaces.get(input.surfaceId);
    if (!record) return { ok: false, code: "not_found", error: "This form no longer exists." };
    if (record.status !== "open") return { ok: false, code: "locked", error: "This form was submitted; edit it again to attach files." };
    const component = record.state.components[input.componentId];
    const voice = component ? isVoiceInput(component, record.state.catalogId) : false;
    if (!component || (!voice && !isAttachmentInput(component, record.state.catalogId))) {
      return { ok: false, code: "invalid", reason: "no_field", error: "This form has no such attachment field (the agent may have changed it)." };
    }
    // The daemon's own reading of the type and kind; the device's word is only a fallback.
    const mimeType = mimeOfName(input.name, input.mimeType);
    const file = { mimeType, size: input.size, kind: kindOfMime(mimeType) };
    const why = voice ? voiceRefusal(file) : attachRefusal(file, attachmentLimits(component), 0);
    return why ? refused(why, input.name) : null;
  });
  if (checked) return checked;
  try {
    const mimeType = mimeOfName(input.name, input.mimeType);
    const id = await files.begin(
      {
        agentId: input.agentId,
        surfaceId: input.surfaceId,
        name: input.name.trim() || "file",
        mimeType,
        size: input.size,
        kind: kindOfMime(mimeType),
        ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      },
      MAX_SURFACE_BYTES,
    );
    return { ok: true, id };
  } catch (error) {
    return failure(error);
  }
}

export async function chunkAttachment(files: AttachmentStore, bytes: Uint8Array): Promise<UploadRpcResult> {
  try {
    return { ok: true, received: await files.chunk(bytes) };
  } catch (error) {
    return failure(error);
  }
}

export async function finishAttachment(files: AttachmentStore, input: RpcInput<typeof attachmentFinishRpc>): Promise<UploadRpcResult> {
  try {
    const ref = await files.finish(input.agentId, input.surfaceId, input.id);
    console.log(`[a2ui-for-paseo] agent ${input.agentId}: stored attachment ${ref.id} (${ref.mimeType}, ${ref.size} bytes) for ${input.surfaceId}`);
    return { ok: true, id: ref.id, ref };
  } catch (error) {
    return failure(error);
  }
}

export async function removeAttachment(files: AttachmentStore, input: RpcInput<typeof attachmentRemoveRpc>): Promise<UploadRpcResult> {
  try {
    const outcome = await files.remove(input.agentId, input.surfaceId, input.id);
    return { ok: true, id: input.id, reason: outcome };
  } catch (error) {
    return failure(error);
  }
}

/**
 * The largest stored image handed back for a thumbnail. A device downscales a photo to 2000 px
 * (JPEG) before uploading it, which is well under this; a larger image (an original file from the
 * file picker) keeps its icon. The plugin has no image decoder on the daemon, so it cannot make
 * a smaller copy itself.
 */
export const PREVIEW_MAX_BYTES = 1536 * 1024;

/**
 * A stored image of this form for a thumbnail on any device (`attachment.preview`): only an id
 * the store gave for this agent and form (`lookup`), only bytes that are an image
 * (`sniffImageType`), and only up to `PREVIEW_MAX_BYTES`.
 */
/**
 * A part of a stored recording of this form, to play it on any device (`attachment.audio`): only an
 * id the store gave for this agent and form (`lookup`), only audio, at most a recording's size.
 */
export async function readAudioPart(files: AttachmentStore, input: RpcInput<typeof attachmentAudioRpc>): Promise<AudioRpcResult> {
  const stored = await files.lookup(input.agentId, input.surfaceId, input.id);
  if (!stored) return { ok: false, reason: "missing" };
  if (stored.meta.kind !== "audio" || !stored.meta.mimeType.startsWith("audio/")) return { ok: false, reason: "not_audio" };
  if (stored.meta.size > MAX_ATTACHMENT_BYTES) return { ok: false, reason: "too_large" };
  if (input.offset > stored.meta.size) return { ok: false, reason: "range" };
  const bytes = await files.readPart(stored, input.offset, Math.min(input.length, AUDIO_PART_BYTES));
  return { ok: true, size: stored.meta.size, mimeType: stored.meta.mimeType, data: bytesToBase64(bytes) };
}

export async function previewAttachment(files: AttachmentStore, input: RpcInput<typeof attachmentPreviewRpc>): Promise<PreviewRpcResult> {
  const stored = await files.lookup(input.agentId, input.surfaceId, input.id);
  if (!stored) return { ok: false, reason: "missing" };
  if (stored.meta.size > PREVIEW_MAX_BYTES) return { ok: false, reason: "too_large" };
  const image = await files.imageData(stored);
  if (!image) return { ok: false, reason: "not_image" };
  return { ok: true, mimeType: image.mimeType, data: image.data };
}
