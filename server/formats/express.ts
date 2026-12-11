/**
 * A2UI Express input: compiled on the server to A2UI v1.0 wire messages with the official
 * compiler (`@a2ui/agent`), then validated and rendered exactly like JSON input. Only the
 * compiled JSON is stored, so forms do not depend on the format they were written in.
 *
 * The compiler is not an installed dependency: `../vendor/a2ui-express.mjs` holds the
 * compile path of `@a2ui/agent` as one generated module (`npm run build:express`, see
 * ARCHITECTURE.md). It is loaded on first use (it contains the ANTLR runtime), so agents
 * that only send JSON never run it.
 */
import { OPEN_CHOICE_PICKER, PASEO_COMPONENTS, isSupportedCatalog } from "../../shared/a2ui/catalogs";
import { A2UI_VERSION, BASIC_CATALOG_ID, CALL_KEY, COMPONENT_CATALOG_KEY, INDEX_FUNCTION } from "../../shared/a2ui/spec";
import { errorMessage } from "../../shared/eval/errors";
import { isJsonObject } from "../../shared/model/json";
import { catalogSchema, paseoCatalogSchema } from "../validation/schemas";
import type { Issue } from "../validation/validate";
import { scanExpress, type ExpressScan } from "./express-scan";

/** Same order of magnitude as the 60 KiB row limit; bounds compiler work per call. */
export const MAX_EXPRESS_CHARS = 64 * 1024;

/** Surface id used when the program has no `surface("...")` line; reported as an error. */
const MISSING_SURFACE = "missing_surface_line";

export type ExpressOutcome =
  | {
      ok: true;
      messages: unknown[];
      /**
       * Present when the program was compiled with both catalogs (it uses a mix-in
       * component). Its `createSurface` messages are already normalised; an `updateComponents`
       * of a surface that this program did not create still carries the compiler's catalog
       * stamps, which `normalizeMixedCatalogs` removes once the surface's default catalog is
       * known (`server/tool/render-tool.ts`).
       */
      mixedCatalogs?: true;
    }
  | { ok: false; issues: Issue[] };

type ExpressParserInstance = { compile(source: string, isFinal?: boolean): unknown[] };

let parserPromise: Promise<ExpressParserInstance> | null = null;
let mixedParserPromise: Promise<ExpressParserInstance> | null = null;

async function loadParser(mixed: boolean): Promise<ExpressParserInstance> {
  const lib = await import("../vendor/a2ui-express.mjs");
  // The compiler works on its own copy of the catalogs; it shares no state with the Ajv schemas.
  const catalogs: Record<string, unknown>[] = mixed ? [catalogSchema, paseoCatalogSchema] : [catalogSchema];
  return lib.createExpressCompiler(mixed ? catalogs : catalogs[0]!, MISSING_SURFACE, A2UI_VERSION);
}

/** The compiler over the basic catalog alone: every program that uses no mix-in component. */
function getParser(): Promise<ExpressParserInstance> {
  parserPromise ??= loadParser(false).catch((error) => {
    parserPromise = null;
    throw error;
  });
  return parserPromise;
}

/** The compiler over the basic catalog and the mix-in catalog. */
function getMixedParser(): Promise<ExpressParserInstance> {
  mixedParserPromise ??= loadParser(true).catch((error) => {
    mixedParserPromise = null;
    throw error;
  });
  return mixedParserPromise;
}

/** Starts loading the compiler in the background (used when Express is the taught format). */
export function preloadExpressCompiler(): void {
  getParser().catch((error) => console.error("[a2ui-for-paseo] could not load the A2UI Express compiler:", error));
}

/**
 * Whether a program names a component of the mix-in catalog (`OpenChoicePicker(...)`,
 * `Question(...)`, `StylePreview(...)`, `DateRangeInput(...)`).
 * Only such a program is compiled with both catalogs; every other one goes through the
 * one-catalog compiler and compiles to exactly what it always did.
 */
export function usesMixInCatalog(source: string, scan: ExpressScan = scanExpress(source)): boolean {
  return scan.calls.some((call) => !call.check && (PASEO_COMPONENTS as readonly string[]).includes(call.name));
}

