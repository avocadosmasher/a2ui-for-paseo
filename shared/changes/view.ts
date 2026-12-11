/**
 * A "view" is everything a user can read on a surface at one moment: one display text per
 * slot of every drawn component (list templates expanded per item), plus the layout (which
 * components are drawn where), the item count of every template list, and what the drawn
 * components do when used (`action`, `@checks`).
 *
 * The server computes the view before and after an agent update and compares them
 * (`./diff.ts`). Nothing here is stored: a view is always recomputed from a surface state,
 * so both sides of a comparison hold the full texts.
 */
import { inputProperties } from "../a2ui/catalogs";
import { CHECKS_KEY } from "../a2ui/spec";
import { createScope } from "../eval/evaluate";
import type { FunctionRegistry } from "../functions/types";
import type { JsonValue } from "../model/json";
import { resolvePath, setAt } from "../model/pointer";
import { MAX_RENDERED_NODES } from "../surface/limits";
import type { SurfaceState } from "../surface/state";
import { makeLabel, type Label, type Shown } from "../i18n/text";
import { templateInstances } from "../surface/walk";
import { boundDataPath, displayValue, isMasked } from "./display";
import { stableJson } from "./hash";
import { nodeKey, slotKey } from "./keys";
import { headingOf, humanizeId, ownName, slotLabelPart, walkLabels } from "./labels";
import { slotPaths } from "./slots";

export { humanizeId } from "./labels";

const MAX_NODES = MAX_RENDERED_NODES;

export interface ViewSlot {
  key: string;
  node: string;
  componentId: string;
  scopePath: string;
  propPath: string;
  /** Human name of the value for change lines, e.g. `Price` or `CSV export › Memo`. */
  label: Label;
  /** What to show or store (the `hidden` token for obscured inputs, `empty` when blank). */
  shown: Shown;
  /** The canonical display text, in full. Compared as text and never stored. */
  text: string;
  /** Absolute data path when the slot is a plain `@path` binding. */
  path: string | null;
  /**
   * The slot is one of the component's input properties (`inputProperties`: an input's
   * `value`, a `DateRangeInput`'s `start` and `end`): with a `path`, the user edits it.
   */
  input: boolean;
  /** Template lists this slot sits inside (outermost first). */
  lists: readonly string[];
}

export interface ViewNode {
  componentId: string;
  scopePath: string;
  /** Component type and position; a different signature means the layout changed. */
  signature: string;
  lists: readonly string[];
}

export interface ViewList {
  /** The drawn component that holds the template, and the template property. */
  componentId: string;
  scopePath: string;
  prop: string;
  /** Absolute data path of the list. */
  path: string;
  label: string;
  count: number;
  lists: readonly string[];
}

/** What a component does when used, as the agent wrote it (not a displayed value). */
export interface ViewBehaviour {
  /** Name for notices: the component's label, else the first text inside it. */
  label: string;
  /** Stable JSON of `action` (event name, context, function call); empty when there is none. */
  action: string;
  /** Stable JSON of `@checks`; empty when there are none. */
  checks: string;
}

export interface View {
  slots: Map<string, ViewSlot>;
  nodes: Map<string, ViewNode>;
  /** Template lists by key `<nodeKey>#<prop>`. */
  lists: Map<string, ViewList>;
  /** Actions and checks of the drawn components, by component id. */
  behaviours: Map<string, ViewBehaviour>;
  /** More components are drawn than are tracked (`MAX_NODES`); the rest is unknown. */
  truncated: boolean;
}

/**
 * The names (`label`) come from the label walk in `./labels.ts`, which the client reads too.
 */
export function computeView(state: SurfaceState, functions: FunctionRegistry): View {
  const view: View = { slots: new Map(), nodes: new Map(), lists: new Map(), behaviours: new Map(), truncated: false };
  let count = 0;

  walkLabels(state.components, createScope(state.dataModel, functions), {
    enter({ id, def, scope, key, parent, index, caption, lists, prefixParts, question }) {
      if (count >= MAX_NODES) {
        view.truncated = true;
        return false;
      }
      count += 1;
      // An obscured field that starts showing its text (or one that starts hiding it) is a
      // change of the form to review, like a component of another type.
      const signature = `${def.component}|${parent}|${index}${isMasked(def, "value") ? "|obscured" : ""}`;
      view.nodes.set(key, { componentId: id, scopePath: scope.scopePath, signature, lists });
      // The definition is the same for every drawn instance of a component: record it once.
      if (!view.behaviours.has(id) && (def.action !== undefined || def[CHECKS_KEY] !== undefined)) {
        view.behaviours.set(id, {
          label: ownName(def, scope) || headingOf(state.components, id, scope) || humanizeId(id),
          action: def.action === undefined ? "" : stableJson(def.action),
          checks: def[CHECKS_KEY] === undefined ? "" : stableJson(def[CHECKS_KEY]),
        });
      }

      for (const propPath of slotPaths(def)) {
        const { text, shown } = displayValue(def, propPath, scope);
        const raw = propPath.includes("/") ? undefined : def[propPath];
        const slot: ViewSlot = {
          key: slotKey(key, propPath),
          node: key,
          componentId: id,
          scopePath: scope.scopePath,
          propPath,
          label: makeLabel([...prefixParts, slotLabelPart(def, propPath, scope, caption, question)]),
          shown,
          text,
          path: boundDataPath(raw, scope.scopePath),
          input: inputProperties(def.component).includes(propPath),
          lists,
        };
        view.slots.set(slot.key, slot);
      }
      return true;
    },
    instances({ owner, prop, key, template }) {
      const instances = templateInstances(template, owner.scope);
      view.lists.set(key, {
        componentId: owner.id,
        scopePath: owner.scope.scopePath,
        prop,
        path: resolvePath(template.path, owner.scope.scopePath),
        label: ownName(owner.def, owner.scope) || humanizeId(owner.def.id),
        count: instances.length,
        lists: owner.lists,
      });
      return instances;
    },
  });
  return view;
}

