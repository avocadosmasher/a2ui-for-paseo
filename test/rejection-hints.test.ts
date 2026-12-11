/**
 * Rejections for the mistakes a repeat test measured (3 models x 10 runs, JSON taught): each
 * says what to write instead, first. They cost nothing until something fails, so they carry
 * the hints the tool description leaves out.
 */
import { describe, expect, it } from "vitest";
import { validateBatch } from "../server/validation/validate";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import type { SurfaceMap } from "../shared/surface/reducer";
import { fakePaseo } from "./helpers/fake-paseo";

const OPTIONS = [
  { label: "This sprint", value: "this_sprint" },
  { label: "Later", value: "later" },
];
const tag = { "@catalogId": PASEO_CATALOG_ID };
const required = [{ condition: { "@call": "required", args: { value: { "@path": "/release" } } }, message: "Pick one" }];
const question = (extra: Record<string, unknown> = {}) => ({ id: "ask", component: "Question", ...tag, title: "Release timing", child: "when", ...extra });
const picker = (extra: Record<string, unknown> = {}) => ({ id: "when", component: "ChoicePicker", variant: "mutuallyExclusive", options: OPTIONS, value: { "@path": "/release" }, ...extra });
const button = (extra: Record<string, unknown> = {}) => ({ id: "send", component: "Button", child: "send_text", action: { event: { name: "submit" } }, ...extra });
type Extra = Record<string, unknown>;
const components = (overrides: { ask?: Extra; when?: Extra; send?: Extra; root?: Extra } = {}) => [
  { id: "root", component: "Column", children: ["ask", "send"], ...overrides.root },
  question(overrides.ask),
  picker(overrides.when),
  button(overrides.send),
  { id: "send_text", component: "Text", text: "Submit" },
];

function create(list: unknown[], surface: Record<string, unknown> = { catalogId: BASIC_CATALOG_ID }) {
  return [{ version: "1.0", createSurface: { surfaceId: "s", ...surface, components: list, dataModel: { release: [] } } }];
}

function issuesOf(messages: unknown[], current: SurfaceMap = {}): string[] {
  return validateBatch(messages, current).issues.map((issue) => `${issue.path}: ${issue.message}`);
}

