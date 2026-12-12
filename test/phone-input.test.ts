/**
 * The phone input rule: on iOS and Android no inline field takes the keyboard. Paseo moves the
 * whole chat up for the keyboard without scrolling it, so an inline input low on the screen
 * ended up behind the header. A field is a press target that opens the form's editor in a
 * surface the plugin owns: the docked input above the keyboard for every variant (one line;
 * a `longText` grows up to a cap) and the free-text row of an `OpenChoicePicker`, the full-screen
 * page from the field's expand button or the card's expand icon. The web keeps its inline inputs and dialog.
 */
import { describe, expect, it } from "vitest";
import editorSource from "../client/renderer/FieldEditor.tsx?raw";
import openChoiceSource from "../client/components/OpenChoicePicker.tsx?raw";
import pressFieldSource from "../client/components/PressField.tsx?raw";
import textFieldSource from "../client/components/TextField.tsx?raw";
import {
  advanceEditorSession,
  dockExpandable,
  dockInputBounds,
  dockMultiline,
  DOCK_MAX_LINES,
  heightForLines,
  editorContainerFor,
  editorKeyboard,
  inlineFieldMode,
  inlineMaxLines,
  maskedText,
  MAX_LINES_COMPACT,
  MAX_LINES_WIDE,
  openEditorSession,
  READ_ONLY_REMOVED,
  sessionVariant,
  editorView,
  TYPING_FOCUS_RETRY_MS,
  type FieldSnapshot,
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

/** The two branches of the first `{PRESS ? (` ... `) : (` ... `)}` after `from`. */
function pressBranches(source: string, from: string): { phone: string; web: string } {
  const start = source.indexOf("{PRESS ? (", source.indexOf(from));
  expect(start).toBeGreaterThan(0);
  const split = source.indexOf(") : (", start);
  expect(split).toBeGreaterThan(start);
  // The branch ends at the first line that is only `)}`.
  const close = /\n\s*\)\}\n/.exec(source.slice(split));
  expect(close).not.toBeNull();
  return { phone: source.slice(start, split), web: source.slice(split, split + close!.index) };
}

