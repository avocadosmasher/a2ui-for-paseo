/**
 * `OpenChoicePicker` end to end, with the fake SDK: what the agent receives for an option,
 * for a typed answer and for a text that was typed and then deselected; the `required`
 * check; and change tracking, drafts and conflicts on its one data path.
 *
 * The device side is played with the same functions the component calls
 * (`client/components/open-choice-logic.ts`), so the arrays that reach the server here are
 * the ones a device writes.
 */
import { describe, expect, it } from "vitest";
import { initialView, pressOption, pressOther, readSelection, syncView, typeOther, type OtherView, type Step } from "../client/components/open-choice-logic";
import { ANSWER_LEGEND, TYPED_CHOICE_LEGEND, buildSubmitPrompt } from "../server/prompt/submit-prompt";
import { saveDraft } from "../server/surfaces/drafts";
import { acknowledgeChanges, resolveFieldConflict } from "../server/surfaces/review";
import { submitSurface } from "../server/surfaces/submit";
import { validateBatch } from "../server/validation/validate";
import { OPEN_CHOICE_PICKER, PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { summarizeAnswers, summarizeInputs } from "../shared/action/summary";
import { formatLogEntry } from "../shared/changes/diff";
import { displayText } from "../shared/changes/display";
import { hashJson } from "../shared/changes/hash";
import { slotPatterns, slotPaths } from "../shared/changes/slots";
import { createScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { renderLabel, renderShown } from "../shared/i18n/render";
import type { DraftOp } from "../shared/protocol/rpc";
import reviewForm from "./fixtures/decision-review.json";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";
import { ko, translatorFor } from "./helpers/translate";
import { storedTranslate } from "../client/message";

const SURFACE = "timing";
const ref = { agentId: AGENT_ID, surfaceId: SURFACE };

const TIMING_OPTIONS = [
  { label: "This sprint", value: "this_sprint" },
  { label: "Later", value: "later" },
];
const EXTRA_OPTIONS = [
  { label: "Cheese", value: "cheese" },
  { label: "Olives", value: "olives" },
];
const required = (path: string, message: string) => ({ condition: { "@call": "required", args: { value: { "@path": path } } }, message });

function form(surface: Record<string, unknown> = {}) {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: SURFACE,
        catalogId: BASIC_CATALOG_ID,
        ...surface,
        components: [
          { id: "root", component: "Column", children: ["when", "extras", "send"] },
          {
            id: "when",
            component: OPEN_CHOICE_PICKER,
            "@catalogId": PASEO_CATALOG_ID,
            label: "Release timing",
            variant: "mutuallyExclusive",
            options: TIMING_OPTIONS,
            value: { "@path": "/release" },
            otherLabel: "Another date",
          },
          { id: "extras", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID, label: "Extras", variant: "multipleSelection", options: EXTRA_OPTIONS, value: { "@path": "/extras" } },
          {
            id: "send",
            component: "Button",
            child: "send_text",
            variant: "primary",
            action: { event: { name: "submit", userMessage: "Chose when to release", context: { release: { "@path": "/release" }, extras: { "@path": "/extras" } } } },
            "@checks": [required("/release", "Say when to release.")],
          },
          { id: "send_text", component: "Text", text: "Submit" },
        ],
        dataModel: { release: [], extras: [] },
      },
    },
  ];
}

/** One `OpenChoicePicker` on a device: the array it holds and the view of its free-text row. */
class DevicePicker {
  selected: string[] = [];
  view: OtherView;
  /** The text kept on the device for a deselected row; never sent anywhere. */
  kept: string | null = null;
  /** The arrays written to the bound path, in order. */
  ops: DraftOp[] = [];

  constructor(
    readonly path: string,
    readonly options: string[],
    readonly single: boolean,
  ) {
    this.view = initialView(readSelection(this.selected, options), null);
  }

  private apply(step: Step): this {
    if (step.remember !== undefined) this.kept = step.remember;
    if (step.value !== null) {
      this.selected = step.value;
      this.ops.push({ path: this.path, value: step.value });
    }
    this.view = syncView(step.view, readSelection(this.selected, this.options));
    return this;
  }
  option(value: string): this {
    return this.apply(pressOption(this.view, this.selected, this.options, this.single, value));
  }
  other(): this {
    return this.apply(pressOther(this.view, this.selected, this.options, this.single));
  }
  type(text: string): this {
    for (let length = 1; length <= text.length; length += 1) this.apply(typeOther(this.view, this.selected, this.options, this.single, text.slice(0, length)));
    return this;
  }
}

