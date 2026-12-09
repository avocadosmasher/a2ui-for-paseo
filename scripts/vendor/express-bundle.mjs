/**
 * Produces the text of `server/vendor/a2ui-express.mjs`: the compile path of the A2UI Express
 * compiler from the installed `@a2ui/agent`, tree-shaken into one ES module. build-express.mjs
 * (`npm run build:express`) writes it to disk.
 *
 * The plugin ships that file instead of depending on `@a2ui/agent`, whose install brings
 * `@a2ui/web_core`, lit, zod and the whole ANTLR runtime (about 37 MB) for one feature.
 *
 * The build fails when the bundle contains a package that is not in PACKAGES, so nothing
 * gets shipped without a licence entry, and when it imports anything (the file must load
 * without `node_modules`). test/express-vendor.test.ts rebuilds in memory and compares, so a
 * committed file that no longer matches the installed package fails the tests.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rolldown } from "rolldown";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const ENTRY = join(HERE, "a2ui-express.entry.mjs");
const AGENT_SRC_PREFIX = "agent-src/";

export const SOURCE_PACKAGE = "@a2ui/agent";
export const OUTPUT_FILE = join(ROOT, "server", "vendor", "a2ui-express.mjs");
export const NOTICES_FILE = join(ROOT, "THIRD_PARTY_NOTICES.md");

/**
 * Every package whose code may be inside the bundle, with what its licence asks of a
 * redistribution. `notice` goes into the banner of the bundle; `licenseFile` is the text
 * THIRD_PARTY_NOTICES.md reproduces.
 */
export const PACKAGES = [
  {
    name: "@a2ui/agent",
    license: "Apache-2.0",
    licenseFile: "LICENSE",
    homepage: "https://github.com/a2ui-project/a2ui",
    notice: "Copyright 2024 Google LLC",
  },
  {
    name: "@a2ui/web_core",
    license: "Apache-2.0",
    licenseFile: "LICENSE",
    homepage: "https://github.com/a2ui-project/a2ui",
    notice: "Copyright 2024 Google LLC",
  },
  {
    name: "antlr4ng",
    license: "BSD-3-Clause",
    licenseFile: "LICENSE.txt",
    homepage: "https://github.com/mike-lischke/antlr4ng",
    notice: "Copyright (c) 2012-2023 The ANTLR Project. All rights reserved.",
    /** BSD-3-Clause: a source redistribution keeps the notice, the conditions and the disclaimer. */
    licenseInBanner: true,
  },
];

const APACHE_HEADER = [
  'Licensed under the Apache License, Version 2.0 (the "License");',
  "you may not use this file except in compliance with the License.",
  "You may obtain a copy of the License at",
  "",
  "     https://www.apache.org/licenses/LICENSE-2.0",
  "",
  "Unless required by applicable law or agreed to in writing, software",
  'distributed under the License is distributed on an "AS IS" BASIS,',
  "WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.",
  "See the License for the specific language governing permissions and",
  "limitations under the License.",
];

function readText(file) {
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

/** A licence file as written, without blank lines around it or spaces at line ends. */
function licenseText(entry) {
  return readText(join(entry.dir, entry.licenseFile))
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+/, "")
    .trimEnd();
}

/** The package a bundled module belongs to: the nearest package.json that has a name. */
function packageOf(moduleFile) {
  for (let dir = dirname(moduleFile); dir !== dirname(dir); dir = dirname(dir)) {
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    } catch {
      continue;
    }
    if (typeof manifest.name === "string" && typeof manifest.version === "string") {
      return { name: manifest.name, version: manifest.version, dir };
    }
  }
  return null;
}

function posix(path) {
  return path.split(sep).join("/");
}

function banner(packages, modules) {
  const source = packages.find((entry) => entry.name === SOURCE_PACKAGE);
  const lines = [
    "A2UI Express compiler, vendored. GENERATED FILE: do not edit it.",
    "",
    `Built from ${source.name} ${source.version} by scripts/vendor/build-express.mjs`,
    "(npm run build:express) with scripts/vendor/a2ui-express.entry.mjs as the entry.",
    `It is a subset of the packages below: ${modules.length} of their modules, bundled into one file`,
    "with unused code and comments removed. It is not the work of, nor endorsed by,",
    "their authors. Full licence texts: THIRD_PARTY_NOTICES.md at the plugin root.",
    "",
    "Bundled packages:",
    ...packages.map((entry) => `  ${entry.name} ${entry.version} (${entry.license}) ${entry.homepage}`),
  ];
  const apache = packages.filter((entry) => entry.license === "Apache-2.0");
  if (apache.length > 0) {
    lines.push("", "-".repeat(72), `${apache.map((entry) => entry.name).join(", ")}:`, "", ...new Set(apache.map((entry) => entry.notice)), "", ...APACHE_HEADER);
  }
  for (const entry of packages.filter((candidate) => candidate.licenseInBanner)) {
    lines.push("", "-".repeat(72), `${entry.name}:`, "", ...licenseText(entry).split("\n"));
  }
  const body = lines.map((line) => (line ? ` * ${line.replace(/\*\//g, "* /")}` : " *")).join("\n");
  // `/*!` and `@license` mark it as a legal comment, which bundlers and minifiers keep.
  return `/*!\n * @license\n${body}\n */\n`;
}

