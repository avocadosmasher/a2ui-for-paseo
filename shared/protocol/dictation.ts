/**
 * The requests and the subscription of voice typing (see "Voice typing" in ARCHITECTURE.md).
 * A device asks whether it is available (`dictation.status`), starts a dictation with an id it
 * chose (`dictation.start`), sends 16 kHz 16-bit mono PCM in numbered chunks
 * (`dictation.chunk`: the whole input is binary, framed by `encodeChunk` with the dictation's id
 * and the chunk's number, like an upload), and ends it (`dictation.finish`, or
 * `dictation.cancel`). What was heard comes as whole snapshots on `dictation.events`.
 */
import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { attachmentRefSchema, boundedId } from "./rpc";

const sessionId = z.string().regex(/^[0-9a-f]{24}$/);

const resultSchema = z.object({
  ok: z.boolean(),
  /** `DictationReason` (a string, so a newer daemon side may send more). */
  reason: z.string().optional(),
  /** Text that belongs to the reason and is not the plugin's wording (the daemon's message, a model id). */
  detail: z.string().optional(),
});
export type DictationRpcResult = z.infer<typeof resultSchema>;

export const dictationStatusRpc = defineRpc({
  name: "dictation.status",
  input: z.object({}),
  output: z.object({ available: z.boolean(), reason: z.string().optional(), detail: z.string().optional() }),
});

export const dictationTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text") }),
  z.object({
    kind: z.literal("voice"),
    agentId: boundedId,
    surfaceId: boundedId,
    componentId: boundedId,
    /** Ignored by the daemon side, which takes the length from the form's own `VoiceInput` (kept for older devices). */
    maxSeconds: z.number().int().min(1).max(600),
  }),
]);

export const dictationStartRpc = defineRpc({
  name: "dictation.start",
  input: z.object({ sessionId, target: dictationTargetSchema }),
  output: resultSchema,
});

export const dictationChunkRpc = defineRpc({
  name: "dictation.chunk",
  input: z.instanceof(Uint8Array),
  output: resultSchema,
});

/** The highest chunk number: the chunk header carries at most 7 digits (`decodeChunk`). */
export const MAX_CHUNK_SEQ = 9_999_999;

/** `finalSeq`: the number of the last chunk sent, -1 when none was. */
export const dictationFinishRpc = defineRpc({
  name: "dictation.finish",
  input: z.object({ sessionId, finalSeq: z.number().int().min(-1).max(MAX_CHUNK_SEQ) }),
  output: resultSchema,
});

export const dictationCancelRpc = defineRpc({
  name: "dictation.cancel",
  input: z.object({ sessionId }),
  output: resultSchema,
});

export const dictationEvents = defineSubscription({
  name: "dictation.events",
  input: z.object({ sessionId }),
  event: z.object({
    state: z.enum(["listening", "transcribing", "done", "failed"]),
    text: z.string(),
    ref: attachmentRefSchema.extend({ transcript: z.string().optional() }).optional(),
    reason: z.string().optional(),
    detail: z.string().optional(),
  }),
});
