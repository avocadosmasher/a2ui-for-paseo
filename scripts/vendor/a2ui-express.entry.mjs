/**
 * Entry of the vendored A2UI Express compiler (`server/vendor/a2ui-express.mjs`).
 * `npm run build:express` bundles this file; `agent-src/` is the `src/` directory of the
 * installed `@a2ui/agent` (see express-bundle.mjs).
 *
 * It exposes the compile path of the package and nothing else:
 *
 *   new InMemoryCatalogProvider(document).load()            -> catalogFromDocument below
 *   new ExpressParser([catalog, ...], surfaceId, version)   -> createExpressCompiler
 *   parser.compile(source, isFinal)                         -> compiler.compile(source, isFinal)
 *
 * The two classes themselves are not bundled. `ExpressParser` also constructs a decompiler
 * and opens response streams, and `Catalog.fromJson` turns every catalog entry into a Zod
 * schema; those bring in the renderer state, zod, zod-to-json-schema and the signals runtime
 * of `@a2ui/web_core`, none of which compiling reads. The compiler reads five members of a
 * catalog (`id`, `protocolVersion`, `toJson()`, `components.has`, `functions.has`), which
 * `catalogFromDocument` provides straight from the document.
 *
 * test/express-vendor.test.ts compares this module with the package on every catalog
 * member and on compiled output and errors, so a difference shows up as a test failure.
 * The comparison is made for the catalogs this plugin ships: the A2UI v1.0 basic catalog on
 * its own, and the basic catalog together with the plugin's mix-in catalog
 * (`shared/a2ui/schemas/paseo_catalog.json`). With several catalogs the compiler puts no
 * catalog on `createSurface` and stamps every component and function call with the id of the
 * catalog that defines it; `server/formats/express.ts` turns that back into "basic catalog
 * as the surface default".
 * `catalogFromDocument` does not validate a catalog and does not add the `anyComponent` and
 * `anyFunction` unions to a document that lacks them, as `Catalog.fromJson` would.
 */
import { A2uiCatalogError } from "agent-src/errors.js";
import { resolveExpressVersion, toCatalogList } from "agent-src/inference-formats/express/catalogs.js";
import { ExpressCompiler } from "agent-src/inference-formats/express/compiler.js";
import { wrapExpressCompilationError } from "agent-src/inference-formats/express/response-stream.js";
import { toWireProtocolVersion } from "agent-src/utils/protocol-version.js";

/** Replaced by express-bundle.mjs: the packages this file was built from. */
export const BUILT_FROM = __A2UI_EXPRESS_BUILT_FROM__;

function copyJson(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Names an `anyComponent`/`anyFunction` union permits, or null when the document has no
 * such union (then every entry is permitted). Same rule as `Catalog.fromJson`.
 */
function permittedNames(oneOf, prefix) {
  if (!Array.isArray(oneOf)) return null;
  const names = new Set();
  for (const option of oneOf) {
    const ref = option && typeof option === "object" ? option.$ref : undefined;
    if (typeof ref !== "string" || !ref.startsWith(prefix)) continue;
    names.add(ref.slice(prefix.length).replace(/~([01])/g, (_, digit) => (digit === "1" ? "/" : "~")));
  }
  return names;
}

/** Drops the entries a union omits and returns the names that stay. */
function permittedEntries(entries, permitted) {
  const names = new Map();
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) return names;
  for (const name of Object.keys(entries)) {
    if (permitted && !permitted.has(name)) delete entries[name];
    else names.set(name, true);
  }
  return names;
}

/**
 * The catalog object the compiler works with, built from a catalog document that states its
 * own `catalogId` and `protocolVersion` (as every A2UI v1.0 catalog does).
 */
export function catalogFromDocument(document) {
  const source = copyJson(document);
  if (typeof source.catalogId !== "string" || !source.catalogId) {
    throw new A2uiCatalogError("No catalog ID: the catalog document has no catalogId.");
  }
  if (typeof source.protocolVersion !== "string" || !source.protocolVersion) {
    throw new A2uiCatalogError("No protocol version: the catalog document has no protocolVersion.");
  }
  const defs = source.$defs && typeof source.$defs === "object" ? source.$defs : {};
  const components = permittedEntries(source.components, permittedNames(defs.anyComponent?.oneOf, "#/components/"));
  const functions = permittedEntries(source.functions, permittedNames(defs.anyFunction?.oneOf, "#/functions/"));
  // `Catalog.toJson` writes the catalog's own definitions first and the two unions last.
  // The compiler looks definitions up by name, so the order changes nothing, but the
  // document it is given is then the same text as the package gives it.
  for (const union of ["anyComponent", "anyFunction"]) {
    if (!Object.prototype.hasOwnProperty.call(defs, union)) continue;
    const value = defs[union];
    delete defs[union];
    defs[union] = value;
  }
  return {
    id: source.catalogId,
    protocolVersion: toWireProtocolVersion(source.protocolVersion),
    components,
    functions,
    /** A fresh copy on every call, as `Catalog.toJson` returns. */
    toJson: () => copyJson(source),
  };
}

/**
 * The compile path of `ExpressParser`: one compiler per call, errors wrapped the same way.
 *
 * @param catalogDocuments The A2UI catalog document (JSON) components and functions come
 *     from, or a list of them. With one catalog the surface is bound to it on
 *     `createSurface`; with several, every component and function call carries the id of
 *     the catalog that defines its name and `createSurface` names none.
 * @param surfaceId Surface id for a program that has no `surface("...")` line.
 * @param version A2UI protocol version to emit; defaults to the catalogs'.
 */
export function createExpressCompiler(catalogDocuments, surfaceId = "main", version) {
  const documents = Array.isArray(catalogDocuments) ? catalogDocuments : [catalogDocuments];
  const catalogs = toCatalogList(documents.map((document) => catalogFromDocument(document)));
  const resolved = resolveExpressVersion(catalogs, version);
  return {
    compile(source, isFinal = true) {
      const compiler = new ExpressCompiler(catalogs, resolved);
      try {
        return compiler.compile(source, surfaceId, isFinal);
      } catch (error) {
        throw wrapExpressCompilationError(error, source);
      }
    },
  };
}
