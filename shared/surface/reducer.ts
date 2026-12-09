/**
 * Applies A2UI agent -> renderer surface messages to surface state.
 *
 * Rules (A2UI v1.0 spec, "Envelope message structure" and "Data model updates"):
 * - `createSurface` on an existing id is an integrity error; it may carry `dataModel`
 *   (applied first) and `components`.
 * - `updateComponents` upserts by id: a component definition is replaced in full.
 *   Duplicate ids inside one message are an integrity error.
 * - `updateDataModel` replaces the value at `path` (default `/`); `value: null` deletes it.
 * - `deleteSurface` removes the surface; deleting an unknown surface is a no-op.
 * - Updates to a surface that does not exist are integrity errors.
 *
 * Rendering-time rules that are not enforced here: nothing renders until a `root`
 * component exists (earlier components stay buffered in the map), and references to
 * components that do not exist are skipped by the renderer.
 */
import { SURFACE_MESSAGE_TYPES, type SurfaceMessageType } from "../a2ui/spec";
import type { ComponentDef, SurfaceMessage } from "../a2ui/types";
import type { JsonValue } from "../model/json";
import { cloneJson, isJsonObject } from "../model/json";
import { DataError, deleteAt, setAt } from "../model/pointer";
import { createSurfaceState, type SurfaceState } from "./state";

export type SurfaceMap = Record<string, SurfaceState>;

export interface ReducerIssue {
  /** Index of the message in the batch. */
  messageIndex: number;
  code: "INTEGRITY_ERROR" | "DATA_ERROR";
  surfaceId: string;
  message: string;
}

export interface ApplyResult {
  surfaces: SurfaceMap;
  issues: ReducerIssue[];
  /** Surfaces created, changed or deleted by the batch, in first-touch order. */
  touched: string[];
  deleted: string[];
}

export function messageType(message: unknown): SurfaceMessageType | null {
  if (!isJsonObject(message)) return null;
  return SURFACE_MESSAGE_TYPES.find((type) => type in message) ?? null;
}

function upsertComponents(state: SurfaceState, components: readonly ComponentDef[]): string | null {
  const seen = new Set<string>();
  for (const component of components) {
    if (seen.has(component.id)) return `duplicate component id "${component.id}" in one message`;
    seen.add(component.id);
  }
  const next = { ...state.components };
  for (const component of components) next[component.id] = cloneJson(component);
  state.components = next;
  return null;
}

function writeData(state: SurfaceState, path: string | undefined, value: JsonValue): void {
  const pointer = path ?? "/";
  state.dataModel = value === null ? deleteAt(state.dataModel, pointer) : setAt(state.dataModel, pointer, value);
}

/**
 * Applies `messages` in order. Messages that fail leave their surface unchanged and are
 * reported in `issues`; later messages still apply (the caller decides whether a batch
 * with issues is accepted).
 */
export function applyMessages(surfaces: SurfaceMap, messages: readonly SurfaceMessage[]): ApplyResult {
  const result: SurfaceMap = { ...surfaces };
  const issues: ReducerIssue[] = [];
  const touched: string[] = [];
  const deleted: string[] = [];
  const touch = (id: string) => {
    if (!touched.includes(id)) touched.push(id);
  };

  messages.forEach((message, messageIndex) => {
    const fail = (surfaceId: string, text: string, code: ReducerIssue["code"] = "INTEGRITY_ERROR") =>
      issues.push({ messageIndex, code, surfaceId, message: text });
    try {
      if ("createSurface" in message) {
        const payload = message.createSurface;
        if (result[payload.surfaceId]) {
          // Names the way to bring a form back: a model that only wants to show the form
          // again otherwise deletes and recreates it, retyping the user's answers.
          fail(
            payload.surfaceId,
            `surface "${payload.surfaceId}" already exists and still holds the user's values. To show it again as it is, call with only {"reopen":"${payload.surfaceId}"}. To change it, send updateDataModel/updateComponents for only what changes. To ask something else, create a form with a new surfaceId; this one stays in the chat as the record of its answer. Do not recreate it under the same id`,
          );
          return;
        }
        const state = createSurfaceState(payload.surfaceId);
        state.catalogId = payload.catalogId ?? null;
        state.sendDataModel = payload.sendDataModel === true;
        state.metadata = payload.metadata ? cloneJson(payload.metadata) : null;
        if (payload.dataModel) state.dataModel = cloneJson(payload.dataModel);
        if (payload.components) {
          const error = upsertComponents(state, payload.components);
          if (error) {
            fail(payload.surfaceId, error);
            return;
          }
        }
        result[payload.surfaceId] = state;
        touch(payload.surfaceId);
        const deletedIndex = deleted.indexOf(payload.surfaceId);
        if (deletedIndex >= 0) deleted.splice(deletedIndex, 1);
      } else if ("updateComponents" in message) {
        const payload = message.updateComponents;
        const current = result[payload.surfaceId];
        if (!current) {
          fail(payload.surfaceId, `surface "${payload.surfaceId}" does not exist; send createSurface first`);
          return;
        }
        const state = { ...current };
        const error = upsertComponents(state, payload.components);
        if (error) {
          fail(payload.surfaceId, error);
          return;
        }
        result[payload.surfaceId] = state;
        touch(payload.surfaceId);
      } else if ("updateDataModel" in message) {
        const payload = message.updateDataModel;
        const current = result[payload.surfaceId];
        if (!current) {
          fail(payload.surfaceId, `surface "${payload.surfaceId}" does not exist; send createSurface first`);
          return;
        }
        const state = { ...current };
        writeData(state, payload.path, payload.value);
        result[payload.surfaceId] = state;
        touch(payload.surfaceId);
      } else if ("deleteSurface" in message) {
        const id = message.deleteSurface.surfaceId;
        if (result[id]) {
          delete result[id];
          touch(id);
          if (!deleted.includes(id)) deleted.push(id);
        }
      }
    } catch (error) {
      const surfaceId = surfaceIdOf(message) ?? "";
      if (error instanceof DataError) fail(surfaceId, error.message, "DATA_ERROR");
      else throw error;
    }
  });

  return { surfaces: result, issues, touched, deleted };
}

export function surfaceIdOf(message: SurfaceMessage): string | null {
  const type = messageType(message);
  if (!type) return null;
  const payload = (message as unknown as Record<string, { surfaceId?: unknown }>)[type];
  return typeof payload?.surfaceId === "string" ? payload.surfaceId : null;
}
