/**
 * Decisions behind `TextField` and its large editor, as pure functions (no React, no
 * platform code), so they can be tested without a renderer:
 * which variants grow and get an expand button, how tall a field may become, what "single
 * line" means for a `shortText` value, when a character counter is shown and what it says,
 * how tall the editor's input may be over an on-screen keyboard, and what an open editor
 * does when the form changes underneath it.
 *
 * Nothing here changes what is stored or validated: a TextField still writes a string to
 * the path its `value` is bound to, and `@checks` are evaluated as before.
 */
import { OPEN_CHOICE_PICKER } from "../../shared/a2ui/catalogs";
import { getCallArgs, getCallName, isFunctionCall } from "../../shared/a2ui/dynamic";
import { BASIC_CATALOG_ID } from "../../shared/a2ui/spec";
import type { ComponentDef } from "../../shared/a2ui/types";
import { boundDataPath } from "../../shared/changes/display";
import { inputLabel } from "../../shared/changes/labels";
import { identityOf } from "../../shared/changes/rebase";
import { createScope, evaluateString, evaluateStringList } from "../../shared/eval/evaluate";
import type { FunctionRegistry, FunctionScope } from "../../shared/functions/types";
import { lengthOf } from "../../shared/functions/validators";
import { makeLabel, type Label } from "../../shared/i18n/text";
import type { JsonValue } from "../../shared/model/json";
import { isJsonObject } from "../../shared/model/json";
import { getAt } from "../../shared/model/pointer";
import { msg, type Message, type MessageKey } from "../message";
import { optionValuesOf, otherTextOf } from "./open-choice-logic";

// ---------------------------------------------------------------------------------------
// Variants

export type TextVariant = "shortText" | "longText" | "number" | "obscured";
export type GrowingVariant = "shortText" | "longText";

/** The catalog default is `shortText`; anything unknown is drawn as that. */
export function variantOf(raw: unknown): TextVariant {
  return raw === "longText" || raw === "number" || raw === "obscured" ? raw : "shortText";
}

/**
 * `shortText` and `longText` grow with their content and can be opened in the large editor.
 * `number` and `obscured` stay one fixed line (a wrapped password or number helps nobody).
 */
export function isGrowing(variant: TextVariant): variant is GrowingVariant {
  return variant === "shortText" || variant === "longText";
}

// ---------------------------------------------------------------------------------------
// Height

/** Line height of the body font (15 pt) in a growing field; fixed so "N lines" is a known height. */
export const TEXT_LINE_HEIGHT = 21;
/** Vertical padding of a growing field, top and bottom each. */
export const TEXT_PADDING_VERTICAL = 10;
const BORDER = 1;
/** The smallest height of an input that is touched (the 44 pt line of a field). */
const MIN_INPUT_TOUCH = 44;

/**
 * Lines a field shows before it scrolls inside itself. Fewer on a phone: with the keyboard
 * open about 300 to 400 pt of the screen are left, and a field that fills them leaves no
 * room for its own item title or for a finger to scroll the chat instead of the field.
 */
export const MAX_LINES_WIDE = 8;
export const MAX_LINES_COMPACT = 6;

/** Outer height (border included) of a field that shows `lines` lines. */
export function heightForLines(lines: number): number {
  return lines * TEXT_LINE_HEIGHT + 2 * TEXT_PADDING_VERTICAL + 2 * BORDER;
}

/**
 * Smallest and largest outer height of a growing field. The minimum is what the field had
 * before it could grow (one 44 pt line; 88 pt for `longText`); above the maximum the text
 * scrolls inside the field.
 */
export function inlineHeights(variant: GrowingVariant, compact: boolean): { min: number; max: number } {
  return {
    min: variant === "longText" ? 88 : 44,
    max: heightForLines(compact ? MAX_LINES_COMPACT : MAX_LINES_WIDE),
  };
}

/**
 * How a field is made to follow its content.
 * - `native`: iOS and Android grow a multi-line input by themselves between a minimum and
 *   a maximum height.
 * - `mirror`: a browser `textarea` does not, and reports no height it could shrink back
 *   to. There an invisible copy of the text, laid out with the same font and padding,
 *   gives the box its height and the input fills the box. No measuring, no state, and it
 *   grows and shrinks in the same frame as the text.
 */
export function growthMode(platform: string): "native" | "mirror" {
  return platform === "web" ? "mirror" : "native";
}

/** Zero-width space: gives a trailing empty line a height in the mirror. */
const TRAILING_LINE = String.fromCharCode(0x200b);

/** The text the mirror lays out: never empty, and a trailing line break counts as a line. */
export function mirrorText(value: string, placeholder: string | undefined): string {
  if (value === "") return placeholder || " ";
  return /[\r\n]$/.test(value) ? `${value}${TRAILING_LINE}` : value;
}

