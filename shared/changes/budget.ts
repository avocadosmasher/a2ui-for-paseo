/**
 * Keeps a surface row under the timeline row size limit. The form itself (components, data
 * model, the user's drafts) is never cut; only the bookkeeping that can be shortened is, in
 * this order:
 *
 * 1. old change-log lines (counted in `omitted`);
 * 2. the answer summary of the last submission;
 * 3. the full texts of removed edits (`dropped` notices): first each cut to
 *    `REDUCED_DROPPED_TEXT_CHARS`, then dropped, leaving the short quote. The notice then says
 *    that only the beginning of the text is shown (`part`);
 * 4. the stored "last acknowledged" texts and labels of pending values (their digests stay,
 *    so a revert is still noticed);
 * 5. the pending values themselves: as many as needed are replaced by ONE notice
 *    ("N more values changed ...") that must be acknowledged like any other, so the user is
 *    still told and the submit gate still holds;
 * 6. the display texts of conflicts (the fields stay conflicts; devices show them without
 *    the prepared texts).
 *
 * Why the full texts are third. Steps 1 and 2 are history: the change log is derived and the
 * answer was already sent to the agent, so losing them costs the user nothing they cannot
 * see elsewhere. A full text is the one copy of what the user typed, so it outlives them. But
 * it is a convenience on top of a notice that already quotes the start of the text, and it
 * only matters until the notice is acknowledged, whereas steps 4 to 6 hold what the user must
 * look at before they can submit (what the agent changed, which edits collide). Those are
 * kept for as long as possible, so the texts go before them.
 *
 * The result can still be too large when the form with the user's edits is too large by
 * itself. The caller must check (`rowBytes`) and refuse the change instead of writing: the
 * server never commits a state whose row it cannot store.
 */
import { shortenLabel } from "../i18n/render";
import { cutExact, isNoticeOf, shortenShown, type Notice } from "../i18n/text";
import { jsonByteLength } from "../model/json";
import { MAX_ROW_BYTES, type SurfaceRow } from "../protocol/timeline";
import { stripMarkdown } from "../text/markdown";
import { normalizeText } from "./display";
import { REDUCED_DROPPED_TEXT_CHARS } from "./limits";

export function rowBytes(row: SurfaceRow): number {
  return jsonByteLength(row);
}

/**
 * From this size of the form itself, devices tell the user that the form is almost full
 * (80 % of the row limit): the next long note may be refused with `too_large`.
 */
export const FORM_NOTICE_RATIO = 0.8;
export const FORM_NOTICE_BYTES = Math.floor(MAX_ROW_BYTES * FORM_NOTICE_RATIO);
/** Bytes the `formBytes` field adds to a row (`,"formBytes":61440`). */
export const FORM_BYTES_FIELD_BYTES = 18;

/**
 * The size of the form itself: what the row needs when everything `fitRowToBudget` may trim
 * is trimmed (components, data model, the user's drafts and what cannot be shortened). A
 * change is refused exactly when this would pass `MAX_ROW_BYTES`, so this, not the current
 * row size, says how much room the user's notes have left: a long change log does not make
 * a form "full". The `formBytes` field itself is not counted.
 */
export function formBytesOf(row: SurfaceRow): number {
  const { formBytes: _stored, ...rest } = row;
  return rowBytes(fitRowToBudget(rest, 0));
}

/**
 * What a row stores in `formBytes`: the size of the form when it is at or above the notice
 * threshold, else nothing (rows of ordinary forms stay as they were).
 */
export function formBytesToStore(row: SurfaceRow): number | undefined {
  // The form is never larger than its row plus the one notice that can replace trimmed
  // entries; below the threshold by more than that, there is nothing to measure.
  if (rowBytes(row) < FORM_NOTICE_BYTES - 512) return undefined;
  const bytes = formBytesOf(row);
  return bytes >= FORM_NOTICE_BYTES ? bytes : undefined;
}

/**
 * The notice that stands for pending values that could not be kept one by one (`some`:
 * others are still marked). A code with its count, so it is found again by its code and
 * every device words it in its own language.
 */
export function collapsedNotice(count: number, some: boolean): Notice {
  return { code: "collapsed", count, some };
}

