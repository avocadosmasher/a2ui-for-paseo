/**
 * TypeScript shapes for the A2UI v1.0 wire format, as far as this plugin uses them.
 * The authoritative definition is the vendored JSON schema in `./schemas/`; these types
 * are loose on purpose (validated data is narrowed at runtime).
 */
import type { JsonObject, JsonValue } from "../model/json";
import {
  ACCESSIBILITY_KEY,
  CALL_KEY,
  CHECKS_KEY,
  COMPONENT_CATALOG_KEY,
  COMPONENT_METADATA_KEY,
  PATH_KEY,
} from "./spec";

export interface DataBinding {
  [PATH_KEY]: string;
}

export interface FunctionCall {
  [CALL_KEY]: string;
  catalogId?: string;
  args?: Record<string, JsonValue>;
}

/** A literal, a data binding, or a function call. */
export type DynamicValue = JsonValue;

export interface CheckRule {
  condition: DataBinding | FunctionCall;
  message?: string;
}

export interface AccessibilityAttributes {
  label?: DynamicValue;
  description?: DynamicValue;
  live?: "off" | "polite" | "assertive";
  hidden?: DynamicValue;
}

/** A component definition as stored on a surface (flat adjacency-list entry). */
export interface ComponentDef extends JsonObject {
  id: string;
  component: string;
}

export interface ComponentEnvelopeFields {
  [COMPONENT_CATALOG_KEY]?: string;
  [ACCESSIBILITY_KEY]?: AccessibilityAttributes;
  [COMPONENT_METADATA_KEY]?: JsonObject;
  [CHECKS_KEY]?: CheckRule[];
}

/** Template form of `ChildList`. `path` is a plain JSON Pointer string, not a binding. */
export interface ChildTemplate {
  componentId: string;
  path: string;
}

export type ChildList = string[] | ChildTemplate;

export interface CreateSurfacePayload {
  surfaceId: string;
  catalogId?: string;
  sendDataModel?: boolean;
  components?: ComponentDef[];
  dataModel?: JsonObject;
  metadata?: JsonObject;
}

export interface UpdateComponentsPayload {
  surfaceId: string;
  components: ComponentDef[];
}

export interface UpdateDataModelPayload {
  surfaceId: string;
  path?: string;
  value: JsonValue;
}

export interface DeleteSurfacePayload {
  surfaceId: string;
}

export type SurfaceMessage =
  | { version: string; createSurface: CreateSurfacePayload }
  | { version: string; updateComponents: UpdateComponentsPayload }
  | { version: string; updateDataModel: UpdateDataModelPayload }
  | { version: string; deleteSurface: DeleteSurfacePayload };

/** Agent action definition on interactive components. */
export type ActionDef =
  | {
      event: {
        name: string;
        userMessage?: DynamicValue;
        context?: Record<string, DynamicValue>;
      };
    }
  | { functionCall: FunctionCall };

/** Renderer -> agent `action` message (spec section "action"). */
export interface ActionMessage {
  version: string;
  action: {
    name: string;
    surfaceId: string;
    sourceComponentId: string;
    timestamp: string;
    userMessage?: string;
    context: JsonObject;
    metadata?: JsonObject;
  };
}

/** Structured validation outcome used by checks and validator functions. */
export interface ValidationResult {
  valid: boolean;
  code?: string;
  message?: string;
  severity?: "error" | "warning" | "info";
}
