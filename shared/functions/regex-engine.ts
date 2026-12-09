/**
 * Matcher for the A2UI regex dialect: compiles the parsed pattern (`regex-dialect.ts`) to a
 * small automaton and simulates all of its states at once (Thompson / Pike VM), so the time
 * is at most (pattern size) x (value length) for every pattern, with no backtracking. The
 * engine's own `RegExp` is not used: `^(?:aa?)*b$` passes the spec's static safety rules and
 * still takes exponential time there.
 *
 * - Code points, not UTF-16 units (the dialect is ECMAScript Unicode mode).
 * - Lookahead `(?=...)` / `(?!...)`: the body is compiled in reverse and run once from the
 *   end of the value to its start, which gives "the body matches starting here" for every
 *   position; the main pass then reads that table like any other zero-width assertion.
 * - Counted repeats are expanded, so the program size is capped (`MAX_PROGRAM_SIZE`); a
 *   pattern above the cap is rejected when the form is validated.
 * - Every match has a step budget (`MAX_MATCH_STEPS`) as a last line of defence. Steps are
 *   counted, not timed, so the result is the same on Node and on Hermes.
 * - No recursion over the value or the program (explicit stacks only).
 */
import type { Node, Ranges } from "./regex-dialect";

/** Instructions one compiled pattern may have (own guard; `.{1,1000}` needs about 2,000). */
export const MAX_PROGRAM_SIZE = 2500;
/**
 * State visits one match may use before it is abandoned with an error. Ordinary form
 * patterns need a few thousand; this many take about 10 ms on a desktop JIT and several
 * times that on a phone's interpreter.
 */
export const MAX_MATCH_STEPS = 500_000;

export class ProgramTooLargeError extends Error {}
export class RegexBudgetError extends Error {}

const OP_CHAR = 0;
const OP_SPLIT = 1;
const OP_JUMP = 2;
const OP_MATCH = 3;
const OP_START = 4;
const OP_END = 5;
const OP_WORD_BOUNDARY = 6;
const OP_NOT_WORD_BOUNDARY = 7;
const OP_LOOK = 8;

export interface RegexProgram {
  /** Opcode, first and second operand of every instruction. */
  op: Uint8Array;
  x: Int32Array;
  y: Int32Array;
  /** Character sets referenced by `OP_CHAR`, each sorted and non-overlapping. */
  sets: Ranges[];
  /** Entry of the main (forward) program. */
  start: number;
  /** Entries of the lookahead bodies (reverse programs), innermost first. */
  lookStarts: number[];
  /** The pattern can only match at the start of the value. */
  anchored: boolean;
  /** Scratch: generation mark per instruction. */
  mark: Int32Array;
}

class Builder {
  op: number[] = [];
  x: number[] = [];
  y: number[] = [];
  sets: Ranges[] = [];
  lookStarts: number[] = [];
  private work = 0;

  emit(op: number, x = 0, y = 0): number {
    if (this.op.length >= MAX_PROGRAM_SIZE) throw new ProgramTooLargeError("regex program too large");
    this.op.push(op);
    this.x.push(x);
    this.y.push(y);
    return this.op.length - 1;
  }

  /** Counts repeat iterations that emit nothing (`(?:){60000}`), so compiling stays bounded too. */
  tick(): void {
    this.work += 1;
    if (this.work > MAX_PROGRAM_SIZE * 8) throw new ProgramTooLargeError("regex program too large");
  }

