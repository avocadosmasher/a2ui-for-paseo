/**
 * The plugin matches `regex` patterns with its own automaton (shared/functions/regex-engine.ts)
 * instead of the JavaScript engine's RegExp. These tests check that it gives the same answers
 * as RegExp (Unicode mode) on the dialect, and that its running time is bounded.
 */
import { describe, expect, it } from "vitest";
import { ExpressionError } from "../shared/eval/errors";
import { callFunction, createScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { REGEX_WINDOW_STEPS, resetRegexWindow } from "../shared/functions/regex";
import { analyzeRegex } from "../shared/functions/regex-dialect";
import { matchProgram, MAX_MATCH_STEPS, MAX_PROGRAM_SIZE, RegexBudgetError, regexStepsUsed } from "../shared/functions/regex-engine";

function matches(pattern: string, value: string): boolean {
  const analysis = analyzeRegex(pattern);
  if (!analysis.ok) throw new Error(`${pattern}: ${analysis.message}`);
  return matchProgram(analysis.program, value);
}

/** Small deterministic generator (mulberry32), so a failure can be reproduced. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ATOMS = ["a", "b", "c", "ab", ".", "\\d", "\\w", "\\s", "\\W", "[ab]", "[^a]", "[a-c0-2]", "\\.", "\\u{1F600}", "é", "\\x41", "-", "_", " "];
const ALPHABET = ["a", "b", "c", "A", "0", "1", "2", " ", ".", "-", "_", "\n", "é", "😀", " "];

function pattern(rand: () => number, depth: number): string {
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const term = (): string => {
    const roll = rand();
    let atom: string;
    if (depth > 0 && roll < 0.18) atom = `(${pattern(rand, depth - 1)})`;
    else if (depth > 0 && roll < 0.3) atom = `(?:${pattern(rand, depth - 1)})`;
    else if (depth > 0 && roll < 0.36) return `(?=${pattern(rand, depth - 1)})`;
    else if (depth > 0 && roll < 0.42) return `(?!${pattern(rand, depth - 1)})`;
    else if (roll < 0.47) return pick(["^", "$", "\\b", "\\B"]);
    else atom = pick(ATOMS);
    const quantified = rand();
    if (quantified < 0.5) return atom;
    const quantifier = pick(["*", "+", "?", "{2}", "{1,3}", "{0,2}", "{2,}", "*?", "+?", "??"]);
    return atom.length > 1 && !/^(\\.|\[.*\]|\(.*\)|\\u\{.*\}|\\x..)$/s.test(atom) ? `(?:${atom})${quantifier}` : `${atom}${quantifier}`;
  };
  const sequence = () => Array.from({ length: 1 + Math.floor(rand() * 3) }, term).join("");
  return rand() < 0.25 ? `${sequence()}|${sequence()}` : sequence();
}

describe("regex engine: same answers as RegExp (Unicode mode) on the dialect", () => {
  it("agrees on hand-picked patterns", () => {
    const cases: [string, string[]][] = [
      ["^(?:aa?)*b$", ["", "b", "ab", "aab", "aaab", "aaaa", "ba"]],
      ["^(?=.*\\d)(?=.*[a-z]).{8,}$", ["secret42", "secretxx", "12345678", "s3", "Secret42secret"]],
      ["^(?!admin$)\\w+$", ["admin", "administrator", "root", ""]],
      ["(?=a(?=b))ab", ["ab", "ac", "xab"]],
      ["\\bfoo\\b", ["foo", "a foo b", "food", "_foo", "éfoo"]],
      ["^$", ["", "a", "\n"]],
      ["a{0}b", ["b", "ab", "a"]],
      ["^(a|b|)c$", ["c", "ac", "bc", "abc"]],
      ["^[^\\d\\s]+$", ["abc", "a1", "a b", "😀"]],
      ["^.$", ["😀", "a", "\n", "ab", "\ud83d"]],
      ["^\\u{1F600}+$", ["😀😀", "😀a"]],
      ["^abc$", ["abc\n", "abc"]],
      ["x*", ["", "yyy"]],
      ["(?:a|b)*c", ["abac", "abab", "c"]],
      ["^(?:(?:ab)?c){2}$", ["abcc", "cabc", "cc", "c", "abcabcc"]],
    ];
    for (const [source, values] of cases) {
      const native = new RegExp(source, "u");
      for (const value of values) {
        // A lone surrogate is not valid text; the engine documents that it matches no set.
        if (value === "\ud83d") continue;
        expect(matches(source, value), `${source} on ${JSON.stringify(value)}`).toBe(native.test(value));
      }
    }
  });

  it("agrees on 4,000 generated patterns x 12 generated values", () => {
    const rand = random(20261208);
    let compared = 0;
    let accepted = 0;
    for (let i = 0; i < 4000; i += 1) {
      const source = pattern(rand, 2);
      const analysis = analyzeRegex(source);
      if (!analysis.ok) continue;
      accepted += 1;
      const native = new RegExp(source, "u");
      for (let j = 0; j < 12; j += 1) {
        const length = Math.floor(rand() * 9);
        const value = Array.from({ length }, () => ALPHABET[Math.floor(rand() * ALPHABET.length)]!).join("");
        // V8 also tries a match between the two halves of a surrogate pair, where `\B` and some
        // lookaheads hold; the dialect matches by code point, so such a "match" is not one.
        const found = native.exec(value);
        const unit = found ? value.charCodeAt(found.index) : 0;
        if (found && unit >= 0xdc00 && unit <= 0xdfff) continue;
        expect(matchProgram(analysis.program, value), `/${source}/u on ${JSON.stringify(value)}`).toBe(found !== null);
        compared += 1;
      }
    }
    expect(accepted).toBeGreaterThan(1500);
    expect(compared).toBeGreaterThan(18000);
  });
});

describe("regex engine: bounded time for every accepted pattern", () => {
  const timed = <T,>(run: () => T) => {
    const started = Date.now();
    const value = run();
    return { ms: Date.now() - started, value };
  };

  it("patterns that are exponential or high-degree polynomial in a backtracking engine stay linear", () => {
    // Each of these passes the four static rules of the spec. With RegExp the first takes
    // 5 s for 40 characters and about 20 hours for 60; here 4,096 characters take milliseconds.
    const long = "a".repeat(4096);
    for (const source of ["^(?:aa?)*b$", "^(?:a{1,3})*b$", `^${"[a-z]+[a-m]".repeat(6)}!$`, "^(?:a|ab?)c?(?:a|ab?)*$x", "(?=(?:aa?)*b)a"]) {
      const analysis = analyzeRegex(source);
      if (!analysis.ok) continue;
      const before = regexStepsUsed();
      const { ms, value } = timed(() => matchProgram(analysis.program, long));
      expect(value, source).toBe(false);
      expect(regexStepsUsed() - before, source).toBeLessThanOrEqual(MAX_MATCH_STEPS + MAX_PROGRAM_SIZE);
      expect(ms, source).toBeLessThan(250);
    }
  });

  it("time grows in proportion to the value, not faster", () => {
    const analysis = analyzeRegex("^(?:aa?)*b$");
    if (!analysis.ok) throw new Error("rejected");
    const steps = (length: number) => {
      const before = regexStepsUsed();
      matchProgram(analysis.program, "a".repeat(length));
      return regexStepsUsed() - before;
    };
    expect(steps(4000) / steps(1000)).toBeLessThan(4.5);
  });

  it("a pattern whose automaton would be too large is rejected when the form is validated", () => {
    expect(analyzeRegex("^.{1,1000}$").ok).toBe(true);
    for (const source of ["^(?:a{50}){60}$", "^.{0,65535}$", "(?:){65535}(?:){65535}(?:){65535}(?:){65535}"]) {
      const { ms, value } = timed(() => analyzeRegex(source));
      expect(value, source).toMatchObject({ ok: false, code: "EXCESSIVE_REPETITION" });
      expect(ms).toBeLessThan(100);
    }
  });

  it("the step budget stops a match that is still too expensive, with an error the agent can read", () => {
    // Up to 1,000 live states for each of 4,096 positions is above the budget.
    const analysis = analyzeRegex("a{1000}b");
    if (!analysis.ok) throw new Error("rejected");
    const { ms } = timed(() => expect(() => matchProgram(analysis.program, "a".repeat(4096))).toThrow(RegexBudgetError));
    expect(ms).toBeLessThan(500);
    const call = () => callFunction({ "@call": "regex", args: { pattern: "a{1000}b", value: "a".repeat(4096) } }, createScope({}, FUNCTIONS));
    expect(call).toThrow(ExpressionError);
    expect(call).toThrow(/EXCESSIVE_REPETITION/);
    // Anchored, the same count is linear and fine.
    const anchored = analyzeRegex("^a{1000}b$");
    expect(anchored.ok && matchProgram(anchored.program, `${"a".repeat(1000)}b`)).toBe(true);
  });

  it("many expensive checks at once share one budget per second, so a form cannot block the device", () => {
    // 300 different patterns on one long value: what a paste into a field with 300 checks does.
    const scope = createScope({}, FUNCTIONS);
    const value = "a".repeat(4096);
    resetRegexWindow();
    let failed = 0;
    const { ms } = timed(() => {
      for (let i = 0; i < 300; i += 1) {
        try {
          callFunction({ "@call": "regex", args: { pattern: `a{${300 + i}}b`, value } }, scope);
        } catch (error) {
          expect(error).toBeInstanceOf(ExpressionError);
          failed += 1;
        }
      }
    });
    // About four run to their own budget; the rest are refused at once.
    expect(failed).toBe(300);
    expect(ms).toBeLessThan(600);
    resetRegexWindow();
    expect(callFunction({ "@call": "regex", args: { pattern: "^a+$", value } }, scope)).toEqual({ valid: true });
    expect(REGEX_WINDOW_STEPS / MAX_MATCH_STEPS).toBe(4);
    resetRegexWindow();
  });

  it("a value over 4,096 code points does not match and is not an error (spec)", () => {
    const scope = createScope({}, FUNCTIONS);
    expect(callFunction({ "@call": "regex", args: { pattern: "a", value: "a".repeat(4097) } }, scope)).toMatchObject({ valid: false });
  });
});
