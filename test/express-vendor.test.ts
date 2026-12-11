/**
 * The vendored A2UI Express compiler (`server/vendor/a2ui-express.mjs`) against the package
 * it is built from (`@a2ui/agent`, a devDependency):
 *
 * - it compiles the same programs to the same messages and fails with the same errors;
 * - the committed file is what `npm run build:express` produces from the installed package,
 *   so a version bump without a rebuild fails here;
 * - it contains only the packages listed in THIRD_PARTY_NOTICES.md and imports nothing;
 * - a production install no longer brings the package, and the server loads the compiler
 *   lazily.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildExpressBundle, renderNotices, type ExpressBundle } from "../scripts/vendor/express-bundle.mjs";
import { explainCompileError, stripFence } from "../server/formats/express";
import { EXPRESS_EXAMPLE } from "../server/prompt/tool-description";
import { catalogSchema, paseoCatalogSchema } from "../server/validation/schemas";
import { BUILT_FROM, catalogFromDocument, createExpressCompiler } from "../server/vendor/a2ui-express.mjs";
import { A2UI_VERSION } from "../shared/a2ui/spec";
import lockText from "../package-lock.json?raw";
import packageText from "../package.json?raw";
import noticesText from "../THIRD_PARTY_NOTICES.md?raw";
import vendoredText from "../server/vendor/a2ui-express.mjs?raw";
import reviewExpress from "./fixtures/decision-review.express.txt?raw";

type Compiler = { compile(source: string, isFinal?: boolean): unknown[] };

const SURFACE = "missing_surface_line";
const lf = (text: string) => text.replace(/\r\n/g, "\n");
const manifest = JSON.parse(packageText) as { files: string[]; scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };

/** Every component and function of the basic catalog (the program of test/review/express.test.ts). */
const WHOLE_CATALOG = `surface("all")
$/n = 5
$/d = "2026-01-16"
$/t = ""
$/b = false
$/c = []
$/items = [{name: "a"}, {name: "b"}]
root = Column([txt, img, ico, ico2, vid, aud, row, lst, card, tabs, modal, div, btn, btn2, cb, tf, dt, cp, sl, fn], "center", "start")
txt = Text("hello", "caption")
img = Image("https://example.com/a.png", "desc", "cover", "avatar")
ico = Icon("check")
ico2 = Icon({svgPath: "M0 0L10 10"})
vid = Video("https://example.com/v.mp4", "https://example.com/p.png")
aud = AudioPlayer("https://example.com/a.mp3", "A song")
row = Row([Text("a"), Text("b")], "spaceBetween", "center")
lst = List(_template($/items, item), "horizontal", "center")
item = Text(formatString("%{@index(offset: 1)}. %{name}"))
card = Card(Text("in card"))
tabs = Tabs([{title: "One", child: tab1}, {title: "Two", child: tab2}])
tab1 = Text("tab one")
tab2 = Text("tab two")
modal = Modal(Button(Text("open"), _, Event("noop")), Text("modal content"))
div = Divider("vertical")
btn = Button(Text("Go"), "primary", Event("go", {n: $/n, lit: "x"}, userMessage=formatString("n=%{/n}")), ?and([required($/t), not($/b)], "need t and not b"), ?or([required($/t), required($/c)], "one of"))
btn2 = Button(Text("Open"), "borderless", openUrl("https://example.com"))
cb = CheckBox("Check", $/b)
tf = TextField("Text", $/t, "ph", "number", ?regex("^[0-9]+$", "digits"), ?length(1, 5, "1-5"), ?numeric(0, 10, "0-10"), ?email("mail"))
dt = DateTimeInput($/d, true, true, "2026-01-01", "2026-12-31", "When")
cp = ChoicePicker("Pick", "multipleSelection", [{label: "A", value: "a"}, {label: "B", value: "b"}], $/c, "chips", true)
sl = Slider("Level", 0, 10, $/n, 5, weight=2)
fn = Column([Text(formatNumber($/n, 1, false)), Text(formatCurrency($/n, "KRW")), Text(formatDate($/d, "yyyy-MM-dd")), Text(pluralize($/n, _, "one", _, _, _, "other"))])
`.replace(/%{/g, "$" + "{");

/** Programs that compile, one per feature of the notation the plugin relies on. */
const VALID: Record<string, string> = {
  "decision review fixture": reviewExpress,
  "whole catalog": WHOLE_CATALOG,
  "taught example": EXPRESS_EXAMPLE,
  "one component": 'surface("s")\nroot = Text("hi")',
  "a2ui tags": '<a2ui>\nsurface("s")\nroot = Text("hi")\n</a2ui>',
  "prose around tags": 'Here is the form.\n<a2ui>\nsurface("s")\nroot = Text("hi")\n</a2ui>\nDone.',
  "update without root": 'surface("all")\ntxt = Text("changed")\n$/n = 6\n$/t = null\n',
  "update=true": 'surface("all", update=true)\nroot = Column([txt])\ntxt = Text("only")\n',
  "data only": 'surface("s")\n$/a = 1\n$/b = {x: [1, 2, {y: "z"}], ok: true, none: null}\n',
  "named arguments": 'surface("s")\nroot = Column(children=[a], justify="center")\na = TextField(label="L", value=$/v, variant="longText")',
  comments: 'surface("s")\n# hash\n// slashes\n-- dashes\n/* block\n   comment */\nroot = Text("x") # trailing\n',
  "non-ASCII and escapes": 'surface("s")\nroot = Column([a, b])\na = Text("검토: 다크 모드 \\"따옴표\\" \\n 줄")\nb = Text("emoji 🙂 tab\\t")',
  "no surface line": 'root = Text("a")',
  "catalog id on the surface": `surface("s", "${String(catalogSchema.catalogId)}")\nroot = Text("x")`,
  "surplus positional argument": 'surface("s")\nroot = Column([t])\nt = Text(formatNumber($/n, 1, false, 9))\n',
  "relative paths in a template": 'surface("s")\n$/rows = [{n: 1}]\nroot = List(_template($/rows, row))\nrow = Row([Text($n), CheckBox("ok", $done)])',
  "CRLF line ends": 'surface("s")\r\nroot = Column([a])\r\na = Text("x")\r\n',
  // The compiler accepts these; the plugin's validation of the compiled messages refuses them.
  "accepted: undefined child": 'surface("s")\nroot = Column([nowhere])',
  "accepted: undefined child in a template": 'surface("s")\nroot = List(_template($/rows, row))',
  "accepted: root assigned twice": 'surface("s")\nroot = Text("a")\nroot = Text("b")',
  "accepted: a variable named like a component": 'surface("s")\nroot = Column([Text])\nText = Text("a")',
  "accepted: unclosed a2ui tag": '<a2ui>\nsurface("s")\nroot = Text("hi")',
  // A mix-in name only in a `--` comment or in prose outside the <a2ui> block: the program is basic.
  "a -- comment naming a mix-in component": '-- Question(1)\nsurface("s")\nt = Text("Updated")',
  "prose around an a2ui block naming a mix-in component": 'Here is Question(1).\n<a2ui>\nsurface("s")\nroot = Text("x") -- OpenChoicePicker(2)\n</a2ui>\nThen OpenChoicePicker(3).',
};

/** Programs the compiler refuses, one per kind of error the plugin explains to the agent. */
const INVALID: Record<string, string> = {
  "unclosed bracket": 'surface("s")\nroot = Column([a, b]\na = Text("x")',
  "stray token": 'surface("s")\nroot = = Text("x")',
  "unterminated string": 'surface("s")\nroot = Text("x)',
  "unknown component": 'surface("s")\nroot = Colum([a])\na = Text("x")',
  "unknown function": 'surface("s")\nroot = Column([a])\na = Checkbox("x", $/x)',
  "unknown property": 'surface("s")\nroot = Column([a])\na = Text("x", colour="red")',
  "missing required property": 'surface("s")\nroot = CheckBox("x")',
  "bad enum value": 'surface("s")\nroot = Text("x", "huge")',
  "too many component arguments": 'surface("s")\nroot = Column([memo])\nmemo = TextField("T", $/t, "ph", "longText", 1, "one too many")\n',
  "duplicate property": 'surface("s")\nroot = Text("x", "body", variant="caption")',
  "duplicate function parameter": 'surface("s")\nroot = Text(formatNumber($/n, 1, decimals=2))',
  "unknown function parameter": 'surface("s")\nroot = Text(formatNumber($/n, places=2))',
  "binding where a literal is required": 'surface("s")\nroot = Text("x", $/variant)',
  "unknown catalog": 'surface("s", "https://example.com/other.json")\nroot = Text("x")',
  "surface id is not a string": 'surface(5)\nroot = Text("x")',
  "explicit id used twice": 'surface("s")\nroot = Column([a, b])\na = Text("x", id="dup")\nb = Text("y", id="dup")',
  "inline id collides with a variable": 'surface("s")\nroot = Column([Text("a"), root_children_0])\nroot_children_0 = Text("b")',
  "check on a component without checks": 'surface("s")\nroot = Text("x", ?required("no"))',
  "unknown check function": 'surface("s")\nroot = TextField("T", $/t, ?nonsense("no"))',
  "empty program": "",
  "blank program": "  \n",
  "only a comment": "# nothing here",
  "only prose": "I would rather not make a form.",
  "JSON instead of Express": '{"messages":[{"version":"1.0","deleteSurface":{"surfaceId":"s"}}]}',
};

/** Replies real models gave to the measurement tasks, as stored for `npm run measure`. */
const MODEL_REPLIES = import.meta.glob(["../scripts/measure/runs/*/express/*.md"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Damaged versions of a program: cut short, one character missing, one line missing. */
function damaged(source: string, steps: number): string[] {
  const variants: string[] = [];
  for (let step = 1; step < steps; step += 1) {
    const at = Math.floor((source.length * step) / steps);
    variants.push(source.slice(0, at), source.slice(0, at) + source.slice(at + 1));
  }
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index += 1) variants.push(lines.filter((_, other) => other !== index).join("\n"));
  return variants;
}

function classChain(error: object): string[] {
  const names: string[] = [];
  for (let proto: object | null = Object.getPrototypeOf(error) as object | null; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto) as object | null) {
    names.push((proto.constructor as { name: string }).name);
  }
  return names;
}

/** Everything observable about a thrown value: class chain, own fields and causes. */
function plain(value: unknown, depth = 0): unknown {
  if (value === undefined) return "[undefined]";
  if (typeof value === "function") return "[function]";
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[deep]";
  if (Array.isArray(value)) return value.map((item) => plain(item, depth + 1));
  const record = value as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  if (value instanceof Error) {
    fields["(class)"] = classChain(value);
    fields.name = value.name;
    fields.message = value.message;
    if (value.cause !== undefined) fields.cause = plain(value.cause, depth + 1);
  }
  for (const key of Object.keys(record).sort()) fields[key] = plain(record[key], depth + 1);
  return fields;
}

type Outcome = { messages: unknown[] } | { error: unknown; issue: unknown };

function outcome(compiler: Compiler, source: string, isFinal = true): Outcome {
  try {
    return { messages: compiler.compile(source, isFinal) };
  } catch (error) {
    return { error: plain(error), issue: explainCompileError(error, source) };
  }
}

describe("vendored Express compiler: same behaviour as @a2ui/agent", () => {
  let official: Compiler;
  let officialCatalog: { id: string; protocolVersion: string; components: ReadonlyMap<string, unknown>; functions: ReadonlyMap<string, unknown>; toJson(): unknown };
  const vendored = createExpressCompiler(catalogSchema, SURFACE, A2UI_VERSION);

  beforeAll(async () => {
    const lib = await import("@a2ui/agent");
    officialCatalog = new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(catalogSchema)) as Record<string, unknown>).load();
    official = new lib.ExpressParser([officialCatalog as never], SURFACE, A2UI_VERSION);
  });

  function expectSame(source: string, label: string, isFinal = true): Outcome {
    const ours = outcome(vendored, source, isFinal);
    const theirs = outcome(official, source, isFinal);
    expect(ours, label).toEqual(theirs);
    // Also the same key order, which toEqual does not look at.
    expect(JSON.stringify(ours), label).toBe(JSON.stringify(theirs));
    return ours;
  }

  it("gives the compiler the same catalog as InMemoryCatalogProvider", () => {
    const ours = catalogFromDocument(catalogSchema);
    expect(ours.id).toBe(officialCatalog.id);
    expect(ours.protocolVersion).toBe(officialCatalog.protocolVersion);
    expect([...ours.components.keys()]).toEqual([...officialCatalog.components.keys()]);
    expect([...ours.functions.keys()]).toEqual([...officialCatalog.functions.keys()]);
    expect(ours.components.size).toBe(18);
    expect(ours.functions.size).toBe(14);
    // Text-identical, so the compiler starts from the same document in both.
    expect(JSON.stringify(ours.toJson())).toBe(JSON.stringify(officialCatalog.toJson()));
    // A fresh copy on every call, and a copy of the caller's document.
    expect(ours.toJson()).not.toBe(ours.toJson());
    (ours.toJson().components as Record<string, unknown>).Text = null;
    expect((ours.toJson().components as Record<string, unknown>).Text).toEqual(catalogSchema.components.Text);
  });

  it("drops what the catalog's unions omit, as Catalog.fromJson does", async () => {
    const lib = await import("@a2ui/agent");
    const document = JSON.parse(JSON.stringify(catalogSchema)) as { $defs: Record<string, { oneOf: { $ref: string }[] }> };
    document.$defs.anyComponent!.oneOf = document.$defs.anyComponent!.oneOf.filter((option) => option.$ref !== "#/components/Video");
    document.$defs.anyFunction!.oneOf = document.$defs.anyFunction!.oneOf.filter((option) => option.$ref !== "#/functions/openUrl");
    const ours = catalogFromDocument(document);
    const theirs = new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(document)) as Record<string, unknown>).load();
    expect(ours.components.has("Video")).toBe(false);
    expect(ours.functions.has("openUrl")).toBe(false);
    expect([...ours.components.keys()]).toEqual([...theirs.components.keys()]);
    expect([...ours.functions.keys()]).toEqual([...theirs.functions.keys()]);
    expect(JSON.stringify(ours.toJson())).toBe(JSON.stringify(theirs.toJson()));
  });

  it("refuses a catalog document without an id or a protocol version", () => {
    const { catalogId: _id, ...withoutId } = catalogSchema;
    const { protocolVersion: _version, ...withoutVersion } = catalogSchema;
    expect(() => catalogFromDocument(withoutId)).toThrow(/catalogId/);
    expect(() => catalogFromDocument(withoutVersion)).toThrow(/protocolVersion/);
    expect(() => createExpressCompiler(catalogSchema, SURFACE, "0.9")).toThrow(/does not match catalog version/);
  });

  it.each(Object.entries(VALID))("compiles to the same messages: %s", (label, source) => {
    const result = expectSame(source, label);
    expect("messages" in result, JSON.stringify(result)).toBe(true);
    expectSame(source, `${label} (not final)`, false);
  });

  it.each(Object.entries(INVALID))("fails with the same error: %s", (label, source) => {
    const result = expectSame(source, label);
    expect("error" in result, JSON.stringify(result)).toBe(true);
    if ("error" in result) expect((result.error as { name: string }).name, label).toMatch(/^A2uiCompilation/);
    expectSame(source, `${label} (not final)`, false);
  });

  it("covers every kind of error the compiler raises on these programs", () => {
    const causes = new Set<string>();
    for (const source of Object.values(INVALID)) {
      const result = outcome(vendored, source);
      if ("error" in result) causes.add(((result.error as { cause?: { name?: string } }).cause?.name ?? (result.error as { name: string }).name) as string);
    }
    // Every error class the compiler module throws (errors.js also declares two it never raises).
    expect([...causes].sort()).toEqual([
      "ExpressDuplicateParamError",
      "ExpressDuplicatePropertyError",
      "ExpressForbiddenDatabindingError",
      "ExpressIdCollisionError",
      "ExpressInvalidParamError",
      "ExpressMissingRequiredPropertyError",
      "ExpressParseError",
      "ExpressSyntaxError",
      "ExpressUndefinedRootError",
      "ExpressUnknownComponentError",
      "ExpressUnknownFunctionError",
      "ExpressUnknownPropertyError",
      "ExpressValidationError",
    ]);
  });

  it("agrees on the replies stored from real models", () => {
    const replies = Object.entries(MODEL_REPLIES);
    expect(replies.length).toBeGreaterThanOrEqual(9);
    let compiled = 0;
    for (const [file, reply] of replies) {
      const block = /```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n\s*```/.exec(reply)?.[1] ?? reply;
      let program = block;
      try {
        const parsed = JSON.parse(block) as { express?: unknown };
        if (typeof parsed.express === "string") program = parsed.express;
      } catch {
        // Not JSON: the block is the program.
      }
      if ("messages" in expectSame(stripFence(program), file)) compiled += 1;
    }
    expect(compiled).toBeGreaterThanOrEqual(6);
  });

  it("agrees on damaged programs: cut short, a character missing, a line missing", () => {
    let failures = 0;
    let total = 0;
    for (const [label, source] of [
      ["decision review fixture", reviewExpress],
      ["whole catalog", WHOLE_CATALOG],
      ["taught example", EXPRESS_EXAMPLE],
    ] as const) {
      damaged(source, 30).forEach((variant, index) => {
        total += 1;
        if ("error" in expectSame(variant, `${label}, variant ${index}`)) failures += 1;
      });
    }
    // The damage does reach the error paths, and not every variant is an error.
    expect(total).toBeGreaterThan(200);
    expect(failures).toBeGreaterThan(50);
    expect(failures).toBeLessThan(total);
  });

  it("agrees on a program at the 64 KiB limit", () => {
    const rows = Array.from({ length: 900 }, (_, index) => `t${index} = Text("row ${index} ${"x".repeat(40)}")`);
    const source = `surface("big")\nroot = Column([${rows.map((_, index) => `t${index}`).join(", ")}])\n${rows.join("\n")}\n`;
    expect(source.length).toBeGreaterThan(60_000);
    expect(source.length).toBeLessThanOrEqual(64 * 1024);
    const result = expectSame(source, "64 KiB");
    expect("messages" in result).toBe(true);
  });
});

