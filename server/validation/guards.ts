/**
 * Cheap guards that run before any other validation. The agent's payload is untrusted, and
 * everything after this module walks it recursively, so nesting depth and size are checked
 * first, without recursion.
 */
import { isJsonObject } from "../../shared/model/json";

interface Frame {
  value: unknown;
  depth: number;
  key: string;
  parent: Frame | null;
}

export interface JsonMeasure {
  /** Deepest nesting found (the measured value itself is depth 0). */
  depth: number;
  /** Number of JSON values visited. */
  nodes: number;
  /** Where the depth limit was first exceeded, as a path below the measured value. */
  tooDeepAt: string | null;
  /** The node budget ran out before the walk finished. */
  tooLarge: boolean;
}

function pathOf(frame: Frame): string {
  const keys: string[] = [];
  for (let current: Frame | null = frame; current && current.parent; current = current.parent) keys.push(current.key);
  keys.reverse();
  // Deep paths are long; the first segments locate the component, the rest is repetition.
  return keys.length > 8 ? `/${keys.slice(0, 8).join("/")}/…` : `/${keys.join("/")}`;
}

/**
 * Measures a JSON value iteratively. Counting follows the official reference
 * (`validateRecursionAndPaths`): the value is depth 0, each array element and object member
 * is one deeper, and a value at a depth above `maxDepth` is an error (primitives included).
 */
export function measureJson(value: unknown, maxDepth: number, maxNodes: number): JsonMeasure {
  const measure: JsonMeasure = { depth: 0, nodes: 0, tooDeepAt: null, tooLarge: false };
  const stack: Frame[] = [{ value, depth: 0, key: "", parent: null }];
  while (stack.length > 0) {
    const frame = stack.pop()!;
    measure.nodes += 1;
    if (measure.nodes > maxNodes) {
      measure.tooLarge = true;
      return measure;
    }
    if (frame.depth > measure.depth) measure.depth = frame.depth;
    if (frame.depth > maxDepth) {
      measure.tooDeepAt = pathOf(frame);
      return measure;
    }
    const current = frame.value;
    if (Array.isArray(current)) {
      for (let i = current.length - 1; i >= 0; i -= 1) stack.push({ value: current[i], depth: frame.depth + 1, key: String(i), parent: frame });
    } else if (isJsonObject(current)) {
      const keys = Object.keys(current);
      for (let i = keys.length - 1; i >= 0; i -= 1) stack.push({ value: current[keys[i]!], depth: frame.depth + 1, key: keys[i]!, parent: frame });
    }
  }
  return measure;
}

/** Thrown when validation runs out of time; turned into one issue by `validateBatch`. */
export class ValidationTimeout extends Error {}

/**
 * Wall-clock backstop. Validation is linear in the payload and the size guards above keep
 * it to milliseconds; this only makes sure that a mistake in that reasoning cannot block
 * the plugin process (one thread serves every agent and every device).
 */
export class Deadline {
  private readonly end: number;
  constructor(readonly limitMs: number) {
    this.end = Date.now() + limitMs;
  }
  check(): void {
    if (Date.now() > this.end) throw new ValidationTimeout(`validation took longer than ${this.limitMs} ms`);
  }
}
