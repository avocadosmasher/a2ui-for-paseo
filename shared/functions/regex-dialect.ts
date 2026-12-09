/**
 * The A2UI regex dialect used by the `regex` function: a portable subset of ECMAScript
 * `Pattern` syntax in Unicode mode, plus a static safety check that rejects patterns which
 * can backtrack catastrophically. Source of truth: A2UI v1.0 specification, "The regex
 * function" (spec text and the basic catalog guide).
 *
 * The pattern is parsed into a small tree, so unsupported syntax is rejected the same way on
 * every JavaScript engine, including Hermes on phones, and then checked with the four spec
 * rules. The tree is never handed to the engine's own `RegExp`: the spec rules do not catch
 * every pattern that backtracks exponentially (`^(?:aa?)*b$` passes all four), so matching is
 * done by `regex-engine.ts`, which simulates the pattern's automaton in time proportional to
 * pattern size times value length, with a hard step budget.
 */
import { compileProgram, ProgramTooLargeError, MAX_PROGRAM_SIZE, type RegexProgram } from "./regex-engine";

/** Maximum pattern length in code points (spec rule 1). */
export const MAX_PATTERN_CODE_POINTS = 256;
/** Values longer than this never match (spec: value cap). */
export const MAX_VALUE_CODE_POINTS = 4096;
/** Own extra guard: nested bounded repeats may not multiply beyond this many iterations. */
const MAX_REPEAT_PRODUCT = 100_000;
const MAX_QUANTIFIER_BOUND = 65_535;

export type RegexRejection =
  | "UNSUPPORTED_SYNTAX"
  | "PATTERN_TOO_LONG"
  | "NESTED_QUANTIFIER"
  | "OVERLAPPING_ALTERNATION"
  | "ADJACENT_OVERLAP"
  | "EXCESSIVE_REPETITION";

export type RegexAnalysis = { ok: true; tree: Node; program: RegexProgram } | { ok: false; code: RegexRejection; message: string };

export interface Range {
  start: number;
  end: number;
}
export type Ranges = readonly Range[];

export type Anchor = "start" | "end" | "wordBoundary" | "notWordBoundary";
export type Node =
  | { kind: "empty" }
  | { kind: "set"; ranges: Ranges }
  | { kind: "group"; child: Node }
  | { kind: "lookahead"; child: Node; negative: boolean }
  | { kind: "anchor"; anchor: Anchor }
  | { kind: "concat"; items: Node[] }
  | { kind: "alt"; branches: Node[] }
  | { kind: "repeat"; child: Node; min: number; max: number | null };

class DialectError extends Error {}

const SURROGATES: Range = { start: 0xd800, end: 0xdfff };
const MAX_CODE_POINT = 0x10ffff;

function normalize(ranges: Ranges): Ranges {
  const parts: Range[] = [];
  for (const range of ranges) {
    if (range.start > range.end) continue;
    if (range.end < SURROGATES.start || range.start > SURROGATES.end) parts.push(range);
    else {
      if (range.start < SURROGATES.start) parts.push({ start: range.start, end: SURROGATES.start - 1 });
      if (range.end > SURROGATES.end) parts.push({ start: SURROGATES.end + 1, end: range.end });
    }
  }
  parts.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Range[] = [];
  for (const part of parts) {
    const last = merged[merged.length - 1];
    if (last && part.start <= last.end + 1) last.end = Math.max(last.end, part.end);
    else merged.push({ ...part });
  }
  return merged;
}

function complement(ranges: Ranges): Ranges {
  const sorted = normalize([...ranges, SURROGATES]);
  const out: Range[] = [];
  let cursor = 0;
  for (const range of sorted) {
    if (range.start > cursor) out.push({ start: cursor, end: range.start - 1 });
    cursor = range.end + 1;
  }
  if (cursor <= MAX_CODE_POINT) out.push({ start: cursor, end: MAX_CODE_POINT });
  return normalize(out);
}

function overlap(a: Ranges, b: Ranges): boolean {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i]!.end < b[j]!.start) i += 1;
    else if (b[j]!.end < a[i]!.start) j += 1;
    else return true;
  }
  return false;
}

