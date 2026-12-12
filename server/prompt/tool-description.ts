/**
 * Text the agent sees: tool name, tool description and the system prompt hint.
 *
 * One input format is taught at a time (setting `prompt.format`); the tool accepts both.
 * The description is sent with every request, so every line here has to earn its place.
 * `scripts/measure/` holds the harness used to compare the two texts. Hints for mistakes that
 * the texts leave out belong in the rejections (`validation/explain.ts`), which cost nothing
 * until something fails.
 */
import { ATTACHMENT_INPUT, DATE_RANGE_INPUT, OPEN_CHOICE_PICKER, PASEO_CATALOG_ID, QUESTION, STYLE_PREVIEW, VOICE_INPUT } from "../../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID, INDEX_FUNCTION } from "../../shared/a2ui/spec";
import { FUNCTIONS } from "../../shared/functions/registry";
import { RENDERED_COMPONENTS } from "../../shared/protocol/capabilities";
import type { PromptFormat } from "../formats/input";
import { catalogSchema } from "../validation/schemas";

export const RENDER_TOOL_NAME = "a2ui_render";

type Schema = Record<string, unknown>;

/** Enums longer than this are named without their values (errors list them when needed). */
const MAX_LISTED_ENUM = 4;

/** Properties of a catalog component in catalog order, flattened through `allOf`. */
function componentProperties(definition: Schema): { props: Record<string, Schema>; required: string[]; checkable: boolean } {
  const props: Record<string, Schema> = {};
  const required: string[] = [];
  let checkable = false;
  const visit = (schema: Schema) => {
    if (Array.isArray(schema.allOf)) {
      for (const part of schema.allOf as Schema[]) {
        if (String(part.$ref ?? "").endsWith("/Checkable")) checkable = true;
        visit(part);
      }
    }
    Object.assign(props, (schema.properties ?? {}) as Record<string, Schema>);
    if (Array.isArray(schema.required)) required.push(...(schema.required as string[]));
  };
  visit(definition);
  delete props.component;
  delete props.weight;
  return { props, required, checkable };
}

function enumValues(schema: Schema): string {
  const values = Array.isArray(schema.enum) ? (schema.enum as string[]) : [];
  return values.length > 0 && values.length <= MAX_LISTED_ENUM ? `=${values.join("|")}` : "";
}

function jsonProperty(name: string, schema: Schema, required: boolean): string {
  const ref = String(schema.$ref ?? "");
  let type = enumValues(schema);
  if (ref.endsWith("ChildList")) type = ":ids|template";
  else if (ref.endsWith("/Child")) type = ":id";
  return `${name}${required ? "*" : ""}${type}`;
}

/** JSON: one entry per rendered component, generated from the official catalog schema. */
export function componentReference(): string {
  return RENDERED_COMPONENTS.map((name) => {
    const definition = catalogSchema.components[name];
    if (!definition) return name;
    const { props, required, checkable } = componentProperties(definition);
    const parts = Object.entries(props).map(([prop, schema]) => jsonProperty(prop, schema, required.includes(prop)));
    if (checkable) parts.push("@checks");
    return `${name}(${parts.join(", ")})`;
  }).join("; ");
}

/**
 * Express: positional signatures of the rendered components, in catalog property order
 * (the order the official compiler uses). `weight` and `checks` are left out: both come
 * last, and checks are taught as trailing `?fn(...)` arguments.
 */
export function expressComponentSignatures(): string {
  return RENDERED_COMPONENTS.map((name) => {
    const definition = catalogSchema.components[name];
    if (!definition) return name;
    const { props, required } = componentProperties(definition);
    const parts = Object.entries(props).map(([prop, schema]) => `${prop}${required.includes(prop) ? "" : "?"}${enumValues(schema)}`);
    return `${name}(${parts.join(", ")})`;
  }).join("; ");
}

