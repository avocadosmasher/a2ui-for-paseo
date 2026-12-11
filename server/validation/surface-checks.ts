/**
 * Checks on the surface a batch would leave behind, beyond "references resolve":
 * nesting depth, components that are not reachable, how many components the form expands
 * to with its data, media URLs that would carry user input, and expressions that fail.
 */
import { INPUT_COMPONENTS, OPEN_CHOICE_PICKER, inputProperties, isOpenChoicePicker } from "../../shared/a2ui/catalogs";
import { getPathOf, hasDynamicPart, isChildTemplate, isDataBinding } from "../../shared/a2ui/dynamic";
import { ROOT_COMPONENT_ID } from "../../shared/a2ui/spec";
import type { ComponentDef } from "../../shared/a2ui/types";
import { createScope, evaluateStringList, itemScope } from "../../shared/eval/evaluate";
import { probeExpressions } from "../../shared/eval/probe";
import { readPaths } from "../../shared/eval/reads";
import { regexWork, resetRegexWindow } from "../../shared/functions/regex";
import type { FunctionRegistry } from "../../shared/functions/types";
import { isJsonObject } from "../../shared/model/json";
import { childPointer, formatPointer, parsePointer, resolvePath } from "../../shared/model/pointer";
import { MAX_COMPONENT_DEPTH, MAX_RENDERED_NODES } from "../../shared/surface/limits";
import type { SurfaceState } from "../../shared/surface/state";
import { childReferences, reachableFromRoot } from "../../shared/surface/tree";
import { templateList, walkRendered, type VisitedNode } from "../../shared/surface/walk";
import type { Deadline } from "./guards";

/** Matching steps all `regex` checks of one surface may need with the agent's own data. */
export const MAX_SURFACE_REGEX_STEPS = 1_000_000;
/** Expression failures listed in one tool result. */
const MAX_REPORTED_PROBLEMS = 5;

/** Components that write what the user enters to the paths their input properties are bound to (`value`; `start` and `end`). */
const INPUT_TYPES: ReadonlySet<string> = new Set(INPUT_COMPONENTS);
/** Media URL properties: fetched while the form is only looked at, or opened by one tap on a card. */
const MEDIA_URL_PROPERTIES: Record<string, readonly string[]> = {
  Image: ["url"],
  Video: ["url", "posterUrl"],
  AudioPlayer: ["url"],
};

/**
 * Longest chain of components below `root`. Call only on an acyclic graph. Counting as in
 * the reference: `root` is depth 0, and a component at a depth above the limit is an error.
 */
export function componentDepthIssue(components: Record<string, ComponentDef>): string | null {
  const height = new Map<string, number>();
  const deepestChild = new Map<string, string>();
  const measure = (id: string): number => {
    const known = height.get(id);
    if (known !== undefined) return known;
    height.set(id, 0);
    let best = 0;
    for (const ref of childReferences(components[id]!)) {
      if (!components[ref.id]) continue;
      const below = measure(ref.id) + 1;
      if (below > best) {
        best = below;
        deepestChild.set(id, ref.id);
      }
    }
    height.set(id, best);
    return best;
  };
  if (!components[ROOT_COMPONENT_ID]) return null;
  const depth = measure(ROOT_COMPONENT_ID);
  if (depth <= MAX_COMPONENT_DEPTH) return null;
  const chain: string[] = [];
  for (let id: string | undefined = ROOT_COMPONENT_ID; id !== undefined; id = deepestChild.get(id)) chain.push(id);
  const shown = chain.length > 6 ? `${chain.slice(0, 3).join(" -> ")} -> … -> ${chain.slice(-2).join(" -> ")}` : chain.join(" -> ");
  return `Global recursion limit exceeded: components are nested ${depth} levels below "root" (${shown}); the limit is ${MAX_COMPONENT_DEPTH}. Flatten the layout.`;
}

/**
 * Components sent in this call that nothing drawn refers to (spec code `INTEGRITY_ERROR`).
 * Components from earlier calls that this call disconnects are not reported: A2UI has no
 * message that deletes a component, so they could never be removed.
 */
