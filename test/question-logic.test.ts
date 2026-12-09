/**
 * The decisions of the `Question` renderer (`client/components/question-logic.ts`): what is
 * folded behind "More", and when an input's own label is drawn under the question's title.
 * The component itself imports React Native, which Node cannot load; what it must keep
 * (selectable texts, no press dimming, 44 pt control, translated words) is read from its source.
 */
import { describe, expect, it } from "vitest";
import { EXPLANATION_LINE_HEIGHT, SUMMARY_LINES, groupName, questionFold, shownLabel, summaryOverflows } from "../client/components/question-logic";
import questionSource from "../client/components/Question.tsx?raw";
import en from "../client/locales/en.json";
import ko from "../client/locales/ko.json";
import { markdownAsPlainText } from "../shared/text/markdown";

/** The two measured heights of a summary of `lines` lines, at a line height of `line` points. */
const heights = (lines: number, line = EXPLANATION_LINE_HEIGHT) => ({ full: lines * line, clamped: Math.min(lines, SUMMARY_LINES) * line });

describe("what a question folds", () => {
  const fold = (summaryLines: number | null, hasDetails: boolean, expanded: boolean, hasSummary = true) => {
    const measured = summaryLines === null ? null : heights(summaryLines);
    return questionFold({ hasSummary, summaryOverflows: measured && summaryOverflows(measured.full, measured.clamped), hasDetails, expanded });
  };

  it("shows a summary of up to three lines whole, with no control when there are no details", () => {
    for (const lines of [1, 2, SUMMARY_LINES]) expect(fold(lines, false, false)).toEqual({ clampSummary: false, showDetails: false, toggle: null });
  });

  it("cuts a longer summary to three lines and offers More, then shows it whole with Less", () => {
    expect(fold(SUMMARY_LINES + 1, false, false)).toEqual({ clampSummary: true, showDetails: false, toggle: "more" });
    expect(fold(SUMMARY_LINES + 1, false, true)).toEqual({ clampSummary: false, showDetails: false, toggle: "less" });
  });

  it("hides details behind More, and one control opens a long summary and the details together", () => {
    expect(fold(2, true, false)).toEqual({ clampSummary: false, showDetails: false, toggle: "more" });
    expect(fold(2, true, true)).toEqual({ clampSummary: false, showDetails: true, toggle: "less" });
    expect(fold(9, true, false)).toEqual({ clampSummary: true, showDetails: false, toggle: "more" });
    expect(fold(9, true, true)).toEqual({ clampSummary: false, showDetails: true, toggle: "less" });
  });

  it("before the summary is measured: cut to three lines, and a control only for details", () => {
    expect(fold(null, false, false)).toEqual({ clampSummary: true, showDetails: false, toggle: null });
    expect(fold(null, true, false)).toEqual({ clampSummary: true, showDetails: false, toggle: "more" });
    expect(fold(null, true, true)).toEqual({ clampSummary: false, showDetails: true, toggle: "less" });
  });

  it("without a summary: details alone behind the control, or nothing to fold", () => {
    expect(fold(null, true, false, false)).toEqual({ clampSummary: false, showDetails: false, toggle: "more" });
    expect(fold(null, false, false, false)).toEqual({ clampSummary: false, showDetails: false, toggle: null });
    // Opened, and then the agent removed the details: nothing is left to fold.
    expect(fold(2, false, true)).toEqual({ clampSummary: false, showDetails: false, toggle: null });
  });

  it("finding 5: compares the whole summary with the one cut to three lines, whatever a line measures", () => {
    // Font scale 1.5 (the line height scales with it) and Android's font padding with Hangul:
    // a three-line summary is not longer than three lines, so no "More" that shows nothing.
    for (const line of [EXPLANATION_LINE_HEIGHT * 1.5, 23.5, 31.25]) {
      const three = heights(3, line);
      expect(summaryOverflows(three.full, three.clamped), String(line)).toBe(false);
      expect(questionFold({ hasSummary: true, summaryOverflows: summaryOverflows(three.full, three.clamped), hasDetails: false, expanded: false }).toggle).toBeNull();
      const four = heights(4, line);
      expect(summaryOverflows(four.full, four.clamped), String(line)).toBe(true);
    }
    // Sub-point rounding between two layouts is not a line.
    expect(summaryOverflows(60.4, 60)).toBe(false);
    expect(summaryOverflows(null, 60)).toBeNull();
    expect(summaryOverflows(80, null)).toBeNull();
    expect(summaryOverflows(Number.NaN, 60)).toBeNull();
  });

  it("finding 7: the cut summary reads like the whole one: links and images as their text, no URL", () => {
    expect(markdownAsPlainText("See [the docs](https://example.com/very/long/path) now")).toBe("See the docs now");
    expect(markdownAsPlainText("![a chart](https://example.com/c.png) and **bold** `code`")).toBe("a chart and bold code");
    expect(markdownAsPlainText("Use [brackets] and a\\*star")).toBe("Use [brackets] and a*star");
    expect(questionSource).toContain("const plainSummary = markdownAsPlainText(summary);");
  });
});

