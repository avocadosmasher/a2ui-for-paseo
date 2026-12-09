/**
 * Where a vertical container draws a faint line between its children
 * (`client/renderer/question-gaps.ts`): only between two `Question`s that sit next to each
 * other. The container components import React Native, which Node cannot load; what they must
 * keep (keys of the child elements, the separator's own keys, no line in a Row or a horizontal
 * List, hidden from screen readers) is read from their source.
 */
import { describe, expect, it } from "vitest";
import {
  QUESTION_GAP_MARGIN,
  QUESTION_GAP_MARGIN_COMPACT,
  QUESTION_GAP_OPACITY,
  QUESTION_GAP_THICKNESS,
  gapsBetween,
  questionGapKey,
  staticQuestionFlags,
  templateQuestionFlags,
} from "../client/renderer/question-gaps";
import childrenSource from "../client/renderer/children.tsx?raw";
import columnSource from "../client/components/Column.tsx?raw";
import listSource from "../client/components/List.tsx?raw";
import rowSource from "../client/components/Row.tsx?raw";
import separatorSource from "../client/renderer/QuestionGap.tsx?raw";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import type { ComponentDef } from "../shared/a2ui/types";

const question = (id: string): ComponentDef => ({ id, component: "Question", "@catalogId": PASEO_CATALOG_ID, title: id, child: `${id}-input` });
const basic = (id: string, component: string): ComponentDef => ({ id, component });
const table = (...defs: ComponentDef[]): Record<string, ComponentDef> => Object.fromEntries(defs.map((def) => [def.id, def]));

const components = table(
  question("q1"),
  question("q2"),
  question("q3"),
  basic("div", "Divider"),
  basic("name", "TextField"),
  basic("fake", "Question"), // named Question, but resolves to the basic catalog: not the mix-in's
);

/** The lines drawn for `ids` in a container: the indexes of the children each line is before. */
const linesBefore = (ids: string[], vertical = true, surfaceCatalog: string | null = BASIC_CATALOG_ID): number[] =>
  gapsBetween(staticQuestionFlags(ids, components, surfaceCatalog), vertical).flatMap((gap, index) => (gap ? [index] : []));

describe("a line between two questions that sit next to each other", () => {
  it("Question, Question gives one line, before the second", () => {
    expect(linesBefore(["q1", "q2"])).toEqual([1]);
  });

  it("gives one line per gap in a run of questions, never before the first or after the last", () => {
    const gaps = gapsBetween(staticQuestionFlags(["q1", "q2", "q3"], components, null), true);
    expect(gaps).toEqual([false, true, true]);
    expect(gaps).toHaveLength(3);
  });

  it("Question, Divider, Question gives none: the agent's own divider already separates them", () => {
    expect(linesBefore(["q1", "div", "q2"])).toEqual([]);
  });

  it("Question, TextField gives none, and TextField, Question none", () => {
    expect(linesBefore(["q1", "name"])).toEqual([]);
    expect(linesBefore(["name", "q1"])).toEqual([]);
  });

  it("only the gaps between two questions get a line in a mixed list", () => {
    expect(linesBefore(["q1", "q2", "name", "q3", "div", "q1", "q2"])).toEqual([1, 6]);
  });

  it("the first child gets none, with one child, with none, and with a question first", () => {
    expect(linesBefore(["q1"])).toEqual([]);
    expect(linesBefore([])).toEqual([]);
    expect(gapsBetween(staticQuestionFlags(["q1", "q2"], components, null), true)[0]).toBe(false);
  });

  it("a child that is missing, or that is named Question but is not the mix-in's, is not a question", () => {
    expect(linesBefore(["q1", "nope", "q2"])).toEqual([]);
    expect(linesBefore(["q1", "fake"])).toEqual([]);
  });

  it("a Question that takes its catalog from the surface's default counts, one that names none does not", () => {
    const bare = table(basic("a", "Question"), basic("b", "Question"));
    expect(gapsBetween(staticQuestionFlags(["a", "b"], bare, PASEO_CATALOG_ID), true)).toEqual([false, true]);
    expect(gapsBetween(staticQuestionFlags(["a", "b"], bare, BASIC_CATALOG_ID), true)).toEqual([false, false]);
  });
});

