/**
 * What this renderer supports: the catalogs a form may name and the components the client
 * draws. There is no capability handshake with the agent; the tool description is how it
 * learns both (`server/prompt/tool-description.ts`).
 */
import { PASEO_CATALOG_ID, PASEO_COMPONENTS, SUPPORTED_CATALOG_IDS as CATALOG_IDS, resolveCatalogId } from "../a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../a2ui/spec";

/** The renderer's `supportedCatalogIds`: the basic catalog and the plugin's mix-in catalog. */
export const SUPPORTED_CATALOG_IDS: readonly string[] = CATALOG_IDS;

/**
 * Basic-catalog components the client renders today. The server uses this list to tell
 * the agent which components are drawn; others validate but show a placeholder.
 * Keep in sync with `client/components/registry.ts`.
 */
export const RENDERED_COMPONENTS = [
  "Text",
  "Column",
  "Row",
  "List",
  "Card",
  "Divider",
  "Button",
  "CheckBox",
  "ChoicePicker",
  "TextField",
  "Image",
  "Icon",
  "Video",
  "AudioPlayer",
  "Tabs",
  "Modal",
  "Slider",
  "DateTimeInput",
] as const;

export const RENDERED_COMPONENT_SET: ReadonlySet<string> = new Set(RENDERED_COMPONENTS);

/** Components of the mix-in catalog the client renders. Keep in sync with the registry too. */
export const RENDERED_PASEO_COMPONENTS: readonly string[] = PASEO_COMPONENTS;

/** The rendered components of each supported catalog. */
export const RENDERED_BY_CATALOG: Readonly<Record<string, ReadonlySet<string>>> = {
  [BASIC_CATALOG_ID]: RENDERED_COMPONENT_SET,
  [PASEO_CATALOG_ID]: new Set(RENDERED_PASEO_COMPONENTS),
};

/**
 * Whether the client draws `component` on a surface whose default catalog is
 * `surfaceCatalogId`: its type must be rendered in the catalog it resolves to. A component
 * that resolves to no catalog (only possible in a row stored before the server refused
 * that) is looked up in the basic catalog, as the client does
 * (`client/components/catalog-dispatch.ts`).
 */
export function isRenderedComponent(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null | undefined): boolean {
  const catalogId = resolveCatalogId(component, surfaceCatalogId) ?? BASIC_CATALOG_ID;
  if (!Object.prototype.hasOwnProperty.call(RENDERED_BY_CATALOG, catalogId)) return false;
  return typeof component.component === "string" && RENDERED_BY_CATALOG[catalogId]!.has(component.component);
}
