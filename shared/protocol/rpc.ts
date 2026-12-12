/** Client -> server RPC contracts. */
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { ATTACHMENT_ID, AUDIO_PART_BYTES } from "../attachments";

/**
 * One user edit: write `value` at the JSON Pointer `path` of the surface data model.
 * `base` is the value the client showed at `path` before the user's first edit of it (the
 * row value; `{}` when there was none). The server uses it to notice an agent change that
 * crossed the edit in flight, which then becomes a conflict instead of being overwritten.
 *
 * `masked: true` says that the edit comes from an `obscured` input (a password field). It is
 * about display only: wherever the server would word the value as text for the user (a
 * notice, the change log, the conflict list) it uses the hidden token instead. It does not
 * change what is validated or stored as the value. It is optional, so a request of an older
 * device (without it) is read as before.
 */
export const draftOpSchema = z.object({
  path: z.string(),
  value: z.unknown(),
  base: z.object({ value: z.unknown().optional() }).optional(),
  masked: z.boolean().optional(),
});
export type DraftOp = z.infer<typeof draftOpSchema>;

const surfaceRef = {
  agentId: z.string().min(1),
  surfaceId: z.string().min(1),
};

/** Edits since the last save; `seq` is the client's latest edit number. */
const draftFields = {
  clientId: z.string().min(1).max(512),
  seq: z.number().int().nonnegative(),
  ops: z.array(draftOpSchema),
};

export const RESULT_CODES = [
  "not_found",
  "locked",
  /** The agent changed the form after the revision the client named; nothing was sent. */
  "stale",
  /** Unacknowledged agent changes or unresolved conflicts block the submit. */
  "review",
  "checks",
  "invalid",
  "too_large",
  "send_failed",
] as const;

/**
 * What exactly was refused, where `code` alone does not say it. A device words the refusal
 * in its own language from `code` and `reason` (`client/state/rpc-message.ts`); a reason it
 * does not know falls back to `error`.
 */
export const RESULT_REASONS = [
  /**
   * A submit that succeeded (`ok: true`): the agent has the answer, but the row that marks the
   * form as answered could not be written; `detail` says why. The form counts as answered.
   */
  "not_marked",
  /**
   * `send_failed` submit: it is not known whether the answer reached the agent (the connection
   * dropped or the request timed out after it was made); it was not sent again. `detail` says why.
   */
  "send_unknown",
  /** `stale` submit: the agent changed the form, and something is left to review. */
  "stale_review",
  /** `stale` submit: the agent updated the form, nothing is left to review. */
  "stale_updated",
  /** `stale` acknowledge: the agent changed the form again. */
  "stale_acknowledge",
  /** `stale` conflict choice: the agent proposed a newer value. */
  "stale_conflict",
  /** `invalid`: the pressed component has no `action.event`. */
  "no_action",
  /** `invalid`: the form values could not be read; `detail` says why. */
  "bad_values",
  /** `invalid`: the built answer does not match the A2UI schema. */
  "schema",
  /** `invalid` submit: an attachment of the form is not stored on the daemon (any more); `detail` names it. */
  "attachment_missing",
  /** `invalid` submit: a field holds more files than its `maxCount`. */
  "attachment_count",
  /** `invalid` submit or upload: a file is larger than its field allows. */
  "attachment_size",
  /** `invalid` submit or upload: a file of a type the field does not take (an image field and not an image). */
  "attachment_type",
  /** `invalid` upload: the component named is no AttachmentInput or VoiceInput of this form. */
  "no_field",
  /** `too_large` upload: the form holds as many attached bytes as it may. */
  "surface_full",
  /** `not_found` upload: the upload is not running (finished, removed, or the daemon restarted). */
  "no_upload",
] as const;

const resultSchema = z.object({
  ok: z.boolean(),
  /** Machine-readable reason when `ok` is false. */
  code: z.enum(RESULT_CODES).optional(),
  /** A finer reason than `code` (`RESULT_REASONS`); a string, so a newer daemon may send more. */
  reason: z.string().optional(),
  /** Text that belongs to the refusal and is not the plugin's wording (an error of the daemon). */
  detail: z.string().optional(),
  /** The refusal as an English sentence, for logs and for a device that knows no better. */
  error: z.string().optional(),
  revision: z.number().optional(),
});
export type SurfaceRpcResult = z.infer<typeof resultSchema>;

export const saveDraftRpc = defineRpc({
  name: "surface.save_draft",
  input: z.object({ ...surfaceRef, ...draftFields }),
  output: resultSchema,
});

export const submitRpc = defineRpc({
  name: "surface.submit",
  input: z.object({
    ...surfaceRef,
    ...draftFields,
    /** The component whose action fired (a Button). */
    sourceComponentId: z.string().min(1),
    /** Collection scope of the component when it sits in a list template. */
    scopePath: z.string(),
    indexStack: z.array(z.number().int().nonnegative()).max(64),
    /** The agent revision the user was looking at. */
    seenRevision: z.number().int().nonnegative(),
  }),
  output: resultSchema,
});

export const unlockRpc = defineRpc({
  name: "surface.unlock",
  input: z.object(surfaceRef),
  output: resultSchema,
});

/**
 * "This device has drawn the form at `revision`." Sent once per device and revision, and only
 * while the row says that no device has shown the form yet (`seenRevision` is 0). Until the
 * first report the agent is still building the first version; from then on its updates are
 * changes the user must acknowledge. Repeats and reports from other devices are no-ops.
 */
export const seenRpc = defineRpc({
  name: "surface.seen",
  input: z.object({ ...surfaceRef, revision: z.number().int().nonnegative() }),
  output: resultSchema,
});