async function setup(surface: Record<string, unknown> = {}) {
  const fake = fakePaseo();
  const app = fake.connect();
  const created = await app.render(form(surface));
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  let seq = 0;
  return {
    fake,
    app,
    row: () => fake.surface(SURFACE),
    when: new DevicePicker(
      "/release",
      TIMING_OPTIONS.map((option) => option.value),
      true,
    ),
    extras: new DevicePicker(
      "/extras",
      EXTRA_OPTIONS.map((option) => option.value),
      false,
    ),
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops }),
    submit: (seenRevision: number, ops: DraftOp[] = []) =>
      submitSurface(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops, sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision }),
    ack: (seenRevision: number) => acknowledgeChanges(app.store, fake.paseo, { ...ref, seenRevision }),
    resolve: (path: string, choice: "mine" | "theirs", theirs: unknown) => resolveFieldConflict(app.store, fake.paseo, { ...ref, path, choice, theirsHash: hashJson(theirs) }),
  };
}

/** The `action` message inside a submit prompt. */
function actionOf(prompt: string): { action: { name: string; context: Record<string, unknown> } } {
  const json = /A2UI action message:\n```json\n(.*)\n```/.exec(prompt)![1]!;
  return JSON.parse(json) as { action: { name: string; context: Record<string, unknown> } };
}

