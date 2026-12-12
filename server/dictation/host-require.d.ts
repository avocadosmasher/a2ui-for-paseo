/**
 * The `require` Paseo hands a plugin's server bundle (the bundle is wrapped in
 * `(function (require) { ... })`; Paseo's `runtimeRequire` in `bundle-evaluator.ts` serves the
 * SDK and zod itself and resolves any other name from the daemon's own install). Only
 * `./daemon-link.ts` uses it, to reach Paseo's internal daemon client. Declared here, like the
 * few Node APIs in `../attachments/node-api.d.ts`, because the plugin typechecks without
 * Node's types.
 */
declare const require: ((name: string) => unknown) | undefined;