/** The editor's chrome around its input: sheet header, context line, footer, paddings. */
export const EDITOR_CHROME_HEIGHT = 260;
/** The editor's input never becomes smaller than this (four lines), also over a keyboard on a small phone. */
export const EDITOR_MIN_INPUT_HEIGHT = heightForLines(4);
/**
 * Smallest height of the editor's input while no keyboard shows (ten lines). The input
 * normally fills the editor; this keeps it large if a host gives the body no height to fill.
 */
export const EDITOR_REST_INPUT_HEIGHT = heightForLines(10);

/**
 * Height limits of the editor's input. While an on-screen keyboard is showing, `max` keeps
 * the input and the controls under it above the keyboard whether or not the host moves the
 * sheet (window height minus keyboard minus the editor's own chrome). `max` is null when no
 * keyboard is reported (desktop, web, hardware keyboard): the input then fills the editor.
 */
export function editorInputBounds(windowHeight: number, keyboardHeight: number): { min: number; max: number | null } {
  if (!(keyboardHeight > 0) || !(windowHeight > 0)) return { min: EDITOR_REST_INPUT_HEIGHT, max: null };
  return {
    min: EDITOR_MIN_INPUT_HEIGHT,
    max: Math.max(EDITOR_MIN_INPUT_HEIGHT, Math.floor(windowHeight - keyboardHeight - EDITOR_CHROME_HEIGHT)),
  };
}

/**
 * What holds the large editor.
 * - `page` (iOS, Android): React Native's own `Modal`, a full-screen page whose multiline input
 *   is the only scroller and scrolls itself natively. The host's `Modal` is a bottom sheet on a
 *   phone whose content drag moves the sheet, and the SDK gives a plugin no way to stop that:
 *   a swipe in a long text either dragged the sheet or, in the SDK's sheet scroller, did not
 *   scroll at all once the keyboard was up. A native `Modal` has no sheet.
 * - `dialog` (web: the desktop app, browsers): the host's `Modal` with a self-scrolling input.
 */
export function editorContainer(platform: string): "page" | "dialog" {
  return platform === "ios" || platform === "android" ? "page" : "dialog";
}

// ---------------------------------------------------------------------------------------
// Phones: typing happens in a surface the plugin owns
//
// When the keyboard opens on a phone, Paseo moves the whole conversation up by the keyboard's
// height without resizing or scrolling the list, and the SDK gives a plugin no way to scroll
// the timeline: an inline input in the lower half of the screen ends up behind the header.
// So on iOS and Android no inline field takes the keyboard. It is drawn as a press target that
// opens the form's editor, in one of two containers of its own (`editorContainerFor`).

/** Whether an inline field is typed into (`type`, the web) or opens the editor when pressed (`press`, phones). */
export function inlineFieldMode(platform: string): "type" | "press" {
  return platform === "ios" || platform === "android" ? "press" : "type";
}

/**
 * The container of one editor session.
 * - `dialog`: the web, whatever the field (the host's dialog, opened by an expand button only).
 * - `page`: the phone's full-screen page, only for a field opened with its expand button
 *   (`large`); a docked card's own expand icon switches to it in the same window.
 * - `dock`: the phone's docked input, a card right above the keyboard, for a press on any field:
 *   one line for a `shortText`, `number` or `obscured` field and for the free-text row of an
 *   `OpenChoicePicker` (`other`), a growing input up to a cap for a `longText` (`dockMultiline`).
 */
export function editorContainerFor(platform: string, _variant: TextVariant, options: { other?: boolean; large?: boolean } = {}): "dialog" | "page" | "dock" {
  if (editorContainer(platform) === "dialog") return "dialog";
  if (options.large === true) return "page";
  return "dock";
}

/**
 * Whether the docked input offers to switch to the full-screen page: for the texts that have an
 * expand button next to the field (`shortText`, `longText`, the free-text row). A number has no
 * use for a large editor, and a password cannot be hidden in a multi-line input.
 */
export function dockExpandable(variant: TextVariant, other: boolean): boolean {
  return other || variant === "shortText" || variant === "longText";
}

/** The docked input of a `longText` is multi-line: Return is a line break there, "Done" is the button. */
export function dockMultiline(variant: TextVariant): boolean {
  return variant === "longText";
}

/** The docked card's height besides its input: the title row, the card's bottom padding and one line of footer. */
export const DOCK_CHROME_HEIGHT = 84;
/** Most lines the docked `longText` input shows before it scrolls inside itself. */
export const DOCK_MAX_LINES = 6;
/** The docked input shows at least this many lines of room when the space above the keyboard is small. */
export const DOCK_MIN_MAX_LINES = 2;

/**
 * Height limits of the docked `longText` input: it grows from one line (a touch target) up to
 * `DOCK_MAX_LINES`, fewer where the card would cover more than half of the visible area above the
 * keyboard (window height minus keyboard), and never fewer than `DOCK_MIN_MAX_LINES`. No keyboard
 * reported (a hardware keyboard): the whole window counts as the area.
 */