/** "I have seen the changes": clears highlighted values and notices of `seenRevision`. */
export const acknowledgeRpc = defineRpc({
  name: "surface.acknowledge",
  input: z.object({ ...surfaceRef, seenRevision: z.number().int().nonnegative() }),
  output: resultSchema,
});

/**
 * Resolves the conflict on one field. `theirsHash` is the digest of the agent value the user
 * looked at (`hashJson` in `shared/changes/hash.ts`; the server reads it with
 * `matchesJsonHash`); if the agent changed it again the request is refused with `stale` so
 * the user sees the newer proposal first.
 */
export const resolveConflictRpc = defineRpc({
  name: "surface.resolve_conflict",
  input: z.object({
    ...surfaceRef,
    path: z.string(),
    choice: z.enum(["mine", "theirs"]),
    theirsHash: z.string(),
  }),
  output: resultSchema,
});

/**
 * Ids that become part of a path on the daemon's disk (the attachment requests, voice typing).
 * The agent's and the form's ids are folded into safe folder names by the store (`folderName`);
 * here they are only bounded. An attachment id is always one the daemon gave: 24 hex digits.
 */
export const MAX_ID_CHARS = 512;
export const boundedId = z.string().min(1).max(MAX_ID_CHARS);
export const attachmentIdSchema = z.string().regex(ATTACHMENT_ID);
const attachmentRef = { agentId: boundedId, surfaceId: boundedId };

/** The largest file the requests talk about (far above any field's limit, which the daemon checks). */
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;
/** The longest recording length a request may name (far above `VoiceInput`'s 600 s). */
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;

/** An attachment reference (`shared/attachments.ts`) as the daemon hands it back after an upload. */
export const attachmentRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  kind: z.enum(["image", "file", "audio"]),
  durationMs: z.number().int().nonnegative().optional(),
});

const uploadResultSchema = resultSchema.extend({
  /** `attachment.begin`: the attachment's id, which every chunk names. */
  id: z.string().optional(),
  /** `attachment.chunk`: bytes received so far. */
  received: z.number().optional(),
  /** `attachment.finish`: the reference to write into the field's value. */
  ref: attachmentRefSchema.optional(),
});
export type UploadRpcResult = z.infer<typeof uploadResultSchema>;

/**
 * Starts the upload of one file for one `AttachmentInput` or `VoiceInput` of an open form.
 * The daemon checks the field's limits (type, size) and the form's total and gives the id.
 * The bytes follow in `attachment.chunk`, then `attachment.finish`.
 */
export const attachmentBeginRpc = defineRpc({
  name: "attachment.begin",
  input: z.object({
    ...attachmentRef,
    componentId: boundedId,
    name: z.string().max(255),
    mimeType: z.string().max(127),
    size: z.number().int().nonnegative().max(MAX_UPLOAD_BYTES),
    kind: z.enum(["image", "file", "audio"]),
    durationMs: z.number().int().nonnegative().max(MAX_DURATION_MS).optional(),
  }),
  output: uploadResultSchema,
});

/**
 * One chunk of an upload: the whole input is binary (a plugin RPC carries bytes only as its
 * top-level value), framed by `encodeChunk` with the upload's id and the chunk's index.
 */
export const attachmentChunkRpc = defineRpc({
  name: "attachment.chunk",
  input: z.instanceof(Uint8Array),
  output: uploadResultSchema,
});

/** Completes an upload whose bytes all arrived; answers with the reference. */
export const attachmentFinishRpc = defineRpc({
  name: "attachment.finish",
  input: z.object({ ...attachmentRef, id: attachmentIdSchema }),
  output: uploadResultSchema,
});

/** The user removed an attachment (or stopped its upload): the daemon deletes a file it never sent to the agent. */
export const attachmentRemoveRpc = defineRpc({
  name: "attachment.remove",
  input: z.object({ ...attachmentRef, id: attachmentIdSchema }),
  output: uploadResultSchema,
});

/**
 * A stored image of this form, handed back so any device can draw its thumbnail (the device that
 * picked it keeps one only in memory). `data` is base64; `mimeType` is the type the bytes show.
 * Refused for an id this form does not have (`missing`), a file that is not an image
 * (`not_image`), and an image too large to send for a thumbnail (`too_large`).
 */
export const attachmentPreviewRpc = defineRpc({
  name: "attachment.preview",
  input: z.object({ ...attachmentRef, id: attachmentIdSchema }),
  output: z.object({
    ok: z.boolean(),
    mimeType: z.string().optional(),
    data: z.string().optional(),
    reason: z.enum(["missing", "not_image", "too_large"]).optional(),
  }),
});
export type PreviewRpcResult = z.infer<typeof attachmentPreviewRpc.output>;

/**
 * A stored recording of this form, handed back in parts so any device can play it (a phone keeps
 * no file of its recordings; another device or an app started again has none): the bytes
 * `[offset, offset + length)` as base64, with the whole `size` and the stored type. Refused for an
 * id this form does not have (`missing`), a file that is not audio (`not_audio`), one larger than
 * a recording may be (`too_large`), and an offset beyond its end (`range`).
 */
export const attachmentAudioRpc = defineRpc({
  name: "attachment.audio",
  input: z.object({ ...attachmentRef, id: attachmentIdSchema, offset: z.number().int().nonnegative().max(MAX_UPLOAD_BYTES), length: z.number().int().positive().max(AUDIO_PART_BYTES) }),
  output: z.object({
    ok: z.boolean(),
    size: z.number().int().nonnegative().optional(),
    mimeType: z.string().optional(),
    data: z.string().optional(),
    reason: z.enum(["missing", "not_audio", "too_large", "range"]).optional(),
  }),
});
export type AudioRpcResult = z.infer<typeof attachmentAudioRpc.output>;
