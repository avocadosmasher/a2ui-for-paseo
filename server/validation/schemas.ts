/**
 * Loads the vendored official A2UI v1.0 JSON schemas into one Ajv (JSON Schema 2020-12)
 * instance. The envelope schemas reference the catalog as `catalog.json`; per the spec
 * ("Swappable Catalogs & Validation") that name is mapped to the basic catalog here. The
 * plugin's own mix-in catalog (`paseo_catalog.json`, one component) is registered next to it;
 * `CATALOGS` lists both for the validators, which check each component against the catalog
 * it resolves to.
 *
 * The schemas are registered twice:
 * - unmodified, under their official `$id`s (used for renderer -> agent messages);
 * - as a "flat" copy under `FLAT_BASE`, used to validate agent -> renderer messages node by
 *   node. The official `FunctionCall` is a `oneOf` over all 14 function signatures plus
 *   `@index`, and every signature validates its arguments, which may be function calls
 *   again: one more nesting level multiplies Ajv's work by about 9, so a 600-byte message
 *   can run for hours. In the flat copy `FunctionCall` only says "an object with `@call`",
 *   and `Component` only says "an object"; the validator (`gate.ts`) picks the one schema
 *   named by `@call` / `component` and checks every component and every call exactly once.
 *   Each `oneOf` branch has a distinct `const` name, so the result is the same as the
 *   official schema's, in time proportional to the message size.
 */
import Ajv2020, { type ValidateFunction } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import agentToRenderer from "../../shared/a2ui/schemas/agent_to_renderer.json";
import basicCatalog from "../../shared/a2ui/schemas/basic_catalog.json";
import commonTypes from "../../shared/a2ui/schemas/common_types.json";
import paseoCatalog from "../../shared/a2ui/schemas/paseo_catalog.json";
import rendererToAgent from "../../shared/a2ui/schemas/renderer_to_agent.json";

export const SCHEMA_BASE = "https://a2ui.org/specification/v1_0/";
export const COMMON_ID = `${SCHEMA_BASE}common_types.json`;
export const CATALOG_ID_URI = `${SCHEMA_BASE}catalog.json`;
export const AGENT_TO_RENDERER_ID = `${SCHEMA_BASE}agent_to_renderer.json`;
export const RENDERER_TO_AGENT_ID = `${SCHEMA_BASE}renderer_to_agent.json`;
/** Base URI of the flat copies; relative refs between them resolve inside this folder. */
export const FLAT_BASE = `${SCHEMA_BASE}a2ui-for-paseo-flat/`;
export const FLAT_COMMON_ID = `${FLAT_BASE}common_types.json`;
export const FLAT_CATALOG_ID = `${FLAT_BASE}catalog.json`;
export const FLAT_ENVELOPE_ID = `${FLAT_BASE}agent_to_renderer.json`;
/**
 * File name the mix-in catalog is registered under, next to `catalog.json`. Its own `$id`
 * is a URN, against which its relative refs (`common_types.json#/...`) cannot be resolved;
 * like the basic catalog it is therefore registered inside the schema folder.
 */
export const PASEO_CATALOG_FILE = "paseo_catalog.json";
export const FLAT_PASEO_CATALOG_ID = `${FLAT_BASE}${PASEO_CATALOG_FILE}`;

type Schema = Record<string, unknown>;

export type CatalogDocument = Schema & {
  catalogId: string;
  components: Record<string, Schema>;
  functions?: Record<string, Schema>;
  $defs: Record<string, Schema>;
};

/** The basic catalog. Functions exist only here: the mix-in catalog declares none. */
export const catalogSchema = basicCatalog as unknown as CatalogDocument & { functions: Record<string, Schema> };
/** The plugin's mix-in catalog (`OpenChoicePicker`), the document as it is in the file. */
export const paseoCatalogSchema = paseoCatalog as unknown as CatalogDocument;
export const commonSchema = commonTypes as unknown as Schema & { $defs: Record<string, Schema> };
export const envelopeSchema = agentToRenderer as unknown as Schema & { $defs: Record<string, Schema> };