describe("what the agent receives", () => {
  it("for an option: its label in the list and its id in the action, as for a ChoicePicker", async () => {
    const t = await setup();
    t.when.option("later");
    t.extras.option("olives").option("cheese");
    expect(await t.submit(1, [...t.when.ops, ...t.extras.ops])).toMatchObject({ ok: true });
    const prompt = t.fake.sent[0]!.text;
    expect(prompt).toContain("- Release timing: Later\n- Extras: Olives, Cheese\n");
    expect(actionOf(prompt).action.context).toEqual({ release: ["later"], extras: ["olives", "cheese"] });
    expect(prompt).not.toContain("typed by the user): ");
  });

  it("for a typed answer: marked as typed and quoted in the list, the text itself in the action", async () => {
    const t = await setup();
    t.when.other().type("after the audit");
    t.extras.option("cheese").option("olives").other().type('extra "basil", fresh');
    expect(await t.submit(1, [...t.when.ops, ...t.extras.ops])).toMatchObject({ ok: true });
    const prompt = t.fake.sent[0]!.text;
    expect(prompt).toContain('- Release timing: Another date (typed by the user): "after the audit"\n');
    // Without an otherLabel the row is "Other" for the agent; quotes inside the text are escaped.
    expect(prompt).toContain('- Extras: Cheese, Olives, Other (typed by the user): "extra \\"basil\\", fresh"\n');
    expect(actionOf(prompt).action.context).toEqual({ release: ["after the audit"], extras: ["cheese", "olives", 'extra "basil", fresh'] });
    // The legend explains the mark, once, after the general legend.
    expect(prompt).toContain(`${ANSWER_LEGEND} ${TYPED_CHOICE_LEGEND}\n\nAnswers:`);
    expect(TYPED_CHOICE_LEGEND).toContain('A choice marked "(typed by the user)" is the user\'s own answer');
    // The answer kept with the form is the same lines.
    expect(t.row().lastSubmission!.answers).toEqual([
      '- Release timing: Another date (typed by the user): "after the audit"',
      '- Extras: Cheese, Olives, Other (typed by the user): "extra \\"basil\\", fresh"',
    ]);
  });

  for (const sendDataModel of [false, true]) {
    it(`a text that was typed and then deselected is nowhere in the action or the prompt (sendDataModel: ${sendDataModel})`, async () => {
      const t = await setup({ sendDataModel });
      // The user types an answer of their own; the device saves it as a draft, as it does while typing.
      t.when.other().type("after the audit");
      t.extras.option("cheese").other().type("capers");
      expect(await t.draft([...t.when.ops, ...t.extras.ops])).toMatchObject({ ok: true });
      expect(t.row().dataModel).toEqual({ release: ["after the audit"], extras: ["cheese", "capers"] });
      // Then changes their mind: an option instead, and the extra row is unticked.
      const before = { when: t.when.ops.length, extras: t.extras.ops.length };
      t.when.option("later");
      t.extras.other();
      // The device keeps both texts, greyed out in their boxes...
      expect(t.when.view).toEqual({ active: false, text: "after the audit", lent: false });
      expect(t.when.kept).toBe("after the audit");
      expect(t.extras.kept).toBe("capers");
      // ...and what it sends is the arrays without them.
      const ops = [...t.when.ops.slice(before.when), ...t.extras.ops.slice(before.extras)];
      expect(ops).toEqual([
        { path: "/release", value: ["later"] },
        { path: "/extras", value: ["cheese"] },
      ]);
      expect(await t.submit(1, ops)).toMatchObject({ ok: true });

      const prompt = t.fake.sent[0]!.text;
      expect(prompt).toContain("- Release timing: Later\n- Extras: Cheese\n");
      expect(actionOf(prompt).action.context).toEqual({ release: ["later"], extras: ["cheese"] });
      expect(prompt.includes("a2uiRendererDataModel")).toBe(sendDataModel);
      if (sendDataModel) {
        // The entire data model is sent (spec), and it does not hold the deselected text.
        expect(prompt).toContain(`{"version":"1.0","surfaces":{"timing":{"release":["later"],"extras":["cheese"]}}}`);
      }
      for (const leaked of ["audit", "capers"]) {
        expect(prompt, leaked).not.toContain(leaked);
        expect(JSON.stringify(t.fake.sent), leaked).not.toContain(leaked);
        // Not in what is stored either: the row holds the form as answered.
        expect(JSON.stringify(t.fake.rows), leaked).not.toContain(leaked);
      }
    });
  }

  it("the pair this component replaces does send the deselected text: a ChoicePicker with a separate TextField", async () => {
    // The reason the component exists. The text box of the pair is an input of its own, bound
    // to its own path, and a renderer may not leave a bound value out of what it sends.
    const fake = fakePaseo();
    const app = fake.connect();
    const created = await app.render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "pair",
          catalogId: BASIC_CATALOG_ID,
          sendDataModel: true,
          components: [
            { id: "root", component: "Column", children: ["when", "own", "send"] },
            { id: "when", component: "ChoicePicker", label: "Release timing", options: [...TIMING_OPTIONS, { label: "Other", value: "other" }], value: { "@path": "/release" } },
            { id: "own", component: "TextField", label: "Other date", value: { "@path": "/own" } },
            { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit", context: { release: { "@path": "/release" }, own: { "@path": "/own" } } } } },
            { id: "send_text", component: "Text", text: "Submit" },
          ],
          dataModel: { release: [], own: "" },
        },
      },
    ]);
    expect(created.isError).toBeFalsy();
    const ops = [
      { path: "/own", value: "after the audit" },
      { path: "/release", value: ["later"] },
    ];
    expect(await submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "pair", clientId: "phone", seq: 1, ops, sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision: 1 })).toMatchObject({ ok: true });
    const prompt = fake.sent[0]!.text;
    expect(prompt).toContain("- Release timing: Later\n- Other date: after the audit\n");
    expect(actionOf(prompt).action.context).toEqual({ release: ["later"], own: "after the audit" });
    // And its prompt is the one a basic form always had: no word about typed choices.
    expect(prompt).not.toContain("typed by the user");
    expect(prompt).toContain(`${ANSWER_LEGEND}\n\nAnswers:`);
  });

  it("the submit prompt of a form without the component is byte for byte what it was", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render(reviewForm);
    const ops = [
      { path: "/release", value: ["next"] },
      { path: "/features/0/memo", value: 'I typed (typed by the user): "this" myself' },
    ];
    expect(await submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "feature_review", clientId: "phone", seq: 1, ops, sourceComponentId: "submit", scopePath: "/", indexStack: [], seenRevision: 1 })).toMatchObject({ ok: true });
    const prompt = fake.sent[0]!.text;
    expect(prompt).not.toContain(TYPED_CHOICE_LEGEND);
    const state = app.store.peek(AGENT_ID)!.surfaces.get("feature_review")!.state;
    const summary = summarizeAnswers(state, FUNCTIONS);
    expect(summary.openChoice).toBe(false);
    // Built without the new argument, as before the component existed.
    const action = actionOf(prompt) as never;
    const rebuilt = buildSubmitPrompt({ action, summaryLines: summary.lines, dataModel: null });
    expect(prompt).toBe(rebuilt);
    // What the user typed into a text field is the user's text, whatever it says.
    expect(prompt).toContain('Memo: I typed (typed by the user): "this" myself');
    // The flag adds exactly one sentence to the legend and nothing else.
    const flagged = buildSubmitPrompt({ action, summaryLines: summary.lines, dataModel: null, typedChoices: true });
    expect(flagged).toBe(rebuilt.replace(ANSWER_LEGEND, `${ANSWER_LEGEND} ${TYPED_CHOICE_LEGEND}`));
    expect(flagged.length - rebuilt.length).toBe(TYPED_CHOICE_LEGEND.length + 1);
  });
});