/** Removes `catalogId` from every function call inside `value` that names `catalogId`. */
function withoutCallCatalog(value: unknown, catalogId: string): unknown {
  if (Array.isArray(value)) return value.map((entry) => withoutCallCatalog(entry, catalogId));
  if (!isJsonObject(value)) return value;
  const isCall = typeof value[CALL_KEY] === "string";
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isCall && key === "catalogId" && entry === catalogId) continue;
    out[key] = withoutCallCatalog(entry, catalogId);
  }
  return out;
}

/** One component without the catalog stamps that only repeat the surface default. */
function withoutDefaultCatalog(component: unknown, catalogId: string): unknown {
  if (!isJsonObject(component)) return component;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(component)) {
    if (key === COMPONENT_CATALOG_KEY && entry === catalogId) continue;
    out[key] = withoutCallCatalog(entry, catalogId);
  }
  return out;
}

/**
 * Turns the output of the two-catalog compiler into the form the plugin stores: the basic
 * catalog as the surface default, and `@catalogId` only on the components of another catalog.
 *
 * With several catalogs the official compiler binds a surface to none: `createSurface` has
 * no `catalogId`, every component carries `@catalogId` and every function call `catalogId`.
 * That is valid A2UI, but a later update written without the mix-in component compiles with
 * one catalog and carries no stamps at all, so it would not resolve on such a surface. So:
 *
 * - a `createSurface` without `catalogId` gets the basic catalog as its default (in the
 *   position the one-catalog compiler writes it), and the stamps that name it are removed;
 * - an `updateComponents` loses the stamps that name its surface's default catalog:
 *   the one this batch created the surface with, else `defaultOf(surfaceId)`. When the
 *   default is not known, or the surface has none, the stamps stay (they are what makes the
 *   components resolve there).
 *
 * Only component lists are rewritten, and in them only component objects and function-call
 * objects; `dataModel` and `updateDataModel` values are never touched (data may hold a
 * `catalogId` key of its own). Applying it twice changes nothing more.
 */
export function normalizeMixedCatalogs(messages: unknown[], defaultOf: (surfaceId: string) => string | null | undefined = () => undefined): unknown[] {
  const created = new Map<string, string | null | undefined>();
  return messages.map((message) => {
    if (!isJsonObject(message)) return message;
    if (isJsonObject(message.deleteSurface) && typeof message.deleteSurface.surfaceId === "string") {
      created.set(message.deleteSurface.surfaceId, undefined);
      return message;
    }
    if (isJsonObject(message.createSurface)) {
      const payload = message.createSurface;
      const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId : null;
      if (payload.catalogId !== undefined) {
        if (surfaceId !== null) created.set(surfaceId, typeof payload.catalogId === "string" ? payload.catalogId : null);
        return message;
      }
      if (surfaceId !== null) created.set(surfaceId, BASIC_CATALOG_ID);
      // Same key order as the one-catalog compiler writes: surfaceId, catalogId, then the rest.
      const next: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(payload)) {
        next[key] = key === "components" && Array.isArray(entry) ? entry.map((component) => withoutDefaultCatalog(component, BASIC_CATALOG_ID)) : entry;
        if (key === "surfaceId") next.catalogId = BASIC_CATALOG_ID;
      }
      next.catalogId = BASIC_CATALOG_ID;
      return { ...message, createSurface: next };
    }
    if (isJsonObject(message.updateComponents)) {
      const payload = message.updateComponents;
      const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId : null;
      if (surfaceId === null || !Array.isArray(payload.components)) return message;
      const catalogId = created.has(surfaceId) ? created.get(surfaceId) : defaultOf(surfaceId);
      if (!isSupportedCatalog(catalogId)) return message;
      return { ...message, updateComponents: { ...payload, components: payload.components.map((component) => withoutDefaultCatalog(component, catalogId)) } };
    }
    return message;
  });
}

/** Models often wrap code in a Markdown fence; the compiler itself accepts `<a2ui>` tags. */
export function stripFence(source: string): string {
  const match = /^\s*```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n\s*```\s*$/.exec(source);
  return match ? match[1]! : source;
}

const GENERIC_HELP = /^Please correct the syntax error/;
/** The official compiler's refusal of `surface("id", "<catalog>")` when it has several catalogs. */
const SURFACE_NAMES_CATALOG = /a surface names no catalog when several catalogs are active/;
const OTHER_LABEL_ON_CHOICE_PICKER =/^Property 'otherLabel' is not a valid property of component 'ChoicePicker'/;

