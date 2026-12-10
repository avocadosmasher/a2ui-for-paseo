/**
 * What the large editor's header says, and where it says it (phone page vs dialog).
 * The decision is pure (`editorHeader`): the title is one line, the context line exists only
 * when it adds something the title lacks, and a tap on either opens the full text in a panel
 * that never takes height from the input.
 */
import { describe, expect, it } from "vitest";
import editorSource from "../client/renderer/FieldEditor.tsx?raw";
import {
  EDITOR_MIN_INPUT_HEIGHT,
  editorContext,
  editorHeader,
  HEADER_PANEL_MIN_HEIGHT,
  headerPanelMaxHeight,
} from "../client/components/text-field-logic";
import { en, ko } from "./helpers/translate";

/** The source between two markers (the first after `from`). */
function between(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("editor header: when the context line adds information", () => {
  it("has none for a plain field, whose item heading is empty", () => {
    expect(editorContext("Note", "")).toBeNull();
    expect(editorContext("Note", "   ")).toBeNull();
  });

  it("is the item's heading for a field in a list item", () => {
    expect(editorContext("Note", "2. CSV export")).toBe("2. CSV export");
    // The heading may contain the title's words and still say more: it is kept.
    expect(editorContext("CSV export", "2. CSV export")).toBe("2. CSV export");
  });

  it("never repeats the title: identical text in any case, spacing or Unicode form", () => {
    expect(editorContext("Note", "Note")).toBeNull();
    expect(editorContext("Release timing: Another date", "  release   timing: another date ")).toBeNull();
    expect(editorContext("１２ 메모", "12 메모")).toBeNull();
  });

  it("never repeats the title when the title already contains the context", () => {
    // Read-only: the title carries the suffix, the context would only be its own words.
    expect(editorContext("Note (read-only)", "Note")).toBeNull();
    expect(editorContext("Release timing: Another date", "Release timing")).toBeNull();
    expect(editorContext("2. CSV export: Note", "2. CSV export")).toBeNull();
  });

  it("counts a contained text only at word edges, so a short heading is not lost inside a word", () => {
    expect(editorContext("Q10 notes", "Q1")).toBe("Q1");
    expect(editorContext("Notes 1", "1")).toBeNull();
    expect(editorContext("메모란", "메모")).toBe("메모");
    expect(editorContext("메모 란", "메모")).toBeNull();
  });
});

describe("editor header: each case", () => {
  it("plain field: the title alone", () => {
    expect(editorHeader("Note", "")).toEqual({ title: "Note", context: null, spoken: "Note" });
  });

  it("field in a list item: the title and the item's heading", () => {
    expect(editorHeader("Note", "2. CSV export")).toEqual({ title: "Note", context: "2. CSV export", spoken: "Note. 2. CSV export" });
  });

  it("free-text row of an OpenChoicePicker: its title already names picker and row", () => {
    expect(editorHeader("Release timing: Another date", "")).toEqual({
      title: "Release timing: Another date",
      context: null,
      spoken: "Release timing: Another date",
    });
    expect(editorHeader("Release timing: Another date", "2. CSV export").context).toBe("2. CSV export");
  });

  it("read-only: the suffix stays in the title, the context stays the heading", () => {
    expect(editorHeader("Note (read-only)", "")).toEqual({ title: "Note (read-only)", context: null, spoken: "Note (read-only)" });
    expect(editorHeader("Note (read-only)", "2. CSV export").context).toBe("2. CSV export");
  });

  it("an unnamed field is titled with the app's word and a heading that equals it is dropped", () => {
    expect(editorHeader("Text", "Text").context).toBeNull();
  });

  it("speaks the full title and context, however long", () => {
    const long = "A very long title ".repeat(10).trim();
    const heading = "3. A very long item heading ".repeat(5).trim();
    expect(editorHeader(long, heading).spoken).toBe(`${long}. ${heading}`);
  });
});

describe("editor header: the panel with the full text", () => {
  it("is never smaller than a readable strip and never takes more than half the window", () => {
    expect(headerPanelMaxHeight(800, 0)).toBeLessThanOrEqual(400);
    expect(headerPanelMaxHeight(800, 0)).toBeGreaterThan(HEADER_PANEL_MIN_HEIGHT);
    // A small phone with the keyboard up: the strip stays, and it scrolls.
    expect(headerPanelMaxHeight(360, 300)).toBe(HEADER_PANEL_MIN_HEIGHT);
    expect(headerPanelMaxHeight(Number.NaN, Number.NaN)).toBe(HEADER_PANEL_MIN_HEIGHT);
  });

  it("leaves the minimum input visible below the bars over the keyboard", () => {
    const window = 800;
    const keyboard = 320;
    const room = window - keyboard;
    // Bars (header, footer, paddings) are about 120 pt; the panel plus the input stay above the keyboard.
    expect(headerPanelMaxHeight(window, keyboard) + EDITOR_MIN_INPUT_HEIGHT + 120).toBeLessThanOrEqual(room + HEADER_PANEL_MIN_HEIGHT);
  });
});

describe("editor header: the phone page's layout", () => {
  const page = between(editorSource, "function EditorPage(", "function AndroidPage(");

  it("is one bar: the title on one line with an ellipsis, Done 44 pt on the right", () => {
    const bar = between(page, "const bar = (", "const panel");
    expect(bar).toMatch(/<Text[^>]*numberOfLines=\{1\}[^>]*ellipsizeMode="tail"/);
    expect(bar).not.toContain("numberOfLines={2}");
    expect(bar).toContain('<DoneButton editable={editable} onPress={close} alignSelf="center" />');
    expect(editorSource).toMatch(/function DoneButton[\s\S]*minHeight: MIN_TOUCH/);
  });

  it("shows at most one context line, one line long, only when the pure function gives one", () => {
    expect(page).toContain("header.context !== null");
    const context = between(page, "header.context !== null", ") : null}");
    expect(context).toContain("numberOfLines={1}");
    expect(page).not.toMatch(/numberOfLines=\{[2-9]\}/);
  });

  it("opens the full text by a tap on the title or the context, in an overlay that does not move the input", () => {
    expect(page).toMatch(/accessibilityRole="button"/);
    expect(page).toContain("accessibilityState={{ expanded }}");
    expect(page).toContain("setExpanded((value) => !value)");
    const panel = between(page, "const panel", "return (");
    // Over the page, not in the column the input is in.
    expect(panel).toContain('position: "absolute"');
    expect(panel).toContain("maxHeight: headerPanelMaxHeight(");
    expect(panel).toMatch(/<PageScrollView/);
    // A tap outside, the header again, or Android's back closes it again.
    expect(panel).toContain("setExpanded(false)");
    expect(page).toMatch(/onRequestClose=\{\(\) => \(expanded \? setExpanded\(false\) : close\(\)\)\}/);
  });

  it("collapses when the page closes and gives screen readers the full text on the header buttons", () => {
    expect(page).toMatch(/useEffect\(\(\) => \{\s*if \(!open\) setExpanded\(false\);/);
    expect(page).toContain("accessibilityLabel={header.spoken}");
  });

  it("no longer repeats the title above the input on the page", () => {
    const body = between(editorSource, "function EditorBody(", "function DoneButton(");
    expect(body).toContain("{page || context === null ? null : (");
  });
});

describe("editor header: texts", () => {
  it("says what a tap does, in both languages", () => {
    expect(en("editor.headerOpen")).toBe("Show the full title");
    expect(en("editor.headerClose")).toBe("Hide the full title");
    expect(ko("editor.headerOpen")).not.toBe("editor.headerOpen");
    expect(ko("editor.headerClose")).not.toBe("editor.headerClose");
  });
});
