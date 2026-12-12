/**
 * Per-agent surface state on the server. All mutations for one agent run one at a time
 * (tool calls, draft saves, submits and turn ends can arrive concurrently). The first
 * access after a start loads the agent's surfaces back from its timeline.
 */
import { agentModelOf } from "../../shared/changes/drafts";
import type { SurfaceMap } from "../../shared/surface/reducer";
import type { AnsweredJournal } from "./answered";
import type { PaseoApi, SurfaceRecord } from "./record";
import { rebuildFromTimeline } from "./rebuild";

export interface AgentSurfaces {
  agentId: string;
  surfaces: Map<string, SurfaceRecord>;
  /**
   * Highest row generation used so far per surface id, also for surfaces that were deleted.
   * A row id is `<surfaceId>~<generation>`; reusing one would replace an old marker in place
   * instead of adding a row at the end of the timeline.
   */
  generations: Map<string, number>;
}

/** The generation for the next row of `surfaceId` (0 for an id never used before). */
export function nextGeneration(agent: AgentSurfaces, surfaceId: string): number {
  const used = agent.generations.get(surfaceId);
  return used === undefined ? 0 : used + 1;
}

interface Entry {
  data: AgentSurfaces | null;
  queue: Promise<unknown>;
}

export class SurfaceStore {
  private readonly agents = new Map<string, Entry>();

  /** `journal`: answers sent whose row could not be written (they stay answered across a restart). */
  constructor(readonly journal?: AnsweredJournal) {}

  /** Runs `task` with exclusive access to the agent's surfaces. */
  run<T>(paseo: PaseoApi, agentId: string, task: (agent: AgentSurfaces) => Promise<T>): Promise<T> {
    let entry = this.agents.get(agentId);
    if (!entry) {
      entry = { data: null, queue: Promise.resolve() };
      this.agents.set(agentId, entry);
    }
    const current = entry;
    const next = current.queue.then(async () => {
      if (!current.data) {
        let surfaces = new Map<string, SurfaceRecord>();
        let generations = new Map<string, number>();
        try {
          ({ surfaces, generations } = await rebuildFromTimeline(paseo, agentId));
          if (surfaces.size > 0) console.log(`[a2ui-for-paseo] restored ${surfaces.size} surface(s) for agent ${agentId}`);
        } catch (error) {
          console.error(`[a2ui-for-paseo] could not rebuild surfaces for agent ${agentId}:`, error);
        }
        await this.journal?.apply(paseo, agentId, surfaces).catch((error) => console.error(`[a2ui-for-paseo] could not read the answered notes of agent ${agentId}:`, error));
        current.data = { agentId, surfaces, generations };
      }
      return task(current.data);
    });
    current.queue = next.catch(() => undefined);
    return next;
  }

  /** Surfaces of an agent only if already loaded (no timeline read). */
  peek(agentId: string): AgentSurfaces | null {
    return this.agents.get(agentId)?.data ?? null;
  }

  forget(agentId: string): void {
    this.agents.delete(agentId);
  }
}

/** The surfaces as every device draws them: the agent's data with the user's unsent edits on top. */
export function surfaceMapOf(agent: AgentSurfaces): SurfaceMap {
  const map: SurfaceMap = {};
  for (const [id, record] of agent.surfaces) map[id] = record.state;
  return map;
}

/**
 * The agent's surfaces as the agent made them: each state with the user's unsubmitted edits
 * replayed out (`agentModelOf`, as `planAgentUpdate` does), or null when no surface has an
 * edit (the map would equal `surfaceMapOf`). A tool call words what it tells the agent about
 * data (warnings, notes) on this, so it never quotes or judges data the user typed and has
 * not sent; its security and size checks still run on what will be drawn.
 */
export function agentSurfaceMapOf(agent: AgentSurfaces): SurfaceMap | null {
  const map: SurfaceMap = {};
  let edited = false;
  for (const [id, record] of agent.surfaces) {
    if (Object.keys(record.drafts).length === 0) map[id] = record.state;
    else {
      edited = true;
      map[id] = { ...record.state, dataModel: agentModelOf(record.state.dataModel, record.drafts) };
    }
  }
  return edited ? map : null;
}