/** Express: positional signatures of the functions this renderer implements. */
export function expressFunctionSignatures(): string {
  const signatures = [...FUNCTIONS.keys()].map((name) => {
    const args = ((catalogSchema.functions[name]?.properties as Record<string, Schema> | undefined)?.args ?? {}) as Schema;
    const required = Array.isArray(args.required) ? (args.required as string[]) : [];
    const params = Object.keys((args.properties ?? {}) as Schema).map((param) => `${param}${required.includes(param) ? "" : "?"}`);
    return `${name}(${params.join(", ")})`;
  });
  return [...signatures, `${INDEX_FUNCTION}(offset?)`].join(", ");
}

/**
 * The first line of the description: when to show a form. Since the 56-run measurement (see
 * `systemPromptHint`) it names every case the hint names, not only "several decisions at once".
 */
const PURPOSE =
  "Show a form in the chat whenever the user has to choose: a question with options (even one), approving a plan before you proceed, feedback per item (reviews, lists), several decisions at once, or a visual value (size, colour, opacity) previewed live with StylePreview. The user taps instead of typing a reply. Ask in prose only for open questions without options.";

/**
 * The one component of the plugin's own catalog (`shared/a2ui/schemas/paseo_catalog.json`),
 * taught as a rule: when to use it (whenever the user may want an answer the agent did not
 * list: a measured run used a plain ChoicePicker where the user only hinted at that), and
 * that it draws the free-text row itself, so the form
 * must add neither an "other" option nor a TextField for it. Its properties are those of
 * ChoicePicker plus `otherLabel` (a test keeps that true), so they are not listed again. In
 * JSON the component has to name its catalog, the surface default being the basic one (said
 * once for both components, in `MIX_IN_CATALOG_RULE` before both rules); in Express the compiler finds the
 * catalog by the name. Express teaches `otherLabel` as a named
 * argument: positionally it is the seventh, and a model that appends it after `value` would
 * put it on `displayStyle`. How a typed answer reads is explained with the answer
 * (`TYPED_CHOICE_LEGEND` in `submit-prompt.ts`), not here.
 */
export const OPEN_CHOICE_RULE: Record<PromptFormat, string> = {
  json: `- Whenever the user may want an answer you did not list, use ${OPEN_CHOICE_PICKER} (ChoicePicker's properties plus otherLabel, the label of its free-text row); add no "other" option and no TextField.`,
  express: `- Whenever the user may want an answer you did not list, use ${OPEN_CHOICE_PICKER} (ChoicePicker's arguments plus otherLabel="...", the label of its free-text row); add no "other" option and no TextField.`,
};

/**
 * JSON only: the catalog id the mix-in components need, said once and before their rules,
 * so a model that reads only the rule it needs still meets it. Express needs none (its
 * compiler finds the catalog by the component's name). A component fragment shows where the
 * id goes, and the rule says that the surface default stays the basic catalog: told only
 * that the components "need" the id, models put it on `createSurface.catalogId` (9 of 30
 * first calls, 8 of 10 for one model) or as `@catalogId` on `createSurface`, and one model
 * tagged OpenChoicePicker but not Question.
 */
export const MIX_IN_CATALOG_RULE = `- Tag every ${OPEN_CHOICE_PICKER}, ${QUESTION}, ${STYLE_PREVIEW}, ${DATE_RANGE_INPUT}, ${ATTACHMENT_INPUT} and ${VOICE_INPUT}, in updates too: {"id":"q","component":"${QUESTION}","@catalogId":"${PASEO_CATALOG_ID}",...}; createSurface keeps the basic catalogId.`;

/**
 * The second component of the plugin's catalog, taught as a rule with its properties: when to
 * use it (instead of a Text before the input, which puts the explanation above the input's
 * own title), where the explanation goes, and that an input label equal to the title is not
 * drawn twice (TextField and CheckBox must have a label; the client draws a repeated one only
 * for screen readers), and that it explains one input as a whole (a measured run wrapped
 * every option in a Question of its own; text about an option belongs in its label). Express
 * lists the positional order the official compiler uses (a test
 * compares it). The catalog id is said once for both components, before them
 * (`MIX_IN_CATALOG_RULE`, JSON only).
 */