/**
 * The view with every drawn instance moved to where its list item is now. `mapScope` maps a
 * collection scope or data path of the old data to the new one, or returns null when its
 * item is gone (or cannot be told apart). Used on the "before" view when the agent replaced
 * a list, so that values are compared item by item and not position by position.
 */
export function rebaseView(view: View, mapScope: (path: string) => string | null): View {
  const out: View = { slots: new Map(), nodes: new Map(), lists: new Map(), behaviours: view.behaviours, truncated: view.truncated };
  const scopes = new Map<string, string | null>();
  const scopeOf = (path: string) => {
    if (!scopes.has(path)) scopes.set(path, path === "/" ? "/" : mapScope(path));
    return scopes.get(path)!;
  };
  const listKeys = new Map<string, string>();
  for (const [key, list] of view.lists) {
    const scopePath = scopeOf(list.scopePath);
    if (scopePath !== null) listKeys.set(key, slotKey(nodeKey(list.componentId, scopePath), list.prop));
  }
  // A list whose own scope is gone has no counterpart: whatever sat in it has none either.
  const mapLists = (lists: readonly string[]) => lists.map((key) => listKeys.get(key) ?? key);
  for (const [key, list] of view.lists) {
    const moved = listKeys.get(key);
    if (moved === undefined) continue;
    const scopePath = scopeOf(list.scopePath)!;
    out.lists.set(moved, { ...list, scopePath, path: mapScope(list.path) ?? list.path, lists: mapLists(list.lists) });
  }
  for (const node of view.nodes.values()) {
    const scopePath = scopeOf(node.scopePath);
    if (scopePath === null) continue;
    out.nodes.set(nodeKey(node.componentId, scopePath), { ...node, scopePath, lists: mapLists(node.lists) });
  }
  for (const slot of view.slots.values()) {
    const scopePath = scopeOf(slot.scopePath);
    if (scopePath === null) continue;
    const node = nodeKey(slot.componentId, scopePath);
    const key = slotKey(node, slot.propPath);
    const path = slot.path === null ? null : mapScope(slot.path);
    out.slots.set(key, { ...slot, key, node, scopePath, path, lists: mapLists(slot.lists) });
  }
  return out;
}

/**
 * The text slot `slot` would show if the data at `path` were `value` (used to describe both
 * sides of a conflict the way the component would draw them).
 */
export function slotTextWith(
  state: SurfaceState,
  functions: FunctionRegistry,
  slot: Pick<ViewSlot, "componentId" | "scopePath" | "propPath">,
  path: string,
  value: JsonValue | undefined,
): Shown {
  const def = state.components[slot.componentId];
  if (!def) return "";
  let model = state.dataModel;
  try {
    model = setAt(state.dataModel, path, value ?? null);
  } catch {
    // Keep the current model; the text then describes the current value.
  }
  const scope = createScope(model, functions, { scopePath: slot.scopePath });
  return displayValue(def, slot.propPath, scope).shown;
}

/** The first slot bound directly to the data path `path` (an input property, usually). */
export function slotForPath(view: View, path: string): ViewSlot | null {
  let fallback: ViewSlot | null = null;
  for (const slot of view.slots.values()) {
    if (slot.path !== path) continue;
    if (slot.input) return slot;
    fallback ??= slot;
  }
  return fallback;
}

/** Data paths that an input writes to: the paths its input properties (`value`, or `start` and `end`) are bound to. */
export function inputPaths(view: View): Set<string> {
  const paths = new Set<string>();
  for (const slot of view.slots.values()) {
    if (slot.input && slot.path !== null) paths.add(slot.path);
  }
  return paths;
}
