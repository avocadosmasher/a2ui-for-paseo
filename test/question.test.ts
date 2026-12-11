/**
 * `Question`, the second component of the plugin's mix-in catalog: its catalog entry, how a
 * form that uses it is validated and compiled from Express, what the agent receives for an
 * input inside it, how change tracking names its parts, and that a form without it gives the
 * same summaries, names and prompts as before.
 */
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { compileExpress } from "../server/formats/express";
import { buildSubmitPrompt } from "../server/prompt/submit-prompt";
import { submitSurface } from "../server/surfaces/submit";
import { acknowledgeChanges } from "../server/surfaces/review";
import { validateBatch } from "../server/validation/validate";
import { OPEN_CHOICE_PICKER, PASEO_CATALOG_ID, PASEO_CHILD_REFERENCE_PROPERTIES, QUESTION, isQuestion } from "../shared/a2ui/catalogs";
import commonTypes from "../shared/a2ui/schemas/common_types.json";
import paseoCatalog from "../shared/a2ui/schemas/paseo_catalog.json";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import type { ComponentDef } from "../shared/a2ui/types";
import { summarizeAnswers, summarizeInputs } from "../shared/action/summary";
import { formatLogEntry } from "../shared/changes/diff";
import { inputLabel } from "../shared/changes/labels";
import { slotPaths, slotPatterns } from "../shared/changes/slots";
import { computeView } from "../shared/changes/view";
import { FUNCTIONS } from "../shared/functions/registry";
import { renderLabel, renderShown } from "../shared/i18n/render";
import type { SurfaceMap } from "../shared/surface/reducer";
import type { SurfaceState } from "../shared/surface/state";
import { childReferences } from "../shared/surface/tree";
import { labelRepeatsTitle, questionTitle } from "../shared/text/question";
import { createScope } from "../shared/eval/evaluate";
import { storedTranslate } from "../client/message";
import catalogDefinition from "./conformance/upstream/catalog_definition.json";
import reviewForm from "./fixtures/decision-review.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";
import { ko } from "./helpers/translate";

type Schema = Record<string, unknown>;
const catalog = paseoCatalog as unknown as { components: Record<string, Schema>; $defs: Record<string, Schema> };

const OPTIONS = [
  { label: "This sprint", value: "this_sprint" },
  { label: "Later", value: "later" },
];
const tag = { "@catalogId": PASEO_CATALOG_ID };
const question = (extra: Record<string, unknown> = {}) => ({ id: "ask", component: QUESTION, ...tag, title: "Release timing", child: "when", summary: "When the feature ships.", details: "This sprint needs **QA** by Friday.", ...extra });
const picker = (extra: Record<string, unknown> = {}) => ({ id: "when", component: "ChoicePicker", variant: "mutuallyExclusive", options: OPTIONS, value: { "@path": "/release" }, ...extra });
const root = (children: string[] = ["ask"]) => ({ id: "root", component: "Column", children });

function create(components: unknown[], dataModel: Record<string, unknown> = { release: [] }, surface: Record<string, unknown> = { catalogId: BASIC_CATALOG_ID }) {
  return [{ version: "1.0", createSurface: { surfaceId: "s", ...surface, components, dataModel } }];
}
const update = (components: unknown[]) => [{ version: "1.0", updateComponents: { surfaceId: "s", components } }];

function issuesOf(messages: unknown[], current: SurfaceMap = {}): string[] {
  return validateBatch(messages, current).issues.map((issue) => `${issue.path}: ${issue.message}`);
}

function stateOf(messages: unknown[]): SurfaceState {
  const validation = validateBatch(messages, {});
  expect(validation.issues).toEqual([]);
  return Object.values(validation.result!.surfaces)[0]!;
}

