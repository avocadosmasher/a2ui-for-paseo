/**
 * Human names for what is on a form: the name of a value (`Price`, `Note`), the heading of a
 * list template item (`2. CSV export`), and the two joined (`2. CSV export › Note`).
 *
 * One walk produces these names for every user of them, so they always agree: the server's
 * change tracking (`./view.ts`: change lines, the change log, notices) and the client (the
 * title of the large text editor). The walk visits the drawn components in display order
 * and hands each one its caption and its item prefix; what a caller does per component is
 * its own business.
 *
 * A name is made of the agent's texts, with two exceptions that the plugin words itself: a
 * list item without any text of its own is `Item 2`, and a property that is not the main
 * text of its component is `Price (label)`. Those two are tokens (`shared/i18n/text.ts`), so
 * every name exists in two forms: as `Label` parts for what is shown or stored (a device
 * words the tokens in its language), and as one English string for what must be the same
 * everywhere (comparing names, telling list items apart).
 *
 * No catalog JSON is imported here (unlike `./view.ts`), so client code may import this.
 */
import { QUESTION, inputProperties } from "../a2ui/catalogs";
import { isChildTemplate } from "../a2ui/dynamic";
import { ACCESSIBILITY_KEY, ROOT_COMPONENT_ID } from "../a2ui/spec";
import type { ChildTemplate, ComponentDef } from "../a2ui/types";
import { createScope, evaluateString, itemScope } from "../eval/evaluate";
import type { FunctionRegistry, FunctionScope } from "../functions/types";
import type { JsonValue } from "../model/json";
import { isJsonObject } from "../model/json";
import { childPointer } from "../model/pointer";
import { MAX_COMPONENT_DEPTH } from "../surface/limits";
import { childReferences } from "../surface/tree";
import { renderLabelPart } from "../i18n/render";
import { LABEL_SEPARATOR, itemToken, partToken, type LabelPart } from "../i18n/text";
import { templateInstances, templateList } from "../surface/walk";
import { stripMarkdown } from "../text/markdown";
import { questionTitle } from "../text/question";
import { normalizeText, shorten } from "./display";
import { nodeKey, slotKey } from "./keys";

export { LABEL_SEPARATOR } from "../i18n/text";

const MAX_LABEL_CHARS = 48;

function plain(value: unknown, scope: FunctionScope): string {
  return normalizeText(stripMarkdown(evaluateString(value, scope).value));
}

/** `price_total` / `priceTotal` -> `Price total`. */
export function humanizeId(id: string): string {
  const words = id
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
}

/** The component's own name: its `label`, else its accessibility label. */
export function ownName(def: ComponentDef, scope: FunctionScope): string {
  if (def.label !== undefined) {
    const label = plain(def.label, scope);
    if (label) return label;
  }
  const accessibility = def[ACCESSIBILITY_KEY];
  if (isJsonObject(accessibility) && accessibility.label !== undefined) return plain(accessibility.label, scope);
  return "";
}

/** A short literal Text reads as the caption of the sibling that follows it ("Price" | "320"). */
export function captionOf(def: ComponentDef | undefined): string {
  if (!def || def.component !== "Text" || typeof def.text !== "string") return "";
  const text = normalizeText(stripMarkdown(def.text)).replace(/[:：]\s*$/, "");
  return text.length > 0 && text.length <= MAX_LABEL_CHARS ? text : "";
}

/**
 * The name of one displayed property of a component, without the item prefix: the
 * component's own name for its main text or value, else a token that names the property
 * (`Price (label)`, `Seat (option)`).
 *
 * `question` is the title of the `Question` the component sits in (empty outside one): an
 * input without a name of its own or a caption is named by it. A `Question` itself is named
 * by its title (`Release timing (summary)`), except for the title, which is named by the id
 * as a `label` is.
 */