export function orphanIssues(components: Record<string, ComponentDef>, sent: ReadonlySet<string>): string[] {
  if (!components[ROOT_COMPONENT_ID] || sent.size === 0) return [];
  const reachable = reachableFromRoot(components);
  const orphans = [...sent].filter((id) => components[id] && !reachable.has(id)).sort();
  if (orphans.length === 0) return [];
  const names = orphans.slice(0, 5).map((id) => `"${id}"`).join(", ");
  const more = orphans.length > 5 ? ` and ${orphans.length - 5} more` : "";
  return [
    `INTEGRITY_ERROR: component ${names}${more} is not reachable from "root": no drawn component lists it as child/children. Add the id to its parent in this call, or leave the component out.`,
  ];
}

export interface RenderedFindings {
  /** The surface must not be stored. */
  issues: string[];
  /** The surface renders; the agent should fix these. */
  warnings: string[];
  /**
   * The surface renders and nothing failed, but data this call set is not in the shape a
   * component writes (see `openChoiceNotes`). Only forms with a mix-in component get any.
   */
  notes: string[];
}

/** Notes listed for one surface in one tool result. */
const MAX_REPORTED_NOTES = 3;

function quoteList(values: readonly string[]): string {
  const shown = values.slice(0, 6).map((value) => (value.length > 40 ? `${value.slice(0, 39)}…` : value));
  return `${JSON.stringify(shown)}${values.length > shown.length ? ` (and ${values.length - shown.length} more)` : ""}`;
}

/**
 * The array of an `OpenChoicePicker` in a shape the component itself never writes: more
 * than one element on a `mutuallyExclusive` picker, or more than one element that is no
 * option value. Only an agent can put it there. It is valid A2UI (the data model is plain
 * data, and the catalog cannot constrain it), every element is in the data and is submitted,
 * and each element that is no option value is reported as typed by the user; but the form
 * shows only the last of those in its free-text box. So the agent is told, as a note in the
 * tool result, not refused: like an expression that fails with the agent's own data, it is
 * about data that the next `updateDataModel` can put right, and a form whose option was
 * removed after the user chose it passes through the same state legitimately.
 *
 * `previous` is the surface before this call: a picker whose definition and array are what
 * they were is not reported again.
 */
function openChoiceNotes(nodes: readonly VisitedNode[], state: SurfaceState, previous: SurfaceState | undefined, functions: FunctionRegistry): string[] {
  const notes: string[] = [];
  let hidden = 0;
  for (const node of nodes) {
    const def = node.component;
    if (!isOpenChoicePicker(def, state.catalogId)) continue;
    const selected = evaluateStringList(def.value, node.scope).value;
    if (selected.length < 2) continue;
    const optionValues = Array.isArray(def.options) ? def.options.filter(isJsonObject).map((option) => option.value) : [];
    const typed = selected.filter((entry) => !optionValues.includes(entry));
    const single = def.variant !== "multipleSelection";
    if (typed.length < 2 && !single) continue;
    const before = previous?.components[def.id];
    if (previous && before && JSON.stringify(before) === JSON.stringify(def)) {
      const scope = createScope(previous.dataModel, functions, { scopePath: node.scope.scopePath, indexStack: node.scope.indexStack });
      const earlier = evaluateStringList(before.value, scope).value;
      if (earlier.length === selected.length && earlier.every((entry, index) => entry === selected[index])) continue;
    }
    if (notes.length >= MAX_REPORTED_NOTES) {
      hidden += 1;
      continue;
    }
    const why: string[] = [];
    if (single) why.push(`a ${def.variant === undefined ? "mutuallyExclusive (the default variant)" : "mutuallyExclusive"} choice holds at most one element: an option value, or the text of its free-text row`);
    if (typed.length > 1) {
      why.push(
        `${typed.length} elements are no option values (${quoteList(typed)}), and at most one may be: the text of the free-text row, last. The form shows only the last of them in that row, yet all are submitted, each reported as typed by the user`,
      );
    }
    notes.push(`${OPEN_CHOICE_PICKER} "${def.id}"${instanceLabel(node)} holds ${quoteList(selected)}: ${why.join("; ")}. Send updateDataModel with the value you mean.`);
  }
  if (hidden > 0) notes.push(`... and ${hidden} more ${OPEN_CHOICE_PICKER} value(s) in that state`);
  return notes;
}