describe("the Question entry of the mix-in catalog", () => {
  it("keeps the whole catalog valid by the official catalog_definition.json", () => {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    ajv.addSchema(commonTypes as Schema);
    const validate = ajv.compile(catalogDefinition as Schema);
    expect(validate(paseoCatalog), JSON.stringify(validate.errors)).toBe(true);
  });

  it("is one flat object: a title, a child by ComponentId, an optional summary and details", () => {
    const definition = catalog.components.Question!;
    expect(definition.type).toBe("object");
    expect(definition.allOf).toBeUndefined();
    expect(definition.required).toEqual(["component", "title", "child"]);
    const properties = definition.properties as Record<string, Schema>;
    // The order is the positional order of Express.
    expect(Object.keys(properties)).toEqual(["component", "title", "child", "summary", "details", "weight"]);
    expect(properties.component).toEqual({ const: "Question" });
    // A child reference is typed ComponentId, as the spec's validator rule asks; a reference
    // into another catalog would make the catalog invalid, and none is needed: ids are per surface.
    expect(properties.child!.$ref).toBe("common_types.json#/$defs/ComponentId");
    for (const name of ["title", "summary", "details"]) expect(properties[name]!.$ref, name).toBe("common_types.json#/$defs/DynamicString");
    expect(properties.weight!.$ref).toBe("#/$defs/Weight");
    expect(catalog.$defs.anyComponent!.oneOf).toContainEqual({ $ref: "#/components/Question" });
  });

  it("names its one child for the tree helpers, so references, cycles and reachability are checked", () => {
    expect(PASEO_CHILD_REFERENCE_PROPERTIES[QUESTION]).toEqual({ single: ["child"] });
    expect(childReferences(question() as never)).toEqual([{ where: "child", id: "when", kind: "single" }]);
  });

  it("is told by its name and the catalog it resolves to", () => {
    expect(isQuestion(question(), BASIC_CATALOG_ID)).toBe(true);
    expect(isQuestion({ id: "q", component: QUESTION }, BASIC_CATALOG_ID)).toBe(false);
    expect(isQuestion({ id: "q", component: QUESTION }, PASEO_CATALOG_ID)).toBe(true);
    expect(isQuestion({ id: "q", component: "Card", ...tag }, BASIC_CATALOG_ID)).toBe(false);
  });

  it("makes title, summary and details displayed text for change tracking", () => {
    expect([...slotPatterns(QUESTION)!].sort()).toEqual(["details", "summary", "title"]);
  });
});

describe("validation of a form with a Question", () => {
  it("accepts a Question around a basic input on a basic-default surface, tagged only itself", () => {
    const validation = validateBatch(create([root(), question(), picker()]), {});
    expect(validation.issues).toEqual([]);
    expect(validation.warnings).toEqual([]);
    const state = validation.result!.surfaces.s!;
    expect(state.components.ask!["@catalogId"]).toBe(PASEO_CATALOG_ID);
    expect(state.components.when!["@catalogId"]).toBeUndefined();
  });

  it("accepts a child from the mix-in catalog, a container, a nested Question, and bound texts", () => {
    const open = { id: "when", component: OPEN_CHOICE_PICKER, ...tag, options: OPTIONS, value: { "@path": "/release" }, otherLabel: "Another date" };
    expect(issuesOf(create([root(), question(), open]))).toEqual([]);
    const column = { id: "group", component: "Column", children: ["when", "why"] };
    const why = { id: "why", component: "TextField", label: "Why?", value: { "@path": "/why" } };
    expect(issuesOf(create([root(), question({ child: "group" }), column, picker(), why]))).toEqual([]);
    const inner = { id: "inner", component: QUESTION, ...tag, title: "Why?", child: "why" };
    expect(issuesOf(create([root(), question({ child: "group" }), { ...column, children: ["when", "inner"] }, picker(), inner, why]))).toEqual([]);
    const bound = question({ title: { "@path": "/q/title" }, summary: { "@call": "formatString", args: { value: "About ${/q/topic}" } }, details: { "@path": "/q/more" } });
    expect(issuesOf(create([root(), bound, picker()], { release: [], q: { title: "T", topic: "x", more: "y" } }))).toEqual([]);
    // Without summary and details.
    const { summary: _s, details: _d, ...bare } = question();
    expect(issuesOf(create([root(), bare, picker()]))).toEqual([]);
  });

  it("rejects a Question without @catalogId, in createSurface and in an update, naming the fix", () => {
    const { "@catalogId": _tag, ...untagged } = question();
    expect(issuesOf(create([root(), untagged, picker()]))).toEqual([
      `/messages/0/createSurface/components/1: "Question" is not in the basic catalog, the default of this surface: add "@catalogId":"${PASEO_CATALOG_ID}" to this component`,
    ]);
    const current = validateBatch(create([root(), question(), picker()]), {}).result!.surfaces;
    expect(issuesOf(update([{ ...untagged, title: "When?" }]), current)).toEqual([
      `/messages/0/updateComponents/components/0: "Question" is not in the basic catalog, the default of this surface: add "@catalogId":"${PASEO_CATALOG_ID}" to this component. Every updateComponents has to carry it: a component without @catalogId resolves to the surface default`,
    ]);
    expect(issuesOf(update([question({ title: "When?" })]), current)).toEqual([]);
  });

  it("rejects a Question tagged with the basic catalog", () => {
    expect(issuesOf(create([root(), question({ "@catalogId": BASIC_CATALOG_ID }), picker()]))).toEqual([
      `/messages/0/createSurface/components/1/@catalogId: "Question" is not in the basic catalog: its "@catalogId" must be "${PASEO_CATALOG_ID}"`,
    ]);
  });

  it("rejects a missing child or title, a child that is not an id, and unknown properties", () => {
    const { child: _child, ...noChild } = question();
    expect(issuesOf(create([root(), noChild, picker()])).join("\n")).toContain('/messages/0/createSurface/components/1: missing required property "child"');
    const { title: _title, ...noTitle } = question();
    expect(issuesOf(create([root(), noTitle, picker()])).join("\n")).toContain('/messages/0/createSurface/components/1: missing required property "title"');
    expect(issuesOf(create([root(), question({ child: ["when"] }), picker()])).join("\n")).toContain("/messages/0/createSurface/components/1/child");
    expect(issuesOf(create([root(), question({ label: "x" }), picker()])).join("\n")).toContain('unknown property "label"');
    expect(issuesOf(create([root(), question({ summary: 5 }), picker()])).join("\n")).toContain("summary: expected a string");
  });

  it("rejects a child id that names no component, and a cycle through the child", () => {
    expect(issuesOf(create([root(), question({ child: "nowhere" })])).join("\n")).toContain("nowhere");
    const loop = { id: "group", component: "Column", children: ["ask"] };
    expect(issuesOf(create([root(["group"]), loop, question({ child: "group" })])).join("\n")).toMatch(/circular/i);
  });

  it("counts a component reached only through a Question as drawn", () => {
    // `when` is referenced by nothing but the Question: it is reachable, not an orphan.
    const validation = validateBatch(create([root(), question(), picker()]), {});
    expect(validation.issues).toEqual([]);
    expect(validation.warnings).toEqual([]);
  });
});

