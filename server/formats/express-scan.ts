/**
 * A small scanner over A2UI Express source (lexical rules of the official `Express.g4`),
 * used for two things the official compiler does not give us:
 *
 * - where a variable is assigned (`memo = TextField(...)`), so that a compile error that
 *   names a component without a position is reported at its statement;
 * - how many positional arguments each function call has. The compiler maps positional
 *   arguments to the function's parameters in order and silently ignores the ones that are
 *   left over (`formatNumber($/n, 1, false, 9)` compiles without the 9), so a typo in the
 *   argument list changes the meaning without any error.
 *
 * It never throws: source the compiler accepted is well formed, and for anything else the
 * compiler's own error is reported first.
 */

interface Token {
  kind: "string" | "path" | "check" | "number" | "name" | "punct" | "open" | "close";
  text: string;
  line: number;
  column: number;
}

const OPEN_SENTINEL = /<a2ui(?:\s[^>]*)?>/iy;
const CLOSE_SENTINEL = /<\/a2ui\s*>/iy;

/** An `<a2ui>` or `</a2ui>` tag at `at` (the official compiler's sentinels), or null. */
function sentinelAt(source: string, at: number): { kind: "open" | "close"; end: number } | null {
  OPEN_SENTINEL.lastIndex = at;
  if (OPEN_SENTINEL.exec(source)) return { kind: "open", end: OPEN_SENTINEL.lastIndex };
  CLOSE_SENTINEL.lastIndex = at;
  if (CLOSE_SENTINEL.exec(source)) return { kind: "close", end: CLOSE_SENTINEL.lastIndex };
  return null;
}

/**
 * The tokens the official compiler reads: when the text has an `<a2ui>` tag (outside strings
 * and comments), only what stands inside `<a2ui>...</a2ui>` blocks; prose around them is not
 * the program (`stripSentinelTags` in the compiler). Otherwise all of it.
 */