export function slotLabelPart(def: ComponentDef, propPath: string, scope: FunctionScope, caption: string, question = ""): LabelPart {
  const isQuestionNode = def.component === QUESTION;
  const own = ownName(def, scope) || (isQuestionNode ? shorten(questionTitle(def, scope), MAX_LABEL_CHARS) : "");
  const isInput = inputProperties(def.component).some((prop) => def[prop] !== undefined);
  const base = own || caption || (isInput ? question : "") || humanizeId(def.id);
  if (propPath === "value" || propPath === "text") return base;
  if (propPath === "label" || (isQuestionNode && propPath === "title")) return partToken(humanizeId(def.id), propPath);
  const last = propPath.split("/").pop()!;
  if (/^options\/\d+\/label$/.test(propPath)) return partToken(base, "option");
  return partToken(base, last);
}

/** `slotLabelPart` in English. */
export function slotLabel(def: ComponentDef, propPath: string, scope: FunctionScope, caption: string, question = ""): string {
  return renderLabelPart(slotLabelPart(def, propPath, scope, caption, question));
}

/** First non-empty Text (or `Question` title) below `id`, as the heading of a template item. */
export function headingOf(components: Record<string, ComponentDef>, id: string, scope: FunctionScope, depth = 0): string {
  const def = components[id];
  if (!def || depth > 6) return "";
  if (def.component === "Text") {
    const text = plain(def.text, scope);
    if (text) return shorten(text.split("\n")[0]!, MAX_LABEL_CHARS);
  }
  if (def.component === QUESTION) {
    const title = questionTitle(def, scope);
    if (title) return shorten(title, MAX_LABEL_CHARS);
  }
  for (const ref of childReferences(def)) {
    if (ref.kind === "template") continue;
    const found = headingOf(components, ref.id, scope, depth + 1);
    if (found) return found;
  }
  return "";
}

/** `prefix › label`, or the label alone outside a list. */
export function joinLabel(prefix: string, label: string): string {
  return prefix ? `${prefix}${LABEL_SEPARATOR}${label}` : label;
}

/** One instance of a list template: the item's data path, its position and its scope. */
export interface TemplateItem {
  path: string;
  index: number;
  scope: FunctionScope;
}

/** One drawn component with everything its names are built from. */
export interface LabelNode {
  id: string;
  def: ComponentDef;
  scope: FunctionScope;
  /** `<id>@<scopePath>` (`./keys.ts`). */
  key: string;
  /** Node key of the component that draws this one; empty for `root`. */
  parent: string;
  /** Position among the parent's children (0 for a template item). */
  index: number;
  /** Component nesting depth; `root` is 0. */
  depth: number;
  /** Caption taken from the sibling before it (see `captionOf`); empty when there is none. */
  caption: string;
  /** Template lists this component sits inside (outermost first), as list keys. */
  lists: readonly string[];
  /** Headings of the enclosing template items, joined, in English (`2. CSV export`); empty outside a list. */
  prefix: string;
  /** The same headings one by one, for display: text, or the `Item 2` token. */
  prefixParts: readonly LabelPart[];
  /** Title of the innermost `Question` this component sits in (see `slotLabelPart`); empty outside one. */
  question: string;
}

/** One template list of a drawn component. */
export interface LabelList {
  owner: LabelNode;
  /** The property that holds the template (`children`). */
  prop: string;
  /** `<ownerKey>#<prop>`. */
  key: string;
  template: ChildTemplate;
}

export interface LabelVisitor {
  /** Called for every drawn component in display order. Return false to skip it and everything below it. */
  enter(node: LabelNode): boolean;
  /** The instances of a template list to walk into; all of them when omitted. */
  instances?(list: LabelList): readonly TemplateItem[];
}

/**
 * Walks the drawn components from `root`, expanding list templates. Reference cycles are cut
 * (a component is not entered again below itself in the same scope).
 */