describe("phone input rule: pure decisions", () => {
  it("presses inline fields on iOS and Android, types into them on the web", () => {
    expect(inlineFieldMode("ios")).toBe("press");
    expect(inlineFieldMode("android")).toBe("press");
    expect(inlineFieldMode("web")).toBe("type");
    expect(inlineFieldMode("windows")).toBe("type");
  });

  it("chooses the container: dock on every tap, page only from the field's expand button", () => {
    for (const platform of ["ios", "android"]) {
      expect(editorContainerFor(platform, "shortText")).toBe("dock");
      expect(editorContainerFor(platform, "number")).toBe("dock");
      expect(editorContainerFor(platform, "obscured")).toBe("dock");
      expect(editorContainerFor(platform, "longText")).toBe("dock");
      expect(editorContainerFor(platform, "longText", { large: true })).toBe("page");
      // The free-text row is one line, whatever it reports.
      expect(editorContainerFor(platform, "shortText", { other: true })).toBe("dock");
      expect(editorContainerFor(platform, "longText", { other: true })).toBe("dock");
      // The expand button: the large editor.
      expect(editorContainerFor(platform, "shortText", { large: true })).toBe("page");
      expect(editorContainerFor(platform, "shortText", { other: true, large: true })).toBe("page");
    }
    // The web: the host's dialog, as before, whatever opened it.
    for (const variant of ["shortText", "longText", "number", "obscured"] as const) {
      expect(editorContainerFor("web", variant)).toBe("dialog");
      expect(editorContainerFor("web", variant, { large: true })).toBe("dialog");
    }
  });

  it("offers the full-screen page from the dock for the texts, not for a number or a password", () => {
    expect(dockExpandable("shortText", false)).toBe(true);
    expect(dockExpandable("shortText", true)).toBe(true);
    expect(dockExpandable("longText", false)).toBe(true);
    expect(dockExpandable("number", false)).toBe(false);
    expect(dockExpandable("obscured", false)).toBe(false);
  });

  it("a docked longText is multi-line; the other variants stay one line", () => {
    expect(dockMultiline("longText")).toBe(true);
    for (const variant of ["shortText", "number", "obscured"] as const) expect(dockMultiline(variant)).toBe(false);
  });

  it("caps the docked longText so the card covers about half of the room above the keyboard", () => {
    // Tall phone, keyboard up: the cap of the design (6 lines).
    expect(dockInputBounds(800, 336)).toEqual({ min: 44, max: heightForLines(DOCK_MAX_LINES) });
    expect(dockInputBounds(2000, 400).max).toBe(heightForLines(DOCK_MAX_LINES));
    // No keyboard reported: the window is the room, the same cap.
    expect(dockInputBounds(800, 0).max).toBe(heightForLines(DOCK_MAX_LINES));
    expect(dockInputBounds(0, 0).max).toBe(heightForLines(DOCK_MAX_LINES));
    // A small phone: fewer lines, and the card (84 pt of chrome + input) stays within half the room.
    const small = dockInputBounds(640, 300);
    expect(small.max).toBeLessThan(heightForLines(DOCK_MAX_LINES));
    expect(small.max + 84).toBeLessThanOrEqual((640 - 300) / 2);
    // Little room (landscape): two lines still, never less; the input starts at one touch line.
    expect(dockInputBounds(360, 220)).toEqual({ min: 44, max: heightForLines(2) });
    // More keyboard never means a taller input.
    expect(dockInputBounds(800, 500).max).toBeLessThanOrEqual(dockInputBounds(800, 300).max);
  });

  it("gives the docked input the inline field's keyboard", () => {
    expect(editorKeyboard("number")).toEqual({ keyboardType: "decimal-pad", secureTextEntry: false, autoCapitalize: "sentences", autoCorrect: true });
    expect(editorKeyboard("obscured")).toEqual({ keyboardType: "default", secureTextEntry: true, autoCapitalize: "none", autoCorrect: false });
    expect(editorKeyboard("shortText")).toEqual({ keyboardType: "default", secureTextEntry: false, autoCapitalize: "sentences", autoCorrect: true });
    // The inline fields on the web, for comparison.
    expect(textFieldSource).toContain('keyboardType={variant === "number" ? "decimal-pad" : "default"}');
    expect(textFieldSource).toContain('autoCapitalize={variant === "obscured" ? "none" : "sentences"}');
  });

  it("masks a password a dot per character, as `length` counts", () => {
    expect(maskedText("")).toBe("");
    expect(maskedText("abc")).toBe("•••");
    expect(maskedText("비번")).toBe("••");
    expect(maskedText("a😀")).toBe("••");
  });

  it("cuts the press target where the inline box stopped growing", () => {
    expect(inlineMaxLines(true)).toBe(MAX_LINES_COMPACT);
    expect(inlineMaxLines(false)).toBe(MAX_LINES_WIDE);
  });
});

describe("phone input rule: the session follows the field's kind", () => {
  const field = (overrides: Partial<FieldSnapshot> = {}): FieldSnapshot => ({
    path: "/pin",
    identity: "form",
    text: "",
    prefix: "",
    prefixLabel: "",
    label: "PIN",
    singleLine: true,
    variant: "number",
    revision: 1,
    ...overrides,
  });

  it("reads the variant, or the line rule where none is known", () => {
    expect(sessionVariant(openEditorSession(field()))).toBe("number");
    expect(sessionVariant({ singleLine: true })).toBe("shortText");
    expect(sessionVariant({ singleLine: false })).toBe("longText");
    // A session that never found its field opens on the page, read-only.
    expect(sessionVariant(openEditorSession(null))).toBe("longText");
  });

  it("follows a text between shortText and longText, and detaches when it turns into a number or a password", () => {
    const short = openEditorSession(field({ variant: "shortText" }));
    expect(advanceEditorSession(short, field({ variant: "longText", singleLine: false })).detached).toBeNull();
    const number = openEditorSession(field({ text: "42" }));
    expect(advanceEditorSession(number, field({ text: "43" })).text).toBe("43");
    const toPassword = advanceEditorSession(number, field({ variant: "obscured" }));
    expect(toPassword.detached).toBe("removed");
    expect(editorView(toPassword, false)).toEqual({ editable: false, notice: READ_ONLY_REMOVED });
    expect(advanceEditorSession(short, field({ variant: "number" })).detached).toBe("removed");
  });
});