export const QUESTION_RULE: Record<PromptFormat, string> = {
  json: `- For a question that needs explaining use ${QUESTION} (title*, child*:id, summary, details) instead of a Text before the input: summary is a short explanation, details longer background behind "More", child the input (a label equal to title is not shown again). One ${QUESTION} per input, not per option; explain options in their labels.`,
  express: `- For a question that needs explaining use ${QUESTION}(title, child, summary?, details?) instead of a Text before the input: summary is a short explanation, details longer background behind "More", child the input (a label equal to title is not shown again). One ${QUESTION} per input, not per option; explain options in their labels.`,
};

/**
 * The third component of the plugin's catalog, taught as a rule with its properties: when to
 * use it (the user is choosing something that is seen, not read: a size, a colour, an
 * opacity), that the values are data bound to the path the input writes (so the sample
 * follows the input on the device, with no call to the agent in between), the one colour
 * form the catalog takes, the weights it takes (a name or a CSS weight; an agent that read
 * CSS writes 600), and where a ChoicePicker's choice is (its value is an array). One
 * fragment shows the binding next to a Slider. The ranges are left to the rejections
 * (`validation/explain.ts`): a literal outside its range is refused with the range, a bound
 * value is clamped. Express lists the positional order the official compiler uses (a test
 * compares it). The catalog id is said in `MIX_IN_CATALOG_RULE` (JSON only).
 */
export const STYLE_PREVIEW_RULE: Record<PromptFormat, string> = {
  json: `- To show a size, weight, colour or opacity as the user picks it, wrap a sample in ${STYLE_PREVIEW} (child*:id, label, fontSize, fontWeight, color, backgroundColor, borderColor, borderWidth, cornerRadius, padding, opacity; colours "#RRGGBB", fontWeight "regular", "medium", "bold" or 100 to 900) bound to the input's path (ChoicePicker: /path/0): {"id":"pv","component":"${STYLE_PREVIEW}","@catalogId":"${PASEO_CATALOG_ID}","child":"sample","fontSize":{"@path":"/size"}} follows a Slider on /size.`,
  express: `- To show a size, weight, colour or opacity as the user picks it, wrap a sample in ${STYLE_PREVIEW}(child, label?, fontSize?, fontWeight?, color?, backgroundColor?, borderColor?, borderWidth?, cornerRadius?, padding?, opacity?) with colours "#RRGGBB" and fontWeight "regular", "medium", "bold" or 100 to 900, bound to the input's path (ChoicePicker: $/path/0): pv = ${STYLE_PREVIEW}(sample, "Heading", fontSize=$/size) follows a Slider on $/size.`,
};

/**
 * The fourth component of the plugin's catalog, taught as a rule with its properties: when to
 * use it (a period, instead of two DateTimeInputs that let the end come before the start), that
 * start and end are two bound paths holding `YYYY-MM-DD`, and one fragment with a length limit.
 * The date form of min/max, the separate paths and a check that names a path are left to the
 * rejections (`validation/explain.ts`, `validation/date-range-checks.ts`). Express lists the
 * positional order the official compiler uses (a test compares it). The catalog id is said in
 * `MIX_IN_CATALOG_RULE` (JSON only).
 */
export const DATE_RANGE_RULE: Record<PromptFormat, string> = {
  json: `- For a period (trip, leave) use one ${DATE_RANGE_INPUT} (label, start*, end*, min, max, minDays, maxDays, @checks), not two DateTimeInputs; start and end bind two paths holding "YYYY-MM-DD": {"id":"trip","component":"${DATE_RANGE_INPUT}","@catalogId":"${PASEO_CATALOG_ID}","start":{"@path":"/from"},"end":{"@path":"/to"},"maxDays":14}`,
  express: `- For a period (trip, leave) use one ${DATE_RANGE_INPUT}(label?, start, end, min?, max?, minDays?, maxDays?), not two DateTimeInputs; start and end bind two paths holding "YYYY-MM-DD": trip = ${DATE_RANGE_INPUT}("Trip", $/from, $/to, maxDays=14)`,
};