describe("required", () => {
  it("refuses the answer until an option or a text is in the array", async () => {
    const t = await setup();
    expect(await t.submit(1)).toMatchObject({ ok: false, code: "checks", detail: "Say when to release." });
    // The free-text row selected, and only spaces typed: nothing is written, the check still fails.
    t.when.other().type("   ");
    expect(t.when.ops).toEqual([]);
    expect(t.when.view).toEqual({ active: true, text: "   ", lent: false });
    expect(await t.submit(1, t.when.ops)).toMatchObject({ ok: false, code: "checks" });
    expect(t.fake.sent).toHaveLength(0);
    // A real text passes, exactly as typed.
    const typed = new DevicePicker("/release", ["this_sprint", "later"], true).other().type("  Q3 ");
    expect(await t.submit(1, typed.ops.slice(-1))).toMatchObject({ ok: true });
    expect(actionOf(t.fake.sent[0]!.text).action.context.release).toEqual(["  Q3 "]);
    expect(t.fake.sent[0]!.text).toContain('- Release timing: Another date (typed by the user): "  Q3 "');
  });

  it("passes with an option, and fails again once the row is selected with an empty box", async () => {
    const t = await setup();
    t.when.option("later").other();
    // Selecting the free-text row of a single choice deselects the option: the array is empty again.
    expect(t.when.ops).toEqual([
      { path: "/release", value: ["later"] },
      { path: "/release", value: [] },
    ]);
    expect(await t.submit(1, t.when.ops)).toMatchObject({ ok: false, code: "checks" });
  });
});

describe("the answer summary", () => {
  const stateOf = (dataModel: Record<string, unknown>, surface: Record<string, unknown> = {}) => {
    const validation = validateBatch(form(surface), {});
    expect(validation.issues).toEqual([]);
    return { ...validation.result!.surfaces[SURFACE]!, dataModel } as never;
  };

  it("reads each element by the data: an option value as its label, anything else as typed text", () => {
    expect(summarizeInputs(stateOf({ release: [], extras: [] }), FUNCTIONS)).toEqual(["- Release timing: (none selected)", "- Extras: (none selected)"]);
    expect(summarizeInputs(stateOf({ release: ["this_sprint"], extras: ["cheese", "olives"] }), FUNCTIONS)).toEqual(["- Release timing: This sprint", "- Extras: Cheese, Olives"]);
    expect(summarizeInputs(stateOf({ release: ["after the audit"], extras: ["olives", "capers"] }), FUNCTIONS)).toEqual([
      '- Release timing: Another date (typed by the user): "after the audit"',
      '- Extras: Olives, Other (typed by the user): "capers"',
    ]);
  });

  it("keeps a typed text on one line and unmistakable, whatever it contains", () => {
    const lines = (text: string) => summarizeInputs(stateOf({ release: [text], extras: [] }), FUNCTIONS);
    expect(lines("Later")[0]).toBe('- Release timing: Another date (typed by the user): "Later"');
    expect(lines("a, b")[0]).toBe('- Release timing: Another date (typed by the user): "a, b"');
    expect(lines('say "when"')[0]).toBe('- Release timing: Another date (typed by the user): "say \\"when\\""');
    expect(lines("two\nlines")[0]).toBe('- Release timing: Another date (typed by the user): "two\\nlines"');
    expect(lines(`sep${String.fromCharCode(0x2028)}arated`)[0]).toBe('- Release timing: Another date (typed by the user): "sep\\u2028arated"');
    expect(lines("다음 분기에")[0]).toBe('- Release timing: Another date (typed by the user): "다음 분기에"');
    expect(lines("  spaced  ")[0]).toBe('- Release timing: Another date (typed by the user): "  spaced  "');
  });

  it("reads otherLabel like a label: Markdown marks removed, and on one line", () => {
    const validation = validateBatch(form(), {});
    const state = validation.result!.surfaces[SURFACE]!;
    const withLabel = (otherLabel: unknown, dataModel: Record<string, unknown> = { release: ["mine"], extras: [] }) =>
      summarizeInputs({ ...state, components: { ...state.components, when: { ...state.components.when!, otherLabel } }, dataModel } as never, FUNCTIONS);
    // A line break in the label must not split the answer line in two.
    expect(withLabel("Another\ndate")).toEqual(['- Release timing: Another date (typed by the user): "mine"', "- Extras: (none selected)"]);
    expect(withLabel("  Another \r\n\t date  ")[0]).toBe('- Release timing: Another date (typed by the user): "mine"');
    expect(withLabel("**Another** _date_")[0]).toBe('- Release timing: Another date (typed by the user): "mine"');
    expect(withLabel("# Another `date`")[0]).toBe('- Release timing: Another date (typed by the user): "mine"');
    // Bound and computed labels as well.
    expect(withLabel({ "@path": "/other" }, { release: ["mine"], extras: [], other: "*Some*\nother day" })[0]).toBe('- Release timing: Some other day (typed by the user): "mine"');
    // A label that is empty once the marks are gone falls back to the default.
    expect(withLabel(" \n ")[0]).toBe('- Release timing: Other (typed by the user): "mine"');
    expect(withLabel("")[0]).toBe('- Release timing: Other (typed by the user): "mine"');
  });

  it("reads a value whose option the agent removed as typed text (the data cannot tell them apart)", () => {
    const validation = validateBatch(form(), {});
    const state = validation.result!.surfaces[SURFACE]!;
    const fewer = { ...state, components: { ...state.components, when: { ...state.components.when!, options: [TIMING_OPTIONS[0]!] } }, dataModel: { release: ["later"], extras: [] } };
    expect(summarizeInputs(fewer as never, FUNCTIONS)[0]).toBe('- Release timing: Another date (typed by the user): "later"');
  });

  it("says whether the form draws the component, by the catalog it resolves to", () => {
    expect(summarizeAnswers(stateOf({ release: [], extras: [] }), FUNCTIONS).openChoice).toBe(true);
    // The same on a surface whose default catalog is the mix-in.
    const own = validateBatch(
      [
        {
          version: "1.0",
          createSurface: {
            surfaceId: "own",
            catalogId: PASEO_CATALOG_ID,
            components: [{ id: "root", component: OPEN_CHOICE_PICKER, label: "Pick", options: TIMING_OPTIONS, value: { "@path": "/x" } }],
            dataModel: { x: ["mine"] },
          },
        },
      ],
      {},
    );
    expect(own.issues).toEqual([]);
    expect(summarizeAnswers(own.result!.surfaces.own!, FUNCTIONS)).toEqual({ lines: ['- Pick: Other (typed by the user): "mine"'], openChoice: true, attachments: false });
    // A picker that is defined but not drawn (nothing refers to it any more) does not count.
    const state = stateOf({ release: [], extras: [] }) as unknown as { components: Record<string, Record<string, unknown>> };
    const undrawn = { ...state, components: { ...state.components, root: { id: "root", component: "Column", children: ["send"] } } };
    expect(summarizeAnswers(undrawn as never, FUNCTIONS)).toEqual({ lines: [], openChoice: false, attachments: false });
  });
});

