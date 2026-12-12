/**
 * Writes surface rows to the agent timeline. A row with the same id replaces the previous
 * value in place, so every connected client sees the same state.
 *
 * Memory and row change together (`commitRecord`): a new state is built as a copy, fitted
 * to the row size limit, written, and only then becomes the record. If the write fails or
 * the form cannot fit, the record is untouched and still equals the row every device shows.
 *
 * Paseo folds a finished turn and hides rows appended inside it. When a turn that changed
 * a surface ends, the latest state is appended again below the reply (new generation, new
 * row id) and the older row is replaced by a small "moved" marker. If the user had answered
 * on that older row, the marker keeps a summary of that answer, so the history still shows
 * what was answered at that point of the conversation.
 */
import {
  ROW_VERSION,
  SURFACE_ROW_KIND,
  surfaceRowId,
  type MovedRow,
} from "../../shared/protocol/timeline";
import type { JsonValue } from "../../shared/model/json";
import { fitRecord, toRow, type PaseoApi, type SurfaceRecord } from "./record";
import type { AgentSurfaces } from "./store";

/**
 * A row could not be written because the daemon has no runtime of the agent loaded.
 *
 * Paseo closes the runtime of an agent that has been idle for an hour and forgets it until
 * something loads it again (idle runtime cleanup); a form waiting for an answer is exactly
 * such an agent. The daemon appends timeline items only for a loaded agent and answers
 * "Unknown agent" otherwise, while the form still shows (history is read from storage).
 * Sending the agent a prompt loads it, which is why a submit sends the answer first.
 */
export class AgentAsleepError extends Error {
  override readonly cause: unknown;
  constructor(cause: unknown) {
    super(
      "The agent is not running: Paseo closed it after it was idle for a while, and the form cannot be saved until it runs again. " +
        "Your edits are kept on this device. Submitting the form, or sending the agent any message, starts it again.",
    );
    this.name = "AgentAsleepError";
    this.cause = cause;
  }
}

/** How the daemon words it (`AgentManager.requireAgent`); the plugin RPC wraps it in "Request failed: ...". */
const UNKNOWN_AGENT = /\bUnknown agent '/;

/** `error` as an `AgentAsleepError` when it is the daemon's answer for an agent it has not loaded; otherwise `error` itself. */
export function asAgentAsleep(error: unknown): unknown {
  return error instanceof Error && UNKNOWN_AGENT.test(error.message) ? new AgentAsleepError(error) : error;
}

type RowItem = Parameters<ReturnType<PaseoApi["agents"]["ref"]>["timeline"]["append"]>[0];

async function appendRow(paseo: PaseoApi, agentId: string, item: RowItem): Promise<void> {
  try {
    await paseo.agents.ref(agentId).timeline.append(item);
  } catch (error) {
    throw asAgentAsleep(error);
  }
}

export async function writeSurfaceRow(paseo: PaseoApi, record: SurfaceRecord): Promise<void> {
  await appendRow(paseo, record.agentId, {
    type: "plugin",
    id: surfaceRowId(record.state.surfaceId, record.generation),
    kind: SURFACE_ROW_KIND,
    version: ROW_VERSION,
    // Rows are plain JSON (validated by surfaceRowSchema on the client).
    data: toRow(record) as unknown as JsonValue,
  });
}

/**
 * Makes `next` the state of `record`: fits it to the row limit, writes the row, then
 * updates the record in place (callers and the store keep their reference). Throws
 * `RowTooLargeError` or the write error, in both cases without changing anything.
 */
export async function commitRecord(paseo: PaseoApi, record: SurfaceRecord, next: SurfaceRecord): Promise<void> {
  const fitted = fitRecord(next);
  await writeSurfaceRow(paseo, fitted);
  Object.assign(record, fitted);
}

/** Replaces the row of `generation` with a marker (the surface moved down or was deleted). */
export async function writeMarkerRow(
  paseo: PaseoApi,
  record: SurfaceRecord,
  generation: number,
  reason: MovedRow["reason"],
): Promise<void> {
  const surfaceId = record.state.surfaceId;
  // Only the answer given on this copy belongs here; older answers sit in older markers.
  const submission = record.lastSubmission?.generation === generation ? record.lastSubmission : null;
  const data: MovedRow = { type: "moved", surfaceId, generation, reason, at: new Date().toISOString(), submission };
  await appendRow(paseo, record.agentId, {
    type: "plugin",
    id: surfaceRowId(surfaceId, generation),
    kind: SURFACE_ROW_KIND,
    version: ROW_VERSION,
    data: data as unknown as JsonValue,
  });
}

/**
 * Moves a surface changed during the finished turn below the agent's reply. `agent` gives
 * the generations already used for this surface id; without it the next one is taken.
 */
export async function moveBelowReply(paseo: PaseoApi, record: SurfaceRecord, agent?: AgentSurfaces): Promise<void> {
  const surfaceId = record.state.surfaceId;
  const previous = record.generation;
  const generation = Math.max(previous, agent?.generations.get(surfaceId) ?? previous) + 1;
  await commitRecord(paseo, record, {
    ...record,
    generation,
    changedInTurn: false,
    // The turn that created or changed the form is over: from now on updates are changes.
    seenRevision: record.seenRevision || record.revision,
    history: new Map(),
  });
  agent?.generations.set(surfaceId, generation);
  await writeMarkerRow(paseo, record, previous, "updated-below");
}
