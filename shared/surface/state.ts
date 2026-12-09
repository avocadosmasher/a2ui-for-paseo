import type { ComponentDef } from "../a2ui/types";
import type { JsonObject, JsonValue } from "../model/json";

/**
 * The renderer-side state of one A2UI surface: the component map (adjacency list) and the
 * data model. Plain JSON so it can be stored in a timeline row and shared by server and client.
 */
export interface SurfaceState {
  surfaceId: string;
  /** Default catalog of the surface. Fixed once the surface is created. */
  catalogId: string | null;
  sendDataModel: boolean;
  /** Components keyed by id, in first-definition order. */
  components: Record<string, ComponentDef>;
  dataModel: JsonValue;
  metadata: JsonObject | null;
}

export function createSurfaceState(surfaceId: string): SurfaceState {
  return {
    surfaceId,
    catalogId: null,
    sendDataModel: false,
    components: {},
    dataModel: {},
    metadata: null,
  };
}

export function componentList(state: SurfaceState): ComponentDef[] {
  return Object.values(state.components);
}