describe("agent data the component would not write", () => {
  const data = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: SURFACE, path, value } });
  const withData = (dataModel: Record<string, unknown>) => {
    const [message] = form();
    return [{ ...message!, createSurface: { ...message!.createSurface, dataModel } }];
  };
  const noteOf = (text: string | undefined) => (text ?? "").split("\n").filter((line) => line.startsWith("Note: the form is shown") || line.startsWith("- surface ") || line.startsWith("- ..."));

  it("is accepted with a note: more than one element on a single choice", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.render(withData({ release: ["this_sprint", "later"], extras: [] }));
    // The form is shown: the data model is plain data, which A2UI does not constrain.
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain('Rendered surface "timing" (revision 1) in the chat.');
    expect(noteOf(result.text)).toEqual([
      "Note: the form is shown, but data you set is not in the shape the component writes:",
      '- surface "timing": OpenChoicePicker "when" holds ["this_sprint","later"]: a mutuallyExclusive choice holds at most one element: an option value, or the text of its free-text row. Send updateDataModel with the value you mean.',
    ]);
    // Still the closing instruction of every successful call, after the note.
    expect((result.text ?? "").trimEnd().endsWith("do not poll or wait.")).toBe(true);
  });

  it("is accepted with a note: more than one element that is no option value", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.render(withData({ release: [], extras: ["cheese", "capers", "anchovies"] }));
    expect(result.isError).toBeFalsy();
    expect(noteOf(result.text)).toEqual([
      "Note: the form is shown, but data you set is not in the shape the component writes:",
      '- surface "timing": OpenChoicePicker "extras" holds ["cheese","capers","anchovies"]: 2 elements are no option values (["capers","anchovies"]), and at most one may be: the text of the free-text row, last. The form shows only the last of them in that row, yet all are submitted, each reported as typed by the user. Send updateDataModel with the value you mean.',
    ]);
    // What the note says is what happens: every element is reported.
    const state = app.store.peek(AGENT_ID)!.surfaces.get(SURFACE)!.state;
    expect(summarizeInputs(state, FUNCTIONS)[1]).toBe('- Extras: Cheese, Other (typed by the user): "capers", Other (typed by the user): "anchovies"');
  });

  it("names both reasons on a single choice with two typed elements, and the list item of a picker in a list", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.render(withData({ release: ["one", "two"], extras: [] }));
    expect(noteOf(result.text)[1]).toBe(
      '- surface "timing": OpenChoicePicker "when" holds ["one","two"]: a mutuallyExclusive choice holds at most one element: an option value, or the text of its free-text row; 2 elements are no option values (["one","two"]), and at most one may be: the text of the free-text row, last. The form shows only the last of them in that row, yet all are submitted, each reported as typed by the user. Send updateDataModel with the value you mean.',
    );
    const listed = fakePaseo();
    const list = await listed.connect().render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "items",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "List", children: { componentId: "pick", path: "/items" } },
            { id: "pick", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID, variant: "multipleSelection", options: [{ label: "Me", value: "me" }], value: { "@path": "owner" } },
          ],
          dataModel: { items: [{ id: "a", owner: ["me", "x"] }, { id: "b", owner: ["x", "y"] }] },
        },
      },
    ]);
    expect(noteOf(list.text)).toHaveLength(2);
    expect(noteOf(list.text)[1]).toContain('OpenChoicePicker "pick" (list item /items/1) holds ["x","y"]: 2 elements are no option values');
  });

  it("is said when an update sets it, once, and not for data that was like that before the call", async () => {
    const t = await setup();
    const update = await t.app.render([data("/extras", ["a", "b"])]);
    expect(update.isError).toBeFalsy();
    expect(noteOf(update.text)).toHaveLength(2);
    expect(noteOf(update.text)[1]).toContain('OpenChoicePicker "extras" holds ["a","b"]');
    // A later call that leaves that picker alone is not told again...
    const other = await t.app.render([data("/release", ["later"])]);
    expect(noteOf(other.text)).toEqual([]);
    // ...and a call that puts the data right gets no note at all.
    const fixed = await t.app.render([data("/extras", ["cheese", "b"])]);
    expect(noteOf(fixed.text)).toEqual([]);
    // Changing the options so that a value no longer matches is "setting" it as well.
    const picker = form()[0]!.createSurface.components[2]!;
    const fewer = await t.app.render([{ version: "1.0", updateComponents: { surfaceId: SURFACE, components: [{ ...picker, options: [] }] } }]);
    expect(noteOf(fewer.text)[1]).toContain('OpenChoicePicker "extras" holds ["cheese","b"]: 2 elements are no option values (["cheese","b"])');
  });

  it("is not said for data in the component's own shape, nor ever for a basic ChoicePicker", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    for (const [index, dataModel] of [
      { release: [], extras: [] },
      { release: ["later"], extras: ["cheese", "olives"] },
      { release: ["my own"], extras: ["cheese", "olives", "my own"] },
      { release: ["my own"], extras: ["my own"] },
    ].entries()) {
      const [message] = withData(dataModel);
      const result = await app.render([{ ...message!, createSurface: { ...message!.createSurface, surfaceId: `ok_${index}` } }]);
      expect(result.isError).toBeFalsy();
      expect(result.text, JSON.stringify(dataModel)).not.toContain("Note: the form is shown");
    }
    // A basic single choice with two values was accepted without a word, and still is.
    const basic = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "basic",
          catalogId: BASIC_CATALOG_ID,
          components: [{ id: "root", component: "ChoicePicker", variant: "mutuallyExclusive", options: TIMING_OPTIONS, value: { "@path": "/release" } }],
          dataModel: { release: ["this_sprint", "later", "unknown", "values"] },
        },
      },
    ];
    const result = await app.render(basic);
    expect(result.text).toBe(
      'Rendered surface "basic" (revision 1) in the chat.\nThe user answers by pressing a button in the form; the answer arrives as your next user message. End your turn now unless other work remains; do not poll or wait.',
    );
    const validation = validateBatch(basic, {});
    expect(Object.keys(validation)).toEqual(["issues", "result", "messages", "warnings"]);
  });

  it("lists at most three pickers and counts the rest", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const ids = ["a", "b", "c", "d", "e"];
    const result = await app.render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "many",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "Column", children: ids },
            ...ids.map((id) => ({ id, component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID, options: [], value: { "@path": `/${id}` } })),
          ],
          dataModel: Object.fromEntries(ids.map((id) => [id, ["x", "y"]])),
        },
      },
    ]);
    expect(result.isError).toBeFalsy();
    expect(noteOf(result.text)).toHaveLength(5);
    expect(noteOf(result.text)[4]).toBe('- surface "many": ... and 2 more OpenChoicePicker value(s) in that state');
  });
});