describe("a template of Question", () => {
  it("gives a line between consecutive instances, none before the first", () => {
    const flags = templateQuestionFlags("q1", 4, components, null);
    expect(flags).toEqual([true, true, true, true]);
    expect(gapsBetween(flags, true)).toEqual([false, true, true, true]);
  });

  it("one instance gives none, and no instance gives none", () => {
    expect(gapsBetween(templateQuestionFlags("q1", 1, components, null), true)).toEqual([false]);
    expect(gapsBetween(templateQuestionFlags("q1", 0, components, null), true)).toEqual([]);
  });

  it("a template of anything else gives none", () => {
    expect(gapsBetween(templateQuestionFlags("name", 3, components, null), true)).toEqual([false, false, false]);
    expect(gapsBetween(templateQuestionFlags("div", 3, components, null), true)).toEqual([false, false, false]);
    expect(gapsBetween(templateQuestionFlags("missing", 3, components, null), true)).toEqual([false, false, false]);
  });
});

describe("only a vertical container draws lines", () => {
  it("a Row, and a horizontal List, give none", () => {
    expect(linesBefore(["q1", "q2", "q3"], false)).toEqual([]);
    expect(gapsBetween(templateQuestionFlags("q1", 3, components, null), false)).toEqual([false, false, false]);
  });

  it("Column and a vertical List ask for the lines; Row and a horizontal List do not", () => {
    expect(columnSource).toMatch(/questionGaps:\s*true/);
    const vertical = listSource.slice(listSource.indexOf("return (\n    <View"));
    expect(vertical).toMatch(/questionGaps:\s*true/);
    const horizontal = listSource.slice(0, listSource.indexOf("return (\n    <View"));
    expect(horizontal).not.toMatch(/questionGaps/);
    expect(rowSource).not.toMatch(/questionGaps/);
  });
});

describe("keys stay stable so a form update does not remount inputs", () => {
  it("the children keep the keys they had: id:index for ids, the instance path for templates", () => {
    expect(childrenSource).toContain("`${id}:${index}`");
    expect(childrenSource).toMatch(/instance\.path,/);
  });

  it("a line has a key of its own, derived from the child it precedes, and never equal to a child's", () => {
    const keys = ["q1:0", "q2:1", "q3:2", "/items/0", "/items/1"];
    const gapKeys = keys.map(questionGapKey);
    expect(new Set(gapKeys).size).toBe(keys.length);
    for (const key of gapKeys) expect(keys).not.toContain(key);
  });

  it("the lines are siblings of the children, not wrappers around them", () => {
    expect(childrenSource).toMatch(/questionGapKey\(/);
    expect(childrenSource).toMatch(/<QuestionGap key=/);
  });
});

describe("the line itself", () => {
  // A hairline in the border colour could hardly be seen on the form's background.
  it("is a full point thick in a dimmed text colour, hidden from screen readers", () => {
    expect(separatorSource).not.toMatch(/hairlineWidth/);
    expect(QUESTION_GAP_THICKNESS).toBe(1);
    expect(separatorSource).toContain("QUESTION_GAP_THICKNESS");
    expect(separatorSource).toContain("theme.colors.foregroundMuted");
    expect(separatorSource).toContain("QUESTION_GAP_OPACITY");
    // Chosen by the user on a dial: 20%.
    expect(QUESTION_GAP_OPACITY).toBe(0.2);
    expect(QUESTION_GAP_OPACITY).toBeLessThanOrEqual(0.5);
    expect(separatorSource).toContain("accessibilityElementsHidden");
    expect(separatorSource).toContain('importantForAccessibility="no-hide-descendants"');
    expect(separatorSource).toContain("layout.compact");
  });

  it("has a modest vertical margin, smaller on a phone", () => {
    expect(QUESTION_GAP_MARGIN_COMPACT).toBeGreaterThan(0);
    expect(QUESTION_GAP_MARGIN_COMPACT).toBeLessThan(QUESTION_GAP_MARGIN);
    expect(QUESTION_GAP_MARGIN).toBeLessThanOrEqual(12);
  });
});