export function dockInputBounds(windowHeight: number, keyboardHeight: number): { min: number; max: number } {
  const min = MIN_INPUT_TOUCH;
  const above = windowHeight > 0 ? windowHeight - (keyboardHeight > 0 ? keyboardHeight : 0) : Number.POSITIVE_INFINITY;
  const room = above / 2 - DOCK_CHROME_HEIGHT;
  const fit = Number.isFinite(room) ? Math.floor((room - 2 * TEXT_PADDING_VERTICAL - 2 * BORDER) / TEXT_LINE_HEIGHT) : DOCK_MAX_LINES;
  const lines = Math.min(DOCK_MAX_LINES, Math.max(DOCK_MIN_MAX_LINES, fit));
  return { min, max: Math.max(min, heightForLines(lines)) };
}

/** Keyboard and input props of a field's one-line input, as the inline field had them. */
export interface EditorKeyboard {
  keyboardType: "decimal-pad" | "default";
  secureTextEntry: boolean;
  autoCapitalize: "none" | "sentences";
  autoCorrect: boolean;
}

export function editorKeyboard(variant: TextVariant): EditorKeyboard {
  return {
    keyboardType: variant === "number" ? "decimal-pad" : "default",
    secureTextEntry: variant === "obscured",
    autoCapitalize: variant === "obscured" ? "none" : "sentences",
    autoCorrect: variant !== "obscured",
  };
}

/** The variant an editor session edits (absent on a session that never found its field: by its line rule). */
export function sessionVariant(session: { variant?: TextVariant; singleLine: boolean }): TextVariant {
  return session.variant ?? (session.singleLine ? "shortText" : "longText");
}

/** A dot per character (code point, as `length` counts), as a secure input draws a password. */
export function maskedText(text: string): string {
  return String.fromCharCode(0x2022).repeat(lengthOf(text));
}

/** Most lines the phone's press target shows of a growing field before it cuts the text (its box's own maximum). */
export function inlineMaxLines(compact: boolean): number {
  return compact ? MAX_LINES_COMPACT : MAX_LINES_WIDE;
}

/** Bottom inset assumed for Android's navigation bar when it cannot be read: the 3-button bar. */
export const ANDROID_NAV_FALLBACK = 48;
/** A larger gap between the screen and the window is not a navigation bar (landscape, split screen). */
const ANDROID_NAV_MAX = 64;

/**
 * Height of Android's navigation bar at the bottom of the editor's window. React Native reports
 * no bottom inset: where the window is shorter than the screen by a bar's height that is it;
 * where it is narrower by one and as tall, the bar sits at a side (landscape) and takes nothing
 * at the bottom; else the 3-button bar's height. Only the keyboard-less padding and a keyboard
 * height that leaves the bar out use it (`phoneBottomOffset`): with the keyboard up the
 * keyboard's own height places the card.
 */
export function navigationBarInset(screenHeight: number, windowHeight: number, screenWidth?: number, windowWidth?: number): number {
  const gap = screenHeight - windowHeight;
  if (Number.isFinite(gap) && gap > 0 && gap <= ANDROID_NAV_MAX) return Math.round(gap);
  const side = screenWidth !== undefined && windowWidth !== undefined ? screenWidth - windowWidth : Number.NaN;
  if (gap === 0 && Number.isFinite(side) && side > 0 && side <= ANDROID_NAV_MAX) return 0;
  return ANDROID_NAV_FALLBACK;
}

/**
 * The keyboard as an event reports it: how far its top edge is above the bottom edge of the
 * window that measured it (pt; 0 when it is hidden), and whether that distance counts the
 * navigation bar the keyboard covers. React Native's `Keyboard` leaves the bar out (its
 * Android height is the IME inset minus the system bars' bottom inset); the host's keyboard
 * library counts it when the app is edge-to-edge (it subtracts the bar only for an opaque one).
 */
export interface KeyboardInset {
  height: number;
  includesNavigationBar: boolean;
}

export const KEYBOARD_HIDDEN: KeyboardInset = { height: 0, includesNavigationBar: true };