/**
 * Every component of both catalogs: the whole basic catalog plus the mix-in's picker, with a
 * check and a binding label, and its Question around a picker and around a basic field.
 */
const BOTH_CATALOGS = `${WHOLE_CATALOG.replace("cp, sl, fn]", "cp, sl, fn, own, own2, q1, q2]")}$/own = []
$/other = "Something else"
own = OpenChoicePicker("Own", "mutuallyExclusive", [{label: "A", value: "a"}, {label: "B", value: "b"}], $/own, otherLabel="Another one", ?required("Pick or type one"))
own2 = OpenChoicePicker("Several", "multipleSelection", [{label: "A", value: "a"}], $/c, "chips", true, $/other, weight=1, ?required($/c, "At least one"), ?length($/c, 1, 3, "1 to 3"))
q1 = Question("Which one?", qp, "A short reason", formatString("More about \${/other}"), weight=1)
qp = OpenChoicePicker("Which one?", "mutuallyExclusive", [{label: "A", value: "a"}], $/q1)
q2 = Question($/other, TextField("Why?", $/why, variant="longText"), details="Longer **background**")
`;

/** Programs for the compiler over both catalogs: they compile, or fail, the same way in the package. */
const MIXED_VALID: Record<string, string> = {
  "both catalogs, every component": BOTH_CATALOGS,
  "one picker": 'surface("s")\n$/x = []\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x)',
  "a check rule on the new component": 'surface("s")\nroot = Column([p])\np = OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x, ?required("Pick one"), ?or([required($/x), required($/y)], "one of"))',
  "named arguments": 'surface("s")\nroot = OpenChoicePicker(options=[{label: "A", value: "a"}], value=$/x, otherLabel=formatString("Other (%{/unit})"), variant="multipleSelection")'.replace(/%{/g, "$" + "{"),
  "update: only the picker and its data": 'surface("s")\np = OpenChoicePicker("Pick again", "multipleSelection", [{label: "A", value: "a"}, {label: "C", value: "c"}], $/x, otherLabel="Something else")\n$/x = ["a"]\n',
  "update=true with a new root": 'surface("s", update=true)\nroot = Column([t, p])\nt = Text("now with a text")\np = OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x)\n',
  "inline in a parent": 'surface("s")\nroot = Column([Text("Which?"), OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x)])',
  "in a list template": 'surface("s")\n$/rows = [{name: "a", pick: []}]\nroot = List(_template($/rows, row))\nrow = Column([Text($name), OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $pick)])',
  "explicit catalog ids": `surface("s")\nroot = Column([t, p], catalogId="${String(catalogSchema.catalogId)}")\nt = Text(formatString("x", catalogId="${String(catalogSchema.catalogId)}"))\np = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x, catalogId="${String(paseoCatalogSchema.catalogId)}")`,
  "basic components only": WHOLE_CATALOG,
  "data named like the stamps": 'surface("s")\n$/meta = {catalogId: "mine", nested: [{catalogId: "x"}]}\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [{label: "A", value: "a"}], $/x)',
  "delete and create": 'deleteSurface("s")\nsurface("s")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)',
  "a question around a picker and one around a basic field": 'surface("s")\n$/x = []\nroot = Column([q1, q2])\nq1 = Question("When?", p, "Why it matters", "Longer background")\np = OpenChoicePicker("When?", "mutuallyExclusive", [{label: "A", value: "a"}], $/x)\nq2 = Question("Note", TextField("Note", $/note, variant="longText"), summary="Optional")',
  "a question with named arguments only": 'surface("s")\nroot = Question(details="Background", child=f, title="Name?")\nf = TextField("Name?", $/name)',
  "a question around a basic component only": 'surface("s")\nroot = Question("Ship it?", CheckBox("Ship it?", $/ship))',
  "questions in a list template": 'surface("s")\n$/rows = [{name: "a", note: ""}]\nroot = List(_template($/rows, row))\nrow = Question($name, TextField("Note", $note), summary=formatString("About %{name}"))'.replace(/%{/g, "$" + "{"),
  "update: only a question": 'surface("s")\nq = Question("When, roughly?", p, details="Now with details")\n',
  "a date range with every argument": 'surface("s")\n$/from = ""\n$/to = ""\nroot = DateRangeInput("Trip", $/from, $/to, "2026-12-11", "2027-06-30", 2, 14, weight=1, ?required($/to, "Pick the dates"))',
  "a date range with named arguments only": 'surface("s")\nroot = DateRangeInput(end=$/to, start=$/from, maxDays=14)',
  "a date range in a question": 'surface("s")\nroot = Question("When do you travel?", DateRangeInput(_, $/from, $/to, min=$/today), summary="Both days included")',
  "attachments with every argument": 'surface("s")\n$/pics = []\nroot = AttachmentInput("Screenshots", $/pics, "image", 3, 2.5, weight=1, ?required("Attach one"))',
  "attachments with named arguments only": 'surface("s")\nroot = AttachmentInput(value=$/files, maxCount=2)',
  "a voice note with every argument": 'surface("s")\n$/memo = null\nroot = VoiceInput("Voice note", $/memo, 60, weight=1, ?required("Record one"))',
  "a literal value on a voice note (the compiler takes it; validation refuses it)": 'surface("s")\nroot = VoiceInput("Voice", "memo.m4a")',
  "a voice note in a question": 'surface("s")\nroot = Question("What changed?", VoiceInput(_, $/memo), summary="Say it in a minute")',
};

const MIXED_INVALID: Record<string, string> = {
  "a catalog on the surface line": `surface("s", "${String(catalogSchema.catalogId)}")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)`,
  "unknown property on the picker": 'surface("s")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x, colour="red")',
  "missing required property on the picker": 'surface("s")\nroot = OpenChoicePicker("Pick")',
  "bad enum value on the picker": 'surface("s")\nroot = OpenChoicePicker("Pick", "single", [], $/x)',
  "too many arguments on the picker": 'surface("s")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x, "chips", true, "Other", 1, "one too many")',
  "otherLabel on a basic ChoicePicker": 'surface("s")\nroot = Column([a, b])\na = ChoicePicker("Pick", "mutuallyExclusive", [], $/x, otherLabel="Other")\nb = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/y)',
  "the picker in the wrong catalog": `surface("s")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x, catalogId="${String(catalogSchema.catalogId)}")`,
  "a basic component in the mix-in catalog": `surface("s")\nroot = Column([p], catalogId="${String(paseoCatalogSchema.catalogId)}")\np = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)`,
  "an unknown catalog on a component": 'surface("s")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x, catalogId="https://example.com/other.json")',
  "unknown component": 'surface("s")\nroot = Column([p, q])\np = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x)\nq = OpenChoice("Pick")',
  "syntax error": 'surface("s")\nroot = OpenChoicePicker("Pick", "mutuallyExclusive", [], $/x',
  "a question without its child": 'surface("s")\nroot = Question("Why?")',
  "a question without its title": 'surface("s")\nroot = Question(child=TextField("Why?", $/why))',
  "unknown property on a question": 'surface("s")\nroot = Question("Why?", TextField("Why?", $/why), label="x")',
  "too many arguments on a question": 'surface("s")\nroot = Question("Why?", TextField("Why?", $/why), "a", "b", 1, "one too many")',
  "a question in the basic catalog": `surface("s")\nroot = Question("Why?", TextField("Why?", $/why), catalogId="${String(catalogSchema.catalogId)}")`,
  "a date range without its end": 'surface("s")\nroot = DateRangeInput("Trip", $/from)',
  "unknown property on a date range": 'surface("s")\nroot = DateRangeInput("Trip", $/from, $/to, value=$/x)',
  "too many arguments on a date range": 'surface("s")\nroot = DateRangeInput("Trip", $/from, $/to, "2026-12-11", "2027-06-30", 2, 14, 1, "one too many")',
  "attachments without a value": 'surface("s")\nroot = AttachmentInput("Files")',
  "a bad accept on attachments": 'surface("s")\nroot = AttachmentInput("Files", $/files, "video")',
};

describe("vendored Express compiler: two catalogs, same behaviour as @a2ui/agent", () => {
  let official: Compiler;
  let officialMixIn: { id: string; protocolVersion: string; components: ReadonlyMap<string, unknown>; functions: ReadonlyMap<string, unknown>; toJson(): unknown };
  const vendored = createExpressCompiler([catalogSchema, paseoCatalogSchema], SURFACE, A2UI_VERSION);

  beforeAll(async () => {
    const lib = await import("@a2ui/agent");
    const load = (document: unknown) => new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(document)) as Record<string, unknown>).load();
    officialMixIn = load(paseoCatalogSchema);
    official = new lib.ExpressParser([load(catalogSchema) as never, officialMixIn as never], SURFACE, A2UI_VERSION);
  });

  function expectSame(source: string, label: string, isFinal = true): Outcome {
    const ours = outcome(vendored, source, isFinal);
    const theirs = outcome(official, source, isFinal);
    expect(ours, label).toEqual(theirs);
    expect(JSON.stringify(ours), label).toBe(JSON.stringify(theirs));
    return ours;
  }

  it("gives the compiler the same mix-in catalog as InMemoryCatalogProvider", () => {
    const ours = catalogFromDocument(paseoCatalogSchema);
    expect(ours.id).toBe(officialMixIn.id);
    expect(ours.id).toBe("urn:a2ui-for-paseo:catalog:v1");
    expect(ours.protocolVersion).toBe(officialMixIn.protocolVersion);
    expect([...ours.components.keys()]).toEqual([...officialMixIn.components.keys()]);
    expect([...ours.components.keys()]).toEqual(["OpenChoicePicker", "Question", "StylePreview", "DateRangeInput", "AttachmentInput", "VoiceInput"]);
    // A catalog without functions: its `anyFunction` union admits nothing and lists nothing.
    expect([...ours.functions.keys()]).toEqual([...officialMixIn.functions.keys()]);
    expect(ours.functions.size).toBe(0);
    expect(JSON.stringify(ours.toJson())).toBe(JSON.stringify(officialMixIn.toJson()));
  });

  it("accepts one document or a list, and refuses catalogs it cannot mix", async () => {
    const one = createExpressCompiler(catalogSchema, SURFACE, A2UI_VERSION);
    const listed = createExpressCompiler([catalogSchema], SURFACE, A2UI_VERSION);
    for (const source of [WHOLE_CATALOG, EXPRESS_EXAMPLE]) expect(JSON.stringify(outcome(listed, source))).toBe(JSON.stringify(outcome(one, source)));
    const lib = await import("@a2ui/agent");
    const load = (document: unknown) => new lib.InMemoryCatalogProvider(JSON.parse(JSON.stringify(document)) as Record<string, unknown>).load();
    const refusal = (build: () => unknown): unknown => {
      try {
        build();
        return "accepted";
      } catch (error) {
        return plain(error);
      }
    };
    // The same id twice, no catalog at all, and a version the catalogs are not for.
    expect(refusal(() => createExpressCompiler([paseoCatalogSchema, paseoCatalogSchema], SURFACE, A2UI_VERSION))).toEqual(
      refusal(() => new lib.ExpressParser([load(paseoCatalogSchema) as never, load(paseoCatalogSchema) as never], SURFACE, A2UI_VERSION)),
    );
    expect(refusal(() => createExpressCompiler([], SURFACE, A2UI_VERSION))).toEqual(refusal(() => new lib.ExpressParser([], SURFACE, A2UI_VERSION)));
    expect(refusal(() => createExpressCompiler([catalogSchema, paseoCatalogSchema], SURFACE, "0.9"))).toEqual(
      refusal(() => new lib.ExpressParser([load(catalogSchema) as never, load(paseoCatalogSchema) as never], SURFACE, "0.9")),
    );
    expect(refusal(() => createExpressCompiler([paseoCatalogSchema, paseoCatalogSchema], SURFACE, A2UI_VERSION))).not.toBe("accepted");
    expect(refusal(() => createExpressCompiler([], SURFACE, A2UI_VERSION))).not.toBe("accepted");
  });

  it.each(Object.entries(MIXED_VALID))("compiles to the same messages: %s", (label, source) => {
    const result = expectSame(source, label);
    expect("messages" in result, JSON.stringify(result)).toBe(true);
    expectSame(source, `${label} (not final)`, false);
  });

  it.each(Object.entries(MIXED_INVALID))("fails with the same error: %s", (label, source) => {
    const result = expectSame(source, label);
    expect("error" in result, JSON.stringify(result)).toBe(true);
    if ("error" in result) expect((result.error as { name: string }).name, label).toMatch(/^A2uiCompilation/);
    expectSame(source, `${label} (not final)`, false);
  });

  it("stamps every component and call with its catalog and names none on createSurface", () => {
    const result = outcome(vendored, MIXED_VALID["a check rule on the new component"]!);
    expect("messages" in result).toBe(true);
    const [message] = (result as { messages: { createSurface: { catalogId?: string; components: Record<string, unknown>[] } }[] }).messages;
    expect("catalogId" in message!.createSurface).toBe(false);
    const byId = Object.fromEntries(message!.createSurface.components.map((component) => [component.id as string, component]));
    expect(byId.root!["@catalogId"]).toBe(catalogSchema.catalogId);
    expect(byId.p!["@catalogId"]).toBe(paseoCatalogSchema.catalogId);
    // The check's function is found in the basic catalog, also when written on the mix-in component.
    const checks = byId.p!["@checks"] as { condition: { "@call": string; catalogId: string; args: { values?: { catalogId: string }[] } } }[];
    expect(checks.map((rule) => [rule.condition["@call"], rule.condition.catalogId])).toEqual([
      ["required", catalogSchema.catalogId],
      ["or", catalogSchema.catalogId],
    ]);
    expect(checks[1]!.condition.args.values!.map((call) => call.catalogId)).toEqual([catalogSchema.catalogId, catalogSchema.catalogId]);
  });

  it("compiles an update program to updateComponents and updateDataModel, stamped the same way", () => {
    const result = outcome(vendored, MIXED_VALID["update: only the picker and its data"]!);
    expect(result).toEqual({
      messages: [
        {
          version: "1.0",
          updateComponents: {
            surfaceId: "s",
            components: [
              {
                id: "p",
                component: "OpenChoicePicker",
                "@catalogId": "urn:a2ui-for-paseo:catalog:v1",
                label: "Pick again",
                variant: "multipleSelection",
                options: [
                  { label: "A", value: "a" },
                  { label: "C", value: "c" },
                ],
                value: { "@path": "/x" },
                otherLabel: "Something else",
              },
            ],
          },
        },
        { version: "1.0", updateDataModel: { surfaceId: "s", path: "/x", value: ["a"] } },
      ],
    });
  });

  it("agrees on damaged two-catalog programs: cut short, a character missing, a line missing", () => {
    let failures = 0;
    let total = 0;
    damaged(BOTH_CATALOGS, 30).forEach((variant, index) => {
      total += 1;
      if ("error" in expectSame(variant, `both catalogs, variant ${index}`)) failures += 1;
    });
    expect(total).toBeGreaterThan(80);
    expect(failures).toBeGreaterThan(20);
    expect(failures).toBeLessThan(total);
  });
});