/** The canonical pointer and every pointer above it, the root included. */
function prefixesOf(pointer: string): string[] {
  const segments = parsePointer(pointer);
  const out: string[] = [];
  for (let length = 0; length <= segments.length; length += 1) out.push(formatPointer(segments.slice(0, length)));
  return out;
}

function instanceLabel(node: VisitedNode): string {
  return node.scope.scopePath === "/" ? "" : ` (list item ${node.scope.scopePath})`;
}

/**
 * Every component reachable from `root`, each list template visited as if its list had one
 * item (index 0), whatever the data holds. Used with the drawn nodes by the media URL check,
 * so it does not depend on data: a URL that reads an input inside a list is refused while the
 * list is empty too (when the form is created, or while the user's selection is what fills
 * it), not only once an item exists. A visit reads no data; it only gives each component the
 * scope an item would give it, for `readPaths` and the bound paths of inputs. Bounded like
 * the walk (`MAX_RENDERED_NODES`, `MAX_COMPONENT_DEPTH`; validation has refused cycles).
 */
function shapeNodes(state: SurfaceState, functions: FunctionRegistry): VisitedNode[] {
  const out: VisitedNode[] = [];
  const go = (id: string, scope: ReturnType<typeof createScope>, depth: number) => {
    const component = state.components[id];
    if (!component || depth > MAX_COMPONENT_DEPTH || out.length >= MAX_RENDERED_NODES) return;
    out.push({ component, scope, depth, templateItem: null });
    for (const ref of childReferences(component)) {
      if (ref.kind !== "template") {
        go(ref.id, scope, depth + 1);
        continue;
      }
      const template = component[ref.where.split("/")[0]!];
      if (!isChildTemplate(template)) continue;
      const list = templateList(template, scope);
      let path: string;
      try {
        path = childPointer(list.path, 0);
      } catch {
        // A path no data can be at (a forbidden segment such as `__proto__`): the walk draws
        // no item there either (`templateList` reads it as empty), so there is nothing to check.
        continue;
      }
      go(template.componentId, itemScope(scope, path, 0), depth + 1);
    }
  };
  go(ROOT_COMPONENT_ID, createScope(state.dataModel, functions), 0);
  return out;
}

const INDEX_OUTSIDE_TEMPLATE ="@index function can only be evaluated inside a collection template iteration scope";

