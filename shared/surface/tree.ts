/** Structural helpers over the adjacency-list component map. */
import { PASEO_CHILD_REFERENCE_PROPERTIES } from "../a2ui/catalogs";
import { isChildTemplate } from "../a2ui/dynamic";
import { CHILD_REFERENCE_PROPERTIES, ROOT_COMPONENT_ID, type BasicComponentName } from "../a2ui/spec";
import type { ComponentDef } from "../a2ui/types";
import { isJsonObject } from "../model/json";

export interface ChildReference {
  /** JSON-pointer-like location of the reference inside the component, e.g. `children/2`. */
  where: string;
  id: string;
  kind: "single" | "list" | "template";
}

/** Every component id referenced by `component`. */
export function childReferences(component: ComponentDef): ChildReference[] {
  const type = component.component;
  const spec =
    CHILD_REFERENCE_PROPERTIES[type as BasicComponentName] ??
    (Object.prototype.hasOwnProperty.call(PASEO_CHILD_REFERENCE_PROPERTIES, type) ? PASEO_CHILD_REFERENCE_PROPERTIES[type] : undefined) ?? {
      single: ["child"],
      list: ["children"],
    };
  const refs: ChildReference[] = [];
  for (const prop of spec.single ?? []) {
    const value = component[prop];
    if (typeof value === "string") refs.push({ where: prop, id: value, kind: "single" });
  }
  for (const prop of spec.list ?? []) {
    const value = component[prop];
    if (Array.isArray(value)) {
      value.forEach((id, index) => {
        if (typeof id === "string") refs.push({ where: `${prop}/${index}`, id, kind: "list" });
      });
    } else if (isChildTemplate(value)) {
      refs.push({ where: `${prop}/componentId`, id: value.componentId, kind: "template" });
    }
  }
  if (spec.tabs && Array.isArray(component.tabs)) {
    component.tabs.forEach((tab, index) => {
      if (isJsonObject(tab) && typeof tab.child === "string") {
        refs.push({ where: `tabs/${index}/child`, id: tab.child, kind: "single" });
      }
    });
  }
  return refs;
}

export interface DanglingReference {
  componentId: string;
  where: string;
  missingId: string;
}

export function findDanglingReferences(components: Record<string, ComponentDef>): DanglingReference[] {
  const out: DanglingReference[] = [];
  for (const component of Object.values(components)) {
    for (const ref of childReferences(component)) {
      if (!components[ref.id]) out.push({ componentId: component.id, where: ref.where, missingId: ref.id });
    }
  }
  return out;
}

/** Returns one cycle (as a list of ids) if the reference graph has any. */
export function findCycle(components: Record<string, ComponentDef>): string[] | null {
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    const mark = state.get(id);
    if (mark === "done") return null;
    if (mark === "visiting") return [...stack.slice(stack.indexOf(id)), id];
    const component = components[id];
    if (!component) return null;
    state.set(id, "visiting");
    stack.push(id);
    for (const ref of childReferences(component)) {
      const cycle = visit(ref.id);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(id, "done");
    return null;
  };
  for (const id of Object.keys(components)) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return null;
}

/** Ids reachable from `root` (each id once; cycles are cut). */
export function reachableFromRoot(components: Record<string, ComponentDef>): Set<string> {
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    const component = components[id];
    if (!component) return;
    seen.add(id);
    for (const ref of childReferences(component)) walk(ref.id);
  };
  walk(ROOT_COMPONENT_ID);
  return seen;
}
