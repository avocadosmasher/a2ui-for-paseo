/**
 * Rebuilds an agent's surfaces from its timeline after a daemon or plugin restart.
 * The rows hold the complete surface state, so the newest row of each surface is enough.
 *
 * Only the live copy of a surface is a row of type `surface`; every older copy was replaced
 * in place by a "moved" marker. So the live copy is the `surface` row with the highest
 * generation, if there is one. The highest generation of ANY row of a surface id (markers
 * included, also those of a deleted surface) is returned as well: a new row must get a
 * higher one, or its id would collide with an old marker and replace it in place.
 *
 * A "deleted" marker with a higher generation than the newest `surface` row normally means
 * that row is a leftover (its own marker was never written) and the surface is gone. The
 * exception are rows written before generations continued across a deletion: there a form
 * created again after a deletion started at generation 0 below the old marker. Such a row
 * was written after the deletion, which its timestamp shows, and it is the live form.
 */
import { SURFACE_ROW_KIND, surfaceRowDataSchema, type SurfaceRow } from "../../shared/protocol/timeline";
import { fromRow, type PaseoApi, type SurfaceRecord } from "./record";

const PAGE_SIZE = 200;
const MAX_PAGES = 25;

export interface RebuiltSurfaces {
  surfaces: Map<string, SurfaceRecord>;
  /** Highest row generation ever used per surface id (live, moved or deleted). */
  generations: Map<string, number>;
}

export async function rebuildFromTimeline(paseo: PaseoApi, agentId: string): Promise<RebuiltSurfaces> {
  const timeline = paseo.agents.ref(agentId).timeline;
  const live = new Map<string, SurfaceRow>();
  const generations = new Map<string, number>();
  const deleted = new Map<string, { generation: number; at: string }>();
  let page = await timeline.refetch({ direction: "tail", limit: PAGE_SIZE });
  for (let pageIndex = 0; ; pageIndex += 1) {
    for (const entry of page.entries) {
      const item = entry.item;
      if (item.type !== "plugin" || item.kind !== SURFACE_ROW_KIND) continue;
      const parsed = surfaceRowDataSchema.safeParse(item.data);
      if (!parsed.success) continue;
      const data = parsed.data;
      generations.set(data.surfaceId, Math.max(generations.get(data.surfaceId) ?? 0, data.generation));
      if (data.type === "moved") {
        const known = deleted.get(data.surfaceId);
        if (data.reason === "deleted" && (!known || data.generation > known.generation)) {
          deleted.set(data.surfaceId, { generation: data.generation, at: data.at });
        }
        continue;
      }
      const known = live.get(data.surfaceId);
      if (!known || data.generation > known.generation) live.set(data.surfaceId, data);
    }
    if (!page.hasOlder || !page.startCursor || pageIndex + 1 >= MAX_PAGES) break;
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: PAGE_SIZE });
  }
  const surfaces = new Map<string, SurfaceRecord>();
  for (const [surfaceId, row] of live) {
    const removal = deleted.get(surfaceId);
    if (removal && removal.generation > row.generation && !(row.updatedAt > removal.at)) continue;
    surfaces.set(surfaceId, fromRow(agentId, row));
  }
  return { surfaces, generations };
}
