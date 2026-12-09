/**
 * Types for `a2ui-express.mjs`, the vendored A2UI Express compiler. The module is generated
 * by `npm run build:express` (scripts/vendor/); these declarations are written by hand so
 * the type checker does not read the bundle. Keep them in step with
 * `scripts/vendor/a2ui-express.entry.mjs`.
 */

export interface BundledPackage {
  name: string;
  version: string;
  license: string;
}

/** The package the module was built from and every package whose code is inside it. */
export declare const BUILT_FROM: {
  name: string;
  version: string;
  packages: BundledPackage[];
};

/** What the compiler reads of a catalog. */
export interface ExpressCatalog {
  id: string;
  protocolVersion: string;
  components: Map<string, unknown>;
  functions: Map<string, unknown>;
  toJson(): Record<string, unknown>;
}

export interface ExpressCompiler {
  /** Compiles an Express program to A2UI messages; throws the official compilation errors. */
  compile(source: string, isFinal?: boolean): unknown[];
}

/** Builds the compiler's catalog object from an A2UI catalog document. */
export declare function catalogFromDocument(document: Record<string, unknown>): ExpressCatalog;

/**
 * The compile path of the official `ExpressParser`.
 *
 * @param catalogDocuments A2UI catalog document with `catalogId` and `protocolVersion`, or a
 *     list of them (at least one). Each is copied. With one catalog `createSurface` names it;
 *     with several it names none, and every component (`@catalogId`) and function call
 *     (`catalogId`) carries the id of the catalog that defines its name.
 * @param surfaceId Surface id for a program without a `surface("...")` line. Default `main`.
 * @param version A2UI protocol version to emit. Defaults to the catalogs'.
 */
export declare function createExpressCompiler(
  catalogDocuments: Record<string, unknown> | readonly Record<string, unknown>[],
  surfaceId?: string,
  version?: string,
): ExpressCompiler;
