/**
 * Second review round, client details:
 * C. the invisible copies that measure a Question's summary are laid out again when the text
 *    changes (a copy of unchanged height fires no layout event, and "More" would stay gone);
 * D. a Slider's step buttons are named like the slider, by the Question title when unlabelled;
 * E. a Question with an empty title hands the title of the one around it to what it draws;
 * F. `markdownAsPlainText` resolves escapes only outside code spans and never reads an
 *    escaped marker as a delimiter.
 */
import { describe, expect, it } from "vitest";
import { innerQuestionTitle } from "../client/components/question-logic";
import questionSource from "../client/components/Question.tsx?raw";
import sliderSource from "../client/components/Slider.tsx?raw";
import { markdownAsPlainText } from "../shared/text/markdown";

describe("C: the measuring copies of a summary", () => {
  it("are keyed by the summary, so a new text is measured again; the visible summary and the child are not", () => {
    expect(questionSource).toContain("key={plainSummary}");
    expect(questionSource.match(/key=\{/g)).toHaveLength(1);
  });
});

describe("D: a Slider's step buttons", () => {
  it("are named with the slider's name, which falls back to the Question title", () => {
    expect(sliderSource).toContain('{ name: name || t("slider.value") }');
    expect(sliderSource).not.toContain('{ name: label || t("slider.value") }');
  });
});

describe("E: the title a Question hands down", () => {
  it("is its own, or the outer one when its own is empty", () => {
    expect(innerQuestionTitle("Why?", "Release timing")).toBe("Why?");
    expect(innerQuestionTitle("", "Release timing")).toBe("Release timing");
    expect(innerQuestionTitle("  ** **  ", "Release timing")).toBe("Release timing");
    expect(innerQuestionTitle("", null)).toBe("");
    expect(questionSource).toContain("<QuestionTitleContext.Provider value={innerQuestionTitle(title, outerTitle)}>");
  });
});

describe("F: escapes in the plain text of a summary", () => {
  it("an escaped marker is the character, not a delimiter", () => {
    expect(markdownAsPlainText("Hello \\*world\\*")).toBe("Hello *world*");
    expect(markdownAsPlainText("a \\_b\\_ and **c**")).toBe("a _b_ and c");
    expect(markdownAsPlainText("\\# not a heading")).toBe("# not a heading");
  });

  it("an escape inside a code span is kept", () => {
    expect(markdownAsPlainText("run `a\\*b` now")).toBe("run a\\*b now");
  });

  it("links and images still read as their text", () => {
    expect(markdownAsPlainText("See [the docs](https://example.com/x) and ![a chart](https://e.example/c.png)")).toBe("See the docs and a chart");
  });
});
