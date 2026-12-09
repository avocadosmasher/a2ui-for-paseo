/** Server-side record of one surface, and its conversion to and from the timeline row. */
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { ComponentDef } from "../../shared/a2ui/types";
import { FORM_BYTES_FIELD_BYTES, fitRowToBudget, formBytesToStore, rowBytes } from "../../shared/changes/budget";
import { EMPTY_CHANGE_LOG } from "../../shared/changes/diff";
import { hasConflicts, type Drafts } from "../../shared/changes/drafts";
import { upgradeLegacyNotices } from "../../shared/i18n/legacy";
import type { Notice } from "../../shared/i18n/text";
import type { JsonObject, JsonValue } from "../../shared/model/json";
import { getAt } from "../../shared/model/pointer";
import {
  MAX_ROW_BYTES,
  type ChangeLog,
  type ClearAtUpdate,
  type ConflictInfo,
  type PendingEntry,
  type SubmissionSnapshot,
  type SurfaceRow,
  type SurfaceStatus,
} from "../../shared/protocol/timeline";
import type { SurfaceState } from "../../shared/surface/state";

export type PaseoApi = PluginHandlerContext["paseo"];

/** Earlier versions kept while no device has drawn the form (see `SurfaceRecord.history`). */
export const MAX_UNSEEN_HISTORY = 6;

export interface SurfaceRecord {
  agentId: string;
  /** The form as drawn: `state.dataModel` holds the agent's data with the user's edits on top. */
  state: SurfaceState;
  /** Increments on every agent change. */
  revision: number;
  status: SurfaceStatus;
  submittedAt: string | null;
  submittedAction: string | null;
  clientSeqs: Record<string, number>;
  /** Unsubmitted user edits by data path, with the agent's value under each (and conflicts). */
  drafts: Drafts;
  /** How each conflicting draft reads (label, both values), by data path. */
  conflictInfo: Record<string, ConflictInfo>;
  /** Displayed values the agent changed and the user has not acknowledged, by slot key. */
  pending: Record<string, PendingEntry>;
  /** Unacknowledged notices (layout changes, dropped edits), as codes; see `shared/i18n/text.ts`. */
  notices: Notice[];
  changeLog: ChangeLog;
  /** The last answer sent to the agent (survives unlocking; shown in the "moved" marker). */
  lastSubmission: SubmissionSnapshot | null;
  /** Suffix of the current row id; increments when the row moves below a reply. */
  generation: number;
  /** Changed during the agent's current turn: re-append below the reply when it ends. */
  changedInTurn: boolean;
  /**
   * 0 while the agent is still building a form nobody has looked at: from its creation
   * until a device reports the row as drawn (`surface.seen`), the user edits or submits it,
   * or the creating turn ends. Updates in that time are part of the first version, not
   * changes to acknowledge. Afterwards: the revision at which the form first counted as shown.
   */
  seenRevision: number;
  /**
   * The form as it was at earlier revisions while `seenRevision` was 0 (newest few only, in
   * memory only). A device may report an older revision than the current one (the agent
   * updated the form while the device was drawing it); the difference from that revision is
   * then shown as changes. Lost on restart: the user is then told to check the whole form.
   */
  history: Map<number, SurfaceState>;
  updatedAt: string;
  /**
   * Size of the form itself when it is at or above 80 % of the row limit (`formBytesToStore`),
   * recomputed by `fitRecord` on every write; devices show "almost full" from it.
   */
  formBytes?: number;
  /**
   * Passwords the user submitted that are still in the data (`SurfaceRow.clearAtUpdate`): by
   * data path, the agent's own value there. Set back before the agent's next update or reopen
   * of the form (`clearSubmittedPasswords` in `changes.ts`). Absent when there is none.
   */
  clearAtUpdate?: ClearAtUpdate | undefined;
}

/** `record` with these entries; `undefined` when there are none (set, not left out: a commit
 * assigns the next record onto the stored one, so a missing key would keep the old entries). */
export function withClearAtUpdate(record: SurfaceRecord, entries: ClearAtUpdate): SurfaceRecord {
  return { ...record, clearAtUpdate: Object.keys(entries).length > 0 ? entries : undefined };
}

export function newRecord(agentId: string, state: SurfaceState): SurfaceRecord {
  return {
    agentId,
    state,
    revision: 1,
    status: "open",
    submittedAt: null,
    submittedAction: null,
    clientSeqs: {},
    drafts: {},
    conflictInfo: {},
    pending: {},
    notices: [],
    changeLog: EMPTY_CHANGE_LOG,
    lastSubmission: null,
    generation: 0,
    changedInTurn: true,
    seenRevision: 0,
    history: new Map(),
    updatedAt: new Date().toISOString(),
  };
}

/** The user must look at something before a submit is accepted. */
export function needsReview(record: SurfaceRecord): boolean {
  return Object.keys(record.pending).length > 0 || record.notices.length > 0 || hasConflicts(record.drafts);
}

