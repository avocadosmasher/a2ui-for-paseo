/**
 * Timeline rows written by the server and drawn by the client. The row is the persisted
 * record of a surface: after a daemon or plugin restart the server rebuilds its state
 * from these rows, and every client (desktop, web, phone) renders the same row.
 */
import { z } from "zod";
import { isLabel, isNotice, isShown, type Label, type Notice, type Shown } from "../i18n/text";
import type { JsonValue } from "../model/json";

/** Row kind for surfaces and their "moved" markers. */
export const SURFACE_ROW_KIND = "a2ui-for-paseo-surface";
/** Row kind shown while the render tool call is running. */
export const PENDING_ROW_KIND = "a2ui-for-paseo-pending";
export const ROW_VERSION = 1;

/** Paseo rejects row data over 64 KiB; keep headroom for the envelope. */
export const MAX_ROW_BYTES = 60 * 1024;

export const surfaceStatusSchema = z.enum(["open", "submitted"]);
export type SurfaceStatus = z.infer<typeof surfaceStatusSchema>;

const jsonObject = z.record(z.string(), z.unknown());

/**
 * Wording the plugin makes itself is stored as codes, not as sentences, so that every device
 * can show it in its own language (`shared/i18n/text.ts`). Each of these three accepts a
 * plain string as well: that is text a user typed or an agent wrote, or the English wording
 * of a row written before the codes existed. `ROW_VERSION` is unchanged for that reason:
 * the schema reads both shapes, and an old row stays drawn exactly as it was.
 *
 * A code is checked loosely (it has a name); a device words a code it does not know in
 * general terms instead of failing to draw the row.
 */
/** A displayed value: text, or a token such as `{ t: "empty" }`. */
const shownSchema = z.custom<Shown>(isShown);
/** The name of a value: text, or parts when one of them is a token. */
const labelSchema = z.custom<Label>(isLabel);
/** A sentence for the user: `{ code, ...values }`, or the English sentence of an older row. */
const noticeSchema = z.custom<Notice>(isNotice);

/**
 * One unsubmitted user edit, keyed by its absolute data path in `drafts`. The edited value
 * itself lives in `dataModel`; `base` is the agent's value under it (absent when the agent
 * had no value there). `conflict` means the agent changed the value after the user edited
 * it: `base` is then the agent's proposal and the user chooses "keep mine" or "use new".
 * `masked` (added later, absent on older rows) remembers that the edit came from an
 * `obscured` input, for the cases where the server can no longer see the component: the
 * value is then never worded as text, only as the hidden token. Once set it stays.
 */
export const draftEntrySchema = z.object({
  base: z.unknown().optional(),
  conflict: z.boolean().optional(),
  masked: z.boolean().optional(),
});
export type DraftEntry = z.infer<typeof draftEntrySchema>;

/**
 * How a conflict reads, keyed by the draft's data path in `conflictInfo`: the field's name
 * and both values as the field would show them (shortened; the `hidden` token for an
 * obscured input). Computed on the server so every device can list a conflict under the
 * form, also when no input for the field is drawn any more (`orphan`).
 */
export const conflictInfoSchema = z.object({
  label: labelSchema,
  mine: shownSchema,
  theirs: shownSchema,
  /**
   * No input is bound to the path any more (the agent replaced or removed the field).
   * Acknowledging the changes then takes the agent's value, unless the user chose "Keep mine".
   */
  orphan: z.boolean().optional(),
});
export type ConflictInfo = z.infer<typeof conflictInfoSchema>;

/**
 * A displayed value the agent changed since the user last acknowledged the form, keyed by
 * slot key (see `shared/changes/keys.ts`). `from` is the last acknowledged text (shortened),
 * `fromHash` a digest of its full text (used to detect a revert; `shared/changes/hash.ts`
 * reads both the current 128-bit format and the 32-bit one of older rows).
 */
export const pendingEntrySchema = z.object({
  label: labelSchema,
  from: shownSchema,
  fromHash: z.string(),
  /** Data path when the slot is a plain `@path` binding (an input the user can overwrite). */
  path: z.string().optional(),
});
export type PendingEntry = z.infer<typeof pendingEntrySchema>;

export const changeLogEntrySchema = z.object({
  /** `action`: what a component sends or checks was changed (added with the acknowledge-on-action rule). */
  kind: z.enum(["value", "layout", "list", "conflict", "dropped", "action"]),
  label: labelSchema,
  /**
   * The two sides of the line. A value the user or the agent wrote is a string; what the
   * plugin words itself is a token (`3 items`, `the order of the items changed`, `(empty)`).
   */
  from: shownSchema,
  to: shownSchema,
  revision: z.number().int().nonnegative(),
  at: z.string(),
});
export type ChangeLogEntry = z.infer<typeof changeLogEntrySchema>;

/** Compact history of agent changes; the oldest entries are dropped and only counted. */
export const changeLogSchema = z.object({
  entries: z.array(changeLogEntrySchema),
  omitted: z.number().int().nonnegative(),
});
export type ChangeLog = z.infer<typeof changeLogSchema>;

