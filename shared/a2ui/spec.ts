/**
 * Every A2UI-version-specific name used by this plugin lives here (plus the vendored
 * schema files next to this module). A future spec version should only need changes in
 * `shared/a2ui/`.
 *
 * Source: A2UI v1.0 specification, https://a2ui.org/specification/v1.0-a2ui/
 */

/** Value of the `version` field on every v1.0 envelope. */
export const A2UI_VERSION = "1.0" as const;

/** Data binding key: `{"@path": "/json/pointer"}`. */
export const PATH_KEY = "@path" as const;
/** Function call key: `{"@call": "name", "args": {...}}`. */
export const CALL_KEY = "@call" as const;
/** Validation rules on checkable components. */
export const CHECKS_KEY = "@checks" as const;
/** Component-level catalog override. */
export const COMPONENT_CATALOG_KEY = "@catalogId" as const;
/** Component-level accessibility attributes. */
export const ACCESSIBILITY_KEY = "@accessibility" as const;
/** Component-level metadata. */
export const COMPONENT_METADATA_KEY = "@metadata" as const;
/** Reserved system function that returns the template iteration index. */
export const INDEX_FUNCTION = "@index" as const;
/** The component that must exist for a surface to render. */
export const ROOT_COMPONENT_ID = "root" as const;
/** Reserved container name; agents may not define it. */
export const SURFACE_COMPONENT = "Surface" as const;

/** Agent -> renderer message keys that change surfaces. */
export const SURFACE_MESSAGE_TYPES = [
  "createSurface",
  "updateComponents",
  "updateDataModel",
  "deleteSurface",
] as const;
export type SurfaceMessageType = (typeof SURFACE_MESSAGE_TYPES)[number];

/** Agent -> renderer function-RPC message keys (not supported by this plugin). */
export const FUNCTION_RPC_MESSAGE_TYPES = ["callRendererFunction", "agentFunctionResponse"] as const;

/** Catalog id of the basic catalog shipped with the v1.0 spec. */
export const BASIC_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

/** The 18 components of the basic catalog. */
export const BASIC_COMPONENTS = [
  "Text",
  "Image",
  "Icon",
  "Video",
  "AudioPlayer",
  "Row",
  "Column",
  "List",
  "Card",
  "Tabs",
  "Modal",
  "Divider",
  "Button",
  "CheckBox",
  "TextField",
  "DateTimeInput",
  "ChoicePicker",
  "Slider",
] as const;
export type BasicComponentName = (typeof BASIC_COMPONENTS)[number];

/** The 14 functions of the basic catalog (plus the system function `@index`). */
export const BASIC_FUNCTIONS = [
  "required",
  "regex",
  "length",
  "numeric",
  "email",
  "formatString",
  "formatNumber",
  "formatCurrency",
  "formatDate",
  "pluralize",
  "openUrl",
  "and",
  "or",
  "not",
] as const;
export type BasicFunctionName = (typeof BASIC_FUNCTIONS)[number];

/**
 * Component properties that hold component ids, by component type. Validators use these
 * to check that references resolve (spec: "Validator compliance when defining catalogs").
 * `single` holds one `ComponentId`/`Child`; `list` holds a `ChildList`.
 */
export const CHILD_REFERENCE_PROPERTIES: Record<
  BasicComponentName,
  { single?: readonly string[]; list?: readonly string[]; tabs?: true }
> = {
  Text: {},
  Image: {},
  Icon: {},
  Video: {},
  AudioPlayer: {},
  Row: { list: ["children"] },
  Column: { list: ["children"] },
  List: { list: ["children"] },
  Card: { single: ["child"] },
  Tabs: { tabs: true },
  Modal: { single: ["trigger", "content"] },
  Divider: {},
  Button: { single: ["child"] },
  CheckBox: {},
  TextField: {},
  DateTimeInput: {},
  ChoicePicker: {},
  Slider: {},
};

// The identifier rule for component ids and catalog entity names (UAX #31) is in
// `./identifier.ts`: it must not be a regex literal here (see that file).

/** Error codes used in renderer -> agent `error` messages. */
export const ERROR_CODES = {
  validationFailed: "VALIDATION_FAILED",
  integrity: "INTEGRITY_ERROR",
  expression: "EXPRESSION_ERROR",
  execution: "EXECUTION_ERROR",
} as const;
