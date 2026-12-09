/** Types for express-bundle.mjs, for the test that checks the vendored compiler is current. */

export interface BundledPackage {
  name: string;
  version: string;
  license: string;
}

export interface ResolvedPackage extends BundledPackage {
  licenseFile: string;
  homepage: string;
  notice: string;
  licenseInBanner?: boolean;
  /** Directory of the installed package. */
  dir: string;
}

export interface ExpressBundle {
  /** Text of `server/vendor/a2ui-express.mjs` for the installed packages. */
  code: string;
  builtFrom: { name: string; version: string; packages: BundledPackage[] };
  packages: ResolvedPackage[];
  /** Every module with code in the bundle, as `<package>/<path>`, sorted. */
  modules: string[];
}

export declare const SOURCE_PACKAGE: string;
export declare const OUTPUT_FILE: string;
export declare const NOTICES_FILE: string;
export declare const PACKAGES: Omit<ResolvedPackage, "version" | "dir">[];
export declare function buildExpressBundle(): Promise<ExpressBundle>;
export declare function renderNotices(packages: ResolvedPackage[]): string;
