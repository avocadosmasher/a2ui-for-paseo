/** Evaluation failed (spec code `EXPRESSION_ERROR`). The binding resolves to `null`. */
export class ExpressionError extends Error {
  readonly category = "ExpressionError";
}

/** A `formatString` template could not be parsed. */
export class ParseError extends Error {
  readonly category = "ParseError";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