/** What the user answered last time (kept for the "moved" marker at the old position). */
export const submissionSnapshotSchema = z.object({
  at: z.string(),
  action: z.string(),
  revision: z.number().int().nonnegative(),
  /** Row generation the answer was given on. */
  generation: z.number().int().nonnegative(),
  answers: z.array(z.string()),
  /** Lines left out to keep the row small. */
  omitted: z.number().int().nonnegative(),
});
export type SubmissionSnapshot = z.infer<typeof submissionSnapshotSchema>;

export const surfaceRowSchema = z.object({
  type: z.literal("surface"),
  surfaceId: z.string(),
  /** Increments each time the row is re-appended lower in the timeline. */
  generation: z.number().int().nonnegative(),
  catalogId: z.string().nullable(),
  sendDataModel: z.boolean(),
  /** Components in definition order. */
  components: z.array(jsonObject),
  dataModel: z.unknown(),
  /** Increments on every agent update; a submit must name the revision the user saw. */
  revision: z.number().int().nonnegative(),
  status: surfaceStatusSchema,
  submittedAt: z.string().nullable(),
  /** Name of the action that was submitted, for the locked banner. */
  submittedAction: z.string().nullable(),
  /** Last applied draft sequence number per client, so clients can drop applied edits. */
  clientSeqs: z.record(z.string(), z.number()),
  /** Phase A rows only (replaced by `drafts`); read for migration, never written. */
  userEditedPaths: z.array(z.string()).optional(),
  updatedAt: z.string(),
  // Change tracking (Phase B-2). Defaults keep Phase A rows readable without a version bump.
  /** Unsubmitted user edits by data path. */
  drafts: z.record(z.string(), draftEntrySchema).default({}),
  /** Displayed values changed by the agent and not yet acknowledged, by slot key. */
  pending: z.record(z.string(), pendingEntrySchema).default({}),
  /** Unacknowledged notices that cannot be shown per value (layout changes, dropped edits). */
  notices: z.array(noticeSchema).default([]),
  changeLog: changeLogSchema.default({ entries: [], omitted: 0 }),
  lastSubmission: submissionSnapshotSchema.nullable().default(null),
  // Added after B-2. All optional, so rows written before stay readable.
  /** Label and both values of every conflicting draft, by data path. */
  conflictInfo: z.record(z.string(), conflictInfoSchema).optional(),
  /**
   * The first revision a device reported as drawn on screen (`surface.seen`), or the revision
   * at which the form otherwise counted as shown (the user edited it, or its creating turn
   * ended). 0: no device has drawn the form yet, so agent updates still build its first
   * version and are not changes to acknowledge. Absent on older rows: treated as shown.
   */
  seenRevision: z.number().int().nonnegative().optional(),
  /**
   * The agent changed the form in a turn that has not ended yet; when it ends the row moves
   * below the reply. Stored so a restart in the middle of the turn does not lose the move.
   */
  inTurn: z.boolean().optional(),
  /**
   * Size in bytes of the form itself (the row with everything trimmed that can be trimmed),
   * computed by the server on every write and stored only from 80 % of `MAX_ROW_BYTES`
   * (`shared/changes/budget.ts`). Devices show "almost full" from it. Absent on smaller
   * forms and on rows written before the field existed: no notice.
   */
  formBytes: z.number().int().nonnegative().optional(),
  /**
   * Passwords the user submitted that are still in `dataModel`, between the submit and the
   * agent's next update or reopen of the form, which sets each back first. By data path: the
   * agent's own value there (`base`, absent when the agent had none), never the user's value.
   * Absent when there is none, and on rows written before it existed. Unknown keys of a row
   * (a field of another version) are dropped when it is read, not refused.
   */
  clearAtUpdate: z.record(z.string(), z.object({ base: z.unknown().optional() })).optional(),
});
export type SurfaceRow = z.infer<typeof surfaceRowSchema>;
export type ClearAtUpdate = Record<string, { base?: JsonValue }>;

export const movedRowSchema = z.object({
  type: z.literal("moved"),
  surfaceId: z.string(),
  generation: z.number().int().nonnegative(),
  /** Why this copy was retired. */
  reason: z.enum(["updated-below", "deleted"]),
  at: z.string(),
  /** The answer submitted on this copy, if any, so the history shows what was answered here. */
  submission: submissionSnapshotSchema.nullable().optional(),
});
export type MovedRow = z.infer<typeof movedRowSchema>;

export const surfaceRowDataSchema = z.discriminatedUnion("type", [surfaceRowSchema, movedRowSchema]);
export type SurfaceRowData = z.infer<typeof surfaceRowDataSchema>;

export const pendingRowSchema = z.object({ status: z.enum(["running"]) });

export function surfaceRowId(surfaceId: string, generation: number): string {
  return `${surfaceId}~${generation}`;
}
