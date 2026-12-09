/**
 * Applies a validated agent batch to the stored surfaces and writes their rows.
 *
 * The batch is planned first, for every surface it touches, and nothing is written or
 * changed in memory until every new row is known to fit (`RowTooLargeError` otherwise: the
 * tool call fails and the user keeps the form they see).
 *
 * Deleting and creating a surface:
 * - `deleteSurface` and `createSurface` of the same id in ONE tool call replace a form the
 *   user may be working on. That is an update, not a new form: it is compared with what the
 *   user saw, their unsent edits are kept, turned into conflicts or reported as dropped, and
 *   the acknowledge gate applies.
 * - `deleteSurface` alone removes the form; its row becomes a "removed" marker and the
 *   user's unsent edits go with it. A `createSurface` of that id in a LATER call is a new
 *   form: a new row at the end of the timeline (generations continue, so its row id never
 *   meets an old marker), with nothing to acknowledge and no edits carried over.
 */
import type { SurfaceMessage } from "../../shared/a2ui/types";
import type { ApplyResult } from "../../shared/surface/reducer";
import { messageType, surfaceIdOf } from "../../shared/surface/reducer";
import { planAgentUpdate, type AgentUpdateSummary } from "./changes";
import { fitRecord, newRecord, type PaseoApi, type SurfaceRecord } from "./record";
import { nextGeneration, type AgentSurfaces } from "./store";
import { writeMarkerRow, writeSurfaceRow } from "./timeline-sync";

export interface SurfaceChange {
  surfaceId: string;
  kind: "created" | "updated" | "deleted";
  revision: number;
  /** The surface had been submitted and is open for input again. */
  unlocked: boolean;
  /** What the user now has to do before answering, for the tool result (updates only). */
  note?: string;
}

/** Tells the agent what its update means for the user (it cannot see the form). */
function updateNote(summary: AgentUpdateSummary, replaced: boolean): string | undefined {
  const parts: string[] = [];
  if (replaced) {
    parts.push("You deleted and created this surface in one call while the user had it open, so it was handled as an update of the same form.");
  }
  if (summary.pendingValues > 0 || summary.notices > 0) {
    parts.push("The user is shown what changed and must acknowledge it before they can submit.");
  }
  if (summary.conflicts > 0) {
    parts.push(
      `${summary.conflicts} field(s) you changed hold an unsubmitted edit by the user: their value was kept and they are asked to choose between theirs and yours.`,
    );
  }
  if (summary.dropped > 0) parts.push(`${summary.dropped} unsubmitted user edit(s) were on fields you removed and are gone.`);
  return parts.length ? parts.join(" ") : undefined;
}

type Planned =
  | { kind: "deleted"; surfaceId: string; existing: SurfaceRecord }
  | { kind: "created"; surfaceId: string; record: SurfaceRecord }
  | { kind: "updated"; surfaceId: string; existing: SurfaceRecord; next: SurfaceRecord; unlocked: boolean; note?: string };

export async function applyAgentBatch(
  paseo: PaseoApi,
  agent: AgentSurfaces,
  messages: readonly SurfaceMessage[],
  result: ApplyResult,
): Promise<SurfaceChange[]> {
  const created = new Set(
    messages.filter((message) => messageType(message) === "createSurface").map((message) => surfaceIdOf(message)!),
  );
  const now = new Date().toISOString();

  // Plan everything first: a form that cannot be stored fails the call before any write.
  const planned: Planned[] = [];
  for (const surfaceId of result.touched) {
    const state = result.surfaces[surfaceId];
    const existing = agent.surfaces.get(surfaceId);
    if (!state) {
      if (existing) planned.push({ kind: "deleted", surfaceId, existing });
      continue;
    }
    if (!existing) {
      const record = newRecord(agent.agentId, state);
      record.generation = nextGeneration(agent, surfaceId);
      planned.push({ kind: "created", surfaceId, record: fitRecord(record) });
      continue;
    }
    // An agent update always applies and reopens a submitted form: the earlier answer may
    // no longer hold. Only the user's own unsubmitted edits are protected (see changes.ts).
    const plan = planAgentUpdate(
      existing,
      messages.filter((message) => surfaceIdOf(message) === surfaceId),
      state,
      now,
    );
    planned.push({
      kind: "updated",
      surfaceId,
      existing,
      next: fitRecord(plan.next),
      unlocked: existing.status === "submitted",
      note: updateNote(plan.summary, created.has(surfaceId)),
    });
  }

  const changes: SurfaceChange[] = [];
  for (const step of planned) {
    if (step.kind === "deleted") {
      await writeMarkerRow(paseo, step.existing, step.existing.generation, "deleted");
      agent.surfaces.delete(step.surfaceId);
      changes.push({ surfaceId: step.surfaceId, kind: "deleted", revision: step.existing.revision, unlocked: false });
    } else if (step.kind === "created") {
      await writeSurfaceRow(paseo, step.record);
      agent.surfaces.set(step.surfaceId, step.record);
      agent.generations.set(step.surfaceId, step.record.generation);
      changes.push({ surfaceId: step.surfaceId, kind: "created", revision: step.record.revision, unlocked: false });
    } else {
      await writeSurfaceRow(paseo, step.next);
      Object.assign(step.existing, step.next);
      changes.push({ surfaceId: step.surfaceId, kind: "updated", revision: step.next.revision, unlocked: step.unlocked, note: step.note });
    }
  }
  return changes;
}