describe("Express with a Question", () => {
  it("compiles a Question around an OpenChoicePicker and one around a basic TextField, normalised to the basic default", async () => {
    const compiled = await compileExpress(
      [
        'surface("s")',
        "$/release = []",
        "root = Column([ask, why])",
        'ask = Question("Release timing", when, "When the feature ships.", "This sprint needs **QA** by Friday.")',
        'when = OpenChoicePicker(_, "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Later", value: "later"}], $/release, otherLabel="Another date")',
        'why = Question("Why?", TextField("Why?", $/why, variant="longText"), summary="One sentence is enough.")',
      ].join("\n"),
    );
    expect(compiled.ok, JSON.stringify(compiled)).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.mixedCatalogs).toBe(true);
    const created = (compiled.messages[0] as { createSurface: { catalogId: string; components: ComponentDef[] } }).createSurface;
    expect(created.catalogId).toBe(BASIC_CATALOG_ID);
    const byType = (type: string) => created.components.filter((component) => component.component === type);
    // The tag is on the mix-in components only.
    for (const component of created.components) {
      expect(component["@catalogId"], component.id).toBe(component.component === QUESTION || component.component === OPEN_CHOICE_PICKER ? PASEO_CATALOG_ID : undefined);
    }
    expect(byType(QUESTION)).toHaveLength(2);
    expect(created.components.find((component) => component.id === "ask")).toEqual({
      id: "ask",
      component: QUESTION,
      "@catalogId": PASEO_CATALOG_ID,
      title: "Release timing",
      child: "when",
      summary: "When the feature ships.",
      details: "This sprint needs **QA** by Friday.",
    });
    const field = byType("TextField")[0]!;
    expect(byType(QUESTION).find((component) => component.id === "why")!.child).toBe(field.id);
    const state = stateOf(compiled.messages);
    expect(summarizeInputs({ ...state, dataModel: { release: ["after the audit"], why: "Legal" } }, FUNCTIONS)).toEqual([
      '- Release timing: Another date (typed by the user): "after the audit"',
      "- Why?: Legal",
    ]);
  });

  it("a program without the component still takes the one-catalog path", async () => {
    const compiled = await compileExpress('surface("s")\nroot = Column([Text("Question(s) welcome"), TextField("Note", $/note)])');
    expect(compiled.ok).toBe(true);
    if (compiled.ok) expect(compiled.mixedCatalogs).toBeUndefined();
  });

  it("an update that only rewords the question is settled against the stored surface", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const created = await app.renderExpress('surface("s")\n$/release = []\nroot = Column([ask])\nask = Question("Release timing", when)\nwhen = ChoicePicker(_, "mutuallyExclusive", [{label: "Later", value: "later"}], $/release)');
    expect(created.isError, created.text).toBeFalsy();
    const updated = await app.renderExpress('surface("s")\nask = Question("When should it ship?", when, details="QA needs a week.")');
    expect(updated.isError, updated.text).toBeFalsy();
    const row = fake.surface("s");
    expect(row.catalogId).toBe(BASIC_CATALOG_ID);
    expect(row.components.find((component) => component.id === "ask")).toEqual({ id: "ask", component: QUESTION, "@catalogId": PASEO_CATALOG_ID, title: "When should it ship?", child: "when", details: "QA needs a week." });
  });
});

