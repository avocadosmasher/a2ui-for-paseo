/**
 * The large text editor of a form, with one big input for a `shortText` or `longText` field.
 * Where it is drawn depends on the platform (`editorContainer`):
 * - iOS and Android: a full-screen page in React Native's own `Modal` (`EditorPage`): a header
 *   bar with the title (one line, cut with an ellipsis) and "Done", under it at most one line of
 *   context (`editorHeader`: the item's heading, and only when the title does not say it), the
 *   input filling the rest, the footer above the keyboard. A tap on the title or the context
 *   opens the full text in a scrolling panel laid over the page, so the input never shrinks. The multiline input is the only scroller and scrolls itself natively. The
 *   host's `Modal` is a bottom sheet on a phone whose content drag moves the sheet, and the SDK
 *   gives a plugin no way to stop that (see "Gestures in the phone sheet" in ARCHITECTURE.md).
 * - iOS and Android, one-line fields (`EditorDock`): on a phone no inline field takes the
 *   keyboard (the phone input rule, `inlineFieldMode`); pressing a `shortText`, `number` or
 *   `obscured` field or the free-text row opens a transparent native `Modal` over the dimmed
 *   chat with a card right above the keyboard: the name, a one-line input with the field's
 *   keyboard and "Done", the check messages and counter. Its expand icon draws the page in the
 *   same window. `editorContainerFor` decides; the container is kept until the editor closes.
 * - Web (the desktop app, browsers): Paseo's `Modal` dialog, whose input scrolls itself.
 * All draw the same `EditorBody` on the same session; only the container differs.
 *
 * It is drawn once per form by `SurfaceView`, not by the field, so it stays open when the
 * agent changes the form underneath it and can say what happened. Every edit is written
 * with the same `setValue` as the inline field, so it takes the normal save path. It also
 * edits the free-text row of an `OpenChoicePicker` (`session.other`): the text is then one
 * element of the field's array, and every text typed is handed to the drawn picker, which
 * takes it as if typed into its own box (`../state/other-editor-bridge.ts`), or, with no row
 * drawn, written into the array here (`writeOtherText`).
 *
 * The input is uncontrolled. The host draws a sheet's content through a portal, one step
 * behind the form, so a controlled input would be handed stale text while the user types
 * (an IME composition breaks: a Korean final consonant is dropped; the cursor stutters on
 * delete). The input keeps what is typed; the model's text is written into it only when it
 * came from elsewhere (`noteModelText`), by mounting the input again with that text.
 *
 * Dialog layout: the body is not the modal's scroller (`scrollable={false}`), so it fills the
 * height the host gives it; the input takes all the room between the context line (drawn only
 * when `editorHeader` has one: the title is not repeated) and the
 * footer. While an on-screen keyboard shows, its height is also capped by
 * `editorInputBounds`, so "Done", the counter and the check messages stay above the keyboard.
 *
 * Page layout: iOS keeps the safe area (`SafeAreaView`) and lifts the content over the keyboard
 * (`KeyboardAvoidingView`). On Android the page is drawn under the status and navigation bars
 * and the window is not resized for the keyboard (the app is edge-to-edge, and its keyboard
 * library sets every `Modal` window to `adjustNothing`), so the page pads itself: the status
 * bar's height on top, the navigation bar and the keyboard at the bottom (`pageBottomPadding`).
 */