function programTokens(tokens: Token[]): Token[] {
  if (!tokens.some((token) => token.kind === "open")) return tokens;
  const out: Token[] = [];
  let inside = false;
  for (const token of tokens) {
    if (token.kind === "open") inside = true;
    else if (token.kind === "close") inside = false;
    else if (inside) out.push(token);
  }
  return out;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let lineStart = 0;
  let i = 0;
  const push = (kind: Token["kind"], start: number, end: number, startLine: number, startColumn: number) => {
    tokens.push({ kind, text: source.slice(start, end), line: startLine, column: startColumn });
  };
  const advanceTo = (end: number) => {
    for (; i < end; i += 1) {
      if (source.charCodeAt(i) === 0x0a) {
        line += 1;
        lineStart = i + 1;
      }
    }
  };
  const isNameChar = (code: number) =>
    (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || code === 0x5f || code >= 0x80;
  while (i < source.length) {
    const char = source[i]!;
    const code = source.charCodeAt(i);
    const startLine = line;
    const startColumn = i - lineStart + 1;
    const sentinel = char === "<" ? sentinelAt(source, i) : null;
    if (sentinel) {
      push(sentinel.kind, i, sentinel.end, startLine, startColumn);
      advanceTo(sentinel.end);
    } else if (char === " " || char === "\t" || char === "\r" || char === "\n" || char === ";") {
      advanceTo(i + 1);
    } else if (char === "#" || source.startsWith("//", i) || source.startsWith("--", i)) {
      // A line comment (`--` too: the official lexer reads it as `//`). As there, it ends at
      // the line's end or at a closing </a2ui> tag on the same line.
      let end = source.indexOf("\n", i);
      if (end < 0) end = source.length;
      for (let j = i + (char === "#" ? 1 : 2); j < end; j += 1) {
        if (source[j] === "<" && sentinelAt(source, j)?.kind === "close") {
          end = j;
          break;
        }
      }
      advanceTo(end);
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      advanceTo(end < 0 ? source.length : end + 2);
    } else if (char === '"' || ((char === "r" || char === "R") && source[i + 1] === '"')) {
      const raw = char !== '"';
      const open = raw ? i + 1 : i;
      const triple = source.startsWith('"""', open);
      let end: number;
      if (triple) {
        end = open + 3;
        while (end < source.length && !source.startsWith('"""', end)) end += !raw && source[end] === "\\" ? 2 : 1;
        end = Math.min(source.length, end + 3);
      } else {
        end = open + 1;
        while (end < source.length && source[end] !== '"') end += !raw && source[end] === "\\" ? 2 : 1;
        end = Math.min(source.length, end + 1);
      }
      push("string", i, end, startLine, startColumn);
      advanceTo(end);
    } else if (char === "$") {
      let end = i + 1;
      while (end < source.length && /[A-Za-z0-9_/]/.test(source[end]!)) end += 1;
      push("path", i, end, startLine, startColumn);
      advanceTo(end);
    } else if (char === "?" || char === "@" || isNameChar(code)) {
      const digit = code >= 0x30 && code <= 0x39;
      let end = i + 1;
      if (digit) while (end < source.length && /[0-9.eE]/.test(source[end]!)) end += 1;
      else while (end < source.length && isNameChar(source.charCodeAt(end))) end += 1;
      push(digit ? "number" : char === "?" ? "check" : "name", i, end, startLine, startColumn);
      advanceTo(end);
    } else {
      push("punct", i, i + 1, startLine, startColumn);
      advanceTo(i + 1);
    }
  }
  return tokens;
}

export interface ScannedCall {
  /** Function, component or check name (without `?`). */
  name: string;
  /** Written as a `?name(...)` check. */
  check: boolean;
  /** Arguments written without `name=`. */
  positional: number;
  /** The first argument is a `$path`. */
  firstIsPath: boolean;
  line: number;
  column: number;
}

export interface ExpressScan {
  /** 1-based line of the first assignment to each variable. */
  definitions: Map<string, number>;
  calls: ScannedCall[];
}

interface Frame {
  call: ScannedCall | null;
  /** Tokens seen in the current argument. */
  argTokens: number;
  named: boolean;
}

export function scanExpress(source: string): ExpressScan {
  const tokens = programTokens(tokenize(source));
  const scan: ExpressScan = { definitions: new Map(), calls: [] };
  const stack: Frame[] = [];
  const endArgument = (frame: Frame) => {
    if (frame.call && frame.argTokens > 0 && !frame.named) frame.call.positional += 1;
    frame.argTokens = 0;
    frame.named = false;
  };
  tokens.forEach((token, index) => {
    const next = tokens[index + 1];
    const top = stack[stack.length - 1];
    if (stack.length === 0 && token.kind === "name" && next?.text === "=" && !scan.definitions.has(token.text)) {
      scan.definitions.set(token.text, token.line);
    }
    if (token.kind === "punct" && (token.text === "(" || token.text === "[" || token.text === "{")) {
      const previous = tokens[index - 1];
      const callee = token.text === "(" && previous && (previous.kind === "name" || previous.kind === "check") ? previous : null;
      if (top) top.argTokens += 1;
      stack.push({
        call: callee
          ? { name: callee.text.replace(/^\?/, ""), check: callee.kind === "check", positional: 0, firstIsPath: next?.kind === "path", line: callee.line, column: callee.column }
          : null,
        argTokens: 0,
        named: false,
      });
      return;
    }
    if (token.kind === "punct" && (token.text === ")" || token.text === "]" || token.text === "}")) {
      const frame = stack.pop();
      if (frame) {
        endArgument(frame);
        if (frame.call) scan.calls.push(frame.call);
      }
      return;
    }
    if (!top) return;
    if (token.kind === "punct" && token.text === ",") {
      endArgument(top);
      return;
    }
    // `name = value` as the start of an argument is a named argument.
    if (top.call && top.argTokens === 0 && token.kind === "name" && next?.text === "=") top.named = true;
    top.argTokens += 1;
  });
  return scan;
}