describe("phone input rule: TextField and OpenChoicePicker draw no inline input on phones", () => {
  it("TextField: a press target on phones, the inline input on the web, for every variant", () => {
    expect(textFieldSource).toContain('const PRESS = inlineFieldMode(Platform.OS) === "press";');
    for (const component of ["function FixedTextField(", "function GrowingTextField("]) {
      const { phone, web } = pressBranches(textFieldSource, component);
      expect(phone).toContain("<PressField");
      expect(phone).not.toContain("<TextInput");
      expect(web).toContain("<TextInput");
      expect(web).toContain("onChangeText=");
      // The press opens the form's editor; the variant decides the container.
      expect(phone.includes("onPress={() => openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack })}") || phone.includes("onPress={openDock}")).toBe(true);
    }
    expect(textFieldSource).toContain("const openDock = () => openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack });");
    // A phone's press field of a dictatable text has its own microphone: it opens the dock and starts there.
    expect(textFieldSource).toContain('<MicButton fieldKey={fieldKey} name={name} role="editor" beforeStart={openDock} />');
    expect(textFieldSource).toContain("paddingRight={pressMic ? 2 * MIN_TOUCH : MIN_TOUCH}");
    const fixed = pressBranches(textFieldSource, "function FixedTextField(");
    expect(fixed.phone).toContain('masked={variant === "obscured"}');
    // The web's inline inputs are those of before.
    expect(fixed.web).toContain('secureTextEntry={variant === "obscured"}');
    expect(fixed.web).toContain('onChangeText={(text) => path && setValue(path, text, variant === "obscured" ? { masked: true } : undefined)}');
    const growing = pressBranches(textFieldSource, "function GrowingTextField(");
    expect(growing.web).toContain("{...(singleLine ? SINGLE_LINE_INPUT : null)}");
    expect(growing.web).toContain("mirrorText(value, placeholder)");
    // The expand button asks for the large editor (the page on a phone; the web's dialog either way).
    expect(textFieldSource).toContain("onPress={() => openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack, large: true })}");
  });

  it("OpenChoicePicker: the free-text box is a press target on phones and opens the docked input", () => {
    expect(openChoiceSource).toContain('const PRESS = inlineFieldMode(Platform.OS) === "press";');
    const { phone, web } = pressBranches(openChoiceSource, "marginLeft: chips ? 0 : MARKER_INDENT");
    expect(phone).toContain("<PressField");
    expect(phone).not.toContain("<TextInput");
    expect(phone).toContain("muted={!view.active}");
    expect(phone).toContain("onPress={pressBox}");
    expect(openChoiceSource).toMatch(/if \(latest\.current\.active\) openOther\(\);\s*else apply\(pressOther\(/);
    expect(openChoiceSource).toContain('role="editor" beforeStart={pressBox} />');
    expect(web).toContain("<TextInput");
    expect(web).toContain("onChangeText={(text) => apply(typeOther(");
    // Selecting the row opens the docked input where the web focuses the box.
    expect(openChoiceSource).toMatch(/if \(step\.focus\) \{\s*if \(PRESS\) openOther\(\);\s*else focusNext\.current = true;/);
    expect(openChoiceSource).toContain('const openOther = () => openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack, kind: "other" });');
    expect(openChoiceSource).toContain('kind: "other", large: true });');
  });

  it("the press target is a button named by the field and its value, never an input", () => {
    expect(pressFieldSource).not.toMatch(/<TextInput\b/);
    expect(pressFieldSource).not.toMatch(/import[^;]*TextInput/);
    expect(pressFieldSource).toContain('accessibilityRole="button"');
    expect(pressFieldSource).toContain('accessibilityLabel={t("field.pressLabel", { name: name || t("field.unnamed"), value: spoken })}');
    expect(pressFieldSource).toContain('accessibilityHint={editable ? t("field.pressHint") : undefined}');
    expect(pressFieldSource).toContain("disabled={!editable}");
    // A password is spoken as hidden and drawn as dots.
    expect(pressFieldSource).toContain('masked ? t("stored.token.hidden")');
    expect(pressFieldSource).toContain("masked ? maskedText(value)");
    expect(en("field.pressHint")).toBe("Opens the editor");
    expect(ko("field.pressHint")).toBe("편집기를 엽니다");
    expect(en("field.pressLabel", { name: "PIN", value: "42" })).toBe("PIN: 42");
    expect(ko("field.pressLabel", { name: "PIN", value: "42" })).toBe("PIN: 42");
  });
});

describe("phone input rule: the docked input", () => {
  it("is a transparent native Modal that fades in, closes like Done, and focuses its input when shown", () => {
    const dock = between(editorSource, "function EditorDock(", "function AndroidPage(");
    const modal = between(dock, "<NativeModal", ">\n");
    expect(modal).toContain("transparent");
    expect(modal).toContain('animationType="fade"');
    expect(modal).toContain("statusBarTranslucent");
    expect(modal).toContain("onRequestClose={() => (back.current && expanded ? back.current() : close())}");
    expect(modal).toContain("navigationBarTranslucent");
    expect(modal).toContain("onShow={focusOnShow}");
    expect(dock).toContain("const focusOnShow = useTypingFocus(inputRef, open);");
    // The dimmed chat is "Done"; the card follows the keyboard with the page's own frame.
    expect(dock).toContain('<PhoneFrame background="transparent">');
    expect(dock).toMatch(/<Pressable accessible=\{false\} importantForAccessibility="no" onPress=\{close\} style=\{\{ flex: 1 \}\} \/>/);
    expect(dock).toMatch(/const close = \(\) => \{\s*Keyboard\.dismiss\(\);\s*onClose\(\);/);
    // One line of title, the expand icon only where the page helps, the page in the same window.
    expect(dock).toMatch(/<Text\s+selectable\s+numberOfLines=\{1\}\s+ellipsizeMode="tail"/);
    expect(dock).toContain("{expandable && editable ? (");
    expect(dock).toContain("inDock={{ back }}");
    // The page and the dock share the keyboard frame; there is one Android page padding.
    expect(editorSource.match(/function AndroidPage\(/g)).toHaveLength(1);
    expect(editorSource.match(/function usePageKeyboard\(/g)).toHaveLength(1);
    expect(editorSource.match(/<KeyboardAvoidingView\b/g)).toHaveLength(1);
  });

  it("is the same editor body and session: one input, the field's keyboard, Return is Done (a line break for longText)", () => {
    const body = between(editorSource, "function EditorBody(", "function DockRow(");
    expect(body.match(/<TextInput\b/g)).toHaveLength(1);
    expect(body).toContain("const multiline = !dock || dockMultiline(variant);");
    expect(body).toContain("multiline={multiline}");
    // The dock's longText grows within `dockInputBounds`; Return submits only the one-line variants.
    expect(body).toContain("const dockBounds = dockInputBounds(dimensions.height, phoneKeyboard);");
    expect(body).toContain("{ flex: 1, minHeight: dockBounds.min, maxHeight: dockBounds.max }");
    expect(body).toContain("{...(dock ? { ...editorKeyboard(variant), ...(multiline ? null : { onSubmitEditing: done }) } : null)}");
    expect(body).toContain('<DockRow dock={dock} bottom={multiline} done={<MicAndDone mic={mic} done={<DoneButton editable onPress={done} alignSelf="center" />} />}>');
    // The same uncontrolled input and echo guard (IME), and the same writes, masked for a password.
    expect(body).toContain("defaultValue={mounted.text}");
    expect(body).toContain("key={mounted.key}");
    expect(body).toContain("noteModelText(");
    expect(body).toContain("const value = valueToStore(next, current.shown, session.singleLine);");
    expect(body).toContain("if (!other) return setValue(path, value, masked ? { masked: true } : undefined);");
    expect(body).toContain("if (otherEditorBridge.write(surfaceKey, path, value)) return;");
    expect(body).toContain("masked ? maskedText(session.text) : session.text");
  });

  it("the microphone sits immediately beside \"Done\", centred on it: the dock's input row, the page's header, the dialog's footer", () => {
    const group = between(editorSource, "function MicAndDone(", "\n}\n");
    expect(group).toContain('<View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>');
    expect(group).toMatch(/\{mic\}\s*\{done\}/);
    const body = between(editorSource, "function EditorBody(", "function DockRow(");
    // The dock: input, then the microphone and "Done" as one group; the mic is nowhere else in the body.
    expect(body).toContain("done={<MicAndDone mic={mic} done={<DoneButton editable onPress={done}");
    expect(body.match(/\{mic\}|mic=\{mic\}/g)).toEqual(["mic={mic}", "{mic}"]);
    // The dialog's footer: the microphone right before "Done".
    expect(body).toMatch(/\{view\.editable \? mic : null\}\s*\{layout\.compact \?/);
    // The phone page: in the header bar, beside its "Done".
    const page = between(editorSource, "function EditorPage(", "function PhoneFrame(");
    expect(page).toContain('<MicAndDone mic={headerAction} done={<DoneButton editable={editable} onPress={close} alignSelf="center" />} />');
    const field = between(editorSource, "export function FieldEditor(", "\n}\n");
    expect(field).toContain('headerAction={container === "page" ? pageMic : null}');
    expect(field).toContain('pageAction={container === "dock" && expanded ? pageMic : null}');
  });

  it("picks the container once per opened editor, from the variant, the row and the expand button", () => {
    const field = between(editorSource, "export function FieldEditor(", "\n}\n");
    expect(field).toContain("editorContainerFor(Platform.OS, variant, { other, large: editor.large })");
    expect(field).toContain("expandable: dockExpandable(variant, other)");
    expect(field).toContain("if (session === null) opened.current = null;");
    expect(field).toContain("open={session !== null && container === \"page\"}");
    expect(field).toContain("open={session !== null && container === \"dock\"}");
    // The web keeps the host's dialog, without the dock.
    const web = field.slice(field.lastIndexOf("return ("));
    expect(web).toContain("<Modal.Content scrollable={false}");
    expect(web).toMatch(/<EditorBody [^>]*page=\{false\} \/>/);
    expect(web).not.toContain("dock");
  });
});

describe("phone input rule: one tap opens the keyboard", () => {
  it("focuses on onShow, then again while no keyboard came up, with one helper for the page and the dock", () => {
    const focus = between(editorSource, "function startTypingFocus(", "function useTypingFocus(");
    // Each attempt reads the ref then, and blurs a focused input first (a second focus is ignored).
    expect(focus).toMatch(/const attempt = \(\) => \{\s*const input = inputRef\.current;\s*if \(!input\) return;\s*if \(Platform\.OS === "android" && input\.isFocused\(\)\) input\.blur\(\);\s*input\.focus\(\);/);
    // Android: retried while neither source reported a keyboard; stopped on close.
    expect(focus).toContain("const stop = subscribePhoneKeyboard((keyboard) => {");
    expect(focus).toContain("if (!shown && !Keyboard.isVisible()) attempt();");
    expect(TYPING_FOCUS_RETRY_MS.length).toBeGreaterThanOrEqual(1);
    expect([...TYPING_FOCUS_RETRY_MS].every((delay, index, all) => delay > 0 && (index === 0 || delay > (all[index - 1] ?? 0)))).toBe(true);
    const hook = between(editorSource, "function useTypingFocus(", "function EditorPage(");
    expect(hook).toContain("cancel.current = startTypingFocus(inputRef);");
    expect(hook).toContain("if (closed) latestPhoneKeyboard = KEYBOARD_HIDDEN;");
    // The previous one-shot refocus is gone; every native editor Modal uses the helper.
    expect(editorSource).not.toContain("focusWhenShown");
    expect(editorSource.match(/onShow=\{focusOnShow\}/g)).toHaveLength(2);
  });

  it("dims the chat behind the dock enough to hide the composer the host moves up with the keyboard", () => {
    expect(editorSource).toContain('const DOCK_BACKDROP = "rgba(0,0,0,0.5)";');
  });
});

describe("the phone field keeps the inline input's text alignment", () => {
  it("a longText starts at the top left; one-line fields are centred", () => {
    expect(pressFieldSource).toMatch(/justifyContent: multiline \? "flex-start" : "center"/);
    expect(textFieldSource).toMatch(/multiline=\{variant === "longText"\}/);
  });
});