/**
 * The fifth component of the plugin's catalog, taught as a rule with its properties: when to
 * use it (photos or files, instead of asking the user to paste a path), that `value` binds an
 * array that starts empty (it holds references the renderer writes, never file contents), and
 * what the answer gives (the saved paths). One fragment with `accept` and `maxCount`. Limits
 * and the hints for other spellings are left to the rejections (`validation/explain.ts`).
 * Express lists the positional order the official compiler uses (a test compares it). The
 * catalog id is said in `MIX_IN_CATALOG_RULE` (JSON only).
 */
export const ATTACHMENT_RULE: Record<PromptFormat, string> = {
  json: `- For photos or files use ${ATTACHMENT_INPUT} (label, value*, accept=image|file, maxCount, maxSizeMB, @checks), value bound to an array, initially []; the answer gives the saved paths: {"id":"pics","component":"${ATTACHMENT_INPUT}","@catalogId":"${PASEO_CATALOG_ID}","value":{"@path":"/pics"},"accept":"image","maxCount":3}`,
  express: `- For photos or files use ${ATTACHMENT_INPUT}(label?, value, accept?=image|file, maxCount?, maxSizeMB?), value an array, initially []; the answer gives the saved paths: pics = ${ATTACHMENT_INPUT}("Screenshots", $/pics, "image", 3)`,
};

/**
 * The sixth component, taught the same way: a spoken answer, `value` bound to a path that
 * starts null, and what the answer gives (the recording's path and length; no transcript).
 */
export const VOICE_RULE: Record<PromptFormat, string> = {
  json: `- For a spoken answer use ${VOICE_INPUT} (label, value*, maxSeconds, @checks), value bound to a path, initially null; the answer gives the recording's path and length: {"id":"memo","component":"${VOICE_INPUT}","@catalogId":"${PASEO_CATALOG_ID}","value":{"@path":"/memo"}}`,
  express: `- For a spoken answer use ${VOICE_INPUT}(label?, value, maxSeconds?), value initially null; the answer gives the recording's path and length: memo = ${VOICE_INPUT}("Voice note", $/memo)`,
};

/** Form-writing rules, the same in both formats but for one: they decide how readable the answer is. */
function formRules(format: PromptFormat): string {
  return [
    "Rules, so the answer can be read back:",
    "- Give every input a distinct label that says what it decides. In a List template, start each item with a Text bound to the item's name; answers are reported per item under it.",
    '- Give each list item in the data a stable "id", so the user\'s edits follow it when you re-send the list.',
    '- ChoicePicker options: value is a short id ("next_sprint"), label is the display text.',
    ...(format === "json" ? [MIX_IN_CATALOG_RULE] : []),
    OPEN_CHOICE_RULE[format],
    QUESTION_RULE[format],
    STYLE_PREVIEW_RULE[format],
    DATE_RANGE_RULE[format],
    ATTACHMENT_RULE[format],
    VOICE_RULE[format],
    '- An unchecked CheckBox is read as "excluded"; use a ChoicePicker when "undecided" must be possible.',
    // Without a variant a TextField is "shortText": a one-line value, with Return ending the edit.
    '- TextField variant: "longText" for notes and comments, "shortText" for one-line values.',
    "- Submit Button: userMessage is one sentence saying what the form decides; context lists every answer path.",
  ].join("\n");
}

const AFTER_RENDER =
  "After rendering, end your turn; do not wait or poll. The answer arrives as a user message (a readable list plus the A2UI action JSON).";

/**
 * How to bring a form back. Without it a model asked to "show the form again" re-sends the
 * data, i.e. types the user's answers back in, and gets long text slightly wrong.
 */
export const REOPEN_RULE =
  'To show a form again or let the user edit a submitted one, call with only {"reopen":"<surfaceId>"}: it reopens at the end of the chat with every value as the user left it. Never re-send the user\'s answers. A different question is a new form with a new surfaceId.';

