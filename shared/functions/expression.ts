/**
 * Parser for the `${...}` template language of `formatString` (basic catalog).
 * Grammar follows the official conformance cases in `conformance/core/expressions.yaml`:
 *
 *   template   := (literal | "\${" | "${" expr "}")*
 *   expr       := "${" expr "}" | string | number | "true" | "false" | "null" | call | path
 *   call       := name "(" [arg ("," arg)* [","]] ")"      name: UAX #31 identifier or @system
 *   arg        := identifier ":" expr
 *   path       := (XID_Continue | "/" | "." | "-" | "~")+
 */
import { isIdentifier, isIdentifierPart, isIdentifierStart } from "../a2ui/identifier";
import { ParseError } from "../eval/errors";

export interface PathPart {
  path: string;
}
export interface CallPart {
  call: string;
  args: Record<string, ArgValue>;
  returnType: "any";
}
export type ArgValue = string | number | boolean | PathPart | CallPart;
export type TemplatePart = ArgValue;

export const MAX_EXPRESSION_DEPTH = 100;

const NULL = Symbol("null");
type Parsed = ArgValue | typeof NULL;

// Identifier classes come from `../a2ui/identifier` (no `\p{...}` regex literal in a module
// the phone loads). Each helper takes one character as returned by `peekChar` ("" at the end).
const ID_START = { test: (char: string) => char !== "" && isIdentifierStart(char.codePointAt(0)!) };
const ID_CONTINUE = { test: (char: string) => char !== "" && isIdentifierPart(char.codePointAt(0)!) };
const PATH_CHAR = {
  test: (char: string) => char !== "" && (char === "/" || char === "." || char === "-" || char === "~" || isIdentifierPart(char.codePointAt(0)!)),
};
const DIGIT = /[0-9]/;
const SPACE = /\s/;
const IDENTIFIER = { test: isIdentifier };

class Parser {
  private pos = 0;
  constructor(private readonly input: string) {}

  private peekChar(offset = 0): string {
    let index = this.pos;
    let char = "";
    for (let i = 0; i <= offset; i += 1) {
      if (index >= this.input.length) return "";
      const code = this.input.codePointAt(index)!;
      char = String.fromCodePoint(code);
      index += char.length;
    }
    return char;
  }

  private advance(): string {
    const char = this.peekChar();
    this.pos += char.length;
    return char;
  }

  private startsWith(text: string): boolean {
    return this.input.startsWith(text, this.pos);
  }

  private skipSpace(): void {
    while (this.pos < this.input.length && SPACE.test(this.peekChar())) this.advance();
  }

  private atEnd(): boolean {
    return this.pos >= this.input.length;
  }

  parseTemplate(): TemplatePart[] {
    const parts: TemplatePart[] = [];
    let literal = "";
    const flush = () => {
      if (literal) parts.push(literal);
      literal = "";
    };
    while (!this.atEnd()) {
      if (this.startsWith("\\${")) {
        literal += "${";
        this.pos += 3;
      } else if (this.startsWith("${")) {
        this.pos += 2;
        const value = this.parseInterpolation(1);
        if (value === NULL) continue;
        if (typeof value === "string") {
          literal += value;
          continue;
        }
        flush();
        parts.push(value);
      } else {
        literal += this.advance();
      }
    }
    flush();
    return parts;
  }

  /** After `${`: one expression followed by `}`. */
  private parseInterpolation(depth: number): Parsed {
    if (depth > MAX_EXPRESSION_DEPTH) throw new ParseError("Max recursion depth exceeded");
    this.skipSpace();
    const value = this.parseExpression(depth);
    this.skipSpace();
    if (this.atEnd()) throw new ParseError("Unclosed interpolation");
    if (this.peekChar() !== "}") throw new ParseError(`Unexpected characters at offset ${this.pos}`);
    this.pos += 1;
    return value;
  }