const DIGIT: Ranges = [{ start: 0x30, end: 0x39 }];
const WORD: Ranges = [
  { start: 0x30, end: 0x39 },
  { start: 0x41, end: 0x5a },
  { start: 0x5f, end: 0x5f },
  { start: 0x61, end: 0x7a },
];
// ECMAScript WhiteSpace + LineTerminator.
const SPACE: Ranges = normalize([
  { start: 0x09, end: 0x0d },
  { start: 0x20, end: 0x20 },
  { start: 0xa0, end: 0xa0 },
  { start: 0x1680, end: 0x1680 },
  { start: 0x2000, end: 0x200a },
  { start: 0x2028, end: 0x2029 },
  { start: 0x202f, end: 0x202f },
  { start: 0x205f, end: 0x205f },
  { start: 0x3000, end: 0x3000 },
  { start: 0xfeff, end: 0xfeff },
]);
const DOT: Ranges = complement([
  { start: 0x0a, end: 0x0a },
  { start: 0x0d, end: 0x0d },
  { start: 0x2028, end: 0x2029 },
]);
const CLASS_ESCAPES = new Map<number, Ranges>([
  [0x64, DIGIT],
  [0x44, complement(DIGIT)],
  [0x77, WORD],
  [0x57, complement(WORD)],
  [0x73, SPACE],
  [0x53, complement(SPACE)],
]);
const CONTROL_ESCAPES = new Map<number, number>([
  [0x74, 0x09],
  [0x6e, 0x0a],
  [0x76, 0x0b],
  [0x66, 0x0c],
  [0x72, 0x0d],
]);
// ^ $ \ . * + ? ( ) [ ] { } | /
const SYNTAX_CHARACTERS = new Set([0x5e, 0x24, 0x5c, 0x2e, 0x2a, 0x2b, 0x3f, 0x28, 0x29, 0x5b, 0x5d, 0x7b, 0x7d, 0x7c, 0x2f]);

/** Code points of `text`; lone surrogates are not supported in the dialect. */
export function toCodePoints(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const low = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (low < 0xdc00 || low > 0xdfff) throw new DialectError("lone surrogate");
      out.push(0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00));
      i += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new DialectError("lone surrogate");
    } else out.push(unit);
  }
  return out;
}

/** Number of code points in `text` (lone surrogates count as one each). */
export function countCodePoints(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) i += 1;
    }
    count += 1;
  }
  return count;
}

const isDigit = (cp: number | undefined): cp is number => cp !== undefined && cp >= 0x30 && cp <= 0x39;
function hex(cp: number | undefined): number {
  if (cp === undefined) return -1;
  if (cp >= 0x30 && cp <= 0x39) return cp - 0x30;
  if (cp >= 0x41 && cp <= 0x46) return cp - 0x37;
  if (cp >= 0x61 && cp <= 0x66) return cp - 0x57;
  return -1;
}

class Parser {
  private pos = 0;
  constructor(private readonly cps: readonly number[]) {}