import { Modal, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  DeviceEventEmitter,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal as NativeModal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView as PageScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type TextInput as NativeTextInput,
} from "react-native";
import { CHECKS_KEY } from "../../shared/a2ui/spec";
import { displayText } from "../../shared/changes/display";
import { matchesHash } from "../../shared/changes/hash";
import { nodeKey } from "../../shared/changes/keys";
import { evaluateSafe, evaluateString, evaluateStringList } from "../../shared/eval/evaluate";
import { renderLabel, renderShown } from "../../shared/i18n/render";
import { LABEL_SEPARATOR, type Shown } from "../../shared/i18n/text";
import { shownChecks } from "../components/check-text";
import { echoedOtherText, otherEditorName, otherRowLabel, writeOtherText } from "../components/open-choice-logic";
import { FieldFooter, SafeIcon } from "../components/shared";
import {
  counterOf,
  dockExpandable,
  EDITOR_MIN_INPUT_HEIGHT,
  editorContainer,
  editorContainerFor,
  editorHeader,
  editorKeyboard,
  editorInputBounds,
  editorTitle,
  editorView,
  HOST_KEYBOARD_HIDE_EVENTS,
  HOST_KEYBOARD_SHOW_EVENTS,
  headerPanelMaxHeight,
  hostKeyboardHeight,
  lengthLimit,
  maskedText,
  navigationBarInset,
  noteEditorEdit,
  noteModelText,
  pageBottomPadding,
  SINGLE_LINE_INPUT,
  sessionVariant,
  startEditorEcho,
  valueToStore,
  type EditorEcho,
  type EditorSession,
  type EditorHeader,
  type EditorView,
  type FieldInfo,
} from "../components/text-field-logic";
import { otherEditorBridge } from "../state/other-editor-bridge";
import type { FieldEditorState } from "../state/useFieldEditor";
import { RenderContext, useRenderContext, type RenderContextValue } from "./context";
import { ChoiceButton } from "./ReviewFrame";
import { FONT_CAPTION, FONT_SMALL, MIN_TOUCH } from "./styles";

/** Larger than the inline field: this view is for reading and writing long text. */
const EDITOR_FONT = 16;
const EDITOR_LINE_HEIGHT = 24;

/** Where the editor is drawn on this platform (see the file comment). */
const CONTAINER = editorContainer(Platform.OS);

/** Height of the on-screen keyboard; 0 when none shows (and always on the web). */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => {
    try {
      return typeof Keyboard.metrics === "function" ? (Keyboard.metrics()?.height ?? 0) : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    // iOS announces the keyboard before it moves; Android only afterwards.
    const ios = Platform.OS === "ios";
    const shown = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (event) => setHeight(event?.endCoordinates?.height ?? 0));
    const hidden = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/**
 * Height of the on-screen keyboard over the Android editor page. The page is a `Modal`, a
 * window of its own: React Native's `Keyboard` reads the app's main window and may not see a
 * keyboard raised for it, while the host's keyboard library follows that window too
 * (`HOST_KEYBOARD_SHOW_EVENTS`). Once the library has spoken, `Keyboard` is ignored, so a late
 * "hidden" from the main window (it loses the keyboard to the page) cannot undo a "shown".
 */
function usePageKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const host = { heard: false };
    const fromKeyboard = (next: number) => {
      if (!host.heard) setHeight(next);
    };
    const fromHost = (next: number) => {
      host.heard = true;
      setHeight(next);
    };
    const subscriptions = [
      Keyboard.addListener("keyboardDidShow", (event) => fromKeyboard(event?.endCoordinates?.height ?? 0)),
      Keyboard.addListener("keyboardDidHide", () => fromKeyboard(0)),
      ...HOST_KEYBOARD_SHOW_EVENTS.map((name) => DeviceEventEmitter.addListener(name, (event: unknown) => fromHost(hostKeyboardHeight(event)))),
      ...HOST_KEYBOARD_HIDE_EVENTS.map((name) => DeviceEventEmitter.addListener(name, () => fromHost(0))),
    ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, []);
  return height;
}

/** The keyboard's height over the phone page: Android reads the page's own window, iOS the app's. */
const usePhoneKeyboardHeight = Platform.OS === "android" ? usePageKeyboardHeight : useKeyboardHeight;

