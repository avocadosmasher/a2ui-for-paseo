/**
 * Reviewing agent changes: reporting a form as shown, acknowledging highlighted values and
 * resolving conflicts.
 *
 * Several devices can act on the same form. Requests run one at a time per agent, and each
 * names what its user was looking at, so a request made on outdated information is refused
 * instead of acknowledging or choosing something the user never saw:
 * - seen names the revision a device drew. Only the first report (or one of an even earlier
 *   revision) changes anything; every other one is answered without a write.
 * - acknowledge names the agent revision. A newer revision -> `stale`; the row keeps (and
 *   the device shows) the changes. Acknowledging twice is harmless.
 * - resolve names the agent's proposed value by hash. If another device already resolved
 *   the conflict, the first choice stands and the request reports success without changing
 *   anything; if the agent proposed a newer value meanwhile -> `stale`.
 */
import type { RpcInput } from "@getpaseo/plugin";
import { matchesJsonHash } from "../../shared/changes/hash";
import { errorMessage } from "../../shared/eval/errors";
import { normalizePointer } from "../../shared/model/pointer";
import type { acknowledgeRpc, resolveConflictRpc, seenRpc, SurfaceRpcResult } from "../../shared/protocol/rpc";
import { planAcknowledge, planResolve, planSeen } from "./changes";
import { commitUserChange, lockedResult, notFoundResult } from "./drafts";
import type { PaseoApi } from "./record";
import type { SurfaceStore } from "./store";

/**
 * A device drew the form at `revision` for the first time. From the first such report on,
 * agent updates are changes to acknowledge (before it they build the first version).
 */
export async function markSeen(store: SurfaceStore, paseo: PaseoApi, input: RpcInput<typeof seenRpc>): Promise<SurfaceRpcResult> {
  return store.run(paseo, input.agentId, async (agent) => {
    const record = agent.surfaces.get(input.surfaceId);
    if (!record) return notFoundResult();
    const next = planSeen(record, input.revision, new Date().toISOString());
    if (!next) return { ok: true, revision: record.revision };
    const refused = await commitUserChange(paseo, record, next);
    return refused ?? { ok: true, revision: record.revision };
  });
}

export async function acknowledgeChanges(
  store: SurfaceStore,
  paseo: PaseoApi,
  input: RpcInput<typeof acknowledgeRpc>,
): Promise<SurfaceRpcResult> {
  return store.run(paseo, input.agentId, async (agent) => {
    const record = agent.surfaces.get(input.surfaceId);
    if (!record) return notFoundResult();
    if (input.seenRevision !== record.revision) {
      return {
        ok: false,
        code: "stale",
        reason: "stale_acknowledge",
        revision: record.revision,
        error: "The agent changed this form again. Check the latest changes, then acknowledge.",
      };
    }
    // Everything shown at this revision is now the acknowledged state.
    const next = planAcknowledge(record, new Date().toISOString());
    if (!next) return { ok: true, revision: record.revision };
    const refused = await commitUserChange(paseo, record, next);
    return refused ?? { ok: true, revision: record.revision };
  });
}

export async function resolveFieldConflict(
  store: SurfaceStore,
  paseo: PaseoApi,
  input: RpcInput<typeof resolveConflictRpc>,
): Promise<SurfaceRpcResult> {
  return store.run(paseo, input.agentId, async (agent) => {
    const record = agent.surfaces.get(input.surfaceId);
    if (!record) return notFoundResult();
    if (record.status !== "open") return lockedResult();
    let path: string;
    try {
      path = normalizePointer(input.path);
    } catch (error) {
      return { ok: false, code: "invalid", detail: errorMessage(error), error: errorMessage(error) };
    }
    const entry = record.drafts[path];
    // Already resolved (here or on another device): the first choice stands.
    if (!entry || entry.conflict !== true) return { ok: true, revision: record.revision };
    if (!matchesJsonHash(entry.base, input.theirsHash)) {
      return {
        ok: false,
        code: "stale",
        reason: "stale_conflict",
        revision: record.revision,
        error: "The agent proposed a newer value for this field. Check it and choose again.",
      };
    }
    let next;
    try {
      next = planResolve(record, path, input.choice, new Date().toISOString());
    } catch (error) {
      return { ok: false, code: "invalid", detail: errorMessage(error), error: errorMessage(error) };
    }
    if (!next) return { ok: true, revision: record.revision };
    const refused = await commitUserChange(paseo, record, next);
    return refused ?? { ok: true, revision: record.revision };
  });
}