describe("what the agent receives for an input inside a Question", () => {
  it("names an input without a label of its own by the question's title", () => {
    const state = stateOf(create([root(), question(), picker()]));
    expect(summarizeInputs({ ...state, dataModel: { release: ["later"] } }, FUNCTIONS)).toEqual(["- Release timing: Later"]);
  });

  it("keeps an input's own label, also when it repeats the title or differs from it", () => {
    expect(summarizeInputs(stateOf(create([root(), question(), picker({ label: "Release timing" })])), FUNCTIONS)).toEqual(["- Release timing: (none selected)"]);
    expect(summarizeInputs(stateOf(create([root(), question(), picker({ label: "Pick one" })])), FUNCTIONS)).toEqual(["- Pick one: (none selected)"]);
  });

  it("reads the title as plain text on one line, bound or literal", () => {
    const bound = question({ title: { "@path": "/q" } });
    expect(summarizeInputs(stateOf(create([root(), bound, picker()], { release: [], q: "When **exactly**\nshould it ship?" })), FUNCTIONS)).toEqual(["- When exactly should it ship?: (none selected)"]);
  });

  it("uses the innermost question, and only inside it", () => {
    const column = { id: "group", component: "Column", children: ["when", "inner"] };
    const inner = { id: "inner", component: QUESTION, ...tag, title: "Anything else?", child: "note" };
    const note = { id: "note", component: "TextField", label: "", value: { "@path": "/note" } };
    const after = { id: "after", component: "TextField", label: "", value: { "@path": "/after" } };
    const state = stateOf(create([root(["ask", "after"]), question({ child: "group" }), column, picker(), inner, note, after], { release: [], note: "", after: "" }));
    expect(summarizeInputs(state, FUNCTIONS)).toEqual(["- Release timing: (none selected)", "- Anything else?: (empty)", "- after: (empty)"]);
  });

  it("an OpenChoicePicker without a label is named by the title too, with its typed mark", () => {
    const open = { id: "when", component: OPEN_CHOICE_PICKER, ...tag, options: OPTIONS, value: { "@path": "/release" } };
    const state = stateOf(create([root(), question(), open], { release: ["after the audit"] }));
    const summary = summarizeAnswers(state, FUNCTIONS);
    expect(summary.lines).toEqual(['- Release timing: Other (typed by the user): "after the audit"']);
    expect(summary.openChoice).toBe(true);
  });

  it("in a list template a Question per item gives the item its heading", () => {
    const list = { id: "list", component: "List", children: { componentId: "item", path: "/features" } };
    const item = { id: "item", component: QUESTION, ...tag, title: { "@path": "name" }, child: "note" };
    const note = { id: "note", component: "TextField", label: "Note", variant: "longText", value: { "@path": "note" } };
    const state = stateOf(create([root(["list"]), list, item, note], { features: [{ name: "Dark mode", note: "" }, { name: "CSV export", note: "Later" }] }));
    expect(summarizeInputs(state, FUNCTIONS).map((line) => line.trim())).toEqual(["- Dark mode", "- Note: (empty)", "- CSV export", "- Note: Later"]);
  });

  it("the submit prompt carries the title as the answer's name", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const send = { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit", userMessage: "Chose the timing", context: { release: { "@path": "/release" } } } } };
    const created = await app.render(create([root(["ask", "send"]), question(), picker(), send, { id: "send_text", component: "Text", text: "Submit" }]));
    expect(created.isError, created.text).toBeFalsy();
    const ops = [{ path: "/release", value: ["later"] }];
    expect(await submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "s", clientId: "phone", seq: 1, ops, sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision: 1 })).toMatchObject({ ok: true });
    expect(fake.sent[0]!.text).toContain("Answers:\n- Release timing: Later\n");
  });
});