/** The example both formats teach: per-item include + note in a template, one choice, submit. */
export const JSON_EXAMPLE = `{"messages":[{"version":"1.0","createSurface":{"surfaceId":"scope","catalogId":"${BASIC_CATALOG_ID}","components":[{"id":"root","component":"Column","children":["list","when","send"]},{"id":"list","component":"List","children":{"componentId":"item","path":"/features"}},{"id":"item","component":"Column","children":["name","include","note"]},{"id":"name","component":"Text","text":{"@path":"name"}},{"id":"include","component":"CheckBox","label":"Include","value":{"@path":"include"}},{"id":"note","component":"TextField","label":"Note","variant":"longText","value":{"@path":"note"}},{"id":"when","component":"ChoicePicker","label":"Release timing","variant":"mutuallyExclusive","options":[{"label":"This sprint","value":"this_sprint"},{"label":"Later","value":"later"}],"value":{"@path":"/release"}},{"id":"send","component":"Button","child":"send_text","variant":"primary","action":{"event":{"name":"submit","userMessage":"Chose which features ship and when","context":{"features":{"@path":"/features"},"release":{"@path":"/release"}}}}},{"id":"send_text","component":"Text","text":"Submit"}],"dataModel":{"features":[{"name":"Dark mode","include":true,"note":""},{"name":"CSV export","include":false,"note":""}],"release":[]}}}]}`;

export const EXPRESS_EXAMPLE = [
  'surface("scope")',
  '$/features = [{name: "Dark mode", include: true, note: ""}, {name: "CSV export", include: false, note: ""}]',
  "$/release = []",
  "root = Column([List(_template($/features, item)), when, send])",
  'item = Column([Text($name), CheckBox("Include", $include), TextField("Note", $note, variant="longText")])',
  'when = ChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Later", value: "later"}], $/release)',
  'send = Button(Text("Submit"), "primary", Event("submit", {features: $/features, release: $/release}, userMessage="Chose which features ship and when"))',
].join("\n");

function jsonDescription(): string {
  const functions = [...FUNCTIONS.keys(), INDEX_FUNCTION].join(", ");
  return [
    PURPOSE,
    'Input {"messages":[...]}: A2UI v1.0 messages, usually one createSurface as in the example. Components are a flat list; containers name their children by id; one component has id "root". Ids: letters, digits, "_".',
    `Components (* required): ${componentReference()}.`,
    'Values: a literal, {"@path":"/pointer"} or {"@call":"fn","args":{...}}; inside a template (children {"componentId":"item","path":"/items"}) a relative {"@path":"name"} reads the current item. Inputs bind value with @path: CheckBox a boolean, ChoicePicker a string array, TextField a string.',
    `Functions: ${functions}. @checks on inputs and Buttons: [{"condition":{"@call":"required","args":{"value":{"@path":"/x"}}},"message":"..."}]; a failing check disables the Button.`,
    formRules("json"),
    `Example: ${JSON_EXAMPLE}`,
    AFTER_RENDER,
    "To change a form that is shown, send updateDataModel {surfaceId, path, value} for only the paths that changed, or updateComponents {surfaceId, components}, for the same surfaceId instead of creating a new form; this reopens a submitted form. Rejected input lists each error with its path; fix those and call again.",
    REOPEN_RULE,
  ].join("\n");
}

function expressDescription(): string {
  return [
    PURPOSE,
    'Input {"express":"..."}: an A2UI Express program, one statement per line. surface("<id>") comes first; `name = Component(...)` defines a component and `root` is the top one; `$/path = value` sets initial data. Arguments are positional in the order below (`_` skips one) or key=value; a child is a variable name or an inline Component(...). Strings use double quotes.',
    `Components (? optional): ${expressComponentSignatures()}.`,
    "Data: $/abs/path binds a value; inside a template (children = _template($/items, item)) $name reads the current item. Inputs bind value: CheckBox a boolean, ChoicePicker a string array, TextField a string.",
    `Functions: ${expressFunctionSignatures()}, e.g. formatString("Hi \${/user/name}").`,
    'Checks: add ?required("message") as the last argument of an input to check its value; on a Button name the path, ?required($/release, "Pick one"), and a failing check disables it.',
    'Button action: Event("name", {key: $/path}, userMessage="...").',
    formRules("express"),
    `Example:\n${EXPRESS_EXAMPLE}`,
    AFTER_RENDER,
    'To change a form that is shown, send surface("<same id>") followed only by the changed `name = Component(...)` lines and `$/path = value` for only the paths that changed (e.g. $/features/2/note), without root, instead of creating a new form; this reopens a submitted form. Rejected input lists each error with its line; fix those and call again.',
    REOPEN_RULE,
  ].join("\n");
}

