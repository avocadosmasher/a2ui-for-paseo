/**
 * `npm run build:express`: regenerates `server/vendor/a2ui-express.mjs` and
 * `THIRD_PARTY_NOTICES.md` from the installed `@a2ui/agent` (see express-bundle.mjs).
 * Run it after changing the `@a2ui/agent` version or the entry, and commit both files.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildExpressBundle, NOTICES_FILE, OUTPUT_FILE, renderNotices } from "./express-bundle.mjs";

const { code, builtFrom, packages, modules } = await buildExpressBundle();
mkdirSync(dirname(OUTPUT_FILE), { recursive: true });
writeFileSync(OUTPUT_FILE, code);
writeFileSync(NOTICES_FILE, renderNotices(packages));

console.log(`${OUTPUT_FILE}: ${Buffer.byteLength(code)} bytes from ${modules.length} modules`);
for (const entry of builtFrom.packages) console.log(`  ${entry.name} ${entry.version} (${entry.license})`);
console.log(NOTICES_FILE);