function EditorBody({
  session,
  view,
  field,
  context,
  onDone,
  page,
  dock = false,
  inputRef,
}: {
  session: EditorSession;
  view: EditorView;
  field: FieldInfo | null;
  /**
   * The item heading to show above the input (`editorHeader`), or null when the title already
   * says it. Only the dialog draws it; the phone page's header has it.
   */
  context: string | null;
  onDone(): void;
  /** Drawn on the phone page: the header has "Done", and the input simply fills the page. */
  page: boolean;
  /**
   * Drawn in the phone's docked input (with `page`: it is a native `Modal` too): one line, "Done"
   * next to it, nothing that only explains a large editor. The same session, echo and writes.
   */
  dock?: boolean;
  inputRef?: RefObject<NativeTextInput | null>;
}) {
  const { theme, layout, t, stored, surfaceKey, setValue, showAllErrors, touchedPaths, review, unsavedPaths, resolveConflict, reviewBusy, locked } = useRenderContext();
  const dimensions = useWindowDimensions();
  const bounds = editorInputBounds(dimensions.height, useKeyboardHeight());

  const failures = useMemo(() => (field ? shownChecks(field.def, field.scope) : []), [field]);
  const variant = sessionVariant(session);
  // A password is written as the inline `obscured` field writes it, and never shown in clear.
  const masked = variant === "obscured";
  // A character limit is read from a `length` check on the field's own value; on the free-text row
  // that value is the array, which `length` counts in items, so no limit is stated for the text.
  const limit = useMemo(() => (field && !session.other ? lengthLimit(field.def[CHECKS_KEY], field.def.value, field.scope.scopePath) : null), [field, session.other]);
  const counter = field && limit !== null ? counterOf(evaluateSafe(field.def.value, field.scope).value, limit) : null;
  const showErrors = showAllErrors || (session.path !== null && touchedPaths.has(session.path));
  const placeholder = session.other
    ? t("choice.otherPlaceholder")
    : field && field.def.placeholder !== undefined
      ? evaluateString(field.def.placeholder, field.scope).value
      : undefined;

  // What the agent did to this field, by the same rules as the marks around the inline field.
  const conflict = field && session.path !== null ? review.conflictItems.find((item) => item.path === session.path) : undefined;
  let changedFrom: Shown | null = null;
  if (field && !conflict && review.required) {
    const change = review.changesByNode.get(nodeKey(field.def.id, field.scope.scopePath))?.find((entry) => entry.propPath === "value");
    const overwriting = change?.entry.path !== undefined && unsavedPaths.has(change.entry.path);
    if (change && !overwriting && !matchesHash(displayText(field.def, "value", field.scope), change.entry.fromHash)) changedFrom = change.entry.from;
  }

  const name = session.other ? otherEditorName(session.label, otherRowLabel(session.other.label, t("choice.other")), t) : session.label || t("editor.unnamed");
  // The item headings as the app words them (`Item 2` for an item without a heading).
  const prefix = renderLabel(session.prefixLabel, stored);
  const fullName = prefix ? `${prefix}${LABEL_SEPARATOR}${name}` : name;
  const theirs = conflict ? renderShown(conflict.theirs, stored) : "";
  const small = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };
  const box = { borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border };
  const text = { color: theme.colors.foreground, fontSize: EDITOR_FONT, lineHeight: EDITOR_LINE_HEIGHT };
  // On the page the keyboard is kept clear by the page itself, so the input only fills it.
  const size = dock
    ? { flex: 1, minHeight: MIN_TOUCH }
    : page
      ? { flex: 1, minHeight: EDITOR_MIN_INPUT_HEIGHT }
      : { flex: 1, minHeight: bounds.min, maxHeight: bounds.max ?? undefined };

  // The input owns its text (see the file comment). `mounted` is the text it starts from;
  // a new `key` mounts it again when it has to show a text it did not type.
  const [mounted, setMounted] = useState(() => ({ key: 0, text: session.text }));
  const echo = useRef<EditorEcho | null>(null);
  if (echo.current === null) echo.current = startEditorEcho(session.text);
  const modelText = session.text;
  useEffect(() => {
    const checked = noteModelText(echo.current ?? startEditorEcho(modelText), modelText, Date.now());
    echo.current = checked.echo;
    if (checked.adopt) setMounted((previous) => ({ key: previous.key + 1, text: modelText }));
  }, [modelText]);

  // The array of the free-text row as the form holds it, and as it is after an edit that the form
  // has not drawn yet (two edits can arrive before the next render).
  const arrayNow = useRef<string[]>([]);
  arrayNow.current = field && session.other ? evaluateStringList(field.def.value, field.scope).value : [];
  const store = (path: string, value: string) => {
    const other = session.other;
    if (!other) return setValue(path, value, masked ? { masked: true } : undefined);
    if (otherEditorBridge.write(surfaceKey, path, value)) return;
    const next = writeOtherText(arrayNow.current, other.optionValues, other.single, value);
    if (next === null) return;
    arrayNow.current = next;
    setValue(path, next);
  };

  const done = () => {
    Keyboard.dismiss();
    onDone();
  };
  const onChangeText = (next: string) => {
    if (!view.editable || session.path === null) return;
    const current = echo.current ?? startEditorEcho(modelText);
    // Stored exactly as the input reports it, on every change (see `valueToStore`).
    const value = valueToStore(next, current.shown, session.singleLine);
    if (value !== null) {
      echo.current = noteEditorEdit(current, value, Date.now(), session.other ? echoedOtherText(value, session.other.optionValues) : undefined);
      store(session.path, value);
    }
    // Only a line break added to a one-line value is not kept as typed: show the kept text.
    const kept = value ?? current.shown;
    if (kept !== next) setMounted((previous) => ({ key: previous.key + 1, text: kept }));
  };

  // The read-only text's scroller: the SDK's in the host's dialog, React Native's on the page
  // (a native `Modal` has no sheet to share a drag with).
  const ReadScroller = page ? PageScrollView : ScrollView;

  return (
    <View style={dock ? { gap: 8 } : { flex: 1, minHeight: 0, gap: 8 }}>
      {/* The dialog's context line: the item's heading (cut when long) and the field's own name (kept); none when the title says it all. */}
      {page || context === null ? null : (
        <View accessible accessibilityRole="text" accessibilityLabel={t("editor.answering", { name: fullName })} style={{ flexDirection: "row", alignItems: "center" }}>
          <Text selectable numberOfLines={1} style={[small, { flexShrink: 1, minWidth: 0, fontSize: FONT_CAPTION }]}>
            {prefix}
          </Text>
          <Text selectable style={[small, { fontSize: FONT_CAPTION }]}>
            {LABEL_SEPARATOR}
          </Text>
          <Text selectable numberOfLines={1} style={[small, { fontSize: FONT_CAPTION, fontWeight: "600", color: theme.colors.foreground, flexShrink: 0, maxWidth: "60%" }]}>
            {name}
          </Text>
        </View>
      )}

      {session.singleLine && view.editable && !dock ? (
        // Why Return does not start a new line in this large editor.
        <Text selectable style={small}>
          {t("editor.singleLine")}
        </Text>
      ) : null}

      {view.notice ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          accessibilityLabel={t(view.notice)}
          style={[box, { flexDirection: "row", alignItems: "flex-start", padding: layout.compact ? 8 : 10, borderColor: theme.colors.statusWarning, backgroundColor: theme.colors.surface1 }]}
        >
          <View style={{ marginTop: 1, marginRight: 6 }}>
            <SafeIcon name="Lock" size={14} color={theme.colors.statusWarning} />
          </View>
          <Text selectable style={{ flex: 1, minWidth: 0, color: theme.colors.foreground, fontSize: FONT_SMALL }}>
            {t(view.notice)}
          </Text>
        </View>
      ) : null}

      {conflict && session.path !== null ? (
        <View accessibilityLiveRegion="polite" style={[box, { padding: layout.compact ? 8 : 10, borderColor: theme.colors.statusWarning, backgroundColor: theme.colors.surface2 }]}>
          <Text selectable style={{ color: theme.colors.foreground, fontSize: FONT_SMALL, fontWeight: "600" }}>
            {t("conflict.title")}
          </Text>
          <Text selectable style={[small, { marginTop: 4 }]} numberOfLines={3}>
            {`${t("conflict.theirs")} `}
            <Text style={{ color: theme.colors.foreground, fontWeight: "600" }}>{theirs}</Text>
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", margin: -3, marginTop: 5 }}>
            <ChoiceButton
              label={t("conflict.keepMine")}
              hint={t("conflict.keepMineEditorHint")}
              disabled={reviewBusy || locked}
              onPress={() => resolveConflict(conflict.path, "mine")}
              theme={theme}
            />
            <ChoiceButton
              label={t("conflict.useTheirs")}
              hint={t("conflict.useTheirsEditorHint", { value: theirs })}
              primary
              disabled={reviewBusy || locked}
              onPress={() => resolveConflict(conflict.path, "theirs")}
              theme={theme}
            />
          </View>
        </View>
      ) : null}

      {changedFrom !== null ? (
        <Text selectable style={small} numberOfLines={2} accessibilityLiveRegion="polite">
          {`${t("editor.changedWas")} `}
          <Text style={{ textDecorationLine: "line-through" }}>{renderShown(changedFrom, stored)}</Text>
        </Text>
      ) : null}

      {view.editable ? (
        // The input scrolls its own text, on the page and in the dialog alike. In the dock it is
        // one line with "Done" beside it (`DockRow`; elsewhere that adds no view).
        <DockRow dock={dock} done={<DoneButton editable onPress={done} alignSelf="center" />}>
        <TextInput
          key={mounted.key}
          ref={inputRef}
          defaultValue={mounted.text}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel={fullName}
          multiline={!dock}
          {...(session.singleLine ? SINGLE_LINE_INPUT : null)}
          autoFocus
          autoCapitalize="sentences"
          // The dock: the field's own keyboard (numbers, a hidden password), and Return is "Done".
          {...(dock ? { ...editorKeyboard(variant), onSubmitEditing: done } : null)}
          textAlignVertical={dock ? "center" : "top"}
          style={[
            box,
            text,
            size,
            {
              paddingHorizontal: 12,
              paddingTop: 10,
              paddingBottom: 10,
              borderColor: showErrors && failures.length ? theme.colors.statusDanger : theme.colors.border,
              backgroundColor: theme.colors.surface2,
            },
          ]}
        />
        </DockRow>
      ) : (
        // Read-only: plain selectable text in a scroller, so a long answer can be read and copied.
        <ReadScroller
          accessibilityLabel={t("editor.readOnlySpoken", { name: fullName })}
          style={[box, size, { backgroundColor: theme.colors.surface1 }]}
          contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10 }}
        >
          <Text selectable style={[text, session.text === "" ? { color: theme.colors.foregroundMuted } : null]}>
            {session.text === "" ? t("stored.token.empty") : masked ? maskedText(session.text) : session.text}
          </Text>
        </ReadScroller>
      )}

      <FieldFooter failures={failures} showErrors={showErrors} counter={counter} />

      {dock ? (
        // The editable dock has "Done" next to its input; a read-only one closes here.
        view.editable ? null : <DoneButton editable={false} onPress={done} alignSelf="flex-end" />
      ) : page ? null : (
        <DoneButton editable={view.editable} onPress={done} alignSelf={layout.compact ? "stretch" : "flex-end"} />
      )}
    </View>
  );
}

