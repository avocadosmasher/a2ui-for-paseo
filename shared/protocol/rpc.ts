/** Client -> server RPC contracts. */
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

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
  clientId: z.string().min(1),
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
    indexStack: z.array(z.number().int().nonnegative()),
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
