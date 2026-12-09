/**
 * Size limits for the change-tracking fields of a surface row. The whole row (components,
 * data model and these fields) must stay under `MAX_ROW_BYTES` (Paseo rejects row data over
 * 64 KiB); `fitRowToBudget` in `./budget.ts` trims when it does not (its comment gives the
 * order and the reason).
 */

/** Characters kept of a "last acknowledged" text (the full text is compared by hash). */
export const MAX_FROM_CHARS = 240;
/** Characters kept of each side of a change-log line. */
export const MAX_LOG_TEXT_CHARS = 80;
/** Change-log lines kept; older ones are dropped and counted in `omitted`. */
export const MAX_LOG_ENTRIES = 30;
/** Unacknowledged notices kept; further ones are merged into the last. */
export const MAX_NOTICES = 6;
/**
 * Characters (UTF-16 units) of a removed edit that its notice keeps whole, so the user can
 * copy it. Longer text keeps its beginning and the notice says so. The text was in the row
 * as the user's edit until it was removed, so the notice takes about the room the edit
 * gave up (4,000 characters are at most 12 KB of the 60 KiB row, in Korean).
 */
export const MAX_DROPPED_TEXT_CHARS = 4000;
/** What a removed edit's text is cut to by `fitRowToBudget` before it is dropped altogether. */
export const REDUCED_DROPPED_TEXT_CHARS = 500;
/** Answer lines kept in the submission snapshot for the "moved" marker. */
export const MAX_ANSWER_LINES = 40;
export const MAX_ANSWER_CHARS = 160;