describe("vendored Express compiler: built from the installed package", () => {
  let bundle: ExpressBundle;

  beforeAll(async () => {
    bundle = await buildExpressBundle();
  });

  it("records the package and version it was built from, and that is the installed version", () => {
    expect(BUILT_FROM.name).toBe("@a2ui/agent");
    expect(bundle.builtFrom.name).toBe("@a2ui/agent");
    // Fails when @a2ui/agent (or a package bundled with it) was bumped without `npm run build:express`.
    expect(BUILT_FROM, "run `npm run build:express`").toEqual(bundle.builtFrom);
    // An exact pin, so `npm ci` installs the version the file was built from.
    expect(manifest.devDependencies["@a2ui/agent"]).toBe(BUILT_FROM.version);
    expect(vendoredText).toContain(`Built from @a2ui/agent ${BUILT_FROM.version} `);
  });

  it("is exactly what `npm run build:express` produces", () => {
    expect(lf(vendoredText) === bundle.code, "server/vendor/a2ui-express.mjs is stale or was edited by hand: run `npm run build:express`").toBe(true);
    expect(lf(noticesText) === renderNotices(bundle.packages), "THIRD_PARTY_NOTICES.md is stale: run `npm run build:express`").toBe(true);
    expect(manifest.scripts["build:express"]).toBe("node scripts/vendor/build-express.mjs");
  });

  it("contains the compile path and nothing of zod, lit or the signals runtime", () => {
    expect(bundle.builtFrom.packages.map((entry) => entry.name)).toEqual(["@a2ui/agent", "@a2ui/web_core", "antlr4ng"]);
    // All of @a2ui/web_core that compiling needs: errors, version comparison, the
    // identifier rule and the two tables of standard definitions. No schema validation.
    expect(bundle.modules.filter((module) => module.startsWith("@a2ui/web_core/"))).toEqual([
      "@a2ui/web_core/src/common/semver.js",
      "@a2ui/web_core/src/common/uax31.js",
      "@a2ui/web_core/src/errors.js",
      "@a2ui/web_core/src/v0_9/standard_defs.js",
      "@a2ui/web_core/src/v1_0/standard_defs.js",
    ]);
    expect(bundle.modules.filter((module) => /zod|lit|signals|validate-color|json-schema/.test(module))).toEqual([]);
    for (const marker of ["ZodError", "ZodArray", "zodToJsonSchema", "LitElement", "lit-html", "@preact/signals", "validate-color", "customElements"]) {
      expect(vendoredText.includes(marker), marker).toBe(false);
    }
  });

  it("is one plain ES module: no imports, no require, no Node or browser globals", () => {
    expect(vendoredText).not.toMatch(/^\s*import\s/m);
    expect(vendoredText).not.toMatch(/\bimport\s*\(/);
    expect(vendoredText).not.toMatch(/\brequire\s*\(/);
    expect(vendoredText).not.toMatch(/\bfrom\s+["']/);
    expect(vendoredText).not.toMatch(/["']node:/);
    expect(vendoredText).not.toMatch(/\b(?:window|document|navigator|localStorage|process|Buffer|__dirname|__filename)\s*[.[]/);
    expect(vendoredText).not.toContain("import.meta");
    expect(vendoredText).not.toMatch(/\bawait\s/);
    expect(vendoredText.match(/^export\s.*$/gm)).toEqual(["export { BUILT_FROM, catalogFromDocument, createExpressCompiler };"]);
    expect(vendoredText).not.toContain("sourceMappingURL");
  });

  it("carries the licence notices of everything bundled, and the plugin ships them", () => {
    expect(vendoredText.startsWith("/*!\n * @license\n") || vendoredText.startsWith("/*!\r\n * @license\r\n")).toBe(true);
    const banner = vendoredText.slice(0, vendoredText.indexOf("*/"));
    for (const entry of BUILT_FROM.packages) {
      expect(banner, entry.name).toContain(`${entry.name} ${entry.version} (${entry.license})`);
      expect(noticesText, entry.name).toContain(`| \`${entry.name}\` | ${entry.version} | ${entry.license} |`);
    }
    expect(banner).toContain("Copyright 2024 Google LLC");
    expect(banner).toContain("Licensed under the Apache License, Version 2.0");
    // BSD-3-Clause: the notice, the conditions and the disclaimer stay with the source.
    expect(banner).toContain("Copyright (c) 2012-2023 The ANTLR Project. All rights reserved.");
    expect(banner).toContain("Redistributions of source code must retain the above copyright");
    expect(banner).toContain("THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS");
    expect(noticesText).toContain("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION");
    expect(noticesText).toContain("Redistributions in binary form must reproduce the above copyright");
    expect(manifest.files).toContain("THIRD_PARTY_NOTICES.md");
    expect(manifest.files).toContain("server/");
  });
});

describe("vendored Express compiler: what a production install and the server bundle contain", () => {
  it("keeps @a2ui/agent and its dependency tree out of a production install", () => {
    expect(Object.keys(manifest.dependencies).sort()).toEqual(["ajv", "ajv-formats"]);
    const lock = JSON.parse(lockText) as { packages: Record<string, { dev?: boolean }> };
    const production = Object.entries(lock.packages)
      .filter(([path, entry]) => path !== "" && entry.dev !== true)
      .map(([path]) => path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length));
    expect(production.filter((name) => /^@a2ui\/|^antlr4ng$|^zod|^lit|^@lit|^@preact\/|^validate-color$/.test(name))).toEqual([]);
    expect(production).toContain("ajv");
  });

  const sources = import.meta.glob(["../index.server.ts", "../server/**/*.{ts,mjs}", "../shared/**/*.{ts,tsx,json}", "../client/**/*.{ts,tsx}"], {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>;
  const VENDORED = "../server/vendor/a2ui-express.mjs";
  const STATIC = /^(?:import|export)\s+(?!type\s)[^"';]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"/gm;
  const DYNAMIC = /\bimport\(\s*"([^"]+)"\s*\)/g;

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

  /** Files and packages reached from the server entry; `lazy` also follows `import()`. */
  function serverGraph(lazy: boolean): { files: Set<string>; packages: Set<string>; unresolved: string[] } {
    const files = new Set<string>();
    const packages = new Set<string>();
    const unresolved: string[] = [];
    const pending = ["../index.server.ts"];
    while (pending.length > 0) {
      const file = pending.pop()!;
      if (files.has(file)) continue;
      files.add(file);
      if (file.endsWith(".json")) continue;
      const text = sources[file]!;
      const specifiers = [...text.matchAll(STATIC)].map((match) => (match[1] ?? match[2])!);
      if (lazy) specifiers.push(...[...text.matchAll(DYNAMIC)].map((match) => match[1]!));
      for (const specifier of specifiers) {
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

  it("the server imports only installed production packages and what Paseo provides", () => {
    const graph = serverGraph(true);
    expect(graph.unresolved).toEqual([]);
    expect(graph.files.has(VENDORED)).toBe(true);
    const provided = ["@getpaseo/plugin", "@getpaseo/plugin/server", "zod"];
    const installed = Object.keys(manifest.dependencies);
    // The plugin's server runs in Node: its built-in modules (`node:` only; the attachment store) are there.
    const builtIn = (name: string) => name.startsWith("node:");
    const foreign = [...graph.packages].filter((name) => !builtIn(name) && !provided.includes(name) && !installed.some((dependency) => name === dependency || name.startsWith(`${dependency}/`)));
    expect(foreign).toEqual([]);
    expect([...graph.files].filter((file) => file.startsWith("../client/"))).toEqual([]);
  });

  it("loads the compiler only through a dynamic import, on first use", () => {
    expect(serverGraph(false).files.has(VENDORED)).toBe(false);
    const importers = Object.entries(sources)
      .filter(([file, text]) => file !== VENDORED && !file.endsWith(".json") && text.includes("vendor/a2ui-express"))
      .map(([file]) => file);
    expect(importers).toEqual(["../server/formats/express.ts"]);
    expect(sources["../server/formats/express.ts"]).toContain('await import("../vendor/a2ui-express.mjs")');
    // Nothing in the plugin's own code imports the package any more; only tests and the build do.
    const direct = Object.entries(sources)
      .filter(([file, text]) => file !== VENDORED && /["']@a2ui\/|["']antlr4ng["']/.test(text) && /\bimport\b[^\n]*["'](?:@a2ui\/|antlr4ng)/.test(text))
      .map(([file]) => file);
    expect(direct).toEqual([]);
  });
});