function lineText(source: string, line: number): string {
  const text = source.split(/\r?\n/)[line - 1]?.trim() ?? "";
  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

/** 1-based line numbers whose text contains `needle`. */
function linesContaining(source: string, needle: string): number[] {
  const lines: number[] = [];
  source.split(/\r?\n/).forEach((text, index) => {
    if (text.includes(needle)) lines.push(index + 1);
  });
  return lines;
}

interface CompileErrorShape {
  detail?: string;
  line?: number;
  column?: number;
  helpMessage?: string;
  cause?: unknown;
}

function causeField(error: unknown, field: string): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const value = (current as Record<string, unknown>)[field];
    if (typeof value === "string") return value;
    current = (current as CompileErrorShape).cause;
  }
  return undefined;
}

/** Turns a compiler error into one located, actionable issue. */
export function explainCompileError(error: unknown, source: string): Issue {
  const shape = (error && typeof error === "object" ? error : {}) as CompileErrorShape;
  let message = (shape.detail ?? errorMessage(error))
    .replace(/^Failed to parse expression: /, "")
    .replace(/^Syntax error at line \d+:\d+: /, "syntax error: ")
    .replace(/ \(line \d+\)$/, "");
  if (shape.helpMessage && !GENERIC_HELP.test(shape.helpMessage)) message = `${message.replace(/\.$/, "")}. ${shape.helpMessage}`;
  // `otherLabel` belongs to the mix-in's picker; say so instead of only listing ChoicePicker's properties.
  if (OTHER_LABEL_ON_CHOICE_PICKER.test(message)) message = `${message.replace(/\.$/, "")}. For a choice with a "type your own" answer use ${OPEN_CHOICE_PICKER}(...), which takes otherLabel.`;

  let line = typeof shape.line === "number" ? shape.line : undefined;
  if (line === undefined) {
    // Validation errors carry no position; find the statement that names the culprit.
    const component = causeField(error, "compName");
    const property = causeField(error, "propName");
    const quoted = [...message.matchAll(/'([A-Za-z_@][\w@]*)'/g)].map((match) => match[1]!);
    // "component 'memo' passes 6": the statement that assigns `memo`, not the first line
    // that mentions it (its parent usually comes first).
    const definitions = scanExpress(source).definitions;
    const named = [...message.matchAll(/component '([^']+)'/g)].map((match) => definitions.get(match[1]!)).filter((n): n is number => n !== undefined);
    const candidates = [
      named,
      component && property ? linesContaining(source, `${property}=`).filter((n) => lineText(source, n).includes(`${component}(`)) : [],
      component ? linesContaining(source, `${component}(`) : [],
      ...quoted.map((name) => linesContaining(source, `${name}(`)),
      ...quoted.map((name) => (definitions.has(name) ? [definitions.get(name)!] : [])),
      ...quoted.map((name) => linesContaining(source, name)),
    ];
    line = candidates.find((list) => list.length > 0)?.[0];
  }
  if (line === undefined) return { path: "/express", message };
  const column = typeof shape.column === "number" ? `, column ${shape.column + 1}` : "";
  return { path: `/express line ${line}${column}`, message: `${message} — in: ${lineText(source, line)}` };
}

function usesMissingSurface(messages: unknown[]): boolean {
  return messages.some(
    (message) =>
      isJsonObject(message) &&
      Object.values(message).some((payload) => isJsonObject(payload) && payload.surfaceId === MISSING_SURFACE),
  );
}

/** Parameter names of a catalog function in positional order (`@index` takes `offset`). */
function functionParameters(name: string): string[] | null {
  if (name === INDEX_FUNCTION) return ["offset"];
  if (!Object.prototype.hasOwnProperty.call(catalogSchema.functions, name)) return null;
  const args = (catalogSchema.functions[name]!.properties as Record<string, { properties?: Record<string, unknown> }> | undefined)?.args;
  return Object.keys(args?.properties ?? {});
}

/**
 * Positional arguments the compiler would silently ignore. A plain call takes at most one
 * argument per parameter. A `?check(...)` may add the failure message, and the compiler
 * fills in a first `value` parameter from the component's own binding unless the check
 * starts with a `$path`.
 */