/** One supported catalog as the validators need it. */
export interface CatalogEntry {
  /** The catalog id agents write (`catalogId`, `@catalogId`). */
  id: string;
  /** How error messages call it. */
  label: string;
  schema: CatalogDocument;
  /** The name relative `$ref`s use for it (`catalog.json#/components/Text`). */
  file: string;
  /** `$id` of its flat copy. */
  flatId: string;
}

export const BASIC_CATALOG: CatalogEntry = {
  id: catalogSchema.catalogId,
  label: "the basic catalog",
  schema: catalogSchema,
  file: "catalog.json",
  flatId: FLAT_CATALOG_ID,
};

export const PASEO_CATALOG: CatalogEntry = {
  id: paseoCatalogSchema.catalogId,
  label: `catalog "${paseoCatalogSchema.catalogId}"`,
  schema: paseoCatalogSchema,
  file: PASEO_CATALOG_FILE,
  flatId: FLAT_PASEO_CATALOG_ID,
};

/** Every supported catalog, the basic one first. */
export const CATALOGS: readonly CatalogEntry[] = [BASIC_CATALOG, PASEO_CATALOG];

export function catalogById(catalogId: unknown): CatalogEntry | undefined {
  return CATALOGS.find((catalog) => catalog.id === catalogId);
}

/** The catalog that declares a component of this name (names are unique across catalogs). */
export function catalogDeclaring(componentType: string): CatalogEntry | undefined {
  return CATALOGS.find((catalog) => Object.prototype.hasOwnProperty.call(catalog.schema.components, componentType));
}

/** The definition of a component in one catalog, or undefined. */
export function componentDefinition(catalog: CatalogEntry, componentType: string): Schema | undefined {
  return Object.prototype.hasOwnProperty.call(catalog.schema.components, componentType) ? catalog.schema.components[componentType] : undefined;
}

let ajvInstance: Ajv2020 | null = null;

export function getAjv(): Ajv2020 {
  if (ajvInstance) return ajvInstance;
  // strict: false because catalogs carry A2UI metadata keywords (returnType, allowedCallers, ...).
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema(commonTypes as Schema);
  ajv.addSchema({ ...(basicCatalog as Schema), $id: CATALOG_ID_URI });
  ajv.addSchema(agentToRenderer as Schema);
  ajv.addSchema(rendererToAgent as Schema);
  ajv.addSchema({
    ...(commonTypes as Schema),
    $id: FLAT_COMMON_ID,
    $defs: {
      ...commonSchema.$defs,
      FunctionCall: { type: "object", properties: { "@call": { type: "string" } }, required: ["@call"] },
    },
  });
  ajv.addSchema({ ...(basicCatalog as Schema), $id: FLAT_CATALOG_ID });
  ajv.addSchema({ ...(paseoCatalog as Schema), $id: FLAT_PASEO_CATALOG_ID });
  ajv.addSchema({
    ...(agentToRenderer as Schema),
    $id: FLAT_ENVELOPE_ID,
    $defs: { ...envelopeSchema.$defs, Component: { type: "object" } },
  });
  ajvInstance = ajv;
  return ajv;
}

const compiled = new Map<string, ValidateFunction>();

/** Validator for a schema already registered (by `$id` plus optional fragment). */
export function validatorFor(ref: string): ValidateFunction {
  let fn = compiled.get(ref);
  if (!fn) {
    fn = getAjv().getSchema(ref);
    if (!fn) throw new Error(`A2UI schema not found: ${ref}`);
    compiled.set(ref, fn);
  }
  return fn;
}

let anonymousCounter = 0;
const anonymousCache = new Map<string, ValidateFunction>();

/**
 * Compiles an ad-hoc schema whose relative refs (`common_types.json#/...`, `catalog.json#/...`)
 * resolve to the flat copies. Cached by `key` (or by content when no key is given).
 */
export function compileRelative(schema: Schema, key: string = JSON.stringify(schema)): ValidateFunction {
  let fn = anonymousCache.get(key);
  if (!fn) {
    anonymousCounter += 1;
    fn = getAjv().compile({ ...schema, $id: `${FLAT_BASE}derived-${anonymousCounter}.json` });
    anonymousCache.set(key, fn);
  }
  return fn;
}

/** Whether a derived validator is already compiled under `key`. */
export function compiledRelative(key: string): ValidateFunction | undefined {
  return anonymousCache.get(key);
}