/** How many values an earlier collapse already stands for. */
export function collapsedCount(notices: readonly Notice[]): number {
  for (const notice of notices) {
    // Read from a stored row: trust the code, check the number.
    if (isNoticeOf(notice, "collapsed")) return Number.isFinite(notice.count) ? notice.count : 0;
  }
  return 0;
}

function withCollapsed(notices: readonly Notice[], count: number, some: boolean): Notice[] {
  const rest = notices.filter((notice) => !isNoticeOf(notice, "collapsed"));
  return count > 0 ? [...rest, collapsedNotice(count, some)] : rest;
}

/**
 * The notices with the full text of every removed edit cut to `max` characters (`max` 0 drops
 * it). A notice whose text no longer is the whole of what the user typed gets `part`, so
 * devices say that only the beginning is shown. When the short quote already holds all of the
 * text (it only lacked line breaks or Markdown marks), dropping it loses nothing to claim.
 * The same array when no notice has a text longer than `max`.
 */
export function withDroppedTextsCut(notices: readonly Notice[], max: number): Notice[] {
  let changed = false;
  const out = notices.map((notice): Notice => {
    if (!isNoticeOf(notice, "dropped") || typeof notice.full !== "string" || notice.full.length <= max) return notice;
    changed = true;
    const { full, ...rest } = notice;
    const quoteHoldsAll = notice.part !== true && notice.mine === normalizeText(stripMarkdown(full));
    if (max === 0) return quoteHoldsAll ? rest : { ...rest, part: true };
    return { ...rest, full: cutExact(full, max), part: true };
  });
  return changed ? out : (notices as Notice[]);
}

/** Returns `row` or a trimmed copy; the result can still be too large when the form itself is. */
export function fitRowToBudget(row: SurfaceRow, maxBytes = MAX_ROW_BYTES): SurfaceRow {
  if (rowBytes(row) <= maxBytes) return row;
  let out = row;

  while (out.changeLog.entries.length > 0 && rowBytes(out) > maxBytes) {
    const drop = Math.max(1, Math.ceil(out.changeLog.entries.length / 2));
    out = {
      ...out,
      changeLog: { entries: out.changeLog.entries.slice(drop), omitted: out.changeLog.omitted + drop },
    };
  }
  if (rowBytes(out) <= maxBytes) return out;

  if (out.lastSubmission && out.lastSubmission.answers.length > 0) {
    out = {
      ...out,
      lastSubmission: {
        ...out.lastSubmission,
        answers: [],
        omitted: out.lastSubmission.omitted + out.lastSubmission.answers.length,
      },
    };
    if (rowBytes(out) <= maxBytes) return out;
  }

  // The full texts of removed edits (step 3 in the list above) go in two steps: first each is cut
  // to its beginning, then it is dropped and only the short quote stays.
  for (const max of [REDUCED_DROPPED_TEXT_CHARS, 0]) {
    const notices = withDroppedTextsCut(out.notices, max);
    if (notices === out.notices) continue;
    out = { ...out, notices };
    if (rowBytes(out) <= maxBytes) return out;
  }

  const pending: SurfaceRow["pending"] = {};
  for (const [key, entry] of Object.entries(out.pending)) {
    pending[key] = { ...entry, label: shortenLabel(entry.label, 24), from: shortenShown(entry.from, 24) };
  }
  out = { ...out, pending };
  if (rowBytes(out) <= maxBytes) return out;

  // Too many changed values to keep one by one: keep the first ones, name the rest in a notice.
  const keys = Object.keys(pending);
  const already = collapsedCount(out.notices);
  // The notices as they are now, so a text cut above stays cut.
  const notices = out.notices;
  let keep = keys.length;
  while (keep > 0) {
    keep = Math.floor(keep / 2);
    const kept: SurfaceRow["pending"] = {};
    for (const key of keys.slice(0, keep)) kept[key] = pending[key]!;
    out = { ...out, pending: kept, notices: withCollapsed(notices, already + keys.length - keep, keep > 0) };
    if (rowBytes(out) <= maxBytes) return out;
  }

  if (out.conflictInfo && Object.keys(out.conflictInfo).length > 0) out = { ...out, conflictInfo: {} };
  return out;
}