export function renderToolDescription(format: PromptFormat = "json"): string {
  return format === "express" ? expressDescription() : jsonDescription();
}

const HINT_FORMAT: Record<PromptFormat, string> = {
  json: 'written as A2UI JSON in "messages"',
  express: 'written as A2UI Express in "express"',
};

/**
 * Added to the hint of an agent that another agent started (`hooks.ts` tells which): its
 * questions go to that agent, which reads prose, unless it was told to show the user a form.
 * The plugin must never get in the way of orchestration; the tool itself stays available.
 */
export const SUB_AGENT_RULE =
  "If another agent started you, ask that agent in prose instead of showing a form, unless your instructions say to show the user a form.";

/**
 * The tool's name in a Claude Code session: Paseo hands plugin tools to Claude through its MCP
 * server `paseo`, and Claude Code may list MCP tools by name only until they are loaded.
 */
export const CLAUDE_TOOL_NAME = `mcp__paseo__${RENDER_TOOL_NAME}`;

/**
 * Added to the hint of a Claude agent only (`provider` "claude"): the name the tool has there,
 * how to load a tool listed without a schema, and that it replaces Claude Code's own
 * AskUserQuestion (which Paseo shows as a permission prompt, not a form).
 */
export const CLAUDE_HINT_SUFFIX = `Here the tool is ${CLAUDE_TOOL_NAME}; if it is listed without a schema, load it with ToolSearch first. Use it instead of AskUserQuestion.`;

/**
 * One short paragraph added to the system prompt of interactive agents. A Claude agent gets
 * `CLAUDE_HINT_SUFFIX` after it, and an agent started by another agent (`subAgent`) gets
 * `SUB_AGENT_RULE` last.
 *
 * The paragraph ("candidate B") was chosen by a measurement of 56 runs (8 scenarios: six that
 * call for a form, two for prose; Sonnet 5.5, Opus 5.5 and Antigravity gemini-4-neon, top-level
 * agents): with the earlier paragraph ("when you need the user to decide several things at
 * once") the Claude models showed a form in 3 of 6 form cases each (a single question, a plan
 * to approve and a visual change went to prose, AskUserQuestion or a guessed edit); with this
 * one 5 and 6 of 6, gemini 6 of 6 with both, and no model showed a form where prose was right.
 * Turning Claude Code's tool search off changed nothing (Sonnet 3 of 6 either way), so the
 * Claude sentence names the tool and how to load it instead. The one miss left, Sonnet editing
 * the CSS with guessed values for "make the headings lighter", is what the sentence "Before
 * applying a visual change whose value you would have to guess..." is for: re-measured on that
 * scenario alone, Sonnet, Opus and gemini each showed a StylePreview form with it (Sonnet edited
 * the file without it), and Sonnet still answered a status question in prose.
 */
export function systemPromptHint(format: PromptFormat = "json", options: { subAgent?: boolean; provider?: string } = {}): string {
  const hint = `Default to a form whenever you need the user's answer: call ${RENDER_TOOL_NAME} (${HINT_FORMAT[format]}) for any question with options, even one; approval of a plan before you proceed; feedback per item on a review or list; 2+ decisions; or a visual value (size, colour, opacity; preview it live with StylePreview). Before applying a visual change whose value you would have to guess (size, colour, weight, opacity, spacing), show candidates with StylePreview and a control, and apply the user's choice. Then end your turn; the answer arrives as the next user message. Prose is right only for open questions without options, updates that need no answer, and yes/no questions with an obvious answer (just proceed). If something changes afterwards, update the same form and ask again instead of proceeding. To show a form again, call it with only {"reopen":"<its surfaceId>"}; never retype the user's answers into it.`;
  return [hint, ...(options.provider === "claude" ? [CLAUDE_HINT_SUFFIX] : []), ...(options.subAgent ? [SUB_AGENT_RULE] : [])].join(" ");
}