describe("rejection hints", () => {
  it("the form the hints are measured against is valid", () => {
    expect(issuesOf(create(components({ send: { "@checks": required } })))).toEqual([]);
  });

  it('"checks" without the "@" on a component that takes checks: did you mean "@checks"', () => {
    expect(issuesOf(create(components({ send: { checks: required } })))).toEqual([
      '/messages/0/createSurface/components/3: unknown property "checks": did you mean "@checks"?',
    ]);
    expect(issuesOf(create(components({ when: { checks: required } })))).toEqual([
      '/messages/0/createSurface/components/2: unknown property "checks": did you mean "@checks"?',
    ]);
    // The plugin's own picker takes checks as well.
    const open = { id: "when", component: "OpenChoicePicker", ...tag, options: OPTIONS, value: { "@path": "/release" }, checks: required };
    expect(issuesOf(create([{ id: "root", component: "Column", children: ["when"] }, open]))).toEqual([
      '/messages/0/createSurface/components/1: unknown property "checks": did you mean "@checks"?',
    ]);
  });

  it("checks on a Question go on its input; on another component without checks, on an input or a Button", () => {
    const onQuestion = 'a Question takes no checks; put "@checks" on its input (the component "child" names)';
    expect(issuesOf(create(components({ ask: { "@checks": required } })))).toEqual([`/messages/0/createSurface/components/1: unknown property "@checks": ${onQuestion}`]);
    expect(issuesOf(create(components({ ask: { checks: required } })))).toEqual([`/messages/0/createSurface/components/1: unknown property "checks": ${onQuestion}`]);
    expect(issuesOf(create(components({ root: { "@checks": required } })))).toEqual([
      '/messages/0/createSurface/components/0: unknown property "@checks": "Column" takes no checks; put "@checks" on an input or a Button',
    ]);
    // Following the hint gives a valid form.
    expect(issuesOf(create(components({ when: { "@checks": required } })))).toEqual([]);
  });

  it("other unknown properties read as before", () => {
    expect(issuesOf(create(components({ send: { colour: "red" } })))).toEqual(['/messages/0/createSurface/components/3: unknown property "colour"']);
    expect(issuesOf(create(components({ ask: { label: "x" } })))).toEqual(['/messages/0/createSurface/components/1: unknown property "label"']);
  });

  it('"reopen" inside "messages", as a message or as a key of one: call with {"reopen":"<id>"} alone', () => {
    const advice = (id: string) => `/messages/0: Call with only {"reopen":"${id}"}, without "messages": "reopen" is not an A2UI message.`;
    expect(issuesOf([{ reopen: "release_scope" }])).toEqual([advice("release_scope")]);
    expect(issuesOf([{ version: "1.0", reopen: "release_scope" }])).toEqual([advice("release_scope")]);
    expect(issuesOf([{ version: "1.0", reopen: { surfaceId: "release_scope" } }])).toEqual([advice("<surfaceId>")]);
    expect(issuesOf([{ ...create(components())[0], reopen: "s" }])).toEqual([advice("s")]);
    // A message without a type that names no reopen reads as before.
    expect(issuesOf([{ version: "1.0" }])).toEqual([
      '/messages/0: each message needs "version": "1.0" and exactly one of createSurface, updateComponents, updateDataModel, deleteSurface (found none)',
    ]);
  });

  it("the whole tool result for a reopen inside messages, as the agent reads it", async () => {
    const app = fakePaseo().connect();
    const result = await app.render([{ reopen: "release_scope" }]);
    expect(result.isError).toBe(true);
    expect(result.text).toBe(
      'A2UI validation failed; nothing was rendered. Fix these and call a2ui_render again with the corrected messages:\n- /messages/0: Call with only {"reopen":"release_scope"}, without "messages": "reopen" is not an A2UI message.',
    );
  });

  it('"@catalogId" on createSurface or updateComponents: put it on each mix-in component, fix first', () => {
    const fix = `Put "@catalogId":"${PASEO_CATALOG_ID}" on each OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput and VoiceInput component instead`;
    expect(issuesOf(create(components(), { catalogId: BASIC_CATALOG_ID, ...tag }))).toEqual([
      `/messages/0/createSurface: ${fix}, not on createSurface; createSurface keeps "catalogId":"${BASIC_CATALOG_ID}".`,
    ]);
    const shown = validateBatch(create(components()), {});
    expect(shown.issues).toEqual([]);
    expect(issuesOf([{ version: "1.0", updateComponents: { surfaceId: "s", ...tag, components: [question({ summary: "When it ships." })] } }], shown.result!.surfaces)).toEqual([
      `/messages/0/updateComponents: ${fix}, not on updateComponents.`,
    ]);
    // Another value there (a form of the basic catalog) reads as before.
    expect(issuesOf(create([{ id: "root", component: "Text", text: "Hi" }], { catalogId: BASIC_CATALOG_ID, "@catalogId": BASIC_CATALOG_ID }))).toEqual([
      '/messages/0/createSurface: unknown property "@catalogId"',
    ]);
  });

  it("both catalog mistakes of one measured call lead with their fix", () => {
    // Sonnet, run 8: the mix-in id as the surface default and as "@catalogId" of createSurface.
    const untaggedQuestion = { ...question() } as Record<string, unknown>;
    delete untaggedQuestion["@catalogId"];
    const issues = issuesOf(create([...components().slice(0, 1), untaggedQuestion, ...components().slice(2)], { catalogId: PASEO_CATALOG_ID, ...tag }));
    expect(issues[0]).toMatch(/^\/messages\/0\/createSurface: Put "@catalogId"/);
    expect(issues[1]).toMatch(/^\/messages\/0\/createSurface\/catalogId: Use "catalogId":"[^"]+" here and put "@catalogId":"[^"]+" on each OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput and VoiceInput component instead\. /);
  });
});