describe("change tracking on the picker's one data path", () => {
  const data = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: SURFACE, path, value } });
  const VALUE = "when@/#value";

  it("derives its display slots from the mix-in catalog schema", () => {
    expect([...slotPatterns(OPEN_CHOICE_PICKER)!].sort()).toEqual(["label", "options/*/label", "otherLabel", "value"]);
    expect([...slotPatterns("ChoicePicker")!].sort()).toEqual(["label", "options/*/label", "value"]);
    const def = form()[0]!.createSurface.components[1]!;
    expect(slotPaths(def as never).sort()).toEqual(["label", "options/0/label", "options/1/label", "otherLabel", "value"]);
  });

  it("shows a value as the user reads it: option labels, and a typed text as typed", () => {
    const def = form()[0]!.createSurface.components[1]! as never;
    const text = (release: unknown) => displayText(def, "value", createScope({ release } as never, FUNCTIONS));
    expect(text([])).toBe("");
    expect(text(["later"])).toBe("Later");
    expect(text(["after the audit"])).toBe("after the audit");
    expect(text(["later", "after the audit"])).toBe("Later, after the audit");
    expect(displayText(def, "otherLabel", createScope({} as never, FUNCTIONS))).toBe("Another date");
  });

  it("an agent change of the value is 'last acknowledged → latest', also when the agent writes a free text", async () => {
    const t = await setup();
    await t.app.render([data("/release", ["later"])]);
    let row = t.row();
    expect(row.pending[VALUE]).toMatchObject({ label: "Release timing", path: "/release" });
    expect(renderShown(row.pending[VALUE]!.from)).toBe("(empty)");
    expect(row.changeLog.entries.map(formatLogEntry)).toEqual(["Release timing: (empty) → Later"]);
    await t.app.render([data("/release", ["pending legal review"])]);
    row = t.row();
    // Intermediate values are skipped: still "from" what the user last acknowledged.
    expect(renderShown(row.pending[VALUE]!.from)).toBe("(empty)");
    expect(row.changeLog.entries.map(formatLogEntry)).toEqual(["Release timing: (empty) → Later", "Release timing: Later → pending legal review"]);
    // A submit is refused until the change is acknowledged, as for any other value.
    expect(await t.submit(3)).toMatchObject({ ok: false, code: "review" });
    expect(await t.ack(3)).toMatchObject({ ok: true });
    expect(t.row().pending).toEqual({});
    expect(await t.submit(3)).toMatchObject({ ok: true });
    const prompt = t.fake.sent[0]!.text;
    expect(prompt).toContain('- Release timing: Another date (typed by the user): "pending legal review"');
    expect(prompt).toContain("- Release timing: Later → pending legal review");
  });

  it("a changed otherLabel and a changed option label are tracked as changes of the component", async () => {
    const t = await setup();
    const picker = form()[0]!.createSurface.components[1]!;
    const update = await t.app.render([
      { version: "1.0", updateComponents: { surfaceId: SURFACE, components: [{ ...picker, otherLabel: "Some other date", options: [TIMING_OPTIONS[0]!, { label: "Much later", value: "later" }] }] } },
    ]);
    expect(update.isError, update.text).toBeFalsy();
    const row = t.row();
    expect(Object.keys(row.pending).sort()).toEqual(["when@/#options/1/label", "when@/#otherLabel"]);
    expect(row.pending["when@/#otherLabel"]).toMatchObject({ from: "Another date" });
    expect(row.changeLog.entries.map(formatLogEntry).sort()).toEqual(["Release timing (option): Later → Much later", "Release timing (otherLabel): Another date → Some other date"]);
    // The name of the changed part is worded in the app's language on a device.
    expect(renderLabel(row.pending["when@/#otherLabel"]!.label, storedTranslate(ko))).toBe("Release timing (직접 입력 항목 이름)");
    expect(renderLabel(row.pending["when@/#otherLabel"]!.label, storedTranslate(translatorFor("en")))).toBe("Release timing (otherLabel)");
  });

  it("a draft with a typed text is an edit like any other: base kept, cleared by the submit", async () => {
    const t = await setup();
    t.when.other().type("after the audit");
    expect(await t.draft(t.when.ops.slice(-1))).toMatchObject({ ok: true });
    expect(t.row().drafts).toEqual({ "/release": { base: [] } });
    expect(t.row().dataModel).toMatchObject({ release: ["after the audit"] });
    expect(await t.submit(1)).toMatchObject({ ok: true });
    expect(t.row()).toMatchObject({ status: "submitted", drafts: {} });
  });

  it("a typed text the agent overwrites becomes a conflict with both sides readable; keep mine", async () => {
    const t = await setup();
    t.when.other().type("after the audit");
    await t.draft(t.when.ops.slice(-1));
    const update = await t.app.render([data("/release", ["later"])]);
    expect(update.text).toContain("1 field(s) you changed hold an unsubmitted edit by the user");
    let row = t.row();
    // The user's text stays on screen; the agent's value is the proposal.
    expect(row.dataModel).toMatchObject({ release: ["after the audit"] });
    expect(row.drafts["/release"]).toEqual({ base: ["later"], conflict: true });
    expect(row.conflictInfo!["/release"]).toMatchObject({ label: "Release timing", mine: "after the audit", theirs: "Later" });
    expect(row.changeLog.entries.map(formatLogEntry)).toContain("Release timing: yours after the audit ↔ agent's Later");
    expect(await t.submit(2)).toMatchObject({ ok: false, code: "review" });

    expect(await t.resolve("/release", "mine", ["later"])).toMatchObject({ ok: true });
    row = t.row();
    expect(row.dataModel).toMatchObject({ release: ["after the audit"] });
    expect(row.drafts["/release"]?.conflict).toBeFalsy();
    await t.ack(2);
    expect(await t.submit(2)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).toContain('- Release timing: Another date (typed by the user): "after the audit"');
  });

  it("use the agent's: the typed text leaves the array, and the device keeps it greyed out", async () => {
    const t = await setup();
    t.when.other().type("after the audit");
    await t.draft(t.when.ops.slice(-1));
    await t.app.render([data("/release", ["later"])]);
    expect(await t.resolve("/release", "theirs", ["later"])).toMatchObject({ ok: true });
    const row = t.row();
    expect(row.dataModel).toMatchObject({ release: ["later"] });
    expect(row.drafts).toEqual({});
    // The device draws the row's array: the free-text row is deselected, its text not lost.
    const drawn = syncView(t.when.view, readSelection((row.dataModel as { release: string[] }).release, t.when.options));
    expect(drawn).toEqual({ active: false, text: "after the audit", lent: false });
    await t.ack(2);
    expect(await t.submit(2)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).not.toContain("audit");
  });

  it("an edit follows its list item when the agent re-sends the list", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const created = await app.render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "items",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "List", children: { componentId: "item", path: "/items" } },
            { id: "item", component: "Column", children: ["name", "pick"] },
            { id: "name", component: "Text", text: { "@path": "name" } },
            { id: "pick", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID, label: "Owner", options: [{ label: "Me", value: "me" }], value: { "@path": "owner" } },
          ],
          dataModel: { items: [{ id: "a", name: "Alpha", owner: [] }, { id: "b", name: "Beta", owner: [] }] },
        },
      },
    ]);
    expect(created.isError, created.text).toBeFalsy();
    await app.endTurn();
    const itemRef = { agentId: AGENT_ID, surfaceId: "items" };
    await saveDraft(app.store, fake.paseo, { ...itemRef, clientId: "phone", seq: 1, ops: [{ path: "/items/1/owner", value: ["the platform team"] }] });
    // The agent puts a new item first; the edit belongs to "b", which is now at position 2.
    await app.render([{ version: "1.0", updateDataModel: { surfaceId: "items", path: "/items", value: [{ id: "c", name: "Gamma", owner: [] }, { id: "a", name: "Alpha", owner: [] }, { id: "b", name: "Beta", owner: [] }] } }]);
    const row = fake.surface("items");
    expect((row.dataModel as { items: { owner: string[] }[] }).items.map((item) => item.owner)).toEqual([[], [], ["the platform team"]]);
    expect(Object.keys(row.drafts)).toEqual(["/items/2/owner"]);
    const state = app.store.peek(AGENT_ID)!.surfaces.get("items")!.state;
    // Indentation belongs to the summary builder; the content is what matters here.
    expect(summarizeInputs(state, FUNCTIONS).map((line) => line.trim())).toEqual([
      "- Gamma",
      "- Owner: (none selected)",
      "- Alpha",
      "- Owner: (none selected)",
      "- Beta",
      '- Owner: Other (typed by the user): "the platform team"',
    ]);
  });
});