/** The docked input's row: the input and "Done" side by side. Elsewhere the input alone, as before. */
function DockRow({ dock, done, children }: { dock: boolean; done: ReactNode; children: ReactNode }) {
  if (!dock) return <>{children}</>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      {children}
      {done}
    </View>
  );
}

/** "Done" (or "Close" when read-only): below the dialog's body, on the right of the page's header. */
function DoneButton({ editable, onPress, alignSelf }: { editable: boolean; onPress(): void; alignSelf: "stretch" | "flex-end" | "center" }) {
  const { theme, t } = useRenderContext();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={editable ? t("common.done") : t("common.close")}
      accessibilityHint={editable ? t("editor.doneHint") : t("editor.closeHint")}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: MIN_TOUCH,
        paddingHorizontal: 24,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        alignSelf,
        backgroundColor: editable ? theme.colors.accent : theme.colors.surface2,
        borderWidth: editable ? 0 : 1,
        borderColor: theme.colors.border,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ color: editable ? theme.colors.accentForeground : theme.colors.foreground, fontSize: 15, fontWeight: "600" }}>
        {editable ? t("common.done") : t("common.close")}
      </Text>
    </Pressable>
  );
}

/** The page turns with the device, like the app (React Native's iOS `Modal` is portrait only by default). */
const PAGE_ORIENTATIONS = ["portrait", "portrait-upside-down", "landscape", "landscape-left", "landscape-right"] as const;

