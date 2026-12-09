/**
 * Visits the rendered component tree in display order, expanding list templates into one
 * instance per data item with the item's collection scope. Mirrors what the client draws:
 * the client reads the same walk (`renderPlan`) to decide how much of an oversized form it
 * draws, so the server and every device stop at the same node.
 */
import { isChildTemplate } from "../a2ui/dynamic";
import { ROOT_COMPONENT_ID } from "../a2ui/spec";
import type { ComponentDef } from "../a2ui/types";
import type { JsonValue } from "../model/json";
import { childPointer, getAt, resolvePath } from "../model/pointer";
import { createScope, itemScope } from "../eval/evaluate";
import type { FunctionRegistry, FunctionScope } from "../functions/types";
import { MAX_COMPONENT_DEPTH, MAX_RENDERED_NODES } from "./limits";
import { childReferences } from "./tree";
import type { SurfaceState } from "./state";

export interface VisitedNode {
  component: ComponentDef;
  scope: FunctionScope;
  depth: number;
  /** Set on the first node of each template instance. */
  templateItem: { index: number; path: string } | null;
}

/** One expanded template list. */
export interface WalkedList {
  componentId: string;
  /** Absolute data path of the array. */
  path: string;
  /** Instances the walk entered. */
  shown: number;
  /** Items in the array. */
  total: number;
}

export interface WalkOutcome {
  visited: number;
  /** Something was left out: the node limit or the depth limit was reached. */
  truncated: boolean;
  /** Template lists by `listKey`. A list the walk never reached has no entry. */
  lists: Map<string, WalkedList>;
}

/** Key of one drawn template list: the list component, its scope and the property. */
export function listKey(componentId: string, scopePath: string, prop: string): string {
  return `${componentId}@${scopePath}#${prop}`;
}

/** Absolute path and length of the array a template repeats over (0 when it is not an array). */
export function templateList(template: { path: string }, scope: FunctionScope): { path: string; length: number } {
  let path: string;
  try {
    path = resolvePath(template.path, scope.scopePath);
  } catch {
    return { path: template.path, length: 0 };
  }
  const list = getAt(scope.dataModel, path);
  return { path, length: Array.isArray(list) ? list.length : 0 };
}

/**
 * Resolves the instances of a template ChildList: one scope per array element, at most
 * `limit` of them (so a huge array does not allocate a scope per element).
 */
export function templateInstances(
  template: { componentId: string; path: string },
  scope: FunctionScope,
  limit = Number.POSITIVE_INFINITY,
): { path: string; index: number; scope: FunctionScope }[] {
  const list = templateList(template, scope);
  const count = Math.min(list.length, Math.max(0, limit));
  const out: { path: string; index: number; scope: FunctionScope }[] = [];
  for (let index = 0; index < count; index += 1) {
    const path = childPointer(list.path, index);
    out.push({ path, index, scope: itemScope(scope, path, index) });
  }
  return out;
}

/** The walk over a component map and data model (the row has no `SurfaceState`). */
export function walkTree(
  components: Record<string, ComponentDef>,
  dataModel: JsonValue,
  functions: FunctionRegistry,
  visit: (node: VisitedNode) => void,
  maxNodes = MAX_RENDERED_NODES,
): WalkOutcome {
  const outcome: WalkOutcome = { visited: 0, truncated: false, lists: new Map() };
  const stack = new Set<string>();
  const go = (id: string, scope: FunctionScope, depth: number, templateItem: VisitedNode["templateItem"]) => {
    const component = components[id];
    if (!component || stack.has(id)) return;
    if (outcome.visited >= maxNodes || depth > MAX_COMPONENT_DEPTH) {
      outcome.truncated = true;
      return;
    }
    outcome.visited += 1;
    visit({ component, scope, depth, templateItem });
    stack.add(id);
    for (const ref of childReferences(component)) {
      if (ref.kind === "template") {
        const prop = ref.where.split("/")[0]!;
        const template = component[prop];
        if (!isChildTemplate(template)) continue;
        const list = templateList(template, scope);
        let shown = 0;
        for (const instance of templateInstances(template, scope, maxNodes - outcome.visited)) {
          if (outcome.visited >= maxNodes) break;
          go(template.componentId, instance.scope, depth + 1, { index: instance.index, path: instance.path });
          shown += 1;
        }
        if (shown < list.length) outcome.truncated = true;
        outcome.lists.set(listKey(id, scope.scopePath, prop), { componentId: id, path: list.path, shown, total: list.length });
      } else {
        go(ref.id, scope, depth + 1, null);
      }
    }
    stack.delete(id);
  };
  go(ROOT_COMPONENT_ID, createScope(dataModel, functions), 0, null);
  return outcome;
}

/**
 * How much of a form is drawn: the walk above with the shared limit, computed once per
 * component map and data model (the client asks on every render). A form within the limit
 * is drawn whole. In a larger one, each template list draws the instances the walk reached,
 * so no device builds more than the limit. The server refuses such a form when the agent
 * sends it; this covers rows that are already stored and data that grew afterwards.
 */
const plans = new WeakMap<object, { dataModel: JsonValue; plan: WalkOutcome }>();

export function renderPlan(components: Record<string, ComponentDef>, dataModel: JsonValue, functions: FunctionRegistry): WalkOutcome {
  const cached = plans.get(components);
  if (cached && cached.dataModel === dataModel) return cached.plan;
  const plan = walkTree(components, dataModel, functions, () => undefined, MAX_RENDERED_NODES);
  plans.set(components, { dataModel, plan });
  return plan;
}

/** How many of the `total` instances of the template list `prop` of `ownerId` are drawn in `scopePath`. */
export function instancesToDraw(plan: WalkOutcome, ownerId: string, scopePath: string, total: number, prop = "children"): number {
  if (!plan.truncated) return total;
  return Math.min(total, plan.lists.get(listKey(ownerId, scopePath, prop))?.shown ?? 0);
}

export function walkRendered(
  state: SurfaceState,
  functions: FunctionRegistry,
  visit: (node: VisitedNode) => void,
  maxNodes = MAX_RENDERED_NODES,
): WalkOutcome {
  return walkTree(state.components, state.dataModel, functions, visit, maxNodes);
}
