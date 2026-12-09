/**
 * Which properties of a component show a value ("display slots"). The list is read from the
 * catalog schemas (the vendored basic catalog and the plugin's mix-in catalog): every
 * property typed `DynamicString`, `DynamicNumber`,
 * `DynamicBoolean`, `DynamicStringList`, `DynamicValue` or `DataBinding` is a slot, also
 * inside arrays (`options/<n>/label`, `tabs/<n>/title`). Enumerated styling properties
 * (`variant`, `align`, ...), child references, `action`, `@checks` and `@accessibility`
 * are not. New catalog components are therefore tracked without any per-component code.
 *
 * Server-side only (imports the catalog JSON); the client reads slot keys from the row.
 */
import { OPEN_CHOICE_PICKER, QUESTION } from "../a2ui/catalogs";
import { isDataBinding, isFunctionCall } from "../a2ui/dynamic";
import basicCatalog from "../a2ui/schemas/basic_catalog.json";
import paseoCatalog from "../a2ui/schemas/paseo_catalog.json";
import { ACCESSIBILITY_KEY, CHECKS_KEY } from "../a2ui/spec";
import type { ComponentDef } from "../a2ui/types";
import { isJsonObject } from "../model/json";

const DISPLAY_TYPE = /#\/\$defs\/(Dynamic(String|Number|Boolean|StringList|Value)|DataBinding)$/;
const SKIPPED_PROPERTIES = new Set(["action", CHECKS_KEY, ACCESSIBILITY_KEY, "weight", "id", "component"]);
/** Properties treated as slots on components the catalog does not describe. */
const FALLBACK_PROPERTIES = ["text", "label", "value", "title", "description"];

type Schema = Record<string, unknown>;

function collect(schema: unknown, path: string, out: Set<string>): void {
  if (!isJsonObject(schema)) return;
  const node = schema as Schema;
  if (typeof node.$ref === "string" && DISPLAY_TYPE.test(node.$ref) && path) out.add(path);
  for (const key of ["allOf", "oneOf", "anyOf"] as const) {
    const branches = node[key];
    if (Array.isArray(branches)) for (const branch of branches) collect(branch, path, out);
  }
  if (isJsonObject(node.properties)) {
    for (const [name, child] of Object.entries(node.properties)) {
      if (!path && SKIPPED_PROPERTIES.has(name)) continue;
      collect(child, path ? `${path}/${name}` : name, out);
    }
  }
  if (node.items !== undefined && path) collect(node.items, `${path}/*`, out);
}

const patternCache = new Map<string, readonly string[] | null>();

/**
 * The component maps of every supported catalog, the basic one first. A component is looked
 * up by its name: no name is in two catalogs (`shared/a2ui/catalogs.ts`), and validation has
 * already made sure that each stored component resolves to the catalog that declares it.
 */
const CATALOG_COMPONENT_MAPS = [basicCatalog, paseoCatalog].map((catalog) => (catalog as unknown as { components: Record<string, unknown> }).components);

/** Slot patterns of a catalog component (`*` stands for an array index); null when unknown. */
export function slotPatterns(componentType: string): readonly string[] | null {
  if (patternCache.has(componentType)) return patternCache.get(componentType)!;
  const components = CATALOG_COMPONENT_MAPS.find((map) => Object.prototype.hasOwnProperty.call(map, componentType));
  let patterns: string[] | null = null;
  if (components) {
    const found = new Set<string>();
    collect(components[componentType], "", found);
    patterns = [...found];
  }
  patternCache.set(componentType, patterns);
  return patterns;
}

function expand(value: unknown, segments: readonly string[], prefix: string, out: string[]): void {
  if (segments.length === 0) {
    if (value !== undefined) out.push(prefix);
    return;
  }
  const [head, ...rest] = segments as [string, ...string[]];
  if (head === "*") {
    if (!Array.isArray(value)) return;
    value.forEach((entry, index) => expand(entry, rest, prefix ? `${prefix}/${index}` : String(index), out));
    return;
  }
  // A binding or call is a leaf even when the pattern goes deeper (`name/svgPath`).
  if (!isJsonObject(value) || isDataBinding(value) || isFunctionCall(value)) return;
  if (!Object.prototype.hasOwnProperty.call(value, head)) return;
  expand(value[head], rest, prefix ? `${prefix}/${head}` : head, out);
}

/**
 * Slots that exist also while the property is absent (their text is then empty), so that the
 * agent adding or removing the text is a change of that text like any other. Only for the
 * mix-in components: a `Question`'s `summary` and `details` (explanations the user reads) and
 * an `OpenChoicePicker`'s `otherLabel` (the free-text row's label, which reads "Other" when
 * absent). A basic component's optional property that appears is not tracked as a value
 * change, as before.
 */
const ALWAYS_PRESENT: Readonly<Record<string, readonly string[]>> = {
  [QUESTION]: ["summary", "details"],
  [OPEN_CHOICE_PICKER]: ["otherLabel"],
};

/** Concrete slot property paths present on `def`, in a stable order. */
export function slotPaths(def: ComponentDef): string[] {
  const patterns = slotPatterns(def.component);
  const out: string[] = [];
  if (patterns) {
    for (const pattern of patterns) expand(def, pattern.split("/"), "", out);
    if (Object.prototype.hasOwnProperty.call(ALWAYS_PRESENT, def.component)) {
      for (const path of ALWAYS_PRESENT[def.component]!) if (!out.includes(path) && patterns.includes(path)) out.push(path);
    }
    return [...new Set(out)];
  }
  for (const [name, value] of Object.entries(def)) {
    if (SKIPPED_PROPERTIES.has(name)) continue;
    if (isDataBinding(value) || isFunctionCall(value) || (FALLBACK_PROPERTIES.includes(name) && typeof value === "string")) {
      out.push(name);
    }
  }
  return out;
}