export function walkLabels(components: Record<string, ComponentDef>, rootScope: FunctionScope, visitor: LabelVisitor): void {
  const stack = new Set<string>();
  const visit = (
    id: string,
    scope: FunctionScope,
    parent: string,
    index: number,
    depth: number,
    caption: string,
    lists: readonly string[],
    prefix: string,
    prefixParts: readonly LabelPart[],
    question: string,
  ) => {
    const def = components[id];
    const key = nodeKey(id, scope.scopePath);
    if (!def || stack.has(key)) return;
    const node: LabelNode = { id, def, scope, key, parent, index, depth, caption, lists, prefix, prefixParts, question };
    if (!visitor.enter(node)) return;
    // Everything below a `Question` is inside it; the innermost one names what has no name.
    const inner = def.component === QUESTION ? shorten(questionTitle(def, scope), MAX_LABEL_CHARS) || question : question;

    stack.add(key);
    let childIndex = 0;
    let previous: ComponentDef | undefined;
    for (const ref of childReferences(def)) {
      if (ref.kind === "template") {
        const prop = ref.where.split("/")[0]!;
        const template = def[prop];
        if (!isChildTemplate(template)) continue;
        const list: LabelList = { owner: node, prop, key: slotKey(key, prop), template };
        const instances = visitor.instances ? visitor.instances(list) : templateInstances(template, scope);
        const innerLists = [...lists, list.key];
        for (const instance of instances) {
          // An item with no text of its own is named by its position, in the reader's language.
          const heading: LabelPart = headingOf(components, template.componentId, instance.scope) || itemToken(instance.index + 1);
          visit(template.componentId, instance.scope, key, 0, depth + 1, "", innerLists, joinLabel(prefix, renderLabelPart(heading)), [...prefixParts, heading], inner);
        }
        previous = undefined;
      } else {
        visit(ref.id, scope, key, childIndex, depth + 1, captionOf(previous), lists, prefix, prefixParts, inner);
        previous = components[ref.id];
      }
      childIndex += 1;
    }
    stack.delete(key);
  };
  visit(ROOT_COMPONENT_ID, rootScope, "", 0, 0, "", [], "", [], "");
}

/** The name of an input as the change log writes it, in its two parts. */
export interface InputLabel {
  /** Headings of the list items the input sits in, in English (`2. CSV export`); empty outside a list. */
  prefix: string;
  /** The same headings one by one, for display (see `LabelNode.prefixParts`). */
  prefixParts: readonly LabelPart[];
  /** The input's own name (`Note`). */
  label: string;
}

/**
 * The name of the value of the component `componentId` drawn in `scopePath`, as the change
 * log names it (`joinLabel(prefix, label)` is that exact text). Null when no such component
 * is drawn. Only the list items on the way to `scopePath` are walked, so the cost does not
 * grow with the length of the lists.
 */
export function inputLabel(
  components: Record<string, ComponentDef>,
  dataModel: JsonValue,
  functions: FunctionRegistry,
  componentId: string,
  scopePath: string,
): InputLabel | null {
  const target = nodeKey(componentId, scopePath);
  let found: InputLabel | null = null;
  walkLabels(components, createScope(dataModel, functions), {
    enter(node) {
      if (found !== null || node.depth > MAX_COMPONENT_DEPTH) return false;
      if (node.key !== target) return true;
      found = { prefix: node.prefix, prefixParts: node.prefixParts, label: slotLabel(node.def, "value", node.scope, node.caption, node.question) };
      return false;
    },
    instances({ owner, template }) {
      if (found !== null) return [];
      // Only the item that holds (or is) the target scope can contain the target.
      const list = templateList(template, owner.scope);
      const below = list.path === "/" ? "/" : `${list.path}/`;
      if (!scopePath.startsWith(below)) return [];
      const segment = scopePath.slice(below.length).split("/")[0]!;
      const index = /^(0|[1-9]\d*)$/.test(segment) ? Number(segment) : -1;
      if (index < 0 || index >= list.length) return [];
      const path = childPointer(list.path, index);
      return [{ path, index, scope: itemScope(owner.scope, path, index) }];
    },
  });
  return found;
}
