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
import { AUDIO_PART_BYTES } from "../attachments";
import { MAX_ID_CHARS, MAX_UPLOAD_BYTES, attachmentIdSchema, attachmentRefSchema, boundedId } from "./rpc";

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

/** The field a dictation belongs to (`DictationPlace`): held dictations are listed by it. */
const placeSchema = z.object({ agentId: boundedId, surfaceId: boundedId, path: z.string().max(MAX_ID_CHARS) });

export const dictationTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), place: placeSchema.optional() }),
  z.object({
    kind: z.literal("voice"),
    agentId: boundedId,
    surfaceId: boundedId,
    componentId: boundedId,
    /** Ignored by the daemon side, which takes the length from the form's own `VoiceInput` (kept for older devices). */
    maxSeconds: z.number().int().min(1).max(600),
    /** False: record without speech recognition (voice typing off here); missing: words are wanted. */
    transcribe: z.boolean().optional(),
    place: placeSchema.optional(),
  }),
]);

/**
 * What a new dictation continues ("Continue recording"): a held dictation (its id), or a
 * `VoiceInput` recording the field holds (its attachment id). See `ContinueFrom`.
 */
const continueFromSchema = z.union([z.object({ held: sessionId }), z.object({ ref: attachmentIdSchema })]);

export const dictationStartRpc = defineRpc({
  name: "dictation.start",
  input: z.object({ sessionId, target: dictationTargetSchema, continueFrom: continueFromSchema.optional() }),
  output: resultSchema,
});

export const dictationChunkRpc = defineRpc({
  name: "dictation.chunk",
  input: z.instanceof(Uint8Array),
  output: resultSchema,
});

/** The highest chunk number: the chunk header carries at most 7 digits (`decodeChunk`). */
export const MAX_CHUNK_SEQ = 9_999_999;

/**
 * `finalSeq`: the number of the last chunk sent, -1 when none was. `hold`: the recording was
 * interrupted (its field closed, the app went to the background): what was heard is recognized
 * and kept as `held` until the device resolves it (`dictation.resolve`), never handed over as done.
 * `review`: held because the user stopped it (a text field's review step), not interrupted.
 */
export const dictationFinishRpc = defineRpc({
  name: "dictation.finish",
  input: z.object({ sessionId, finalSeq: z.number().int().min(-1).max(MAX_CHUNK_SEQ), hold: z.boolean().optional(), review: z.boolean().optional() }),
  output: resultSchema,
});

/** The user's choice on a held dictation: `use` (the device puts it in) or not (thrown away; a stored recording is deleted). */
export const dictationResolveRpc = defineRpc({
  name: "dictation.resolve",
  input: z.object({ sessionId, use: z.boolean() }),
  output: resultSchema,
});

const heldRefSchema = attachmentRefSchema.extend({ transcript: z.string().optional() });

/** The held dictations of one form, for a device that started again (the app was ended meanwhile). */
export const dictationHeldRpc = defineRpc({
  name: "dictation.held",
  input: z.object({ agentId: boundedId, surfaceId: boundedId }),
  output: z.object({
    held: z.array(
      z.object({
        sessionId,
        kind: z.enum(["text", "voice"]),
        path: z.string(),
        text: z.string(),
        ref: heldRefSchema.optional(),
        durationMs: z.number().int().nonnegative().optional(),
        review: z.boolean().optional(),
      }),
    ),
  }),
});

/**
 * The audio of a text dictation held or waiting for review, as a WAV file in parts (like
 * `attachment.audio`): only while it is held, only for the form it was made in. `missing`: no such
 * held dictation of this form; `gone`: its audio is no longer kept (memory bound, plugin restart);
 * `range`: an offset beyond its end.
 */
export const dictationAudioRpc = defineRpc({
  name: "dictation.audio",
  input: z.object({ sessionId, agentId: boundedId, surfaceId: boundedId, offset: z.number().int().nonnegative().max(MAX_UPLOAD_BYTES), length: z.number().int().positive().max(AUDIO_PART_BYTES) }),
  output: z.object({
    ok: z.boolean(),
    size: z.number().int().nonnegative().optional(),
    mimeType: z.string().optional(),
    data: z.string().optional(),
    reason: z.enum(["missing", "gone", "range"]).optional(),
  }),
});
export type DictationAudioResult = z.infer<typeof dictationAudioRpc.output>;
export type HeldDictation = z.infer<typeof dictationHeldRpc.output>["held"][number];

export const dictationCancelRpc = defineRpc({
  name: "dictation.cancel",
  input: z.object({ sessionId }),
  output: resultSchema,
});

export const dictationEvents = defineSubscription({
  name: "dictation.events",
  input: z.object({ sessionId }),
  event: z.object({
    state: z.enum(["listening", "transcribing", "done", "failed", "held"]),
    text: z.string(),
    ref: heldRefSchema.optional(),
    reason: z.string().optional(),
    detail: z.string().optional(),
    durationMs: z.number().int().nonnegative().optional(),
    review: z.boolean().optional(),
  }),
});