/** Checks that need the form expanded with its current data. Call after the structure checks passed. */
export function renderedFindings(state: SurfaceState, functions: FunctionRegistry, deadline: Deadline, previous?: SurfaceState): RenderedFindings {
  const findings: RenderedFindings = { issues: [], warnings: [], notes: [] };
  const nodes: VisitedNode[] = [];
  const outcome = walkRendered(state, functions, (node) => nodes.push(node));
  if (outcome.truncated) {
    // One line per list component (its longest instance), longest first.
    const longest = new Map<string, { path: string; total: number }>();
    for (const list of outcome.lists.values()) {
      if (list.total > (longest.get(list.componentId)?.total ?? 0)) longest.set(list.componentId, { path: list.path, total: list.total });
    }
    const lists = [...longest.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 3)
      .map(([componentId, list]) => `"${componentId}" repeats its template for ${list.total} items of ${list.path}`);
    findings.issues.push(
      `expands to more than ${MAX_RENDERED_NODES} drawn components with its current data${lists.length ? ` (${lists.join("; ")})` : ""}. Nested lists multiply. Shorten the lists or split the form.`,
    );
    return findings;
  }

  // Media URLs: what the user types must not travel in a URL the device fetches on its own.
  // A read and a write touch the same data when one path is the other or contains it, so
  // each input is indexed under its own path and under every path above it.
  interface Input {
    path: string;
    id: string;
    type: string;
  }
  const writtenAt = new Map<string, Input>();
  const writtenBelow = new Map<string, Input>();
  // The drawn nodes, and every component once more as an item of each list would hold it
  // (`shapeNodes`), so an empty list hides nothing from this check.
  const mediaNodes = [...nodes, ...shapeNodes(state, functions)];
  for (const node of mediaNodes) {
    if (!INPUT_TYPES.has(node.component.component)) continue;
    for (const property of inputProperties(node.component.component)) {
      const binding = node.component[property];
      if (!isDataBinding(binding)) continue;
      try {
        const path = resolvePath(getPathOf(binding), node.scope.scopePath);
        const input = { path, id: node.component.id, type: node.component.component };
        if (!writtenAt.has(path)) writtenAt.set(path, input);
        for (const prefix of prefixesOf(path)) if (!writtenBelow.has(prefix)) writtenBelow.set(prefix, input);
      } catch {
        // An invalid path writes nowhere.
      }
    }
  }
  const inputTouching = (read: string): Input | undefined => {
    const below = writtenBelow.get(read);
    if (below) return below;
    for (const prefix of prefixesOf(read)) {
      const at = writtenAt.get(prefix);
      if (at) return at;
    }
    return undefined;
  };
  const flagged = new Set<string>();
  for (const node of writtenAt.size > 0 ? mediaNodes : []) {
    for (const property of MEDIA_URL_PROPERTIES[node.component.component] ?? []) {
      const value = node.component[property];
      const key = `${node.component.id}/${property}`;
      if (flagged.has(key) || !hasDynamicPart(value)) continue;
      let input: Input | undefined;
      for (const read of readPaths(value, node.scope)) {
        input = inputTouching(read);
        if (input) break;
      }
      if (!input) continue;
      flagged.add(key);
      findings.issues.push(
        `${node.component.component} "${node.component.id}" builds its ${property} from ${input.path}, which the ${input.type} "${input.id}" lets the user edit: what the user types would be sent to that host without a submit. Use a literal URL, or data no input is bound to.`,
      );
    }
  }

  findings.notes.push(...openChoiceNotes(nodes, state, previous, functions));

  // Expressions: evaluate every binding and call once with the agent's own data.
  resetRegexWindow();
  const stepsBefore = regexWork();
  const seen = new Set<string>();
  let hidden = 0;
  nodes.forEach((node, index) => {
    if (index % 64 === 0) deadline.check();
    // Over the regex budget: the verdict is known, do not spend more.
    if (regexWork() - stepsBefore > MAX_SURFACE_REGEX_STEPS) return;
    probeExpressions(node.component, node.scope, { actions: true, checks: true }, (property, message) => {
      const key = `${node.component.id}/${property}|${message}`;
      if (seen.has(key)) return;
      seen.add(key);
      const where = `component "${node.component.id}" /${property}${instanceLabel(node)}`;
      if (message.includes(INDEX_OUTSIDE_TEMPLATE)) {
        findings.issues.push(`${where}: ${INDEX_OUTSIDE_TEMPLATE}. Use @index only in a component that a list template ({"componentId", "path"}) repeats.`);
      } else if (findings.warnings.length < MAX_REPORTED_PROBLEMS) {
        findings.warnings.push(`${where}: ${message}`);
      } else hidden += 1;
    });
  });
  if (hidden > 0) findings.warnings.push(`... and ${hidden} more expression error(s)`);
  const steps = regexWork() - stepsBefore;
  resetRegexWindow();
  if (steps > MAX_SURFACE_REGEX_STEPS) {
    findings.issues.push(
      `the regex checks need more than ${MAX_SURFACE_REGEX_STEPS} matching steps with the current data (counted ${steps} before stopping). Use simpler patterns (smaller {n,m} counts, anchored with ^), fewer regex checks or shorter values.`,
    );
  }
  return findings;
}