  private peek(offset = 0): number | undefined {
    return this.cps[this.pos + offset];
  }
  private next(): number {
    const cp = this.cps[this.pos];
    if (cp === undefined) throw new DialectError("unexpected end of pattern");
    this.pos += 1;
    return cp;
  }
  private eat(cp: number): boolean {
    if (this.cps[this.pos] === cp) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  parse(): Node {
    const tree = this.disjunction();
    if (this.pos < this.cps.length) throw new DialectError("unmatched closing parenthesis");
    return tree;
  }

  private disjunction(): Node {
    const branches = [this.alternative()];
    while (this.eat(0x7c)) branches.push(this.alternative());
    return branches.length === 1 ? branches[0]! : { kind: "alt", branches };
  }

  private alternative(): Node {
    const items: Node[] = [];
    while (this.pos < this.cps.length && this.peek() !== 0x7c && this.peek() !== 0x29) items.push(this.term());
    if (items.length === 0) return { kind: "empty" };
    return items.length === 1 ? items[0]! : { kind: "concat", items };
  }

  private term(): Node {
    const atom = this.atom();
    const q = this.peek();
    if (q !== 0x2a && q !== 0x2b && q !== 0x3f && q !== 0x7b) return atom;
    if (atom.kind === "anchor" || atom.kind === "lookahead") throw new DialectError("a quantifier cannot follow an assertion");
    this.next();
    let min = 0;
    let max: number | null = null;
    if (q === 0x2b) min = 1;
    else if (q === 0x3f) max = 1;
    else if (q === 0x7b) ({ min, max } = this.braces());
    this.eat(0x3f); // lazy marker: does not change what is matched, only the order
    const after = this.peek();
    if (after === 0x2a || after === 0x2b || after === 0x3f || after === 0x7b) throw new DialectError("chained quantifiers");
    return { kind: "repeat", child: atom, min, max };
  }

  private integer(): number | null {
    if (!isDigit(this.peek())) return null;
    let value = 0;
    while (isDigit(this.peek())) {
      value = value * 10 + (this.next() - 0x30);
      if (value > MAX_QUANTIFIER_BOUND) throw new DialectError(`quantifier bound above ${MAX_QUANTIFIER_BOUND}`);
    }
    return value;
  }

  private braces(): { min: number; max: number | null } {
    const min = this.integer();
    if (min === null) throw new DialectError("malformed {n,m} quantifier");
    if (this.eat(0x7d)) return { min, max: min };
    if (!this.eat(0x2c)) throw new DialectError("malformed {n,m} quantifier");
    if (this.eat(0x7d)) return { min, max: null };
    const max = this.integer();
    if (max === null || !this.eat(0x7d)) throw new DialectError("malformed {n,m} quantifier");
    if (max < min) throw new DialectError("quantifier minimum is above its maximum");
    return { min, max };
  }

  private atom(): Node {
    const cp = this.next();
    switch (cp) {
      case 0x5e:
        return { kind: "anchor", anchor: "start" };
      case 0x24:
        return { kind: "anchor", anchor: "end" };
      case 0x2e:
        return { kind: "set", ranges: DOT };
      case 0x5b:
        return this.characterClass();
      case 0x28:
        return this.group();
      case 0x5c: {
        const escape = this.escape(false);
        if (escape.type === "anchor") return { kind: "anchor", anchor: escape.anchor };
        return { kind: "set", ranges: escape.type === "ranges" ? escape.ranges : [{ start: escape.cp, end: escape.cp }] };
      }
      case 0x7b:
      case 0x7d:
      case 0x5d:
        throw new DialectError("unescaped brace or bracket");
      case 0x2a:
      case 0x2b:
      case 0x3f:
        throw new DialectError("nothing to repeat");
      default:
        return { kind: "set", ranges: [{ start: cp, end: cp }] };
    }
  }

  private group(): Node {
    if (!this.eat(0x3f)) return this.groupBody((child) => ({ kind: "group", child }));
    const kind = this.peek();
    if (kind === 0x3a) {
      this.next();
      return this.groupBody((child) => ({ kind: "group", child }));
    }
    if (kind === 0x3d || kind === 0x21) {
      this.next();
      return this.groupBody((child) => ({ kind: "lookahead", child, negative: kind === 0x21 }));
    }
    throw new DialectError("named groups, lookbehind and inline flags are not supported");
  }

  private groupBody(make: (child: Node) => Node): Node {
    const child = this.disjunction();
    if (!this.eat(0x29)) throw new DialectError("unclosed group");
    return make(child);
  }

  private escape(inClass: boolean):
    | { type: "cp"; cp: number }
    | { type: "ranges"; ranges: Ranges }
    | { type: "anchor"; anchor: Anchor } {
    if (this.pos >= this.cps.length) throw new DialectError("trailing backslash");
    const cp = this.next();
    if (cp === 0x62) return inClass ? { type: "cp", cp: 0x08 } : { type: "anchor", anchor: "wordBoundary" };
    if (cp === 0x42) {
      if (inClass) throw new DialectError("\\B inside a character class");
      return { type: "anchor", anchor: "notWordBoundary" };
    }
    const ranges = CLASS_ESCAPES.get(cp);
    if (ranges) return { type: "ranges", ranges };
    const control = CONTROL_ESCAPES.get(cp);
    if (control !== undefined) return { type: "cp", cp: control };
    if (cp === 0x30) {
      if (isDigit(this.peek())) throw new DialectError("octal escapes are not supported");
      return { type: "cp", cp: 0 };
    }
    if (cp >= 0x31 && cp <= 0x39) throw new DialectError("backreferences are not supported");
    if (cp === 0x6b) throw new DialectError("named backreferences are not supported");
    if (cp === 0x70 || cp === 0x50) throw new DialectError("Unicode property escapes (\\p{...}) are not supported");
    if (cp === 0x63) throw new DialectError("\\cX control escapes are not supported");
    if (cp === 0x78) return { type: "cp", cp: this.fixedHex(2) };
    if (cp === 0x75) return { type: "cp", cp: this.unicodeEscape() };
    if (SYNTAX_CHARACTERS.has(cp) || (inClass && cp === 0x2d)) return { type: "cp", cp };
    throw new DialectError("unsupported escape sequence");
  }

  private fixedHex(digits: number): number {
    let value = 0;
    for (let i = 0; i < digits; i += 1) {
      const digit = hex(this.peek());
      if (digit < 0) throw new DialectError("malformed hexadecimal escape");
      this.next();
      value = value * 16 + digit;
    }
    return value;
  }

  private unicodeEscape(): number {
    let value: number;
    if (this.eat(0x7b)) {
      value = 0;
      let count = 0;
      while (this.peek() !== undefined && this.peek() !== 0x7d) {
        const digit = hex(this.peek());
        if (digit < 0) throw new DialectError("malformed \\u{...} escape");
        this.next();
        value = value * 16 + digit;
        count += 1;
        if (value > MAX_CODE_POINT) throw new DialectError("\\u{...} escape above U+10FFFF");
      }
      if (count === 0 || !this.eat(0x7d)) throw new DialectError("malformed \\u{...} escape");
    } else value = this.fixedHex(4);
    if (value >= SURROGATES.start && value <= SURROGATES.end) throw new DialectError("surrogate escapes are not supported");
    return value;
  }

  private classAtom(): { single?: number; ranges: Ranges } {
    const cp = this.peek();
    if (cp === 0x5c) {
      this.next();
      const escape = this.escape(true);
      if (escape.type === "cp") return { single: escape.cp, ranges: [{ start: escape.cp, end: escape.cp }] };
      if (escape.type === "ranges") return { ranges: escape.ranges };
      throw new DialectError("assertion inside a character class");
    }
    if (cp === 0x5b) throw new DialectError("nested character classes are not supported");
    const literal = this.next();
    return { single: literal, ranges: [{ start: literal, end: literal }] };
  }

  private characterClass(): Node {
    const negated = this.eat(0x5e);
    const ranges: Range[] = [];
    while (this.peek() !== undefined && this.peek() !== 0x5d) {
      const first = this.classAtom();
      if (this.peek() === 0x2d && this.peek(1) !== 0x5d && this.peek(1) !== undefined) {
        this.next();
        const second = this.classAtom();
        if (first.single === undefined || second.single === undefined) throw new DialectError("a class escape cannot be a range end");
        if (first.single > second.single) throw new DialectError("character class range out of order");
        ranges.push({ start: first.single, end: second.single });
      } else ranges.push(...first.ranges);
    }
    if (!this.eat(0x5d)) throw new DialectError("unclosed character class");
    if (ranges.length === 0) throw new DialectError("empty character class");
    const set = normalize(ranges);
    return { kind: "set", ranges: negated ? complement(set) : set };
  }
}

// ---- analysis helpers (spec safety rules) -------------------------------------------------

function unwrap(node: Node): Node {
  let current = node;
  while (current.kind === "group") current = current.child;
  return current;
}

function nullable(node: Node): boolean {
  switch (node.kind) {
    case "empty":
    case "anchor":
    case "lookahead":
      return true;
    case "set":
      return false;
    case "group":
      return nullable(node.child);
    case "repeat":
      return node.min === 0 || nullable(node.child);
    case "concat":
      return node.items.every(nullable);
    case "alt":
      return node.branches.some(nullable);
  }
}

/** Code points that can start a non-empty match. */
function firstSet(node: Node): Ranges {
  switch (node.kind) {
    case "empty":
    case "anchor":
    case "lookahead":
      return [];
    case "set":
      return node.ranges;
    case "group":
      return firstSet(node.child);
    case "repeat":
      return node.max === 0 ? [] : firstSet(node.child);
    case "alt":
      return normalize(node.branches.flatMap((branch) => [...firstSet(branch)]));
    case "concat": {
      const acc: Range[] = [];
      for (const item of node.items) {
        acc.push(...firstSet(item));
        if (!nullable(item)) break;
      }
      return normalize(acc);
    }
  }
}

/** All code points a node can consume outside lookaheads. */
function charSet(node: Node): Ranges {
  switch (node.kind) {
    case "empty":
    case "anchor":
    case "lookahead":
      return [];
    case "set":
      return node.ranges;
    case "group":
      return charSet(node.child);
    case "repeat":
      return node.max === 0 ? [] : charSet(node.child);
    case "concat":
      return normalize(node.items.flatMap((item) => [...charSet(item)]));
    case "alt":
      return normalize(node.branches.flatMap((branch) => [...charSet(branch)]));
  }
}

function hasUnbounded(node: Node): boolean {
  switch (node.kind) {
    case "empty":
    case "set":
    case "anchor":
      return false;
    case "group":
    case "lookahead":
      return hasUnbounded(node.child);
    case "repeat":
      return node.max === null || hasUnbounded(node.child);
    case "concat":
      return node.items.some(hasUnbounded);
    case "alt":
      return node.branches.some(hasUnbounded);
  }
}

/** Rule 2: a quantifier with upper bound > 1 over a subexpression with an unbounded quantifier. */
function hasNestedQuantifier(node: Node): boolean {
  switch (node.kind) {
    case "empty":
    case "set":
    case "anchor":
      return false;
    case "group":
    case "lookahead":
      return hasNestedQuantifier(node.child);
    case "repeat":
      return ((node.max === null || node.max > 1) && hasUnbounded(node.child)) || hasNestedQuantifier(node.child);
    case "concat":
      return node.items.some(hasNestedQuantifier);
    case "alt":
      return node.branches.some(hasNestedQuantifier);
  }
}

/** Rule 3: an unbounded quantifier over an alternation whose branches can start alike. */
function hasOverlappingAlternation(node: Node): boolean {
  switch (node.kind) {
    case "empty":
    case "set":
    case "anchor":
      return false;
    case "group":
    case "lookahead":
      return hasOverlappingAlternation(node.child);
    case "repeat": {
      const inner = unwrap(node.child);
      if (node.max === null && inner.kind === "alt") {
        const sets = inner.branches.map((branch) => firstSet(unwrap(branch)));
        for (let i = 0; i < sets.length; i += 1) {
          for (let j = i + 1; j < sets.length; j += 1) if (overlap(sets[i]!, sets[j]!)) return true;
        }
      }
      return hasOverlappingAlternation(node.child);
    }
    case "concat":
      return node.items.some(hasOverlappingAlternation);
    case "alt":
      return node.branches.some(hasOverlappingAlternation);
  }
}

/** Rule 4: two unbounded-quantified atoms with overlapping sets next to each other. */
function hasAdjacentOverlap(node: Node): boolean {
  switch (node.kind) {
    case "empty":
    case "set":
    case "anchor":
      return false;
    case "group":
    case "lookahead":
    case "repeat":
      return hasAdjacentOverlap(node.child);
    case "alt":
      return node.branches.some(hasAdjacentOverlap);
    case "concat": {
      const items = node.items;
      for (let i = 0; i < items.length; i += 1) {
        const left = unwrap(items[i]!);
        if (left.kind !== "repeat" || left.max !== null) continue;
        const leftChars = charSet(left.child);
        for (let j = i + 1; j < items.length; j += 1) {
          const right = unwrap(items[j]!);
          if (right.kind === "repeat" && right.max === null && overlap(leftChars, charSet(right.child))) return true;
          if (!nullable(items[j]!)) break;
        }
      }
      return items.some(hasAdjacentOverlap);
    }
  }
}

/** Own guard: product of finite upper bounds along one nesting path. */
function repeatProduct(node: Node): number {
  switch (node.kind) {
    case "empty":
    case "set":
    case "anchor":
      return 1;
    case "group":
    case "lookahead":
      return repeatProduct(node.child);
    case "repeat": {
      const inner = repeatProduct(node.child);
      return node.max === null ? inner : Math.max(1, node.max) * inner;
    }
    case "concat":
      return Math.max(1, ...node.items.map(repeatProduct));
    case "alt":
      return Math.max(1, ...node.branches.map(repeatProduct));
  }
}

const GUIDANCE: Record<RegexRejection, string> = {
  UNSUPPORTED_SYNTAX:
    "Use only literals, character classes, \\d \\w \\s \\b, groups (...) and (?:...), lookahead (?=...) (?!...), alternation and the quantifiers * + ? {n} {n,} {n,m}. Backreferences, lookbehind, named groups, \\p{...} and inline flags are not allowed.",
  PATTERN_TOO_LONG: `Patterns may be at most ${MAX_PATTERN_CODE_POINTS} characters; shorten it or split the check into several rules.`,
  NESTED_QUANTIFIER:
    "A repeated group contains an unbounded quantifier (like (a+)+ or (a*){2,5}). Remove the inner or the outer repeat.",
  OVERLAPPING_ALTERNATION:
    "An unbounded repeat wraps an alternation whose branches can start with the same character (like (a|ab)*). Make the branches start with different characters or merge them.",
  ADJACENT_OVERLAP:
    "Two unbounded repeats next to each other can match the same characters (like \\d+\\d+ or \\d+\\s*\\d+). Merge them into one repeat or separate them with a character neither can match.",
  EXCESSIVE_REPETITION: `Counted repeats ({n}, {n,m}) expand this pattern beyond ${MAX_PROGRAM_SIZE} matching steps per character; lower the counts (for a length limit use the "length" function instead).`,
};

function reject(code: RegexRejection, detail?: string): RegexAnalysis {
  return { ok: false, code, message: `${code}: ${detail ? `${detail}. ` : ""}${GUIDANCE[code]}` };
}

/** Parses `pattern` against the dialect, applies the safety rules and compiles it. */
export function analyzeRegex(pattern: string): RegexAnalysis {
  if (countCodePoints(pattern) > MAX_PATTERN_CODE_POINTS) return reject("PATTERN_TOO_LONG");
  let tree: Node;
  try {
    tree = new Parser(toCodePoints(pattern)).parse();
  } catch (error) {
    if (error instanceof DialectError) return reject("UNSUPPORTED_SYNTAX", error.message);
    throw error;
  }
  if (hasNestedQuantifier(tree)) return reject("NESTED_QUANTIFIER");
  if (hasOverlappingAlternation(tree)) return reject("OVERLAPPING_ALTERNATION");
  if (hasAdjacentOverlap(tree)) return reject("ADJACENT_OVERLAP");
  if (repeatProduct(tree) > MAX_REPEAT_PRODUCT) return reject("EXCESSIVE_REPETITION");
  try {
    return { ok: true, tree, program: compileProgram(tree) };
  } catch (error) {
    // Own extra guard: the automaton of an accepted pattern has a bounded size.
    if (error instanceof ProgramTooLargeError) return reject("EXCESSIVE_REPETITION");
    throw error;
  }
}

const CACHE_LIMIT = 256;
const compiled = new Map<string, RegexProgram>();

/** Compiles a pattern that passes `analyzeRegex`; throws a message-bearing Error otherwise. */
export function compileRegex(pattern: string): RegexProgram {
  const cached = compiled.get(pattern);
  if (cached) return cached;
  const analysis = analyzeRegex(pattern);
  if (!analysis.ok) throw new Error(analysis.message);
  if (compiled.size >= CACHE_LIMIT) compiled.delete(compiled.keys().next().value as string);
  compiled.set(pattern, analysis.program);
  return analysis.program;
}
