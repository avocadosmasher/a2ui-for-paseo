/**
 * Content gestures and the host's phone sheet (a gorhom bottom sheet whose content drag moves
 * the sheet). The large editor is not drawn in that sheet on phones: it is a full-screen page in
 * React Native's own `Modal`, where its input is the only scroller and scrolls itself; the web
 * keeps the host's dialog. A time picker wheel, still in the sheet, takes a touch as soon as the
 * finger lands, so its responder cancels the sheet's drag before a fast swipe starts it.
 */
import { describe, expect, it } from "vitest";
import editorSource from "../client/renderer/FieldEditor.tsx?raw";
import wheelSource from "../client/components/time-picker/WheelTime.tsx?raw";
import {
  ANDROID_NAV_FALLBACK,
  editorContainer,
  HOST_KEYBOARD_HIDE_EVENTS,
  HOST_KEYBOARD_SHOW_EVENTS,
  hostKeyboardHeight,
  navigationBarInset,
  pageBottomPadding,
} from "../client/components/text-field-logic";
import { isWheelTap, WHEEL_TAP_SLOP, wheelClaimsOnTouch, wheelTapAction } from "../client/components/time-picker/time-logic";

/** The source between two markers (the first after `from`). */
function between(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("large editor: its container", () => {
  it("is a native page on iOS and Android, the host's dialog on the web", () => {
    expect(editorContainer("ios")).toBe("page");
    expect(editorContainer("android")).toBe("page");
    expect(editorContainer("web")).toBe("dialog");
    expect(editorContainer("windows")).toBe("dialog");
  });

  it("draws the page in React Native's Modal: full screen, sliding, closed by Android's back like Done", () => {
    expect(editorSource).toMatch(/import \{[^}]*\bModal as NativeModal\b[^}]*\} from "react-native"/);
    expect(editorSource).toContain("const CONTAINER = editorContainer(Platform.OS);");
    const page = between(editorSource, "function EditorPage(", "function AndroidPage(");
    const modal = between(page, "<NativeModal", ">\n");
    expect(modal).toContain('animationType="slide"');
    expect(modal).toContain('presentationStyle="fullScreen"');
    expect(modal).toContain("statusBarTranslucent");
    expect(modal).toContain("onRequestClose={() => (expanded ? setExpanded(false) : close())}");
    expect(page).toMatch(/const close = \(\) => \{\s*Keyboard\.dismiss\(\);\s*onClose\(\);/);
    // Safe area and keyboard: SafeAreaView + KeyboardAvoidingView on iOS, padding on Android
    // (`PhoneFrame`, shared with the docked input).
    const frame = between(editorSource, "function PhoneFrame(", "const DOCK_BACKDROP");
    expect(frame).toMatch(/Platform\.OS === "ios" \? \([\s\S]*<SafeAreaView[\s\S]*<KeyboardAvoidingView behavior="padding"[\s\S]*<AndroidPage background=\{background\}>/);
    const android = between(editorSource, "function AndroidPage(", "export function FieldEditor(");
    expect(android).toContain("paddingTop: StatusBar.currentHeight ?? 0");
    expect(android).toContain("paddingBottom: pageBottomPadding(keyboard, rest.current, height, inset)");
    // The theme's surface is the page's background, and the header has the title and "Done".
    expect(page).toContain("<PhoneFrame background={theme.colors.surface0}>{content}</PhoneFrame>");
    expect(page).toMatch(/<Text numberOfLines=\{1\}[^>]*>\s*\{header\.title\}/);
    expect(page).toContain('<DoneButton editable={editable} onPress={close} alignSelf="center" />');
  });

  it("on the page the input scrolls itself and is in no scroller; the web keeps the host's dialog", () => {
    const field = between(editorSource, "export function FieldEditor(", "\n}\n");
    expect(field).toMatch(/if \(CONTAINER === "page"\) \{[\s\S]*return \(\s*<>\s*<EditorPage/);
    expect(field).toMatch(/<EditorBody [^>]*\bpage dock=\{dock\} inputRef=\{inputRef\} \/>/);
    // The dialog: the host's Modal with a bounded body, as before.
    expect(editorSource).toMatch(/import \{[^}]*\bModal\b[^}]*\} from "@getpaseo\/plugin\/client\/ui"/);
    expect(field).toContain("<Modal.Content scrollable={false}");
    expect(field).toMatch(/<EditorBody [^>]*page=\{false\} \/>/);
    // One input for both containers, never wrapped in a scroller and never stopped from scrolling.
    const editable = between(editorSource, "{view.editable ? (", "<FieldFooter");
    expect(editable.match(/<TextInput\b/g)).toHaveLength(1);
    expect(editable).not.toContain("scrollEnabled");
    expect(editable.slice(0, editable.indexOf(") : ("))).not.toMatch(/<(ScrollView|ReadScroller|PageScrollView)\b/);
    // The read-only text scrolls in React Native's ScrollView on the page, the SDK's in the dialog.
    expect(editorSource).toContain("const ReadScroller = page ? PageScrollView : ScrollView;");
    // The phone scroller of the previous attempt is gone.
    for (const gone of ["editorScrollOwner", "typedAtEnd", "scrollToEnd", "onContentSizeChange"]) expect(editorSource).not.toContain(gone);
  });

  it("pads the Android page for the navigation bar and the keyboard the window did not make room for", () => {
    // A window shorter than the screen by a bar: that bar. Nothing readable: the 3-button bar.
    expect(navigationBarInset(800, 752)).toBe(48);
    expect(navigationBarInset(800, 776)).toBe(24);
    expect(navigationBarInset(800, 800)).toBe(ANDROID_NAV_FALLBACK);
    expect(navigationBarInset(800, 500)).toBe(ANDROID_NAV_FALLBACK);
    expect(navigationBarInset(Number.NaN, 800)).toBe(ANDROID_NAV_FALLBACK);
    // No keyboard: the inset alone.
    expect(pageBottomPadding(0, 800, 800, 24)).toBe(24);
    // Keyboard, window not resized (edge-to-edge, adjustNothing): the whole keyboard.
    expect(pageBottomPadding(300, 800, 800, 24)).toBe(324);
    // Window resized for the keyboard: nothing more to add.
    expect(pageBottomPadding(300, 800, 500, 24)).toBe(24);
    // Not measured yet: no shrink assumed.
    expect(pageBottomPadding(300, 0, 0, 24)).toBe(324);
    expect(pageBottomPadding(Number.NaN, 800, 800, 24)).toBe(24);
  });

  it("reads the keyboard library's height from its events, and React Native's Keyboard until it speaks", () => {
    expect(hostKeyboardHeight({ height: 291.5, duration: 250 })).toBe(291.5);
    expect(hostKeyboardHeight({ height: 0 })).toBe(0);
    expect(hostKeyboardHeight({ height: "300" })).toBe(0);
    expect(hostKeyboardHeight(null)).toBe(0);
    expect(hostKeyboardHeight(undefined)).toBe(0);
    expect([...HOST_KEYBOARD_SHOW_EVENTS, ...HOST_KEYBOARD_HIDE_EVENTS].every((name) => name.startsWith("KeyboardController::"))).toBe(true);
    const hook = between(editorSource, "function usePageKeyboardHeight(", "function EditorBody(");
    expect(hook).toContain("if (!host.heard) setHeight(next);");
    expect(hook).toMatch(/DeviceEventEmitter\.addListener\(name/);
  });
});

describe("time picker wheels in a sheet", () => {
  it("take the touch on landing on phones, on the move on the web", () => {
    expect(wheelClaimsOnTouch("ios")).toBe(true);
    expect(wheelClaimsOnTouch("android")).toBe(true);
    expect(wheelClaimsOnTouch("web")).toBe(false);
  });

  it("tell a tap from a drag", () => {
    expect(isWheelTap(0, 0)).toBe(true);
    expect(isWheelTap(WHEEL_TAP_SLOP - 1, -(WHEEL_TAP_SLOP - 1))).toBe(true);
    expect(isWheelTap(0, WHEEL_TAP_SLOP)).toBe(false);
    expect(isWheelTap(-WHEEL_TAP_SLOP, 0)).toBe(false);
  });

  it("type on the centre row, bring another row to the centre", () => {
    expect(wheelTapAction(7, 7, 7)).toEqual({ type: "type" });
    expect(wheelTapAction(9, 7, 7)).toEqual({ type: "move", rows: 2 });
    expect(wheelTapAction(5, 7, 7)).toEqual({ type: "move", rows: -2 });
    // While gliding to row 10, a tap on row 8 goes back two rows from there.
    expect(wheelTapAction(8, 9, 10)).toEqual({ type: "move", rows: -2 });
  });

  it("claim at touch start, block native gestures, and tap rows themselves", () => {
    expect(wheelSource).toContain("const CLAIM_ON_TOUCH = wheelClaimsOnTouch(Platform.OS);");
    expect(wheelSource).toContain("onStartShouldSetPanResponder: () => CLAIM_ON_TOUCH,");
    expect(wheelSource).toContain("onStartShouldSetPanResponderCapture: () => CLAIM_ON_TOUCH,");
    expect(wheelSource).toContain("onShouldBlockNativeResponder: () => true,");
    expect(wheelSource).toContain("onPanResponderTerminationRequest: () => false,");
    expect(wheelSource).toMatch(/CLAIM_ON_TOUCH && row !== null && isWheelTap\(gesture\.dx, gesture\.dy\)/);
    expect(wheelSource).toMatch(/onTouchStart=\{\(\) => \{\s*touchedRow\.current = index;/);
  });
});