describe("change tracking of a Question", () => {
  it("names its parts by the title, the title itself by the id, and the input inside by the title", () => {
    const state = stateOf(create([root(), question(), picker()]));
    const view = computeView(state, FUNCTIONS);
    const label = (key: string) => renderLabel(view.slots.get(key)!.label);
    expect(label("ask@/#title")).toBe("Ask (title)");
    expect(label("ask@/#summary")).toBe("Release timing (summary)");
    expect(label("ask@/#details")).toBe("Release timing (details)");
    expect(label("when@/#value")).toBe("Release timing");
    expect(label("when@/#options/1/label")).toBe("Release timing (option)");
    // The large editor and the change log use one walk: the same name.
    expect(inputLabel(state.components, state.dataModel, FUNCTIONS, "when", "/")).toEqual({ prefix: "", prefixParts: [], label: "Release timing" });
    expect(renderLabel(view.slots.get("ask@/#summary")!.label, storedTranslate(ko))).toBe("Release timing (요약 설명)");
    expect(renderLabel(view.slots.get("ask@/#details")!.label, storedTranslate(ko))).toBe("Release timing (자세한 설명)");
  });

  it("an agent change of title, summary or details is a displayed-text change to acknowledge", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const created = await app.render(create([root(), question(), picker()]));
    expect(created.isError, created.text).toBeFalsy();
    await app.endTurn();
    const changed = await app.render(update([question({ title: "When should it ship?", summary: "Pick the sprint.", details: "QA needs a week." })]));
    expect(changed.isError, changed.text).toBeFalsy();
    const row = fake.surface("s");
    expect(Object.keys(row.pending).sort()).toEqual(["ask@/#details", "ask@/#summary", "ask@/#title"]);
    expect(row.changeLog.entries.map(formatLogEntry).sort()).toEqual([
      "Ask (title): Release timing → When should it ship?",
      "When should it ship? (details): This sprint needs QA by Friday. → QA needs a week.",
      "When should it ship? (summary): When the feature ships. → Pick the sprint.",
    ]);
    expect(row.notices).toEqual([]);
    expect(await acknowledgeChanges(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "s", seenRevision: row.revision })).toMatchObject({ ok: true });
    expect(fake.surface("s").pending).toEqual({});
  });

  it("a summary added or removed is a change of that text too, not of the layout", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const { summary: _summary, ...bare } = question();
    await app.render(create([root(), bare, picker()]));
    await app.endTurn();
    await app.render(update([question()]));
    let row = fake.surface("s");
    expect(Object.keys(row.pending).sort()).toEqual(["ask@/#summary"]);
    expect(renderShown(row.pending["ask@/#summary"]!.from)).toBe("(empty)");
    expect(row.notices).toEqual([]);
    expect(await acknowledgeChanges(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "s", seenRevision: row.revision })).toMatchObject({ ok: true });
    const { details: _details, ...shorter } = question();
    await app.render(update([shorter]));
    row = fake.surface("s");
    expect(Object.keys(row.pending)).toEqual(["ask@/#details"]);
    expect(row.changeLog.entries.map(formatLogEntry).slice(-1)).toEqual(["Release timing (details): This sprint needs QA by Friday. → (empty)"]);
    expect(row.notices).toEqual([]);
  });

  it("the slots that exist while absent are a Question's summary and details only", () => {
    expect(slotPaths({ id: "q", component: QUESTION, title: "T", child: "c" })).toEqual(["title", "summary", "details"]);
    expect(slotPaths({ id: "t", component: "TextField", label: "L", value: "" })).toEqual(["label", "value"]);
  });
});