describe("an input's own label under a question's title", () => {
  it("is drawn when it says something else, or outside a question", () => {
    expect(shownLabel("Note", "Release timing")).toBe("Note");
    expect(shownLabel("Release timing", null)).toBe("Release timing");
    expect(shownLabel("", "Release timing")).toBe("");
  });

  it("is drawn only for screen readers when it repeats the title", () => {
    expect(shownLabel("Release timing", "Release timing")).toBe("");
    expect(shownLabel("release timing:", "**Release timing?**")).toBe("");
    // A group of options then carries the label as its accessibility label.
    expect(groupName("Release timing", "")).toBe("Release timing");
    expect(groupName("Release timing", "Release timing")).toBeUndefined();
    expect(groupName("", "")).toBeUndefined();
  });
});

describe("the Question renderer", () => {
  it("makes its texts selectable where they are not inside a pressable, and the control's word not", () => {
    expect(questionSource).toContain("const selectable = useSelectableText();");
    // The title, the cut summary, the plain explanation, and the two explanations handed it.
    expect(questionSource.match(/selectable=\{selectable\}/g)).toHaveLength(5);
    // The invisible copy that measures the summary is never selectable or read out.
    expect(questionSource).toContain("selectable={false}");
    expect(questionSource).toContain('importantForAccessibility="no-hide-descendants"');
  });

  it("draws the control 44 pt high without dimming while pressed, in the app's language", () => {
    expect(questionSource).toContain("minHeight: MIN_TOUCH");
    expect(questionSource).not.toContain("({ pressed })");
    // The only opacity is the invisible measuring copy's.
    expect(questionSource.match(/opacity/g)).toHaveLength(1);
    expect(questionSource).toContain('t("question.more")');
    expect(questionSource).toContain('t("question.less")');
    expect(questionSource).toContain("accessibilityState={{ expanded:");
    expect(en.question).toEqual({ more: "More", less: "Less" });
    expect(ko.question).toEqual({ more: "자세히", less: "접기" });
  });

  it("measures inside a clipped box, with pointer events off in the style", () => {
    expect(questionSource).toContain('<View style={{ marginTop: 2, overflow: "hidden" }}>');
    expect(questionSource).toContain('opacity: 0, pointerEvents: "none" }}');
    expect(questionSource).not.toContain('pointerEvents="none"');
    expect(questionSource).toContain("numberOfLines={SUMMARY_LINES} onLayout={(event) => measure(\"clamped\"");
  });

  it("hands its title to what it draws, so a repeated label is drawn once", () => {
    expect(questionSource).toContain("<QuestionTitleContext.Provider value={innerQuestionTitle(title, outerTitle)}>");
  });
});
