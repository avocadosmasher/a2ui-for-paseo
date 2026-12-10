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
  KEYBOARD_HIDDEN,
  keyboardTopInWindow,
  navigationBarInset,
  phoneBottomOffset,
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
    // Drawn under both bars, so its root is the window it measures itself in.
    expect(modal).toContain("navigationBarTranslucent");
    expect(modal).toContain("onRequestClose={() => (expanded ? setExpanded(false) : close())}");
    expect(modal).toContain("onShow={focusOnShow}");
    expect(page).toContain("const focusOnShow = useTypingFocus(inputRef, open && !inDock);");
    expect(page).toMatch(/const close = \(\) => \{\s*Keyboard\.dismiss\(\);\s*onClose\(\);/);
    // Safe area and keyboard: SafeAreaView + KeyboardAvoidingView on iOS, padding on Android
    // (`PhoneFrame`, shared with the docked input).
    const frame = between(editorSource, "function PhoneFrame(", "const DOCK_BACKDROP");
    expect(frame).toMatch(/Platform\.OS === "ios" \? \([\s\S]*<SafeAreaView[\s\S]*<KeyboardAvoidingView behavior="padding"[\s\S]*<AndroidPage background=\{background\}>/);
    const android = between(editorSource, "function AndroidPage(", "export function FieldEditor(");
    expect(android).toContain("paddingTop: StatusBar.currentHeight ?? 0");
    // The bottom padding comes from measured geometry: the root's frame and the keyboard's edge.
    expect(android).toContain("const keyboard = usePageKeyboard();");
    expect(android).toMatch(/onLayout=\{\(event\) => \{\s*const \{ y, height, width \} = event\.nativeEvent\.layout;/);
    expect(android).toContain("phoneBottomOffset({ windowHeight: rest.current.bottom, rootBottom: frame.bottom, navigationBar }, keyboard)");
    expect(android).toContain("paddingBottom: offset");
    expect(editorSource).not.toContain("pageBottomPadding");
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

  it("guesses the navigation bar only from the screen and window sizes, and only where nothing measured places the card", () => {
    // A window shorter than the screen by a bar: that bar. Nothing readable: the 3-button bar.
    expect(navigationBarInset(800, 752)).toBe(48);
    expect(navigationBarInset(800, 776)).toBe(24);
    expect(navigationBarInset(800, 800)).toBe(ANDROID_NAV_FALLBACK);
    expect(navigationBarInset(800, 500)).toBe(ANDROID_NAV_FALLBACK);
    expect(navigationBarInset(Number.NaN, 800)).toBe(ANDROID_NAV_FALLBACK);
    // Landscape with the bar at a side: as tall as the screen, narrower by the bar: nothing at the bottom.
    expect(navigationBarInset(400, 400, 860, 812)).toBe(0);
    expect(navigationBarInset(400, 400, 860, 860)).toBe(ANDROID_NAV_FALLBACK);
  });

  describe("places the page's footer and the docked card on the keyboard's top edge, from measured geometry", () => {
    // A 3-button bar of 48 pt; the root of the Modal fills an 800 pt window (edge-to-edge) unless said otherwise.
    const full = { windowHeight: 800, rootBottom: 800, navigationBar: 48 };
    const library = (height: number) => ({ height, includesNavigationBar: true });
    const reactNative = (height: number) => ({ height, includesNavigationBar: false });

    it("the keyboard library's height already counts the bar: nothing is added (the 48 pt gap on the phone)", () => {
      // Keyboard 288 pt over a 48 pt bar: its top edge is 336 pt above the window's bottom.
      expect(keyboardTopInWindow(800, library(336), 48)).toBe(464);
      expect(phoneBottomOffset(full, library(336))).toBe(336);
    });

    it("React Native's height leaves the bar out: the bar is added back, to the same edge", () => {
      expect(keyboardTopInWindow(800, reactNative(288), 48)).toBe(464);
      expect(phoneBottomOffset(full, reactNative(288))).toBe(336);
    });

    it("a window that shrank for the keyboard needs nothing more, or only what it did not give back", () => {
      expect(phoneBottomOffset({ ...full, rootBottom: 464 }, library(336))).toBe(0);
      expect(phoneBottomOffset({ ...full, rootBottom: 752 }, library(336))).toBe(288);
      // Shrunk further than the keyboard: never a negative padding.
      expect(phoneBottomOffset({ ...full, rootBottom: 400 }, library(336))).toBe(0);
    });

    it("gesture navigation: a thin handle instead of the bar, read from the same events", () => {
      const gesture = { ...full, navigationBar: 16 };
      expect(phoneBottomOffset(gesture, library(316))).toBe(316);
      expect(phoneBottomOffset(gesture, reactNative(300))).toBe(316);
      expect(phoneBottomOffset(gesture, KEYBOARD_HIDDEN)).toBe(16);
    });

    it("a keyboard with a suggestion strip is simply taller: the card follows its real top edge", () => {
      expect(phoneBottomOffset(full, library(336 + 44))).toBe(380);
      expect(phoneBottomOffset(full, reactNative(288 + 44))).toBe(380);
    });

    it("without a keyboard: the part of the navigation bar inside the root", () => {
      expect(phoneBottomOffset(full, KEYBOARD_HIDDEN)).toBe(48);
      expect(phoneBottomOffset(full, library(0))).toBe(48);
      // A root that already ends above the bar (a window that is not edge-to-edge): nothing.
      expect(phoneBottomOffset({ ...full, rootBottom: 752 }, KEYBOARD_HIDDEN)).toBe(0);
      expect(phoneBottomOffset({ ...full, rootBottom: 776 }, KEYBOARD_HIDDEN)).toBe(24);
    });

    it("landscape: a short window, the bar at a side", () => {
      const landscape = { windowHeight: 400, rootBottom: 400, navigationBar: 0 };
      expect(phoneBottomOffset(landscape, library(200))).toBe(200);
      expect(phoneBottomOffset(landscape, reactNative(200))).toBe(200);
      expect(phoneBottomOffset(landscape, KEYBOARD_HIDDEN)).toBe(0);
      // A Samsung keeps the bar at the bottom in landscape too.
      expect(phoneBottomOffset({ ...landscape, navigationBar: 48 }, library(248))).toBe(248);
    });

    it("not measured yet, or unreadable values: the keyboard's own height", () => {
      expect(phoneBottomOffset({ windowHeight: 0, rootBottom: 0, navigationBar: 48 }, library(336))).toBe(336);
      expect(phoneBottomOffset({ windowHeight: 0, rootBottom: 0, navigationBar: 48 }, reactNative(288))).toBe(336);
      expect(phoneBottomOffset({ windowHeight: Number.NaN, rootBottom: 800, navigationBar: 48 }, library(336))).toBe(336);
      expect(phoneBottomOffset(full, library(Number.NaN))).toBe(48);
      // The root measured below the remembered window height (it grew): the root is the window.
      expect(phoneBottomOffset({ windowHeight: 700, rootBottom: 800, navigationBar: 48 }, library(336))).toBe(336);
    });
  });

  it("reads the keyboard library's height from its events, and React Native's Keyboard until it speaks", () => {
    expect(hostKeyboardHeight({ height: 291.5, duration: 250 })).toBe(291.5);
    expect(hostKeyboardHeight({ height: 0 })).toBe(0);
    expect(hostKeyboardHeight({ height: "300" })).toBe(0);
    expect(hostKeyboardHeight(null)).toBe(0);
    expect(hostKeyboardHeight(undefined)).toBe(0);
    expect([...HOST_KEYBOARD_SHOW_EVENTS, ...HOST_KEYBOARD_HIDE_EVENTS].every((name) => name.startsWith("KeyboardController::"))).toBe(true);
    const hook = between(editorSource, "function subscribePhoneKeyboard(", "function EditorBody(");
    expect(hook).toContain("if (!host.heard) report({ height, includesNavigationBar: false });");
    expect(hook).toContain("report({ height, includesNavigationBar: counted });");
    expect(hook).toMatch(/DeviceEventEmitter\.addListener\(name/);
    // The library counts the bar when the app is edge-to-edge: read as the library reads it.
    const counted = between(editorSource, "function hostCountsNavigationBar(", "function subscribePhoneKeyboard(");
    expect(counted).toContain('TurboModuleRegistry.get("RNEdgeToEdge") != null');
    expect(counted).toContain("getConstants?.().isEdgeToEdge");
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