describe("a form without a Question", () => {
  // The decision-review fixture uses only basic components: what it gives is pinned here, as
  // the code gave it before the component existed.
  const state = () => stateOf(reviewForm as unknown[]);

  it("gives the same answer summary", () => {
    const answered = { ...state(), dataModel: { ...(state().dataModel as Record<string, unknown>), release: ["next"], notes: "Ship it" } };
    expect(summarizeAnswers(answered, FUNCTIONS)).toEqual({
      lines: [
        "- 1. Dark mode",
        "    - [x] Include",
        "    - Memo: (empty)",
        "- 2. CSV export",
        "    - [ ] Include",
        "    - Memo: (empty)",
        "- 3. SSO login",
        "    - [x] Include",
        "    - Memo: (empty)",
        "- Release timing: Next sprint",
        "- Anything else?: Ship it",
      ],
      openChoice: false,
      attachments: false,
    });
  });

  it("gives the same change-tracking names", () => {
    const view = computeView(state(), FUNCTIONS);
    const names = [...view.slots.values()].map((slot) => `${slot.key} = ${renderLabel(slot.label)}`);
    expect(names).toEqual([
      "title@/#text = Title",
      "intro@/#text = Review the v2 scope",
      "feature_name@/features/0#text = 1. Dark mode › Feature name",
      "feature_include@/features/0#label = 1. Dark mode › Feature include (label)",
      "feature_include@/features/0#value = 1. Dark mode › Include",
      "feature_memo@/features/0#label = 1. Dark mode › Feature memo (label)",
      "feature_memo@/features/0#value = 1. Dark mode › Memo",
      "feature_memo@/features/0#placeholder = 1. Dark mode › Memo (placeholder)",
      "feature_name@/features/1#text = 2. CSV export › Feature name",
      "feature_include@/features/1#label = 2. CSV export › Feature include (label)",
      "feature_include@/features/1#value = 2. CSV export › Include",
      "feature_memo@/features/1#label = 2. CSV export › Feature memo (label)",
      "feature_memo@/features/1#value = 2. CSV export › Memo",
      "feature_memo@/features/1#placeholder = 2. CSV export › Memo (placeholder)",
      "feature_name@/features/2#text = 3. SSO login › Feature name",
      "feature_include@/features/2#label = 3. SSO login › Feature include (label)",
      "feature_include@/features/2#value = 3. SSO login › Include",
      "feature_memo@/features/2#label = 3. SSO login › Feature memo (label)",
      "feature_memo@/features/2#value = 3. SSO login › Memo",
      "feature_memo@/features/2#placeholder = 3. SSO login › Memo (placeholder)",
      "release_picker@/#label = Release picker (label)",
      "release_picker@/#options/0/label = Release timing (option)",
      "release_picker@/#options/1/label = Release timing (option)",
      "release_picker@/#options/2/label = Release timing (option)",
      "release_picker@/#value = Release timing",
      "notes@/#label = Notes (label)",
      "notes@/#value = Anything else?",
      "submit_label@/#text = Submit label",
    ]);
  });

  it("gives the same submit prompt", () => {
    const summary = summarizeAnswers(state(), FUNCTIONS);
    const action = { version: "1.0", action: { name: "submit", surfaceId: "feature_review", sourceComponentId: "submit", timestamp: "2026-01-01T00:00:00.000Z", context: {}, userMessage: "Submitted the v2 scope review" } } as never;
    const prompt = buildSubmitPrompt({ action, summaryLines: summary.lines, dataModel: null });
    expect(prompt).toContain("Answers:\n- 1. Dark mode\n    - [x] Include\n    - Memo: (empty)\n");
    expect(prompt).not.toContain("Question");
  });
});

describe("the title and a label that repeats it", () => {
  const scope = createScope({ t: "Release **timing**" } as never, FUNCTIONS);

  it("reads the title as plain text on one line", () => {
    expect(questionTitle({ id: "q", component: QUESTION, title: { "@path": "/t" } }, scope)).toBe("Release timing");
    expect(questionTitle({ id: "q", component: QUESTION, title: "  Two\n lines  " }, scope)).toBe("Two lines");
    expect(questionTitle({ id: "q", component: QUESTION }, scope)).toBe("");
  });

  it("a label repeats the title when it says the same, whatever the case, spacing, Markdown or closing mark", () => {
    expect(labelRepeatsTitle("Release timing", "Release timing")).toBe(true);
    expect(labelRepeatsTitle("release  timing", "Release Timing?")).toBe(true);
    expect(labelRepeatsTitle("**Release timing**:", "Release timing")).toBe(true);
    expect(labelRepeatsTitle("출시 시기", "출시 시기？")).toBe(true);
    expect(labelRepeatsTitle("Release", "Release timing")).toBe(false);
    expect(labelRepeatsTitle("Note", "Release timing")).toBe(false);
    expect(labelRepeatsTitle("", "")).toBe(false);
    expect(labelRepeatsTitle("?", "?")).toBe(false);
  });
});