/**
 * Bundles the compiler from the installed packages.
 *
 * @returns The text of the vendored module and what went into it.
 */
export async function buildExpressBundle() {
  const require = createRequire(pathToFileURL(ENTRY));
  // `@a2ui/agent` exports only its index; the compile path is reached by file path.
  const agentSrc = dirname(require.resolve(SOURCE_PACKAGE));

  const bundle = await rolldown({
    input: ENTRY,
    // Module paths in the output are written relative to this directory.
    cwd: ROOT,
    platform: "neutral",
    treeshake: true,
    logLevel: "warn",
    onLog(level, log) {
      throw new Error(`build:express: unexpected ${level} from the bundler: ${log.message}`);
    },
    resolve: { mainFields: ["module", "main"], conditionNames: ["import", "default"] },
    plugins: [
      {
        name: "agent-src",
        resolveId(source) {
          return source.startsWith(AGENT_SRC_PREFIX) ? join(agentSrc, source.slice(AGENT_SRC_PREFIX.length)) : null;
        },
      },
    ],
  });
  let chunk;
  try {
    const { output } = await bundle.generate({
      format: "es",
      codeSplitting: false,
      minify: false,
      sourcemap: false,
      // Licence comments of the sources stay; the packages' plain file headers are not
      // marked as such and are dropped by the bundler, so the banner carries their notice.
      comments: { legal: true, annotation: false, jsdoc: false },
    });
    if (output.length !== 1 || output[0].type !== "chunk") throw new Error("build:express: expected exactly one output chunk");
    chunk = output[0];
  } finally {
    await bundle.close();
  }
  if (chunk.imports.length > 0 || chunk.dynamicImports.length > 0) {
    throw new Error(`build:express: the bundle must be self-contained, but it imports ${[...chunk.imports, ...chunk.dynamicImports].join(", ")}`);
  }

  const versions = new Map();
  const modules = [];
  for (const [id, info] of Object.entries(chunk.modules)) {
    if (info.renderedLength === 0 || id.startsWith("\0") || id === ENTRY) continue;
    const owner = packageOf(id);
    if (!owner) throw new Error(`build:express: cannot tell which package ${id} belongs to`);
    versions.set(owner.name, owner);
    modules.push(`${owner.name}/${posix(relative(owner.dir, id))}`);
  }
  modules.sort();
  const unknown = [...versions.keys()].filter((name) => !PACKAGES.some((entry) => entry.name === name));
  if (unknown.length > 0) {
    throw new Error(
      `build:express: the bundle contains ${unknown.join(", ")}, which has no entry in PACKAGES. ` +
        "Check why it is needed and what its licence asks, then add it there and to THIRD_PARTY_NOTICES.md.",
    );
  }
  const packages = PACKAGES.filter((entry) => versions.has(entry.name)).map((entry) => ({ ...entry, ...versions.get(entry.name) }));

  const builtFrom = {
    name: SOURCE_PACKAGE,
    version: versions.get(SOURCE_PACKAGE).version,
    packages: packages.map(({ name, version, license }) => ({ name, version, license })),
  };
  const placeholder = "__A2UI_EXPRESS_BUILT_FROM__";
  if (chunk.code.split(placeholder).length !== 2) throw new Error(`build:express: expected ${placeholder} exactly once in the bundle`);
  const body = chunk.code.replace(/\r\n/g, "\n").replace(placeholder, JSON.stringify(builtFrom, null, 2)).trimEnd();
  const code = `${banner(packages, modules)}${body}\n`;
  return { code, builtFrom, packages, modules };
}

/** The text THIRD_PARTY_NOTICES.md must have for a given build. */
export function renderNotices(packages) {
  const parts = [
    "# Third-party notices",
    "",
    "This plugin ships `server/vendor/a2ui-express.mjs`, which contains code from the packages",
    "below (a subset of each, bundled into one file by `npm run build:express`). They are the",
    "property of their authors and are redistributed under the licences reproduced here. This",
    "file is generated together with the bundle; do not edit it.",
    "",
    "| Package | Version | Licence | Source |",
    "| --- | --- | --- | --- |",
    ...packages.map((entry) => `| \`${entry.name}\` | ${entry.version} | ${entry.license} | ${entry.homepage} |`),
    "",
    "Changes made: the packages' modules that the Express compile path uses were concatenated,",
    "unused exports and comments were removed, and the entry in",
    "`scripts/vendor/a2ui-express.entry.mjs` was added in place of the packages' own entry points.",
    "",
    "The A2UI JSON schemas in `shared/a2ui/schemas/` are also third-party files; their notice and",
    "licence are `NOTICE.md` and `LICENSE` in that folder.",
  ];
  const seen = new Map();
  for (const entry of packages) {
    const text = licenseText(entry);
    const key = `${entry.license}\n${text}`;
    if (!seen.has(key)) seen.set(key, { license: entry.license, text, entries: [] });
    seen.get(key).entries.push(entry);
  }
  for (const { license, text, entries } of seen.values()) {
    parts.push(
      "",
      `## ${entries.map((entry) => `${entry.name} ${entry.version}`).join(", ")}`,
      "",
      ...entries.map((entry) => `- \`${entry.name}\`: ${entry.notice}`),
      "",
      `Licence: ${license}`,
      "",
      "```text",
      text,
      "```",
    );
  }
  return `${parts.join("\n")}\n`;
}
