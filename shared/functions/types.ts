import type { JsonValue } from "../model/json";

/** Catalog `returnType` metadata. */
export type FunctionReturnType =
  | "string"
  | "number"
  | "boolean"
  | "array"
  | "object"
  | "validationResult"
  | "any"
  | "void";

/** What a function sees while it runs. */
export interface FunctionScope {
  dataModel: JsonValue;
  /** JSON Pointer of the current collection item (`/` at the root). */
  scopePath: string;
  /** Template iteration indices, innermost last. */
  indexStack: readonly number[];
  /** True only while running a user-triggered action (spec: `requiresUserActivation`). */
  userActivated: boolean;
  /** Nesting depth of function calls, for the recursion limit. */
  depth: number;
  functions: FunctionRegistry;
}

/**
 * A renderer-side catalog function. `args` arrive already resolved: bindings are read and
 * nested calls are evaluated. Throw `ExpressionError` for invalid arguments.
 */
export interface A2uiFunction {
  name: string;
  returnType: FunctionReturnType;
  requiresUserActivation?: boolean;
  /**
   * Static check of the arguments exactly as the agent wrote them (before bindings and
   * nested calls are resolved). Called when a surface is validated; look only at literal
   * values and return a message the agent can act on, or null. Runtime checks stay in `execute`.
   */
  checkArgs?(args: Record<string, unknown>): string | null;
  execute(args: Record<string, unknown>, scope: FunctionScope): unknown;
}

export type FunctionRegistry = ReadonlyMap<string, A2uiFunction>;
