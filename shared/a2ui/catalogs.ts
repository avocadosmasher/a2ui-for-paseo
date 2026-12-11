/**
 * The catalogs this renderer supports and how a component finds its catalog.
 *
 * Two catalogs: the A2UI v1.0 basic catalog and the plugin's own mix-in catalog
 * (`./schemas/paseo_catalog.json`), which adds six components, `OpenChoicePicker`,
 * `Question`, `StylePreview`, `DateRangeInput`, `AttachmentInput` and `VoiceInput`. Forms keep the basic catalog as their surface default and name the mix-in per
 * component with `@catalogId` (spec: "Mixable catalogs and component resolution logic").
 * Component ids are per surface, not per catalog, so a `Question` or a `StylePreview` holds a component of
 * either catalog.
 *
 * No catalog JSON is imported here, so client code may import this module.
 */
import { BASIC_CATALOG_ID, BASIC_COMPONENTS, COMPONENT_CATALOG_KEY } from "./spec";

/** Catalog id of the plugin's mix-in catalog (`$id` and `catalogId` of its document). */
export const PASEO_CATALOG_ID = "urn:a2ui-for-paseo:catalog:v1";

/** A choice with a built-in "type your own" row. */
export const OPEN_CHOICE_PICKER = "OpenChoicePicker";

/** A question with its explanation (title, summary, folded details) above the component that answers it. */
export const QUESTION = "Question";

/** A sample (one child) drawn with style values that may follow an input, so the user sees what is being chosen. */
export const STYLE_PREVIEW = "StylePreview";

/** A period of whole days picked on one calendar; writes its first and last day to two paths. */
export const DATE_RANGE_INPUT = "DateRangeInput";

/** Photos or files the user attaches; the bound array holds references to files the daemon stored (`shared/attachments.ts`). */
export const ATTACHMENT_INPUT = "AttachmentInput";

/** A spoken answer the user records; the bound path holds one reference to the stored recording. */
export const VOICE_INPUT = "VoiceInput";

/** The components of the mix-in catalog. */
export const PASEO_COMPONENTS = [OPEN_CHOICE_PICKER, QUESTION, STYLE_PREVIEW, DATE_RANGE_INPUT, ATTACHMENT_INPUT, VOICE_INPUT] as const;

/**
 * The inputs of both catalogs: the components that write what the user enters to the data
 * paths their input properties are bound to (`inputProperties`). A test derives this list
 * from the catalog schemas.
 */
export const INPUT_COMPONENTS: readonly string[] = ["CheckBox", "ChoicePicker", "DateTimeInput", "OpenChoicePicker", "Slider", "TextField", DATE_RANGE_INPUT, ATTACHMENT_INPUT, VOICE_INPUT];

/** Inputs that do not write to `value`: `DateRangeInput` writes its first day to `start` and its last to `end`. */
const OWN_INPUT_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  [DATE_RANGE_INPUT]: ["start", "end"],
};
const VALUE_ONLY: readonly string[] = ["value"];

/**
 * The properties of a component of type `type` whose binding is where the user's edits go:
 * `value` for every input of the basic catalog and for `OpenChoicePicker`, `start` and `end`
 * for `DateRangeInput`. Each such property is one data path, one draft, one conflict. Names
 * are unique across the two catalogs, so the name decides.
 */
export function inputProperties(type: unknown): readonly string[] {
  return typeof type === "string" && Object.prototype.hasOwnProperty.call(OWN_INPUT_PROPERTIES, type) ? OWN_INPUT_PROPERTIES[type]! : VALUE_ONLY;
}

/** Every catalog a surface, a component or a function call may name. */
export const SUPPORTED_CATALOG_IDS: readonly string[] = [BASIC_CATALOG_ID, PASEO_CATALOG_ID];

/** Component names by catalog. No name is in two catalogs (a test keeps it so). */
export const CATALOG_COMPONENTS: Readonly<Record<string, readonly string[]>> = {
  [BASIC_CATALOG_ID]: BASIC_COMPONENTS,
  [PASEO_CATALOG_ID]: PASEO_COMPONENTS,
};

export function isSupportedCatalog(catalogId: unknown): catalogId is string {
  return typeof catalogId === "string" && SUPPORTED_CATALOG_IDS.includes(catalogId);
}

/**
 * Child-reference properties of the mix-in components, as `CHILD_REFERENCE_PROPERTIES` in
 * `./spec.ts` lists them for the basic catalog. `OpenChoicePicker`, `DateRangeInput`, `AttachmentInput` and `VoiceInput` have no children; `Question`
 * and `StylePreview` have one, `child` (a `ComponentId`, like the basic `Card`'s).
 */
export const PASEO_CHILD_REFERENCE_PROPERTIES: Readonly<Record<string, { single?: readonly string[]; list?: readonly string[]; tabs?: true }>> = {
  [OPEN_CHOICE_PICKER]: {},
  [QUESTION]: { single: ["child"] },
  [STYLE_PREVIEW]: { single: ["child"] },
  [DATE_RANGE_INPUT]: {},
  [ATTACHMENT_INPUT]: {},
  [VOICE_INPUT]: {},
};

/** The catalog that declares a component of this name, or null. */
export function catalogDefining(componentType: string): string | null {
  for (const catalogId of SUPPORTED_CATALOG_IDS) {
    if (CATALOG_COMPONENTS[catalogId]!.includes(componentType)) return catalogId;
  }
  return null;
}

/**
 * The catalog a component resolves to, in the spec's order: its own `@catalogId`, else the
 * default of its surface, else none (null: a resolution error, there is no fallback).
 * `surfaceCatalogId` is what `createSurface` named, or null when it named nothing.
 */
export function resolveCatalogId(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): string | null {
  const own = component[COMPONENT_CATALOG_KEY];
  if (typeof own === "string") return own;
  return typeof surfaceCatalogId === "string" ? surfaceCatalogId : null;
}

/** Whether `component` is the mix-in's `OpenChoicePicker`: by its name and by its resolved catalog. */
export function isOpenChoicePicker(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  return component.component === OPEN_CHOICE_PICKER && resolveCatalogId(component, surfaceCatalogId) === PASEO_CATALOG_ID;
}

/** Whether `component` is the mix-in's `Question`: by its name and by its resolved catalog. */
export function isQuestion(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  return component.component === QUESTION && resolveCatalogId(component, surfaceCatalogId) === PASEO_CATALOG_ID;
}

/** Whether `component` is the mix-in's `StylePreview`: by its name and by its resolved catalog. */
export function isStylePreview(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  return component.component === STYLE_PREVIEW && resolveCatalogId(component, surfaceCatalogId) === PASEO_CATALOG_ID;
}

/** Whether `component` is the mix-in's `DateRangeInput`: by its name and by its resolved catalog. */
export function isDateRangeInput(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  return component.component === DATE_RANGE_INPUT && resolveCatalogId(component, surfaceCatalogId) === PASEO_CATALOG_ID;
}

/** Whether `component` is the mix-in's `AttachmentInput`: by its name and by its resolved catalog. */
export function isAttachmentInput(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  return component.component === ATTACHMENT_INPUT && resolveCatalogId(component, surfaceCatalogId) === PASEO_CATALOG_ID;
}

/** Whether `component` is the mix-in's `VoiceInput`: by its name and by its resolved catalog. */
export function isVoiceInput(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  return component.component === VOICE_INPUT && resolveCatalogId(component, surfaceCatalogId) === PASEO_CATALOG_ID;
}