/**
 * Android may not raise the keyboard for an input focused before a `Modal`'s window has focus;
 * focus it again once the window is shown (a focused input ignores a second focus).
 */
function focusWhenShown(inputRef: RefObject<NativeTextInput | null>): void {
  const input = inputRef.current;
  if (!input) return;
  if (Platform.OS === "android" && input.isFocused()) input.blur();
  input.focus();
}

/**
 * The phone's container: a full-screen page in React Native's own `Modal`, sliding in from
 * below. Android's back button closes it like "Done". See the file comment for its layout.
 * The docked input shows the same page in its own `Modal` when the user expands it (`inDock`):
 * two native modals swapped at once can fail to present on iOS, so the dock's window stays and
 * draws the page; its back button then goes to `back` here.
 */
function EditorPage({
  context,
  open,
  header,
  editable,
  onClose,
  inputRef,
  inDock,
  children,
}: {
  context: RenderContextValue;
  open: boolean;
  header: EditorHeader;
  editable: boolean;
  onClose(): void;
  inputRef: RefObject<NativeTextInput | null>;
  /** Drawn inside the docked input's `Modal`: no window of its own; Android's back is handed in here. */
  inDock?: { back: { current: (() => void) | null } };
  children: ReactNode;
}) {
  const { theme, t } = context;
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = usePhoneKeyboardHeight();
  // The title and the context are cut to one line each; a tap opens all of it in a panel over the page.
  const [expanded, setExpanded] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  useEffect(() => {
    if (!open) setExpanded(false);
  }, [open]);
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };
  const onBack = () => (expanded ? setExpanded(false) : close());
  if (inDock) inDock.back.current = onBack;
  const toggle = () => setExpanded((value) => !value);
  const small = { color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION };
  const hint = expanded ? t("editor.headerClose") : t("editor.headerOpen");
  // One bar: the title on one line and "Done"; under it at most one line of context.
  const bar = (
    <View onLayout={(event) => setBarHeight(event.nativeEvent.layout.height)} style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 12, paddingVertical: 2 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={header.spoken}
          accessibilityHint={hint}
          accessibilityState={{ expanded }}
          onPress={toggle}
          style={{ flex: 1, minWidth: 0, minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: 6 }}
        >
          <Text numberOfLines={1} ellipsizeMode="tail" style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 17, fontWeight: "600" }}>
            {header.title}
          </Text>
          <SafeIcon name={expanded ? "ChevronUp" : "ChevronDown"} size={16} color={theme.colors.foregroundMuted} />
        </Pressable>
        <DoneButton editable={editable} onPress={close} alignSelf="center" />
      </View>
      {header.context !== null ? (
        // Touch only: a screen reader has the full text on the title's button.
        <Pressable accessible={false} importantForAccessibility="no" onPress={toggle} style={{ paddingHorizontal: 16, paddingBottom: 6 }}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={small}>
            {header.context}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
  // The full text lies over the top of the input and the rest dims; the input keeps its height.
  const panel = expanded ? (
    <View style={{ position: "absolute", top: barHeight, left: 0, right: 0, bottom: 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("editor.headerClose")}
        onPress={() => setExpanded(false)}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }}
      />
      <View style={{ backgroundColor: theme.colors.surface1, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }}>
        <PageScrollView style={{ maxHeight: headerPanelMaxHeight(windowHeight, keyboard) }} contentContainerStyle={{ padding: 16, gap: 8 }}>
          <Text selectable style={{ color: theme.colors.foreground, fontSize: 17, fontWeight: "600" }}>
            {header.title}
          </Text>
          {header.context !== null ? (
            <Text selectable style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION }}>
              {header.context}
            </Text>
          ) : null}
        </PageScrollView>
      </View>
    </View>
  ) : null;
  const body = <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 }}>{children}</View>;
  const content = (
    <View style={{ flex: 1 }}>
      {bar}
      {body}
      {panel}
    </View>
  );
  const page = <PhoneFrame background={theme.colors.surface0}>{content}</PhoneFrame>;
  if (inDock) return page;
  return (
    <NativeModal
      visible={open}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      supportedOrientations={[...PAGE_ORIENTATIONS]}
      onRequestClose={() => (expanded ? setExpanded(false) : close())}
      onShow={() => focusWhenShown(inputRef)}
    >
      <RenderContext.Provider value={context}>{page}</RenderContext.Provider>
    </NativeModal>
  );
}