/** The row of a record, as it is (see `fitRecord` for the size limit). */
export function toRow(record: SurfaceRecord): SurfaceRow {
  return {
    type: "surface",
    surfaceId: record.state.surfaceId,
    generation: record.generation,
    catalogId: record.state.catalogId,
    sendDataModel: record.state.sendDataModel,
    components: Object.values(record.state.components),
    dataModel: record.state.dataModel,
    revision: record.revision,
    status: record.status,
    submittedAt: record.submittedAt,
    submittedAction: record.submittedAction,
    clientSeqs: record.clientSeqs,
    updatedAt: record.updatedAt,
    drafts: record.drafts,
    pending: record.pending,
    notices: record.notices,
    changeLog: record.changeLog,
    lastSubmission: record.lastSubmission,
    conflictInfo: record.conflictInfo,
    seenRevision: record.seenRevision,
    inTurn: record.changedInTurn,
    ...(record.formBytes !== undefined ? { formBytes: record.formBytes } : null),
    ...(record.clearAtUpdate !== undefined && Object.keys(record.clearAtUpdate).length > 0 ? { clearAtUpdate: record.clearAtUpdate } : null),
  };
}

/** The form with the user's edits does not fit into a timeline row. */
export class RowTooLargeError extends Error {
  constructor(
    readonly surfaceId: string,
    readonly bytes: number,
  ) {
    super(
      `Surface "${surfaceId}" would need ${Math.ceil(bytes / 1024)} KiB, but one form can hold at most ${Math.floor(MAX_ROW_BYTES / 1024)} KiB ` +
        "(components, data and the user's unsent edits together). Nothing was changed: the user still sees the previous version. " +
        "Send a smaller update (shorter texts, fewer items) or split the content into several surfaces.",
    );
    this.name = "RowTooLargeError";
  }
}

/**
 * The record as it can be stored: bookkeeping is trimmed until its row fits
 * (`fitRowToBudget`), and the trimmed values become the record's own, so memory and row
 * never differ. Throws `RowTooLargeError` when the form itself is too large; the caller
 * must then leave everything as it was.
 */
export function fitRecord(record: SurfaceRecord): SurfaceRecord {
  // Measured without the size field of the previous write; the new one is added below.
  const { formBytes: _previous, ...row } = toRow(record);
  let fitted = fitRowToBudget(row);
  let formBytes = formBytesToStore(fitted);
  if (formBytes !== undefined && rowBytes(fitted) + FORM_BYTES_FIELD_BYTES > MAX_ROW_BYTES) {
    // The size field itself would tip the row over the limit: trim to leave room for it.
    fitted = fitRowToBudget(row, MAX_ROW_BYTES - FORM_BYTES_FIELD_BYTES);
    formBytes = formBytesToStore(fitted);
  }
  const bytes = rowBytes(formBytes === undefined ? fitted : { ...fitted, formBytes });
  if (bytes > MAX_ROW_BYTES) throw new RowTooLargeError(record.state.surfaceId, bytes);
  if (fitted === row && formBytes === record.formBytes) return record;
  return {
    ...record,
    pending: fitted.pending,
    notices: fitted.notices,
    changeLog: fitted.changeLog,
    lastSubmission: fitted.lastSubmission,
    conflictInfo: fitted.conflictInfo ?? {},
    formBytes,
  };
}

export function fromRow(agentId: string, row: SurfaceRow): SurfaceRecord {
  const components: Record<string, ComponentDef> = {};
  for (const component of row.components) {
    if (typeof component.id === "string") components[component.id] = component as ComponentDef;
  }
  const dataModel = (row.dataModel ?? {}) as JsonValue;
  let drafts: Drafts = row.drafts;
  if (Object.keys(drafts).length === 0 && row.userEditedPaths?.length && row.status === "open") {
    // Phase A row: the agent's value under each edit was not recorded. Use the edited value
    // as base, so a later agent change of that field is shown as a conflict, not applied silently.
    drafts = {};
    for (const path of row.userEditedPaths) {
      const value = getAt(dataModel, path);
      drafts[path] = value === undefined ? {} : { base: value };
    }
  }
  return {
    agentId,
    state: {
      surfaceId: row.surfaceId,
      catalogId: row.catalogId,
      sendDataModel: row.sendDataModel,
      components,
      dataModel,
      metadata: null as JsonObject | null,
    },
    revision: row.revision,
    status: row.status,
    submittedAt: row.submittedAt,
    submittedAction: row.submittedAction,
    clientSeqs: row.clientSeqs,
    drafts,
    conflictInfo: row.conflictInfo ?? {},
    pending: row.pending,
    // A row of an earlier version holds English sentences; what is known becomes a code
    // (the notice that stands for collapsed values is then found by its code, as now).
    notices: upgradeLegacyNotices(row.notices),
    changeLog: row.changeLog,
    lastSubmission: row.lastSubmission,
    generation: row.generation,
    // Rows written before `inTurn` existed: a form still at its first position was never
    // moved below a reply, so its creating turn has not ended (or its end was missed).
    changedInTurn: row.inTurn ?? (row.generation === 0 && row.status === "open"),
    // Rows written before `seenRevision` existed belong to forms that were shown.
    seenRevision: row.seenRevision ?? row.revision,
    history: new Map(),
    updatedAt: row.updatedAt,
    formBytes: row.formBytes,
    ...(row.clearAtUpdate !== undefined && Object.keys(row.clearAtUpdate).length > 0 ? { clearAtUpdate: row.clearAtUpdate as ClearAtUpdate } : null),
  };
}