  /** Emits `node`; `reverse` lays concatenations out right to left (lookahead bodies). */
  node(node: Node, reverse: boolean): void {
    switch (node.kind) {
      case "empty":
        return;
      case "set":
        this.sets.push(node.ranges);
        this.emit(OP_CHAR, this.sets.length - 1);
        return;
      case "group":
        this.node(node.child, reverse);
        return;
      case "anchor":
        this.emit(
          node.anchor === "start" ? OP_START : node.anchor === "end" ? OP_END : node.anchor === "wordBoundary" ? OP_WORD_BOUNDARY : OP_NOT_WORD_BOUNDARY,
        );
        return;
      case "lookahead": {
        // The body becomes its own reverse program; here it is only a table lookup.
        const jump = this.emit(OP_JUMP);
        const entry = this.op.length;
        this.node(node.child, true);
        this.emit(OP_MATCH);
        this.x[jump] = this.op.length;
        this.lookStarts.push(entry);
        this.emit(OP_LOOK, this.lookStarts.length - 1, node.negative ? 1 : 0);
        return;
      }
      case "concat": {
        const items = reverse ? [...node.items].reverse() : node.items;
        for (const item of items) this.node(item, reverse);
        return;
      }
      case "alt": {
        const exits: number[] = [];
        node.branches.forEach((branch, index) => {
          const last = index === node.branches.length - 1;
          const split = last ? -1 : this.emit(OP_SPLIT);
          if (!last) this.x[split] = this.op.length;
          this.node(branch, reverse);
          if (!last) {
            exits.push(this.emit(OP_JUMP));
            this.y[split] = this.op.length;
          }
        });
        for (const exit of exits) this.x[exit] = this.op.length;
        return;
      }
      case "repeat": {
        for (let i = 0; i < node.min; i += 1) {
          this.tick();
          this.node(node.child, reverse);
        }
        if (node.max === null) {
          const split = this.emit(OP_SPLIT);
          this.x[split] = this.op.length;
          this.node(node.child, reverse);
          this.emit(OP_JUMP, split);
          this.y[split] = this.op.length;
          return;
        }
        const skips: number[] = [];
        for (let i = node.min; i < node.max; i += 1) {
          this.tick();
          const split = this.emit(OP_SPLIT);
          this.x[split] = this.op.length;
          this.node(node.child, reverse);
          skips.push(split);
        }
        for (const split of skips) this.y[split] = this.op.length;
        return;
      }
    }
  }
}

function startsWithStartAnchor(node: Node): boolean {
  switch (node.kind) {
    case "anchor":
      return node.anchor === "start";
    case "group":
      return startsWithStartAnchor(node.child);
    case "concat":
      return node.items.length > 0 && startsWithStartAnchor(node.items[0]!);
    case "alt":
      return node.branches.every(startsWithStartAnchor);
    default:
      return false;
  }
}

/** Compiles a parsed pattern. Throws `ProgramTooLargeError` above `MAX_PROGRAM_SIZE`. */
export function compileProgram(tree: Node): RegexProgram {
  const builder = new Builder();
  // Lookahead bodies are emitted inline behind a jump, so the main entry is instruction 0.
  builder.node(tree, false);
  builder.emit(OP_MATCH);
  return {
    op: Uint8Array.from(builder.op),
    x: Int32Array.from(builder.x),
    y: Int32Array.from(builder.y),
    sets: builder.sets,
    start: 0,
    lookStarts: builder.lookStarts,
    anchored: startsWithStartAnchor(tree),
    mark: new Int32Array(builder.op.length),
  };
}

function inSet(ranges: Ranges, codePoint: number): boolean {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = ranges[middle]!;
    if (codePoint < range.start) high = middle - 1;
    else if (codePoint > range.end) low = middle + 1;
    else return true;
  }
  return false;
}

const isWord = (cp: number | undefined): boolean =>
  cp !== undefined && ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a));

/** Code points of a value; an unpaired surrogate stays as its own unit (it matches no set). */
export function valueCodePoints(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        out.push(0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00));
        i += 1;
        continue;
      }
    }
    out.push(unit);
  }
  return out;
}

let generation = 0;
let totalSteps = 0;

/** State visits of all matches so far in this process (used to bound validation work). */
export function regexStepsUsed(): number {
  return totalSteps;
}

interface Run {
  program: RegexProgram;
  cps: readonly number[];
  tables: Uint8Array[];
  steps: number;
  budget: number;
  matched: boolean;
  stack: number[];
}

