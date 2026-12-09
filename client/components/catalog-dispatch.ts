/**
 * Which catalog a drawn component is looked up in (the decision of `./registry.ts`, kept
 * apart from it so that it can be tested without React Native).
 *
 * A component is found in the catalog it resolves to: its own `@catalogId`, else the default
 * of its surface (spec: "Mixable catalogs and component resolution logic"). Its name alone
 * does not decide: an `OpenChoicePicker` that resolves to the basic catalog is not drawn as
 * one, and neither is a basic component that names the mix-in catalog.
 *
 * A component that resolves to no catalog at all (no `@catalogId` on a surface without a
 * default) is looked up in the basic catalog, as every component was before there were two
 * catalogs: the server refuses such a component when the agent sends it, so only a row
 * stored before that check can hold one, and that row keeps drawing as it did.
 */
import { resolveCatalogId } from "../../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../../shared/a2ui/spec";

export interface DispatchTarget {
  catalogId: string;
  type: string;
}

export function dispatchTarget(component: { readonly [key: string]: unknown }, surfaceCatalogId: string | null): DispatchTarget | null {
  const type = component.component;
  if (typeof type !== "string") return null;
  return { catalogId: resolveCatalogId(component, surfaceCatalogId) ?? BASIC_CATALOG_ID, type };
}
