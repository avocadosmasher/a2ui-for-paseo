/**
 * Size limits of a surface, shared by the server (validation, walks) and every client
 * (rendering), so both sides stop at the same place.
 */

/**
 * JSON nesting limit of one message, counted from the message object (depth 0), and of the
 * stored data model, counted from its root. Same value and counting as the official
 * reference (`MAX_GLOBAL_DEPTH`) and the conformance cases
 * `test_v10_nested_function_calls_at_global_depth_limit` / `..._past_global_depth_error`.
 */
export const MAX_JSON_DEPTH = 50;

/**
 * Component nesting limit: `root` is depth 0 and a component at depth 51 is an error
 * (conformance: `test_v10_component_nesting_depth_one_past_limit_error`). The client stops
 * drawing below the same depth and shows a placeholder there.
 */
export const MAX_COMPONENT_DEPTH = 50;

/**
 * Components drawn for one surface after list templates are expanded. Validation refuses a
 * form above it, the server-side walks (answer summary, change tracking) and the client
 * renderer stop at it.
 */
export const MAX_RENDERED_NODES = 2000;

/** Bytes of JSON one tool call may carry (several surfaces of at most one row each). */
export const MAX_BATCH_BYTES = 256 * 1024;
