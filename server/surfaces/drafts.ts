/**
 * User edits ("drafts") are written into the surface data model on the server and saved in
 * the timeline row, so they survive app restarts and show on every device.
 *
 * Two devices editing the same field: requests run one at a time per agent, the later
 * request wins, and both devices then draw the same row.
 */
import type { RpcInput } from "@getpaseo/plugin";
import type { saveDraftRpc, SurfaceRpcResult } from "../../shared/protocol/rpc";
import { planUserEdits } from "./changes";
import { RowTooLargeError, type PaseoApi, type SurfaceRecord } from "./record";
import type { SurfaceStore } from "./store";
import { commitRecord } from "./timeline-sync";

export function notFoundResult(): SurfaceRpcResult {
  return { ok: false, code: "not_found", error: "This form no longer exists." };
}

export function lockedResult(): SurfaceRpcResult {
  return { ok: false, code: "locked", error: "This form was already submitted. Press “Edit again” to change it." };
}

export function tooLargeResult(): SurfaceRpcResult {
  return { ok: false, code: "too_large", error: "This form cannot hold more text. Shorten your notes." };
}

/**
 * Commits `next` (row first, then memory). Returns a `too_large` result when the form with
 * this change does not fit into a row; other write errors are thrown, with nothing changed.
 */
export async function commitUserChange(paseo: PaseoApi, record: SurfaceRecord, next: SurfaceRecord): Promise<SurfaceRpcResult | null> {
  try {
    await commitRecord(paseo, record, next);
    return null;
  } catch (error) {
    if (error instanceof RowTooLargeError) return tooLargeResult();
    throw error;
  }
}

export async function saveDraft(
  store: SurfaceStore,
  paseo: PaseoApi,
  input: RpcInput<typeof saveDraftRpc>,
): Promise<SurfaceRpcResult> {
  return store.run(paseo, input.agentId, async (agent) => {
    const record = agent.surfaces.get(input.surfaceId);
    if (!record) return notFoundResult();
    if (record.status !== "open") return lockedResult();
    const plan = planUserEdits(record, input.clientId, input.seq, input.ops);
    // Nothing to apply (a repeated batch): the row already holds these edits.
    if (!plan) return { ok: true, revision: record.revision };
    if ("failure" in plan) return plan.failure;
    const refused = await commitUserChange(paseo, record, plan.next);
    return refused ?? { ok: true, revision: record.revision };
  });
}