/** Adds the instruction `pc` and everything reachable from it without consuming input, at boundary `pos`. */
function addThread(run: Run, list: number[], pc: number, pos: number): void {
  const { op, x, y, mark } = run.program;
  const stack = run.stack;
  stack.length = 0;
  stack.push(pc);
  while (stack.length > 0) {
    const at = stack.pop()!;
    if (mark[at] === generation) continue;
    mark[at] = generation;
    run.steps += 1;
    if (run.steps > run.budget) throw new RegexBudgetError("regex step budget exceeded");
    switch (op[at]) {
      case OP_CHAR:
        list.push(at);
        break;
      case OP_SPLIT:
        stack.push(y[at]!, x[at]!);
        break;
      case OP_JUMP:
        stack.push(x[at]!);
        break;
      case OP_MATCH:
        run.matched = true;
        break;
      case OP_START:
        if (pos === 0) stack.push(at + 1);
        break;
      case OP_END:
        if (pos === run.cps.length) stack.push(at + 1);
        break;
      case OP_WORD_BOUNDARY:
        if (isWord(run.cps[pos - 1]) !== isWord(run.cps[pos])) stack.push(at + 1);
        break;
      case OP_NOT_WORD_BOUNDARY:
        if (isWord(run.cps[pos - 1]) === isWord(run.cps[pos])) stack.push(at + 1);
        break;
      case OP_LOOK:
        if ((run.tables[x[at]!]![pos] === 1) !== (y[at] === 1)) stack.push(at + 1);
        break;
    }
  }
}

function nextGeneration(program: RegexProgram): void {
  generation += 1;
  if (generation > 0x7ffffff0) {
    generation = 1;
    program.mark.fill(0);
  }
}

/** For every boundary 0..n: does the lookahead body match the text that starts there? */
function lookTable(run: Run, entry: number): Uint8Array {
  const { cps, program } = run;
  const n = cps.length;
  const table = new Uint8Array(n + 1);
  let current: number[] = [];
  nextGeneration(program);
  run.matched = false;
  addThread(run, current, entry, n);
  for (let pos = n; ; pos -= 1) {
    table[pos] = run.matched ? 1 : 0;
    if (pos === 0) break;
    const codePoint = cps[pos - 1]!;
    const next: number[] = [];
    nextGeneration(program);
    run.matched = false;
    for (const pc of current) {
      run.steps += 1;
      if (inSet(program.sets[program.x[pc]!]!, codePoint)) addThread(run, next, pc + 1, pos - 1);
    }
    // A match of the body may end at any boundary.
    addThread(run, next, entry, pos - 1);
    if (run.steps > run.budget) throw new RegexBudgetError("regex step budget exceeded");
    current = next;
  }
  return table;
}

/**
 * Search semantics (`RegExp.prototype.test`): true when the pattern matches anywhere in the
 * value. Throws `RegexBudgetError` when the match needs more than `budget` state visits.
 */
export function matchProgram(program: RegexProgram, text: string, budget = MAX_MATCH_STEPS): boolean {
  const cps = valueCodePoints(text);
  const run: Run = { program, cps, tables: [], steps: 0, budget, matched: false, stack: [] };
  try {
    // Inner lookaheads come first in `lookStarts`, so their tables exist when an outer body needs them.
    for (const entry of program.lookStarts) run.tables.push(lookTable(run, entry));
    const n = cps.length;
    let current: number[] = [];
    nextGeneration(program);
    run.matched = false;
    addThread(run, current, program.start, 0);
    for (let pos = 0; ; pos += 1) {
      if (run.matched) return true;
      if (pos === n) return false;
      if (program.anchored && current.length === 0) return false;
      const codePoint = cps[pos]!;
      const next: number[] = [];
      nextGeneration(program);
      for (const pc of current) {
        run.steps += 1;
        if (inSet(program.sets[program.x[pc]!]!, codePoint)) addThread(run, next, pc + 1, pos + 1);
      }
      if (!program.anchored) addThread(run, next, program.start, pos + 1);
      if (run.steps > run.budget) throw new RegexBudgetError("regex step budget exceeded");
      current = next;
    }
  } finally {
    totalSteps += run.steps;
  }
}