  private parseExpression(depth: number): Parsed {
    if (this.atEnd()) throw new ParseError("Unclosed interpolation");
    if (this.startsWith("${")) {
      this.pos += 2;
      return this.parseInterpolation(depth + 1);
    }
    const char = this.peekChar();
    if (char === "'" || char === '"') return this.parseString(char);
    if (this.isNumberStart()) return this.parseNumber();
    if (char === "@") {
      const start = this.pos;
      this.advance();
      while (!this.atEnd() && ID_CONTINUE.test(this.peekChar())) this.advance();
      const name = this.input.slice(start, this.pos);
      if (this.peekChar() !== "(" || !IDENTIFIER.test(name.slice(1))) {
        throw new ParseError(`Invalid function name "${name}"`);
      }
      return this.parseCall(name, depth + 1);
    }
    const start = this.pos;
    while (!this.atEnd() && PATH_CHAR.test(this.peekChar())) this.advance();
    const token = this.input.slice(start, this.pos);
    if (!token) throw new ParseError(`Unexpected characters at offset ${this.pos}`);
    if (this.peekChar() === "(") {
      if (!IDENTIFIER.test(token)) throw new ParseError(`Invalid function name "${token}"`);
      return this.parseCall(token, depth + 1);
    }
    if (token === "true") return true;
    if (token === "false") return false;
    if (token === "null") return NULL;
    return { path: token };
  }

  private isNumberStart(): boolean {
    const a = this.peekChar();
    const b = this.peekChar(1);
    const c = this.peekChar(2);
    if (DIGIT.test(a)) return true;
    if (a === "." && DIGIT.test(b)) return true;
    if ((a === "+" || a === "-") && (DIGIT.test(b) || (b === "." && DIGIT.test(c)))) return true;
    return false;
  }

  private parseNumber(): number {
    const start = this.pos;
    const digits = () => {
      let count = 0;
      while (DIGIT.test(this.peekChar())) {
        this.advance();
        count += 1;
      }
      return count;
    };
    if (this.peekChar() === "+" || this.peekChar() === "-") this.advance();
    digits();
    if (this.peekChar() === ".") {
      this.advance();
      digits();
      if (this.peekChar() === ".") throw new ParseError("Invalid number literal");
    }
    if (this.peekChar() === "e" || this.peekChar() === "E") {
      this.advance();
      if (this.peekChar() === "+" || this.peekChar() === "-") this.advance();
      if (digits() === 0) throw new ParseError("Invalid number literal");
    }
    const value = Number(this.input.slice(start, this.pos));
    if (!Number.isFinite(value)) throw new ParseError("Number literal out of range");
    return value === 0 ? 0 : value;
  }

  private parseString(quote: string): string {
    this.advance();
    let out = "";
    for (;;) {
      if (this.atEnd()) throw new ParseError("Unclosed string literal");
      const char = this.advance();
      if (char === quote) return out;
      if (char === "\\") {
        if (this.atEnd()) throw new ParseError("Unclosed string literal");
        const escaped = this.advance();
        out += escaped === "n" ? "\n" : escaped === "t" ? "\t" : escaped === "r" ? "\r" : escaped;
      } else {
        out += char;
      }
    }
  }

  private parseCall(name: string, depth: number): CallPart {
    if (depth > MAX_EXPRESSION_DEPTH) throw new ParseError("Max recursion depth exceeded");
    this.advance(); // "("
    const args: Record<string, ArgValue> = {};
    for (;;) {
      this.skipSpace();
      if (this.atEnd()) throw new ParseError("Unclosed interpolation");
      if (this.peekChar() === ")") {
        this.advance();
        break;
      }
      const nameStart = this.pos;
      if (ID_START.test(this.peekChar())) {
        this.advance();
        while (!this.atEnd() && ID_CONTINUE.test(this.peekChar())) this.advance();
      }
      const argName = this.input.slice(nameStart, this.pos);
      if (!argName && this.peekChar() === ":") throw new ParseError("Expected argument name before ':'");
      this.skipSpace();
      if (!argName || this.peekChar() !== ":") throw new ParseError("Expected ':' after argument name");
      this.advance();
      this.skipSpace();
      const value = this.parseExpression(depth);
      args[argName] = value === NULL ? "" : value;
      this.skipSpace();
      const next = this.peekChar();
      if (next === ",") {
        this.advance();
        continue;
      }
      if (next === ")") {
        this.advance();
        break;
      }
      throw new ParseError("Expected ',' or ')' after function arguments");
    }
    return { call: name, args, returnType: "any" };
  }
}

/** Parses a `formatString` template. Throws `ParseError`. */
export function parseTemplate(input: string): TemplatePart[] {
  return new Parser(input).parseTemplate();
}

export function isPathPart(part: unknown): part is PathPart {
  return typeof part === "object" && part !== null && "path" in part;
}

export function isCallPart(part: unknown): part is CallPart {
  return typeof part === "object" && part !== null && "call" in part;
}