/**
 * Safe areas and the keyboard in a phone's native `Modal`, for the page and the docked input
 * alike: iOS keeps the safe area (`SafeAreaView`) and lifts the content over the keyboard
 * (`KeyboardAvoidingView`); Android pads itself (`AndroidPage`).
 */
function PhoneFrame({ background, children }: { background: string; children: ReactNode }) {
  return Platform.OS === "ios" ? (
    <View style={{ flex: 1, backgroundColor: background }}>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          {children}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  ) : (
    <AndroidPage background={background}>{children}</AndroidPage>
  );
}

/** The chat under the docked input dims, as under the page's title panel. */
const DOCK_BACKDROP = "rgba(0,0,0,0.35)";

/**
 * The phone's docked input: React Native's own `Modal`, transparent and fading in, over the
 * dimmed chat; a card right above the keyboard holds the field's name (one line), the one-line
 * input with "Done", and the check messages and counter. The card follows the keyboard with the
 * page's own frame (`PhoneFrame`). A tap on the dimmed chat, Android's back and Return are
 * "Done" (the text is already written). The expand icon shows the full-screen page in this same
 * window (`EditorPage` `inDock`), on the same session.
 */
function EditorDock({
  context,
  open,
  header,
  editable,
  expandable,
  expanded,
  onExpand,
  onClose,
  inputRef,
  page,
  children,
}: {
  context: RenderContextValue;
  open: boolean;
  header: EditorHeader;
  editable: boolean;
  /** The card offers the full-screen page (`dockExpandable`). */
  expandable: boolean;
  /** The user expanded it: the window shows `page` instead of the card. */
  expanded: boolean;
  onExpand(): void;
  onClose(): void;
  inputRef: RefObject<NativeTextInput | null>;
  /** The full-screen page, drawn once expanded. */
  page: ReactNode;
  children: ReactNode;
}) {
  const { theme, t } = context;
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };
  // Android's back: the page's own handling once expanded, else "Done".
  const back = useRef<(() => void) | null>(null);
  const card = (
    <View
      style={{
        backgroundColor: theme.colors.surface1,
        borderTopLeftRadius: 12,
        borderTopRightRadius: 12,
        borderWidth: StyleSheet.hairlineWidth,
        borderBottomWidth: 0,
        borderColor: theme.colors.border,
        paddingLeft: 16,
        paddingRight: 8,
        paddingBottom: 12,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: MIN_TOUCH }}>
        <Text
          selectable
          numberOfLines={1}
          ellipsizeMode="tail"
          accessibilityRole="header"
          accessibilityLabel={header.spoken}
          style={{ flex: 1, minWidth: 0, color: theme.colors.foreground, fontSize: FONT_CAPTION, fontWeight: "600" }}
        >
          {header.title}
        </Text>
        {expandable && editable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("field.expand", { name: header.title })}
            accessibilityHint={t("field.expandHint")}
            onPress={onExpand}
            style={({ pressed }) => ({ width: MIN_TOUCH, height: MIN_TOUCH, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}
          >
            <SafeIcon name="Maximize2" size={16} color={theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
      </View>
      <View style={{ paddingRight: 8 }}>{children}</View>
    </View>
  );
  return (
    <NativeModal
      visible={open}
      transparent
      animationType="fade"
      statusBarTranslucent
      supportedOrientations={[...PAGE_ORIENTATIONS]}
      onRequestClose={() => (back.current && expanded ? back.current() : close())}
      onShow={() => focusWhenShown(inputRef)}
    >
      <RenderContext.Provider value={context}>
        {expanded ? (
          <EditorPage context={context} open={open} header={header} editable={editable} onClose={onClose} inputRef={inputRef} inDock={{ back }}>
            {page}
          </EditorPage>
        ) : (
          <View style={{ flex: 1, backgroundColor: DOCK_BACKDROP }}>
            <PhoneFrame background="transparent">
              {/* The dimmed chat: a tap is "Done". Screen readers use "Done" on the card. */}
              <Pressable accessible={false} importantForAccessibility="no" onPress={close} style={{ flex: 1 }} />
              {card}
            </PhoneFrame>
          </View>
        )}
      </RenderContext.Provider>
    </NativeModal>
  );
}

/**
 * The Android page pads itself (see the file comment): the status bar's height on top, the
 * navigation bar and the keyboard at the bottom, minus what a window that shrank for the
 * keyboard already gave back (`pageBottomPadding`).
 */
function AndroidPage({ background, children }: { background: string; children: ReactNode }) {
  const keyboard = usePageKeyboardHeight();
  const { height: windowHeight } = useWindowDimensions();
  const inset = navigationBarInset(Dimensions.get("screen").height, windowHeight);
  const [height, setHeight] = useState(0);
  // The page's height while no keyboard shows.
  const rest = useRef(0);
  if (keyboard === 0 && height > 0) rest.current = height;
  return (
    <View
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      style={{
        flex: 1,
        backgroundColor: background,
        paddingTop: StatusBar.currentHeight ?? 0,
        paddingBottom: pageBottomPadding(keyboard, rest.current, height, inset),
      }}
    >
      {children}
    </View>
  );
}

export function FieldEditor({ context, editor }: { context: RenderContextValue; editor: FieldEditorState }) {
  const { session, field } = editor;
  const view = session ? editorView(session, context.locked) : null;
  const { t } = context;
  const title = session && view ? editorTitle(session, view.editable) : null;
  const name =
    title?.other !== undefined ? otherEditorName(title.name ?? "", otherRowLabel(title.other, t("choice.other")), t) : (title?.name ?? t("editor.unnamed"));
  const heading = title?.readOnly ? t("editor.titleReadOnly", { name }) : name;
  // The item's heading, as one more line only where the title does not already say it.
  const header = editorHeader(heading, session ? renderLabel(session.prefixLabel, context.stored) : "");
  const inputRef = useRef<NativeTextInput | null>(null);
  // While the page slides away its session is gone: keep the header it showed.
  const shown = useRef({ header, editable: true });
  if (session && view) shown.current = { header, editable: view.editable };
  // The phone's container is chosen when the editor opens and kept until it closes (a field may
  // switch between `shortText` and `longText` underneath it): the page or the docked input.
  const [expanded, setExpanded] = useState(false);
  const opened = useRef<{ container: "page" | "dock"; expandable: boolean } | null>(null);
  if (session === null) opened.current = null;
  else if (opened.current === null) {
    const variant = sessionVariant(session);
    const other = session.other !== undefined;
    opened.current = {
      container: editorContainerFor(Platform.OS, variant, { other, large: editor.large }) === "dock" ? "dock" : "page",
      expandable: dockExpandable(variant, other),
    };
    if (expanded) setExpanded(false);
  }
  const lastOpened = useRef(opened.current);
  if (opened.current) lastOpened.current = opened.current;
  const container = lastOpened.current?.container ?? "page";

  if (CONTAINER === "page") {
    const body = (dock: boolean) =>
      session && view ? <EditorBody session={session} view={view} field={field} context={header.context} onDone={editor.close} page dock={dock} inputRef={inputRef} /> : null;
    return (
      <>
        <EditorPage context={context} open={session !== null && container === "page"} header={shown.current.header} editable={shown.current.editable} onClose={editor.close} inputRef={inputRef}>
          {container === "page" ? body(false) : null}
        </EditorPage>
        <EditorDock
          context={context}
          open={session !== null && container === "dock"}
          header={shown.current.header}
          editable={shown.current.editable}
          expandable={lastOpened.current?.expandable ?? false}
          expanded={expanded}
          onExpand={() => setExpanded(true)}
          onClose={editor.close}
          inputRef={inputRef}
          page={container === "dock" && expanded ? body(false) : null}
        >
          {container === "dock" && !expanded ? body(true) : null}
        </EditorDock>
      </>
    );
  }
  return (
    <Modal
      title={heading}
      open={session !== null}
      onOpenChange={(open) => {
        if (!open) editor.close();
      }}
    >
      <Modal.Content scrollable={false} contentContainerStyle={{ padding: context.layout.compact ? 12 : 20, gap: 0 }}>
        {/* The host may draw the modal outside this React subtree; hand the form context over explicitly. */}
        <RenderContext.Provider value={context}>
          {session && view ? <EditorBody session={session} view={view} field={field} context={header.context} onDone={editor.close} page={false} /> : null}
        </RenderContext.Provider>
      </Modal.Content>
    </Modal>
  );
}
