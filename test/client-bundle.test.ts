/**
 * What the client entry pulls in, followed through relative imports. Paseo compiles the
 * client into its own bundle: it may import only a fixed set of packages, nothing from
 * `server/`, and (our own rule) not the modules that load the catalog JSON. The only JSON
 * in the bundle is the translations in `client/locales/`.
 */
import { describe, expect, it } from "vitest";

const sources = import.meta.glob(["../index.client.tsx", "../client/**/*.{ts,tsx,json}", "../shared/**/*.{ts,tsx,json}", "../server/**/*.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const ALLOWED_PACKAGES = ["@getpaseo/plugin", "@getpaseo/plugin/client", "@getpaseo/plugin/client/ui", "react", "react-native", "@tanstack/react-query", "zod"];
// A statement at the start of a line: `import ... from "x"`, `export ... from "x"`, `import "x"`,
// or a dynamic `import("x")`. Whole-statement `import type` / `export type` is erased by the
// compiler and does not count.
const IMPORT = /^(?:import|export)\s+(?!type\s)[^"';]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gm;

function resolve(from: string, specifier: string): string | null {
  const parts = from.split("/").slice(0, -1);
  for (const segment of specifier.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment !== ".") parts.push(segment);
  }
  const base = parts.join("/");
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
    if (Object.prototype.hasOwnProperty.call(sources, candidate)) return candidate;
  }
  return null;
}

function clientGraph(): { files: Set<string>; packages: Set<string>; unresolved: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const unresolved: string[] = [];
  const pending = ["../index.client.tsx"];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (file.endsWith(".json")) continue;
    for (const match of sources[file]!.matchAll(IMPORT)) {
      const specifier = (match[1] ?? match[2] ?? match[3])!;
      if (!specifier.startsWith(".")) {
        packages.add(specifier);
        continue;
      }
      const target = resolve(file, specifier);
      if (target === null) unresolved.push(`${file} -> ${specifier}`);
      else pending.push(target);
    }
  }
  return { files, packages, unresolved };
}

describe("client bundle", () => {
  const graph = clientGraph();

  it("is followed completely from the client entry", () => {
    expect(graph.unresolved).toEqual([]);
    expect(graph.files.has("../client/components/TextField.tsx")).toBe(true);
    expect(graph.files.has("../client/renderer/FieldEditor.tsx")).toBe(true);
    expect(graph.files.has("../shared/changes/labels.ts")).toBe(true);
  });

  it("imports only the packages a client bundle may import", () => {
    expect([...graph.packages].filter((name) => !ALLOWED_PACKAGES.includes(name))).toEqual([]);
  });

  it("stays out of the server and of the modules that load the catalog JSON", () => {
    const files = [...graph.files];
    expect(files.filter((file) => file.startsWith("../server/"))).toEqual([]);
    expect(files.filter((file) => file.endsWith(".json") && !file.startsWith("../client/locales/"))).toEqual([]);
    expect(files).not.toContain("../shared/changes/view.ts");
    expect(files).not.toContain("../shared/changes/slots.ts");
  });

  it("carries every translation in `client/locales/` (a new language file must be registered in `client/messages.ts`)", () => {
    const locales = Object.keys(sources).filter((file) => file.startsWith("../client/locales/"));
    expect(locales).toContain("../client/locales/en.json");
    expect(locales).toContain("../client/locales/ko.json");
    expect(locales.filter((file) => !graph.files.has(file))).toEqual([]);
  });
});