export function surplusArgumentIssues(source: string, scan: ExpressScan = scanExpress(source)): Issue[] {
  const issues: Issue[] = [];
  for (const call of scan.calls) {
    const parameters = functionParameters(call.name);
    if (!parameters) continue;
    const implied = call.check && parameters[0] === "value" && !call.firstIsPath ? 1 : 0;
    const allowed = parameters.length - implied + (call.check ? 1 : 0);
    if (call.positional <= allowed) continue;
    const written = call.check ? `?${call.name}` : call.name;
    const shape = call.check
      ? `${parameters.slice(implied).join(", ")}${parameters.length > implied ? ", " : ""}message${implied ? "; value is the field's own binding" : ""}`
      : parameters.join(", ");
    issues.push({
      path: `/express line ${call.line}, column ${call.column}`,
      message: `${written} takes at most ${allowed} positional argument${allowed === 1 ? "" : "s"} (${shape}), but ${call.positional} are given; the extra ones would be ignored. Remove them or name them — in: ${lineText(source, call.line)}`,
    });
  }
  return issues;
}

/** Compiles an Express program to A2UI v1.0 messages, or explains why it cannot. */
export async function compileExpress(source: string): Promise<ExpressOutcome> {
  if (source.length > MAX_EXPRESS_CHARS) {
    return { ok: false, issues: [{ path: "/express", message: `is ${source.length} characters; the limit is ${MAX_EXPRESS_CHARS}. Split it into smaller forms.` }] };
  }
  const program = stripFence(source);
  if (!program.trim()) return { ok: false, issues: [{ path: "/express", message: "is empty" }] };
  // Both catalogs only for a program that names a mix-in component; everything else takes
  // the one-catalog path and compiles to exactly what it did before the mix-in existed.
  const scan = scanExpress(program);
  let mixedCatalogs = usesMixInCatalog(program, scan);
  const parser = await (mixedCatalogs ? getMixedParser() : getParser());
  let messages: unknown[];
  try {
    messages = parser.compile(program, true);
  } catch (error) {
    const issue = explainCompileError(error, program);
    if (!mixedCatalogs || !SURFACE_NAMES_CATALOG.test(issue.message)) return { ok: false, issues: [issue] };
    // The two-catalog compiler refuses a catalog on the `surface` line. The scan reads what
    // the compiler reads (the <a2ui> blocks, without comments), so a program gets here only
    // when it calls a mix-in component. Should it compile with one catalog anyway, it is
    // compiled so, as it always was. Otherwise it is told what to change on the surface line,
    // whatever the one-catalog compiler objects to (the mix-in component it does not know, or
    // the plugin's catalog id on that line, which it does not know either).
    try {
      messages = (await getParser()).compile(program, true);
      mixedCatalogs = false;
    } catch {
      return { ok: false, issues: [{ ...issue, message: `${issue.message} Write surface("<id>") without a catalog id; the basic catalog stays the form's default.` }] };
    }
  }
  if (mixedCatalogs) messages = normalizeMixedCatalogs(messages);
  if (messages.length === 0) return { ok: false, issues: [{ path: "/express", message: "compiled to no messages; start with surface(\"<id>\") and assign root" }] };
  if (usesMissingSurface(messages)) {
    return { ok: false, issues: [{ path: "/express line 1", message: 'start the program with surface("<id>") naming the form (a new unique id, or the id of the form to update)' }] };
  }
  const surplus = surplusArgumentIssues(program, scan);
  if (surplus.length > 0) return { ok: false, issues: surplus };
  return mixedCatalogs ? { ok: true, messages, mixedCatalogs: true } : { ok: true, messages };
}

type ComponentList = { id?: unknown; component?: unknown }[];

/**
 * Rewrites a validation path into the compiled JSON (`/compiled/0/createSurface/components/3/value`)
 * so it names the Express variable instead (`/express component "feature_memo" (TextField)/value`).
 */
export function expressIssuePath(path: string, messages: unknown[]): string {
  const match = /^\/compiled\/(\d+)\/(createSurface|updateComponents)\/components\/(\d+)(.*)$/.exec(path);
  // Message-level and batch-level issues (surface exists, no root, ...) concern the whole program.
  if (!match) return path.replace(/^\/compiled(\/\d+)?(?=\/|$)/, "/express");
  const message = messages[Number(match[1])];
  const payload = isJsonObject(message) ? message[match[2]!] : undefined;
  const components = (isJsonObject(payload) ? payload.components : undefined) as ComponentList | undefined;
  const component = components?.[Number(match[3])];
  if (!component || typeof component.id !== "string") return path;
  return `/express component "${component.id}" (${String(component.component)})${match[4] ?? ""}`;
}
