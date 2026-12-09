import type { ComponentType } from "react";
import type { ComponentDef } from "../../shared/a2ui/types";
import type { FunctionScope } from "../../shared/functions/types";

/** Accessibility attributes from `@accessibility`, already evaluated. */
export interface A11y {
  label?: string;
  hint?: string;
}

/** Props every catalog component renderer receives. Shared state comes from `useRenderContext`. */
export interface ComponentProps {
  def: ComponentDef;
  scope: FunctionScope;
  a11y: A11y;
  /** Nesting depth, passed on to children. */
  depth: number;
}

export type ComponentRenderer = ComponentType<ComponentProps>;
