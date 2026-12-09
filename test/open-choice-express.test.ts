/**
 * A2UI Express and the mix-in catalog (`server/formats/express.ts`):
 * - a program that does not name `OpenChoicePicker` compiles through the one-catalog
 *   compiler, to exactly the output it had before the mix-in existed;
 * - a program that names it compiles with both catalogs, and the compiler's output (no
 *   catalog on the surface, every component and call stamped) is turned back into "basic
 *   catalog as the surface default, `@catalogId` only on the mix-in component", without
 *   touching the data model;
 * - an update is settled against the default catalog of the surface it addresses.
 */
import { describe, expect, it } from "vitest";
import { compileExpress, explainCompileError, normalizeMixedCatalogs, usesMixInCatalog } from "../server/formats/express";
import { toMessages } from "../server/formats/input";
import { EXPRESS_EXAMPLE } from "../server/prompt/tool-description";
import { catalogSchema, paseoCatalogSchema } from "../server/validation/schemas";
import { validateBatch } from "../server/validation/validate";
import { createExpressCompiler } from "../server/vendor/a2ui-express.mjs";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { A2UI_VERSION, BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import reviewExpress from "./fixtures/decision-review.express.txt?raw";
import { fakePaseo } from "./helpers/fake-paseo";

const SURFACE = "missing_surface_line";
/** The compiler as the plugin used it before the mix-in catalog: the basic catalog alone. */
const oneCatalog = createExpressCompiler(catalogSchema, SURFACE, A2UI_VERSION);
/** The official two-catalog mode, before any normalisation. */
const twoCatalogs = createExpressCompiler([catalogSchema, paseoCatalogSchema], SURFACE, A2UI_VERSION);

async function compiled(source: string): Promise<unknown[]> {
  const outcome = await compileExpress(source);
  if (!outcome.ok) throw new Error(outcome.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
  return outcome.messages;
}

async function issuesOf(source: string): Promise<string[]> {
  const outcome = await compileExpress(source);
  return outcome.ok ? [] : outcome.issues.map((issue) => `${issue.path}: ${issue.message}`);
}

/** What `run` throws. */
function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("did not throw");
}

/** Every object nested in `value`. */
function objectsIn(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(objectsIn);
  if (typeof value !== "object" || value === null) return [];
  return [value as Record<string, unknown>, ...Object.values(value).flatMap(objectsIn)];
}

const BASIC_PROGRAMS: Record<string, string> = {
  "the taught example": EXPRESS_EXAMPLE,
  "the decision review fixture": reviewExpress,
  "a choice with a separate text field": 'surface("s")\n$/pick = []\n$/own = ""\nroot = Column([p, t])\np = ChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}, {label: "Other", value: "other"}], $/pick, ?required("Pick one"))\nt = TextField("Your own", $/own)',
  "checks, calls and an action": 'surface("s")\n$/n = 5\nroot = Column([t, b])\nt = Text(formatString("n is %{/n}"))\nb = Button(Text("Go"), "primary", Event("go", {n: $/n}, userMessage=formatNumber($/n, 1)), ?and([required($/n), not($/off)], "need n"))'.replace(/%{/g, "$" + "{"),
  "an update without root": 'surface("s")\nt = Text("changed")\n$/n = 6\n',
  "a catalog on the surface line": `surface("s", "${BASIC_CATALOG_ID}")\nroot = Text("x")`,
  "the name only inside a string": 'surface("s")\nroot = Text("Use OpenChoicePicker(label, options) for that")',
  "the name only inside a comment": 'surface("s")\n# OpenChoicePicker("a") would go here\nroot = Text("x") // OpenChoicePicker(1)\n',
  "the name as a variable": 'surface("s")\nroot = Column([OpenChoicePicker])\nOpenChoicePicker = Text("just a name")',
  // Finding 6a: the official lexer reads `--` as a line comment, and only the <a2ui> blocks
  // when there are any; the scan must not see a mix-in call in either.
  "the name only inside a -- comment": '-- Question(1)\nsurface("s")\nt = Text("Updated")',
  "the name only inside a -- comment after code": 'surface("s")\nroot = Text("x") -- OpenChoicePicker("a")\n',
  "the name only in prose around an <a2ui> block": 'Here is Question(1) and OpenChoicePicker("Pick", "x").\n<a2ui>\nsurface("s")\nroot = Text("x")\n</a2ui>\nThen Question(2).',
  "an update in an <a2ui> block, the name in prose": 'I will ask Question(1) next time.\n<a2ui>\nsurface("s")\nt = Text("Updated")\n</a2ui>',
};

describe("Express programs that do not use the mix-in catalog", () => {
  it.each(Object.entries(BASIC_PROGRAMS))("compile through the one-catalog path to the same output as before: %s", async (_label, source) => {
    expect(usesMixInCatalog(source)).toBe(false);
    const outcome = await compileExpress(source);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    // Byte for byte what the one-catalog compiler gives, key order included.
    expect(JSON.stringify(outcome.messages)).toBe(JSON.stringify(oneCatalog.compile(source, true)));
    expect("mixedCatalogs" in outcome).toBe(false);
    expect(Object.keys(outcome)).toEqual(["ok", "messages"]);
  });

  it("leave the tool input as it was, with no mark of a second catalog", async () => {
    const resolved = await toMessages({ express: EXPRESS_EXAMPLE });
    expect(Object.keys(resolved)).toEqual(["ok", "format", "messages"]);
  });

  it("still fail with the one-catalog compiler's own errors", async () => {
    expect(await issuesOf('surface("s")\nroot = Column([a])\na = Text("x", colour="red")')).toEqual([
      expect.stringContaining("/express line 3: Property 'colour' is not a valid property of component 'Text'. Component 'Text' accepts properties: text, variant, weight."),
    ]);
    expect(await issuesOf('surface("s", "https://example.com/other.json")\nroot = Text("x")')).toEqual([expect.stringContaining("targets unknown catalog 'https://example.com/other.json'")]);
  });

  it("are told about OpenChoicePicker when they give a ChoicePicker an otherLabel", async () => {
    const issues = await issuesOf('surface("s")\nroot = ChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x, otherLabel="Other")');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("/express line 2: Property 'otherLabel' is not a valid property of component 'ChoicePicker'.");
    expect(issues[0]).toContain('For a choice with a "type your own" answer use OpenChoicePicker(...), which takes otherLabel.');
  });
});

const PICKER = 'OpenChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Later", value: "later"}], $/release, otherLabel="Another date", ?required("Pick one"))';
const CREATE = [
  'surface("timing")',
  "$/release = []",
  '$/meta = {catalogId: "kept", "list": [{catalogId: "kept too"}]}',
  "root = Column([title, when, send])",
  'title = Text(formatString("Release of %{/meta/catalogId}"))'.replace(/%{/g, "$" + "{"),
  `when = ${PICKER}`,
  'send = Button(Text("Submit"), "primary", Event("submit", {release: $/release, note: {catalogId: "a context key"}}, userMessage="Chose when to release"), ?required($/release, "Pick one"))',
].join("\n");

describe("Express programs that use OpenChoicePicker", () => {
  it("are recognised by a call of the component", () => {
    expect(usesMixInCatalog(`surface("s")\nroot = ${PICKER}`)).toBe(true);
    expect(usesMixInCatalog('surface("s")\nroot = Column([Text("a"), OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)])')).toBe(true);
    expect(usesMixInCatalog('surface("s")\nroot = TextField("T", $/t, ?OpenChoicePicker("no"))')).toBe(false);
  });

  it("compile with both catalogs and are normalised to the basic catalog as the surface default", async () => {
    const outcome = await compileExpress(CREATE);
    expect(outcome).toMatchObject({ ok: true, mixedCatalogs: true });
    const [message] = (outcome as { messages: { version: string; createSurface: Record<string, unknown> & { components: Record<string, unknown>[] } }[] }).messages;
    // The key order of the one-catalog compiler: surfaceId, catalogId, components, dataModel.
    expect(Object.keys(message!.createSurface)).toEqual(["surfaceId", "catalogId", "components", "dataModel"]);
    expect(message!.createSurface.catalogId).toBe(BASIC_CATALOG_ID);
    const tags = message!.createSurface.components.map((component) => [component.id, component["@catalogId"]]);
    expect(tags).toEqual([
      ["root", undefined],
      ["title", undefined],
      ["when", PASEO_CATALOG_ID],
      ["send", undefined],
      ["send_child", undefined],
    ]);
    // No function call names a catalog any more: each resolves to the surface default.
    const calls = objectsIn(message!.createSurface.components).filter((object) => typeof object["@call"] === "string");
    expect(calls.map((call) => call["@call"])).toEqual(["formatString", "required", "required"]);
    expect(calls.filter((call) => "catalogId" in call)).toEqual([]);
    // What only looks like a stamp is left alone: data, and a literal key in the action context.
    expect(message!.createSurface.dataModel).toEqual({ release: [], meta: { catalogId: "kept", list: [{ catalogId: "kept too" }] } });
    const send = message!.createSurface.components.find((component) => component.id === "send") as { action: { event: { context: unknown } } };
    expect(send.action.event.context).toEqual({ release: { "@path": "/release" }, note: { catalogId: "a context key" } });
    const validation = validateBatch(outcome.ok ? outcome.messages : [], {});
    expect(validation.issues).toEqual([]);
    expect(validation.warnings).toEqual([]);
  });

  it("differ from the compiler's two-catalog output only by the stamps and the surface default", async () => {
    const raw = twoCatalogs.compile(CREATE, true) as { createSurface: Record<string, unknown> & { components: Record<string, unknown>[] } }[];
    expect("catalogId" in raw[0]!.createSurface).toBe(false);
    expect(raw[0]!.createSurface.components.every((component) => typeof component["@catalogId"] === "string")).toBe(true);
    // The raw output is valid A2UI too (a surface without a default, everything named).
    expect(validateBatch(raw, {}).issues).toEqual([]);
    const normalised = normalizeMixedCatalogs(raw);
    expect(JSON.stringify(normalised)).toBe(JSON.stringify(await compiled(CREATE)));
    // Normalising again changes nothing.
    expect(JSON.stringify(normalizeMixedCatalogs(normalised))).toBe(JSON.stringify(normalised));
    // The compiler's own output is not modified.
    expect("catalogId" in raw[0]!.createSurface).toBe(false);
    // Both describe the same form: the same components once the stamps are set aside.
    const strip = (components: Record<string, unknown>[]) => JSON.stringify(components).split(`"@catalogId":"${BASIC_CATALOG_ID}",`).join("").split(`"catalogId":"${BASIC_CATALOG_ID}",`).join("");
    const result = normalised as typeof raw;
    expect(strip(result[0]!.createSurface.components)).toBe(strip(raw[0]!.createSurface.components));
  });

  it.each(Object.entries(BASIC_PROGRAMS).filter(([label]) => label !== "a catalog on the surface line"))(
    "the two-catalog path, normalised, equals the one-catalog output for a basic program: %s",
    (_label, source) => {
      // What the plugin stores does not depend on which of the two compilers a program went through.
      const mixed = normalizeMixedCatalogs(twoCatalogs.compile(source, true), () => BASIC_CATALOG_ID);
      expect(JSON.stringify(mixed)).toBe(JSON.stringify(oneCatalog.compile(source, true)));
    },
  );

  it("report compile errors at the statement, as the one-catalog path does", async () => {
    expect(await issuesOf('surface("s")\nroot = Column([p])\np = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x, colour="red")')).toEqual([
      expect.stringContaining(
        "/express line 3: Property 'colour' is not a valid property of component 'OpenChoicePicker'. Component 'OpenChoicePicker' accepts properties: checks, displayStyle, filterable, label, options, otherLabel, value, variant, weight.",
      ),
    ]);
    expect((await issuesOf('surface("s")\nroot = OpenChoicePicker("Pick")'))[0]).toContain("/express line 2: Component 'OpenChoicePicker' is missing required property");
    expect((await issuesOf('surface("s")\nroot = Column([p, q])\np = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)\nq = Colum([p])'))[0]).toMatch(/^\/express line 4: (Component|Function) 'Colum' is not defined in the catalog/);
    // Naming a catalog on the surface line does not go with a mix-in component.
    const named = await issuesOf(`surface("s", "${BASIC_CATALOG_ID}")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)`);
    expect(named[0]).toContain("a surface names no catalog when several catalogs are active");
    expect(named[0]).toContain(`Write surface("<id>") without a catalog id; the basic catalog stays the form's default.`);
    // Finding 6b: naming the plugin's own catalog there gets the same guidance, not "unknown catalog".
    for (const component of [`OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)`, `Question("Why?", TextField("Why?", $/why))`]) {
      const mixIn = await issuesOf(`surface("s", "${PASEO_CATALOG_ID}")\nroot = ${component}`);
      expect(mixIn).toHaveLength(1);
      expect(mixIn[0]).toContain(`Write surface("<id>") without a catalog id; the basic catalog stays the form's default.`);
      expect(mixIn[0]).not.toContain("unknown catalog");
    }
  });

  it("a basic program with a catalog on its surface line still compiles when only the prose around it mentions the component", async () => {
    // The scan reads only the <a2ui> block, as the compiler does, so the prose does not send
    // the program to the two-catalog compiler; the program itself uses basic components only.
    const program = `surface("s", "${BASIC_CATALOG_ID}")\nroot = Column([t])\nt = Text("x")`;
    const wrapped = `I could have used OpenChoicePicker("Pick", ...) here, but a plain text is enough.\n<a2ui>\n${program}\n</a2ui>\nDone.`;
    expect(usesMixInCatalog(wrapped)).toBe(false);
    const outcome = await compileExpress(wrapped);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    // Exactly the one-catalog output, and not marked as mixed.
    expect(JSON.stringify(outcome.messages)).toBe(JSON.stringify(oneCatalog.compile(wrapped, true)));
    expect(JSON.stringify(outcome.messages)).toBe(JSON.stringify(oneCatalog.compile(program, true)));
    expect(Object.keys(outcome)).toEqual(["ok", "messages"]);
    expect(validateBatch(outcome.messages, {}).issues).toEqual([]);
    // Without a catalog on the surface line the same text takes the two-catalog path and
    // comes out the same after normalisation.
    const plain = await compileExpress(wrapped.replace(`, "${BASIC_CATALOG_ID}"`, ""));
    expect(plain.ok && JSON.stringify(plain.messages)).toBe(JSON.stringify(outcome.messages));
    // A mistake in such a program is reported as the one-catalog compiler reports it.
    const broken = wrapped.replace('Text("x")', 'Text("x", colour="red")');
    const issues = await issuesOf(broken);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("Property 'colour' is not a valid property of component 'Text'");
    expect(issues[0]).not.toContain("several catalogs");
    expect(issues[0]).toBe(`${explainCompileError(thrownBy(() => oneCatalog.compile(broken, true)), broken).path}: ${explainCompileError(thrownBy(() => oneCatalog.compile(broken, true)), broken).message}`);
  });

  it("count surplus arguments of functions as before", async () => {
    const issues = await issuesOf('surface("s")\nroot = Column([p, t])\np = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)\nt = Text(formatNumber($/n, 1, false, 9))');
    expect(issues).toEqual([expect.stringContaining("/express line 4, column 10: formatNumber takes at most 3 positional arguments")]);
  });
});

describe("normalising an update of a surface that already exists", () => {
  const update = (components: unknown[]) => [{ version: "1.0", updateComponents: { surfaceId: "s", components } }];
  const stamped = update([
    { id: "t", component: "Text", "@catalogId": BASIC_CATALOG_ID, text: { "@call": "formatString", catalogId: BASIC_CATALOG_ID, args: { value: "x" } } },
    { id: "p", component: "OpenChoicePicker", "@catalogId": PASEO_CATALOG_ID, options: [], value: { "@path": "/x" } },
  ]);
  const tagsOf = (messages: unknown[]) =>
    (messages as { updateComponents: { components: Record<string, unknown>[] } }[])[0]!.updateComponents.components.map((component) => [
      component["@catalogId"],
      (component.text as Record<string, unknown> | undefined)?.catalogId,
    ]);

  it("removes the stamps that repeat the surface default, whatever that default is", () => {
    expect(tagsOf(normalizeMixedCatalogs(stamped, () => BASIC_CATALOG_ID))).toEqual([
      [undefined, undefined],
      [PASEO_CATALOG_ID, undefined],
    ]);
    expect(tagsOf(normalizeMixedCatalogs(stamped, () => PASEO_CATALOG_ID))).toEqual([
      [BASIC_CATALOG_ID, BASIC_CATALOG_ID],
      [undefined, undefined],
    ]);
  });

  it("keeps every stamp when the surface has no default, is not known, or names a catalog this renderer lacks", () => {
    for (const defaultOf of [() => null, () => undefined, () => "https://example.com/other.json"]) {
      expect(tagsOf(normalizeMixedCatalogs(stamped, defaultOf))).toEqual([
        [BASIC_CATALOG_ID, BASIC_CATALOG_ID],
        [PASEO_CATALOG_ID, undefined],
      ]);
    }
    expect(tagsOf(normalizeMixedCatalogs(stamped))).toEqual(tagsOf(stamped));
  });

  it("follows what the same batch did to the surface: created, or deleted", () => {
    const create = { version: "1.0", createSurface: { surfaceId: "s", components: [{ id: "root", component: "Text", "@catalogId": BASIC_CATALOG_ID, text: "x" }] } };
    const created = normalizeMixedCatalogs([create, ...stamped], () => PASEO_CATALOG_ID);
    // The surface this batch creates has the basic default, not the one the lookup would give.
    expect(tagsOf(created.slice(1))).toEqual([
      [undefined, undefined],
      [PASEO_CATALOG_ID, undefined],
    ]);
    const deleted = normalizeMixedCatalogs([{ version: "1.0", deleteSurface: { surfaceId: "s" } }, ...stamped], () => BASIC_CATALOG_ID);
    expect(tagsOf(deleted.slice(1))).toEqual(tagsOf(stamped));
    // A surface created with a catalog of its own (JSON input) keeps it.
    const own = { version: "1.0", createSurface: { surfaceId: "s", catalogId: PASEO_CATALOG_ID } };
    expect(normalizeMixedCatalogs([own])[0]).toBe(own);
    expect(tagsOf(normalizeMixedCatalogs([own, ...stamped]).slice(1))).toEqual([
      [BASIC_CATALOG_ID, BASIC_CATALOG_ID],
      [undefined, undefined],
    ]);
  });

  it("never touches data: updateDataModel values and createSurface.dataModel pass through unchanged", () => {
    const value = { catalogId: BASIC_CATALOG_ID, "@call": "formatString", nested: [{ "@catalogId": BASIC_CATALOG_ID }] };
    const data = { version: "1.0", updateDataModel: { surfaceId: "s", path: "/x", value } };
    const create = { version: "1.0", createSurface: { surfaceId: "t", components: [], dataModel: value } };
    const [first, second] = normalizeMixedCatalogs([data, create], () => BASIC_CATALOG_ID) as [typeof data, { createSurface: { dataModel: unknown } }];
    expect(first).toBe(data);
    expect(second.createSurface.dataModel).toBe(value);
    expect(JSON.stringify(value)).toBe(`{"catalogId":"${BASIC_CATALOG_ID}","@call":"formatString","nested":[{"@catalogId":"${BASIC_CATALOG_ID}"}]}`);
  });
});

describe("Express with OpenChoicePicker through the tool", () => {
  const row = (fake: ReturnType<typeof fakePaseo>, surfaceId: string) => fake.surface(surfaceId);

  it("renders the form and stores it as an agent would have written it in JSON", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.renderExpress(CREATE);
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain('Rendered surface "timing" (revision 1) in the chat.');
    // The component is drawn: no note about a placeholder.
    expect(result.text).not.toContain("does not draw");
    const stored = row(fake, "timing");
    expect(stored.catalogId).toBe(BASIC_CATALOG_ID);
    expect(stored.components.map((component) => [component.id, component["@catalogId"]])).toEqual([
      ["root", undefined],
      ["title", undefined],
      ["when", PASEO_CATALOG_ID],
      ["send", undefined],
      ["send_child", undefined],
    ]);
  });

  it("updates the picker with Express: the stamps of the update are settled against the stored surface", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.renderExpress(CREATE);
    const update = await app.renderExpress(
      'surface("timing")\nwhen = OpenChoicePicker("When exactly?", "multipleSelection", [{label: "This sprint", value: "this_sprint"}], $/release, otherLabel="Another date")\ntitle = Text("Changed")\n$/release = ["this_sprint"]',
    );
    expect(update.isError).toBeFalsy();
    expect(update.text).toContain('Updated surface "timing" (revision 2)');
    const stored = row(fake, "timing");
    const byId = Object.fromEntries(stored.components.map((component) => [component.id as string, component]));
    expect(byId.when).toMatchObject({ component: "OpenChoicePicker", "@catalogId": PASEO_CATALOG_ID, label: "When exactly?", variant: "multipleSelection" });
    // The basic component of the same update carries no stamp: it resolves to the surface default.
    expect(byId.title).toEqual({ id: "title", component: "Text", text: "Changed" });
    expect((stored.dataModel as { release: string[] }).release).toEqual(["this_sprint"]);
  });

  it("an Express update without the picker still goes through the one-catalog path on that surface", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.renderExpress(CREATE);
    const update = await app.renderExpress('surface("timing")\ntitle = Text("Only the title")\n$/release = ["later"]');
    expect(update.isError).toBeFalsy();
    const stored = row(fake, "timing");
    expect(stored.components.find((component) => component.id === "title")).toEqual({ id: "title", component: "Text", text: "Only the title" });
    expect(stored.components.find((component) => component.id === "when")).toMatchObject({ "@catalogId": PASEO_CATALOG_ID });
  });

  it("updates a JSON-made surface whose default is the mix-in catalog, or that has none", async () => {
    const picker = { id: "when", component: "OpenChoicePicker", options: [{ label: "A", value: "a" }], value: { "@path": "/release" } };
    const program = 'surface("s", update=true)\nwhen = OpenChoicePicker("Again", "mutuallyExclusive", [{label: "A", value: "a"}], $/release)\nnote = Text("new")\nroot = Column([when, note])';
    for (const [surface, tag] of [
      [{ catalogId: PASEO_CATALOG_ID }, {}],
      [{}, { "@catalogId": PASEO_CATALOG_ID }],
    ] as const) {
      const fake = fakePaseo();
      const app = fake.connect();
      const created = await app.render([
        { version: "1.0", createSurface: { surfaceId: "s", ...surface, components: [{ id: "root", component: "Column", "@catalogId": BASIC_CATALOG_ID, children: ["when"] }, { ...picker, ...tag }], dataModel: { release: [] } } },
      ]);
      expect(created.isError, created.text).toBeFalsy();
      const update = await app.renderExpress(program);
      expect(update.isError, update.text).toBeFalsy();
      const byId = Object.fromEntries(row(fake, "s").components.map((component) => [component.id as string, component]));
      // Basic components keep their stamp there; the picker needs none only where it is the default.
      expect(byId.note).toMatchObject({ component: "Text", "@catalogId": BASIC_CATALOG_ID });
      expect(byId.root).toMatchObject({ "@catalogId": BASIC_CATALOG_ID, children: ["when", "note"] });
      expect(byId.when!["@catalogId"]).toBe("catalogId" in surface ? undefined : PASEO_CATALOG_ID);
    }
  });

  it("names the Express variable when validation refuses the compiled form", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.renderExpress('surface("s")\nroot = Column([when, missing])\nwhen = OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], "not a binding")');
    expect(result.isError).toBe(true);
    expect(result.text).toContain("A2UI Express was rejected; nothing was rendered.");
    expect(result.text).toMatch(/\/express component "when" \(OpenChoicePicker\)\/value|references missing component "missing"/);
    expect(fake.rows).toHaveLength(0);
  });
});