/** Where the editor's native `Modal` root sits, measured, in its window's coordinates (pt). */
export interface PhoneFrameGeometry {
  /** The window's height: the root's bottom edge while it filled the window (no keyboard). */
  windowHeight: number;
  /** The root's bottom edge now: shorter than the window when the window made room for the keyboard. */
  rootBottom: number;
  /** The navigation bar's height at the window's bottom (`navigationBarInset`). */
  navigationBar: number;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** The keyboard's top edge in the window's coordinates, or null while it is hidden. */
export function keyboardTopInWindow(windowHeight: number, keyboard: KeyboardInset, navigationBar: number): number | null {
  const height = finiteOrZero(keyboard.height);
  if (height === 0) return null;
  return finiteOrZero(windowHeight) - height - (keyboard.includesNavigationBar ? 0 : finiteOrZero(navigationBar));
}

/**
 * The bottom padding that puts the editor's content (the page's footer, the docked card) on the
 * keyboard's top edge: the root's bottom minus the keyboard's top, both measured in the window,
 * never below 0. Right whether or not the window shrank for the keyboard (the root's bottom
 * moves with it), whatever the navigation bar is (gesture handle, 3 buttons, at a side) and
 * however tall the keyboard is (a suggestion strip is part of it). Without a keyboard: what of
 * the navigation bar lies inside the root. Not measured yet (0): the root is taken as filling the
 * window, so the keyboard's height alone.
 */
export function phoneBottomOffset(frame: PhoneFrameGeometry, keyboard: KeyboardInset): number {
  const rootBottom = finiteOrZero(frame.rootBottom);
  const windowHeight = Math.max(finiteOrZero(frame.windowHeight), rootBottom);
  const top = keyboardTopInWindow(windowHeight, keyboard, frame.navigationBar);
  if (top === null) return Math.max(0, finiteOrZero(frame.navigationBar) - (windowHeight - rootBottom));
  return Math.max(0, rootBottom - top);
}

/**
 * When the phone editor focuses its input again after its `Modal` is shown, while no keyboard
 * has shown up: Android raises none for an input focused before the window has focus, and the
 * window gains it some time after `onShow`.
 */
export const TYPING_FOCUS_RETRY_MS = [250, 700] as const;

/**
 * Keyboard events of the host app's keyboard library (react-native-keyboard-controller,
 * on the global device event emitter). On Android it follows the keyboard inside a React
 * Native `Modal`'s own window, where the app's root view, and so React Native's `Keyboard`,
 * may report nothing. Read as an addition: without them the page uses `Keyboard` alone.
 */
export const HOST_KEYBOARD_SHOW_EVENTS = ["KeyboardController::keyboardWillShow", "KeyboardController::keyboardDidShow"] as const;
export const HOST_KEYBOARD_HIDE_EVENTS = ["KeyboardController::keyboardWillHide", "KeyboardController::keyboardDidHide"] as const;

/**
 * The keyboard's height (pt) in such an event, 0 when it carries none: the IME's inset from the
 * bottom of the window it follows, the navigation bar included unless the library was told the
 * bar is opaque (`KeyboardAnimationCallback.getCurrentKeyboardHeight`; edge-to-edge apps make it
 * translucent). See `KeyboardInset`.
 */
export function hostKeyboardHeight(event: unknown): number {
  const height = event !== null && typeof event === "object" ? (event as { height?: unknown }).height : undefined;
  return typeof height === "number" && Number.isFinite(height) && height > 0 ? height : 0;
}

// ---------------------------------------------------------------------------------------
// Single-line values

/** CR, LF, and the Unicode line and paragraph separators (U+2028, U+2029; built from their codes so no such character sits in this file). */
const BREAK_CLASS = `[\\r\\n${String.fromCharCode(0x2028, 0x2029)}]`;
const LINE_BREAK = new RegExp(BREAK_CLASS, "g");
const LINE_BREAK_RUN = new RegExp(`${BREAK_CLASS}+`, "g");

function lineBreakCount(text: string): number {
  return text.match(LINE_BREAK)?.length ?? 0;
}

/**
 * The value a `shortText` field stores after an edit from `previous` to `next`.
 *
 * The field is drawn as a wrapping (multi-line) input so long text stays visible, but its
 * value is one line. The Return key is turned into "done" by the input itself; this covers
 * what still gets through (a paste, Shift+Enter in a browser):
 * - an edit that adds no line break is returned untouched, always. Typing, deleting and
 *   every step of an IME composition (Korean, Japanese, ...) therefore never has its text
 *   rewritten under it, also when the agent's own value already contained a line break;
 * - an edit that only adds line breaks (a typed Enter) changes nothing;
 * - otherwise each run of line breaks becomes one space (a pasted paragraph).
 */
export function toSingleLine(next: string, previous: string): string {
  if (lineBreakCount(next) <= lineBreakCount(previous)) return next;
  if (next.replace(LINE_BREAK, "") === previous.replace(LINE_BREAK, "")) return previous;
  return next.replace(LINE_BREAK_RUN, " ");
}

/**
 * What a change of the input stores: the text exactly as the input reports it (every
 * change is stored, so the stored value never falls behind what the input shows), the
 * one-line form of a text that gained a line break, or null for a typed Enter in a
 * one-line value: nothing is stored and the input shows its value again.
 */
export function valueToStore(text: string, previous: string, singleLine: boolean): string | null {
  if (!singleLine) return text;
  const next = toSingleLine(text, previous);
  return next !== text && next === previous ? null : next;
}

const noop = (): void => undefined;

/**
 * Input props that keep a wrapping input's value on one line: the Return key ends editing
 * instead of inserting a line break. `submitBehavior` is the React Native prop;
 * `blurOnSubmit` together with an `onSubmitEditing` handler is what React Native Web reads.
 * Neither rewrites the text, so an IME composition (Korean, Japanese, ...) is left alone;
 * a Return key that confirms a composition is handled by the platform before this applies.
 */
export const SINGLE_LINE_INPUT = { submitBehavior: "blurAndSubmit", blurOnSubmit: true, returnKeyType: "done", onSubmitEditing: noop } as const;

// ---------------------------------------------------------------------------------------
// The large editor's input owns its text
//
// The editor was first drawn inside the host's modal, which on phones is a bottom sheet
// whose content reaches the screen through a portal, one step after the form renders.
// Phones now use a native page, and the input stays uncontrolled in every container. A
// controlled input there is handed the text of a moment ago while the user types, which
// breaks an IME composition (a Korean final consonant is dropped) and makes the cursor
// stutter on delete. So the editor's input is uncontrolled: it keeps what the user types,
// and the model's text is written into it only when it came from somewhere else (the agent,
// another device, a resolved conflict). The functions below tell those two apart.

/** How long a text this input wrote may still come back from the model as its own echo. */
export const ECHO_WINDOW_MS = 2000;

export interface EditorEcho {
  /** What the input shows, as far as the editor knows. */
  shown: string;
  /** The model's text when it was last looked at. */
  seen: string;
  /** Texts this input wrote that the model may still report, oldest first. */
  sent: Array<{ text: string; at: number }>;
}

export function startEditorEcho(text: string): EditorEcho {
  return { shown: text, seen: text, sent: [] };
}

function recent(sent: EditorEcho["sent"], now: number): EditorEcho["sent"] {
  return sent.filter((entry) => now - entry.at <= ECHO_WINDOW_MS);
}

/**
 * The user edited: `stored` is what was written to the model and what the input now shows.
 * `echoed` is what the model will read back when that differs (the free-text row of an
 * `OpenChoicePicker` holds no blank text: `echoedOtherText`).
 */
export function noteEditorEdit(echo: EditorEcho, stored: string, now: number, echoed: string = stored): EditorEcho {
  return { shown: stored, seen: echo.seen, sent: [...recent(echo.sent, now), { text: echoed, at: now }] };
}

/**
 * The model reads `incoming`. `adopt` is true when that text did not come from this input,
 * so the input has to show it. An unchanged model text (the model has not caught up with
 * the typing yet) and a text this input wrote a moment ago are never adopted.
 */
export function noteModelText(echo: EditorEcho, incoming: string, now: number): { echo: EditorEcho; adopt: boolean } {
  if (incoming === echo.seen) return { echo, adopt: false };
  const sent = recent(echo.sent, now);
  const index = sent.findIndex((entry) => entry.text === incoming);
  if (index >= 0) return { echo: { shown: echo.shown, seen: incoming, sent: sent.slice(index + 1) }, adopt: false };
  if (incoming === echo.shown) return { echo: { shown: echo.shown, seen: incoming, sent }, adopt: false };
  return { echo: startEditorEcho(incoming), adopt: true };
}

// ---------------------------------------------------------------------------------------
// Character counter

function lengthCallLimit(condition: unknown, ownPath: string, scopePath: string): number | null {
  if (!isFunctionCall(condition) || getCallName(condition) !== "length") return null;
  if (condition.catalogId !== undefined && condition.catalogId !== BASIC_CATALOG_ID) return null;
  const args = getCallArgs(condition);
  if (boundDataPath(args.value, scopePath) !== ownPath) return null;
  const max = args.max;
  if (typeof max !== "number" || !Number.isFinite(max) || max < 0) return null;
  // `length` fails when the size is greater than `max`, so 200.5 allows 200 characters.
  return Math.floor(max);
}

/**
 * The character limit of a field, when its `@checks` state one in a form this renderer can
 * read for certain: a `length` call on the field's own value (the same data path as its
 * `value` binding) with a literal `max`, as the condition of a rule or directly inside an
 * `and`. Several such limits: the smallest. Anything else (a `regex`, a `max` read from
 * data, a limit inside `or`/`not`) gives null, and no counter is shown: a wrong number
 * would be worse than none.
 */
export function lengthLimit(checks: unknown, value: unknown, scopePath: string): number | null {
  const ownPath = boundDataPath(value, scopePath);
  if (ownPath === null || !Array.isArray(checks)) return null;
  let limit: number | null = null;
  const consider = (condition: unknown) => {
    const found = lengthCallLimit(condition, ownPath, scopePath);
    if (found !== null && (limit === null || found < limit)) limit = found;
  };
  for (const rule of checks) {
    if (!isJsonObject(rule)) continue;
    const condition: unknown = rule.condition;
    consider(condition);
    if (isFunctionCall(condition) && getCallName(condition) === "and") {
      const values: unknown = getCallArgs(condition).values;
      if (Array.isArray(values)) values.forEach(consider);
    }
  }
  return limit;
}

/** Share of the limit from which the counter is drawn as a warning. */
export const COUNTER_NEAR_RATIO = 0.9;

export interface Counter {
  count: number;
  max: number;
  /** `near`: at least 90 % of the limit is used; `over`: the `length` check fails. */
  state: "ok" | "near" | "over";
  /** `132 / 200`: digits only, the same in every language. */
  text: string;
  /** For screen readers: "132 of 200 characters", worded by the component. */
  spoken: Message;
}

/** Counts `value` exactly as the `length` function does (code points; see `lengthOf`). */
export function counterOf(value: unknown, max: number): Counter {
  const count = lengthOf(value);
  const state = count > max ? "over" : max > 0 && count >= Math.ceil(max * COUNTER_NEAR_RATIO) ? "near" : "ok";
  const spoken = state === "over" ? msg("field.counterOver", { used: count, max, over: count - max }) : msg("field.counter", { used: count, max });
  return { count, max, state, text: `${count} / ${max}`, spoken };
}

// ---------------------------------------------------------------------------------------
// The large editor

/** Which drawn field an editor belongs to. */
export interface EditorTarget {
  componentId: string;
  scopePath: string;
  indexStack: readonly number[];
  /**
   * What the editor edits: the field's own text (a `TextField`, the default), or `"other"`, the
   * text typed into the free-text row of an `OpenChoicePicker` (one element of its array).
   */
  kind?: "other";
  /** Opened by the field's expand button: the full-screen page on a phone, also for a one-line field (`editorContainerFor`). */
  large?: boolean;
}

/**
 * What tells one field from another when the agent re-sends a list: the `id` or `key` of
 * the list item the field sits in (the same fields the server matches items by), else the
 * item's heading. A data path alone names a position, and position 2 can be another item
 * after an update.
 */
export function fieldIdentity(dataModel: JsonValue, scopePath: string, prefix: string): string {
  if (scopePath === "/") return "form";
  let item: JsonValue | undefined;
  try {
    item = getAt(dataModel, scopePath);
  } catch {
    item = undefined;
  }
  return identityOf(item) ?? `title:${prefix}`;
}

/** An identity taken from the item's heading: text the user's own typing may change. */
function isHeadingIdentity(identity: string): boolean {
  return identity.startsWith("title:");
}

/** A field as the form shows it right now. */
export interface FieldSnapshot {
  /** Data path the field writes to; null when its value is not a binding (then it cannot be edited). */
  path: string | null;
  identity: string;
  /** The field's current text. */
  text: string;
  /**
   * Headings of the list items the field sits in, in English (`2. CSV export`); empty
   * outside a list. Compared and used to tell items apart, so it has no language.
   */
  prefix: string;
  /** The same headings for display: an item without a heading is the `Item 2` token. */
  prefixLabel: Label;
  /** The field's own name (`Note`). */
  label: string;
  /** `shortText`, `number`, `obscured` and the free-text row: the value is one line. */
  singleLine: boolean;
  /** The TextField's variant (`shortText` for the free-text row); absent where unknown, then read from `singleLine`. */
  variant?: TextVariant;
  /** Row revision (increments on every agent update). */
  revision: number;
  /**
   * Set when the text is the typed answer of an `OpenChoicePicker` (`EditorTarget.kind`
   * `"other"`) and not a value of its own: what the editor needs to write it back into the array.
   */
  other?: OtherInfo;
}

/** The picker whose free-text row an editor edits. */
export interface OtherInfo {
  /** The row's own label as the agent wrote it; "" when it has none (the app then says "Other"). */
  label: string;
  /** The option values: an element of the array that equals none of them is the typed text. */
  optionValues: string[];
  /** `mutuallyExclusive`: the array holds one element. */
  single: boolean;
}

/** Everything the editor needs to draw a field that is on the form. */
export interface FieldInfo {
  def: ComponentDef;
  scope: FunctionScope;
  snapshot: FieldSnapshot;
}

/**
 * The field `target` names, or null when the form no longer draws it: the component is
 * gone or disconnected, it is no longer a TextField (or, for the `"other"` kind, an
 * `OpenChoicePicker`), or its list item does not exist any more. The names come from the walk
 * the change log uses. Every variant is found: on a phone `number` and `obscured` fields are
 * typed in the docked input too (a field that turns into another kind of variant detaches the
 * editor: `advanceEditorSession`).
 */
export function fieldInfoOf(
  components: Record<string, ComponentDef>,
  dataModel: JsonValue,
  functions: FunctionRegistry,
  target: EditorTarget,
  revision: number,
): FieldInfo | null {
  const def = components[target.componentId];
  if (!def) return null;
  const other = target.kind === "other";
  if (other ? def.component !== OPEN_CHOICE_PICKER : def.component !== "TextField") return null;
  const variant = variantOf(def.variant);
  const name = inputLabel(components, dataModel, functions, target.componentId, target.scopePath);
  if (name === null) return null;
  const scope = createScope(dataModel, functions, { scopePath: target.scopePath, indexStack: [...target.indexStack] });
  const snapshot: FieldSnapshot = {
    path: boundDataPath(def.value, target.scopePath),
    identity: fieldIdentity(dataModel, target.scopePath, name.prefix),
    text: evaluateString(def.value, scope).value,
    prefix: name.prefix,
    prefixLabel: makeLabel(name.prefixParts),
    label: name.label,
    singleLine: variant !== "longText",
    variant,
    revision,
  };
  if (other) {
    // The row's box is one line, and its text is the one element of the array that is no option.
    const optionValues = optionValuesOf(def.options);
    snapshot.text = otherTextOf(evaluateStringList(def.value, scope).value, optionValues);
    snapshot.singleLine = true;
    snapshot.variant = "shortText";
    snapshot.other = {
      label: def.otherLabel !== undefined ? evaluateString(def.otherLabel, scope).value : "",
      optionValues,
      single: def.variant !== "multipleSelection",
    };
  }
  return { def, scope, snapshot };
}

/**
 * An open editor. It follows its field while the field is the one it was opened on. Once
 * the field is gone, or turned into the field of another item, the editor is `detached`:
 * it stops writing and keeps the last text and name it showed, so nothing the user types
 * goes to a field they are not looking at.
 */
export interface EditorSession extends FieldSnapshot {
  detached: null | "removed" | "moved";
}

export function openEditorSession(field: FieldSnapshot | null): EditorSession {
  if (field === null) {
    return { path: null, identity: "", text: "", prefix: "", prefixLabel: "", label: "", singleLine: false, revision: 0, detached: "removed" };
  }
  return { ...field, detached: null };
}

function sameOther(a: OtherInfo | undefined, b: OtherInfo | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.label === b.label && a.single === b.single && a.optionValues.length === b.optionValues.length && a.optionValues.every((value, index) => value === b.optionValues[index]);
}

function sameSnapshot(a: FieldSnapshot, b: FieldSnapshot): boolean {
  return (
    sameOther(a.other, b.other) &&
    a.path === b.path &&
    a.identity === b.identity &&
    a.text === b.text &&
    a.prefix === b.prefix &&
    a.label === b.label &&
    a.singleLine === b.singleLine &&
    a.variant === b.variant &&
    a.revision === b.revision
  );
}

/**
 * The session after the form changed (`field` is null when the field is not drawn any
 * more). Returns the same object when nothing changed.
 *
 * An item with an `id` or `key` is another item exactly when that changes. An item without
 * one is told apart by its heading, which the user's own typing can change too (a heading
 * bound to a field of the item); only an agent update (a new revision) can put another
 * item at the same position, so a changed heading detaches the editor only then.
 */
export function advanceEditorSession(session: EditorSession, field: FieldSnapshot | null): EditorSession {
  if (session.detached !== null) return session;
  if (field === null) return { ...session, detached: "removed" };
  // A text that became a number or a password (or back) is no longer the field that was opened:
  // the editor would show it with the wrong keyboard, or a password in clear.
  if (!sameEditingKind(sessionVariant(session), sessionVariant(field))) return { ...session, detached: "removed" };
  if (field.path !== session.path) return { ...session, detached: "moved" };
  if (field.identity !== session.identity && (!isHeadingIdentity(session.identity) || !isHeadingIdentity(field.identity) || field.revision !== session.revision)) {
    return { ...session, detached: "moved" };
  }
  return sameSnapshot(session, field) ? session : { ...field, detached: null };
}

/** `shortText` and `longText` are the same kind of text (a field may switch between them); `number` and `obscured` are each their own. */
function sameEditingKind(a: TextVariant, b: TextVariant): boolean {
  return a === b || (isGrowing(a) && isGrowing(b));
}

export interface EditorView {
  /** The user can type. */
  editable: boolean;
  /** Why the editor is read-only (the key of the message that says so); null when it is not. */
  notice: MessageKey | null;
}

/** The form was submitted: "Edit again" under the form reopens it. */
export const READ_ONLY_SUBMITTED: MessageKey = "editor.readOnlySubmitted";
/** The agent changed the form and the field is no longer part of it. */
export const READ_ONLY_REMOVED: MessageKey = "editor.readOnlyRemoved";
/** The agent changed the list the field belongs to; the editor stopped following it. */
export const READ_ONLY_MOVED: MessageKey = "editor.readOnlyMoved";
/** The field shows a fixed value (its `value` is not a binding). */
export const READ_ONLY_UNBOUND: MessageKey = "editor.readOnlyUnbound";

/** Whether the user can type in the editor of `session` on a form that is `locked` (submitted) or not. */
export function editorView(session: EditorSession, locked: boolean): EditorView {
  if (session.detached === "removed") return { editable: false, notice: READ_ONLY_REMOVED };
  if (session.detached === "moved") return { editable: false, notice: READ_ONLY_MOVED };
  if (locked) return { editable: false, notice: READ_ONLY_SUBMITTED };
  if (session.path === null) return { editable: false, notice: READ_ONLY_UNBOUND };
  return { editable: true, notice: null };
}

/**
 * The editor's title: the field's own name (the agent's text, shown as it is), or a general
 * word for a field without any name, with "(read-only)" when the user cannot type.
 */
export interface EditorTitle {
  /** The field's name; null when it has none and the app's word for "text" is used. */
  name: string | null;
  readOnly: boolean;
  /**
   * Only for the free-text row of an `OpenChoicePicker`: the row's own label as the agent wrote
   * it ("" for none, the app then says "Other"); the title is the name and this together.
   */
  other?: string;
}

export function editorTitle(session: Pick<EditorSession, "label" | "other">, editable: boolean): EditorTitle {
  const title: EditorTitle = { name: session.label || null, readOnly: !editable };
  return session.other ? { ...title, other: session.other.label } : title;
}

/** Text as compared for "is this the same thing said twice": one case, one spacing, one Unicode form. */
function plainText(text: string): string {
  return text.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

/** A letter or digit of any script; a space, a quotation mark or other punctuation is a word edge. */
function isWordCharacter(character: string): boolean {
  if (character === "") return false;
  const code = character.charCodeAt(0);
  if (code < 0x80) return /[0-9A-Za-z]/.test(character);
  // General punctuation, CJK punctuation, brackets and quotation marks of the wide forms.
  const punctuation = (code >= 0x2000 && code <= 0x206f) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xff0f) || code === 0xa0 || code === 0xb7;
  return !punctuation;
}

/** Whether `inner` occurs in `outer` with a word edge on both sides (so `Q1` is not found in `Q10`). */
function containsWords(outer: string, inner: string): boolean {
  for (let at = outer.indexOf(inner); at >= 0; at = outer.indexOf(inner, at + 1)) {
    if (!isWordCharacter(at === 0 ? "" : outer[at - 1]!) && !isWordCharacter(outer[at + inner.length] ?? "")) return true;
  }
  return false;
}

/**
 * The context line under an editor's title, or null when it would add nothing. The context is
 * the heading of the list item the field sits in (`2. CSV export`; "" outside a list). It is
 * dropped when it is empty, says the same as the title, or is already contained in the title
 * (the title `Note (read-only)` holds the context `Note`). A context that merely contains the
 * title's words (`2. CSV export` for the title `CSV export`) says more, so it is kept.
 */
export function editorContext(title: string, context: string): string | null {
  const own = plainText(context);
  if (own === "") return null;
  const said = plainText(title);
  if (own === said || containsWords(said, own)) return null;
  return context.trim();
}

/** What the editor's header says: the title, the one context line (or none), and all of it as spoken. */
export interface EditorHeader {
  title: string;
  context: string | null;
  /** The full text for a screen reader, whatever is cut on screen. */
  spoken: string;
}

export function editorHeader(title: string, itemHeading: string): EditorHeader {
  const context = editorContext(title, itemHeading);
  return { title, context, spoken: context === null ? title : `${title}. ${context}` };
}

/** The panel with the full header text is never shorter than this (it scrolls beyond it). */
export const HEADER_PANEL_MIN_HEIGHT = 96;
/** The bars of the phone page besides the header's panel and the input: header, footer, paddings. */
const HEADER_PANEL_RESERVE = 120;

/**
 * Largest height of the panel that opens over the phone page's input to show the full title and
 * context: at most half the window, and small enough that the input's minimum height stays
 * visible below it above the keyboard. It lies over the input, so it never makes it smaller.
 */
export function headerPanelMaxHeight(windowHeight: number, keyboardHeight: number): number {
  if (!(windowHeight > 0)) return HEADER_PANEL_MIN_HEIGHT;
  const keyboard = keyboardHeight > 0 ? keyboardHeight : 0;
  const room = Math.floor(windowHeight - keyboard - HEADER_PANEL_RESERVE - EDITOR_MIN_INPUT_HEIGHT);
  return Math.max(HEADER_PANEL_MIN_HEIGHT, Math.min(Math.floor(windowHeight / 2), room));
}

/**
 * How long after its form's row disappeared an editor is opened again by another row of
 * the same form (a form moves to a new row when the agent's turn ends: the new row mounts
 * and the old one unmounts within a moment). After this the editor stays closed: a form
 * that comes back later must not pop an editor open by itself.
 */
export const REOPEN_WINDOW_MS = 3000;

export function shouldReopenEditor(releasedAt: number | null, now: number): boolean {
  return releasedAt !== null && now >= releasedAt && now - releasedAt <= REOPEN_WINDOW_MS;
}
