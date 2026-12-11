/**
 * Text the plugin draws can be selected and copied, except inside something that is pressed
 * (a button, an option row, a chip, a tab, the "More" control): there a long press or a drag
 * would compete with the press, especially on Android. The components cannot be run in Node
 * (React Native), so this reads their source: every outermost React Native `<Text>` outside a
 * `<Pressable>` says `selectable`, none inside one does, and the few left out are listed here
 * with the reason.
 */
import { describe, expect, it } from "vitest";

/** Every component file of the client, by its path from the plugin root (`client/...`). */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob(["../client/**/*.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>).map(([path, text]) => [path.replace(/^\.\.\//, ""), text]),
);

interface TextTag {
  file: string;
  line: number;
  tag: string;
  inPressable: boolean;
}

/** The end of a JSX opening tag that starts at `start` (braces of expressions are skipped). */
function tagEnd(source: string, start: number): number {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    else if (char === ">" && depth === 0) return i;
  }
  return source.length;
}

/** Every outermost `<Text>` (one not nested in another Text) with whether a Pressable holds it. */
function textTags(file: string): TextTag[] {
  const source = SOURCES[file]!;
  // The React Native `Text`: imported as `Text`, or as `RNText` where `Text` is the component.
  const name = /\bText as RNText\b/.test(source) ? "RNText" : "Text";
  const token = new RegExp(`<(/?)(${name}|Pressable)\\b`, "g");
  const out: TextTag[] = [];
  let pressables = 0;
  let texts = 0;
  for (let match = token.exec(source); match; match = token.exec(source)) {
    const closing = match[1] === "/";
    const kind = match[2] === "Pressable" ? "pressable" : "text";
    if (closing) {
      if (kind === "pressable") pressables -= 1;
      else texts -= 1;
      continue;
    }
    const end = tagEnd(source, match.index);
    const tag = source.slice(match.index, end + 1);
    const selfClosing = tag.endsWith("/>");
    if (kind === "pressable") {
      if (!selfClosing) pressables += 1;
      continue;
    }
    if (texts === 0) out.push({ file, line: source.slice(0, match.index).split("\n").length, tag, inPressable: pressables > 0 });
    if (!selfClosing) texts += 1;
  }
  return out;
}

const ALL = Object.keys(SOURCES).flatMap(textTags);
const SELECTABLE = /\sselectable(\s|=\{(?!false\}))/;

/** Text outside a Pressable that is deliberately not selectable, by file and a piece of the tag. */
const LEFT_OUT: { file: string; tag: string; why: string }[] = [
  { file: "client/components/Question.tsx", tag: "selectable={false}", why: "the invisible copy that measures the summary" },
  { file: "client/components/TextField.tsx", tag: "selectable={false}", why: "the invisible copy that sizes a web field" },
  { file: "client/components/time-picker/StepperTime.tsx", tag: 'accessibilityRole="adjustable"', why: "the hour and minute steppers are controls" },
  // The month header and the day grid both date pickers draw (DateTimeInput, DateRangeInput).
  { file: "client/components/calendar.tsx", tag: 'accessibilityRole="header"', why: "month and year above the day grid of the picker" },
  { file: "client/components/calendar.tsx", tag: "paddingVertical: 4", why: "weekday initials of the picker, hidden from screen readers" },
  { file: "client/components/time-picker/StepperTime.tsx", tag: "marginHorizontal: 2", why: 'the ":" between the time steppers' },
  { file: "client/renderer/SurfaceView.tsx", tag: "accessibilityLabel={label}", why: '"Saving" with its moving dots, a passing status' },
  { file: "client/settings/PromptSettings.tsx", tag: "", why: "the settings screen, not a form" },
];

function leftOut(tag: TextTag): boolean {
  return LEFT_OUT.some((entry) => tag.file === entry.file && tag.tag.includes(entry.tag));
}

describe("selectable text", () => {
  it("finds the Text elements of the client", () => {
    expect(ALL.length).toBeGreaterThan(80);
    expect(ALL.filter((tag) => tag.inPressable).length).toBeGreaterThan(15);
  });

  it("no text inside a Pressable is selectable", () => {
    const wrong = ALL.filter((tag) => tag.inPressable && SELECTABLE.test(tag.tag)).map((tag) => `${tag.file}:${tag.line}`);
    expect(wrong).toEqual([]);
  });

  it("every other text is selectable, but for the few listed with a reason", () => {
    const missing = ALL.filter((tag) => !tag.inPressable && !SELECTABLE.test(tag.tag) && !leftOut(tag)).map((tag) => `${tag.file}:${tag.line} ${tag.tag.slice(0, 80)}`);
    expect(missing).toEqual([]);
    // Each entry of the list still matches something, so it cannot hide a new text by accident.
    for (const entry of LEFT_OUT) expect(ALL.some((tag) => tag.file === entry.file && tag.tag.includes(entry.tag)), entry.why).toBe(true);
  });

  it("form components that a Button or a Modal trigger draws are not selectable there", () => {
    const read = (file: string) => SOURCES[`client/${file}`]!;
    expect(read("components/Button.tsx")).toMatch(/<Pressable[\s\S]*<InsidePressableContext\.Provider value=\{true\}>[\s\S]*<\/Pressable>/);
    expect(read("components/Modal.tsx")).toContain("<InsidePressableContext.Provider value={true}>\n              <Node id={def.trigger}");
    // The sheet itself is read, not pressed.
    expect(read("components/Modal.tsx")).toContain("<InsidePressableContext.Provider value={false}>");
    expect(read("components/Text.tsx")).toContain("selectable={selectable && !inheritedColor}");
  });
});
