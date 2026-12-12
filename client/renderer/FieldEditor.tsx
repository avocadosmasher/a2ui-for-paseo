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
 * - iOS and Android, a press on a field (`EditorDock`): on a phone no inline field takes the
 *   keyboard (the phone input rule, `inlineFieldMode`); pressing a `shortText`, `longText`,
 *   `number` or `obscured` field or the free-text row opens a transparent native `Modal` over
 *   the dimmed chat with a card right above the keyboard: the name, an input with the field's
 *   keyboard and "Done" (one line; a `longText` grows from one line up to a cap and then
 *   scrolls itself, and Return is a line break), the check messages and counter. Its expand
 *   icon draws the page in the same window. `editorContainerFor` decides; the container is kept until the editor closes.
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
 * bar's height on top, and at the bottom the distance from its measured bottom edge to the
 * keyboard's top edge (`phoneBottomOffset`), or the navigation bar while no keyboard shows.
 *
 * Focus: both phone containers focus their input when their `Modal` is shown and again while no
 * keyboard came up (`useTypingFocus`): Android shows a `Modal`'s window unfocusable first, so the
 * keyboard asked for by `autoFocus`, and at times by a focus on `onShow`, is refused.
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
  TurboModuleRegistry,
  View,
  useWindowDimensions,
  type TextInput as NativeTextInput,
} from "react-native";
import { CHECKS_KEY } from "../../shared/a2ui/spec";
import { displayText } from "../../shared/changes/display";
import { insertTranscript } from "../../shared/dictation";
import { matchesHash } from "../../shared/changes/hash";
import { nodeKey } from "../../shared/changes/keys";
import { evaluateSafe, evaluateString, evaluateStringList } from "../../shared/eval/evaluate";
import { renderLabel, renderShown } from "../../shared/i18n/render";
import { LABEL_SEPARATOR, type Shown } from "../../shared/i18n/text";
import { shownChecks } from "../components/check-text";
import { echoedOtherText, otherEditorName, otherRowLabel, writeOtherText } from "../components/open-choice-logic";
import { continueTextDictation, DictationLine, MicButton, placeOfField, startTextDictation, useDictationWriter, useFieldDictation } from "../components/DictationButton";
import { caretPlaced, caretReported, dictatable, NO_CARET, type CaretMemory, type CaretSelection } from "../components/dictation-logic";
import { FieldFooter, SafeIcon } from "../components/shared";
import {
  counterOf,
  dockExpandable,
  dockInputBounds,
  dockMultiline,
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
  KEYBOARD_HIDDEN,
  navigationBarInset,
  noteEditorEdit,
  noteModelText,
  phoneBottomOffset,
  SINGLE_LINE_INPUT,
  sessionVariant,
  startEditorEcho,
  TYPING_FOCUS_RETRY_MS,
  valueToStore,
  type EditorEcho,
  type EditorSession,
  type EditorHeader,
  type EditorView,
  type FieldInfo,
  type KeyboardInset,
} from "../components/text-field-logic";
import { fieldKeyOf } from "../state/dictation";
import { dictation as dictations } from "../state/dictation-instance";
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
 * Whether the host's keyboard library counts the navigation bar in its keyboard height: it does
 * when the app is edge-to-edge (its `KeyboardProvider` then makes the bar translucent and
 * subtracts nothing). Read as the library reads it (react-native-is-edge-to-edge); an app whose
 * edge-to-edge cannot be read is taken as edge-to-edge, as React Native makes every app now.
 */
function hostCountsNavigationBar(): boolean {
  try {
    if (TurboModuleRegistry.get("RNEdgeToEdge") != null) return true;
    const info = TurboModuleRegistry.get<{ getConstants?: () => { isEdgeToEdge?: boolean } } & import("react-native").TurboModule>("DeviceInfo");
    const flag = info?.getConstants?.().isEdgeToEdge;
    return flag !== false;
  } catch {
    return true;
  }
}

/**
 * The on-screen keyboard over an Android editor `Modal`, as `KeyboardInset`s. The `Modal` is a
 * window of its own: React Native's `Keyboard` reads the app's main window and may not see a
 * keyboard raised for it, while the host's keyboard library follows that window too
 * (`HOST_KEYBOARD_SHOW_EVENTS`). Once the library has spoken, `Keyboard` is ignored, so a late
 * "hidden" from the main window (it loses the keyboard to the page) cannot undo a "shown".
 * Each source says whether its height counts the navigation bar (`KeyboardInset`). The last
 * reading is kept (`latestPhoneKeyboard`): a frame mounted while the keyboard is up (the docked
 * input expanded to the page, in the same window) starts from it.
 */
function subscribePhoneKeyboard(onChange: (keyboard: KeyboardInset) => void): () => void {
  const host = { heard: false };
  const counted = hostCountsNavigationBar();
  const report = (keyboard: KeyboardInset) => {
    latestPhoneKeyboard = keyboard;
    onChange(keyboard);
  };
  const fromKeyboard = (height: number) => {
    if (!host.heard) report({ height, includesNavigationBar: false });
  };
  const fromHost = (height: number) => {
    host.heard = true;
    report({ height, includesNavigationBar: counted });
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
}

/** The last keyboard reported over an editor `Modal`; hidden again once one closes. */
let latestPhoneKeyboard: KeyboardInset = KEYBOARD_HIDDEN;

/** The keyboard over the Android editor page and docked input (`subscribePhoneKeyboard`). */
function usePageKeyboard(): KeyboardInset {
  const [keyboard, setKeyboard] = useState<KeyboardInset>(() => latestPhoneKeyboard);
  useEffect(() => subscribePhoneKeyboard(setKeyboard), []);
  return keyboard;
}

/** The keyboard's height over the phone page: Android reads the page's own window, iOS the app's. */
const usePhoneKeyboardHeight = Platform.OS === "android" ? () => usePageKeyboard().height : useKeyboardHeight;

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
  const renderContext = useRenderContext();
  const { theme, layout, t, stored, surfaceKey, setValue, showAllErrors, touchedPaths, review, unsavedPaths, resolveConflict, reviewBusy, locked, voiceTyping } = renderContext;
  const dimensions = useWindowDimensions();
  const bounds = editorInputBounds(dimensions.height, useKeyboardHeight());
  const phoneKeyboard = usePhoneKeyboardHeight();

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
  // In the dock the input is one line (a `longText` grows from one line up to a cap that keeps
  // the card to about half of the room above the keyboard, then scrolls inside itself).
  const multiline = !dock || dockMultiline(variant);
  const dockBounds = dockInputBounds(dimensions.height, phoneKeyboard);
  const size = dock
    ? multiline
      ? { flex: 1, minHeight: dockBounds.min, maxHeight: dockBounds.max }
      : { flex: 1, minHeight: MIN_TOUCH }
    : page
      ? { flex: 1, minHeight: EDITOR_MIN_INPUT_HEIGHT }
      : { flex: 1, minHeight: bounds.min, maxHeight: bounds.max ?? undefined };

  // The input owns its text (see the file comment). `mounted` is the text it starts from;
  // a new `key` mounts it again when it has to show a text it did not type.
  // `caret`: where the input is to put its caret once mounted (after dictated words went in).
  const [mounted, setMounted] = useState<{ key: number; text: string; caret?: number }>(() => ({ key: 0, text: session.text }));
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

  // Voice typing (renderer behaviour): a microphone button beside the input, in the dock as on the
  // page and in the dialog. While a dictation runs the input is read-only, so the words are the
  // only writer; they go in at the caret through the same path as typing (echo, writes, the
  // free-text row's bridge), and the input is mounted again with the new text.
  const fieldKey = session.path === null ? null : fieldKeyOf(surfaceKey, session.path);
  const dictation = useFieldDictation(fieldKey);
  const micShown =
    fieldKey !== null && dictatable({ variant: session.other ? "other" : variant, available: voiceTyping?.available ?? false, capable: true, editable: view.editable });
  // Where the next words go: the caret after the last ones, so pressing the microphone again goes
  // on from there. The input mounted again with the new text reports a selection of its own while
  // it settles (`caretReported` ignores it), and the caret is placed in it (`placeCaret`).
  const caret = useRef<CaretMemory>(NO_CARET);
  const ownInput = useRef<NativeTextInput | null>(null);
  const input = inputRef ?? ownInput;
  useDictationWriter(fieldKey, "editor", (spoken) => {
    if (!view.editable || session.path === null) return false;
    const current = echo.current ?? startEditorEcho(modelText);
    const next = insertTranscript(current.shown, caret.current.caret, spoken, session.singleLine);
    caret.current = caretPlaced(next.caret, Date.now());
    onChangeText(next.text);
    setMounted((previous) => ({ key: previous.key + 1, text: next.text, caret: next.caret }));
    return true;
  });
  useEffect(() => {
    if (mounted.caret === undefined) return;
    placeCaret(input.current, { start: mounted.caret, end: mounted.caret });
  }, [mounted.key]);
  const mic = micShown && fieldKey !== null ? <MicButton fieldKey={fieldKey} name={fullName} role="editor" /> : null;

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
        // one line with the microphone and "Done" beside it (`DockRow`; elsewhere that adds no view).
        <DockRow dock={dock} bottom={multiline} done={<MicAndDone mic={mic} done={<DoneButton editable onPress={done} alignSelf="center" />} />}>
        <TextInput
          key={mounted.key}
          ref={input}
          defaultValue={mounted.text}
          onChangeText={onChangeText}
          onSelectionChange={(event) => {
            caret.current = caretReported(caret.current, event.nativeEvent.selection, Date.now(), dictation.active);
          }}
          editable={!dictation.active}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel={fullName}
          multiline={multiline}
          {...(session.singleLine ? SINGLE_LINE_INPUT : null)}
          autoFocus
          autoCapitalize="sentences"
          // The dock: the field's own keyboard (numbers, a hidden password), and Return is "Done"
          // (a `longText` takes a line break instead; "Done" is the button).
          {...(dock ? { ...editorKeyboard(variant), ...(multiline ? null : { onSubmitEditing: done }) } : null)}
          textAlignVertical={dock && !multiline ? "center" : "top"}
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

      {fieldKey !== null && view.editable ? (
        // The microphone sits beside "Done" everywhere (the dock's input row, the page's header,
        // the dialog's footer); here is the line under the input, with a held recording's choices.
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <DictationLine
              fieldKey={fieldKey}
              held={{
                kind: "text",
                again: () => {
                  if (voiceTyping) startTextDictation({ fieldKey, role: "editor", transport: voiceTyping.transport, place: placeOfField(renderContext, fieldKey) });
                },
                // More words after the held ones, at the same caret, as one text.
                ...(voiceTyping?.available
                  ? { continue: () => continueTextDictation({ fieldKey, role: "editor", transport: voiceTyping.transport, place: placeOfField(renderContext, fieldKey) }) }
                  : {}),
              }}
            />
          </View>
        </View>
      ) : null}
      <FieldFooter failures={failures} showErrors={showErrors} counter={counter} />

      {dock ? (
        // The editable dock has "Done" next to its input; a read-only one closes here.
        view.editable ? null : <DoneButton editable={false} onPress={done} alignSelf="flex-end" />
      ) : page ? null : (
        // The dialog's footer: the microphone right beside "Done" (on a narrow window "Done" fills the rest).
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 }}>
          {view.editable ? mic : null}
          {layout.compact ? (
            <View style={{ flex: 1 }}>
              <DoneButton editable={view.editable} onPress={done} alignSelf="stretch" />
            </View>
          ) : (
            <DoneButton editable={view.editable} onPress={done} alignSelf="flex-end" />
          )}
        </View>
      )}
    </View>
  );
}

/** The microphone (when the field has one) immediately left of "Done", centred on it. */
function MicAndDone({ mic, done }: { mic: ReactNode; done: ReactNode }) {
  if (!mic) return <>{done}</>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {mic}
      {done}
    </View>
  );
}

/**
 * The microphone of the large editor's field, for the phone page's header (beside its "Done"):
 * drawn where the field can be dictated into, as in `EditorBody`.
 */
function EditorMic({ session, editable, name }: { session: EditorSession; editable: boolean; name: string }) {
  const { surfaceKey, voiceTyping } = useRenderContext();
  if (session.path === null) return null;
  const variant = sessionVariant(session);
  if (!dictatable({ variant: session.other ? "other" : variant, available: voiceTyping?.available ?? false, capable: true, editable })) return null;
  return <MicButton fieldKey={fieldKeyOf(surfaceKey, session.path)} name={name} role="editor" />;
}

/** The docked input's row: the input and "Done" side by side. Elsewhere the input alone, as before. */
function DockRow({ dock, bottom, done, children }: { dock: boolean; bottom: boolean; done: ReactNode; children: ReactNode }) {
  if (!dock) return <>{children}</>;
  // A growing input has "Done" at its foot; a one-line input has it beside its middle.
  return (
    <View style={{ flexDirection: "row", alignItems: bottom ? "flex-end" : "center", gap: 8 }}>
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
 * Puts the caret of a mounted input at `selection`: React Native's `setSelection` on iOS and
 * Android, the DOM's `setSelectionRange` on the web (react-native-web hands back the element).
 */
function placeCaret(node: unknown, selection: CaretSelection): void {
  const target = node as { setSelection?: (start: number, end: number) => void; setSelectionRange?: (start: number, end: number) => void } | null;
  try {
    if (typeof target?.setSelection === "function") target.setSelection(selection.start, selection.end);
    else if (typeof target?.setSelectionRange === "function") target.setSelectionRange(selection.start, selection.end);
  } catch {
    // The input is gone; the next words go at the caret remembered here.
  }
}

/**
 * Focuses the input of a phone editor whose `Modal` was just shown, so one tap opens the keyboard.
 * Android creates a `Modal`'s window unfocusable and shows it before it may take focus
 * (`ReactModalHostView`); the input's `autoFocus` asks for the keyboard while it is attached, and
 * the input method refuses a window without focus. The window gains it shortly after `onShow`, so
 * the input is focused on `onShow` (blurred first: a focused input ignores a second focus) and
 * again at `TYPING_FOCUS_RETRY_MS` while no keyboard has shown up. Each attempt reads the ref
 * then, so an input mounted after `onShow` is still found. Returns the cancel.
 */
function startTypingFocus(inputRef: RefObject<NativeTextInput | null>): () => void {
  const attempt = () => {
    const input = inputRef.current;
    if (!input) return;
    if (Platform.OS === "android" && input.isFocused()) input.blur();
    input.focus();
  };
  attempt();
  if (Platform.OS !== "android") return () => {};
  let shown = false;
  const stop = subscribePhoneKeyboard((keyboard) => {
    if (keyboard.height > 0) shown = true;
  });
  const timers = TYPING_FOCUS_RETRY_MS.map((delay) =>
    setTimeout(() => {
      if (!shown && !Keyboard.isVisible()) attempt();
    }, delay),
  );
  return () => {
    stop();
    for (const timer of timers) clearTimeout(timer);
  };
}

/**
 * `onShow` of a phone editor's `Modal` (`startTypingFocus`), stopped when it closes or unmounts.
 * A `Modal` that closes takes its keyboard with it (`latestPhoneKeyboard`).
 */
function useTypingFocus(inputRef: RefObject<NativeTextInput | null>, open: boolean): () => void {
  const cancel = useRef<(() => void) | null>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (open) return;
    cancel.current?.();
    cancel.current = null;
    if (closed) latestPhoneKeyboard = KEYBOARD_HIDDEN;
  }, [open]);
  useEffect(
    () => () => {
      cancel.current?.();
      cancel.current = null;
    },
    [],
  );
  return () => {
    cancel.current?.();
    cancel.current = startTypingFocus(inputRef);
  };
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
  headerAction,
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
  /** The field's microphone, in the header right beside "Done" (`EditorMic`). */
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  const { theme, t } = context;
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = usePhoneKeyboardHeight();
  const focusOnShow = useTypingFocus(inputRef, open && !inDock);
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
        <MicAndDone mic={headerAction} done={<DoneButton editable={editable} onPress={close} alignSelf="center" />} />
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
      navigationBarTranslucent
      supportedOrientations={[...PAGE_ORIENTATIONS]}
      onRequestClose={() => (expanded ? setExpanded(false) : close())}
      onShow={focusOnShow}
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

/**
 * The chat under the docked input dims. Darker than the page's title panel: the host moves the
 * chat and its composer up with the keyboard behind the card (its keyboard library reports the
 * `Modal`'s keyboard to the app), and that composer must not read as a second input.
 */
const DOCK_BACKDROP = "rgba(0,0,0,0.5)";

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
  pageAction,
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
  /** The page's header microphone, once expanded. */
  pageAction?: ReactNode;
  children: ReactNode;
}) {
  const { theme, t } = context;
  const focusOnShow = useTypingFocus(inputRef, open);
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
      navigationBarTranslucent
      supportedOrientations={[...PAGE_ORIENTATIONS]}
      onRequestClose={() => (back.current && expanded ? back.current() : close())}
      onShow={focusOnShow}
    >
      <RenderContext.Provider value={context}>
        {expanded ? (
          <EditorPage context={context} open={open} header={header} editable={editable} onClose={onClose} inputRef={inputRef} inDock={{ back }} headerAction={pageAction}>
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
 * The Android page pads itself (see the file comment): the status bar's height on top, and at the
 * bottom `phoneBottomOffset` from measured geometry: its own frame (the `Modal`'s root, drawn
 * under both system bars so it fills the window) and the keyboard's top edge in that window.
 * The window's height is the lowest bottom edge the root has had at this width (it fills the
 * window until a window that resizes for the keyboard shrinks it), so neither the order of the
 * keyboard's event and the layout nor a turn of the device misleads it.
 */
function AndroidPage({ background, children }: { background: string; children: ReactNode }) {
  const keyboard = usePageKeyboard();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const screen = Dimensions.get("screen");
  const navigationBar = navigationBarInset(screen.height, windowHeight, screen.width, windowWidth);
  const [frame, setFrame] = useState({ bottom: 0, width: 0 });
  // The root's frame while it filled the window: the window's height.
  const rest = useRef({ bottom: 0, width: 0 });
  if (frame.bottom > 0 && (frame.width !== rest.current.width || frame.bottom > rest.current.bottom)) rest.current = frame;
  const offset = phoneBottomOffset({ windowHeight: rest.current.bottom, rootBottom: frame.bottom, navigationBar }, keyboard);
  return (
    <View
      onLayout={(event) => {
        const { y, height, width } = event.nativeEvent.layout;
        setFrame((previous) => (previous.bottom === y + height && previous.width === width ? previous : { bottom: y + height, width }));
      }}
      style={{
        flex: 1,
        backgroundColor: background,
        paddingTop: StatusBar.currentHeight ?? 0,
        paddingBottom: offset,
      }}
    >
      {children}
    </View>
  );
}

export function FieldEditor({ context, editor }: { context: RenderContextValue; editor: FieldEditorState }) {
  const { session, field } = editor;
  // The editor closing (Done, a tap on the dimmed chat, Android's back, the keyboard closing the
  // card, the form going away) interrupts a recording started in it: it is held, nothing written.
  const openKey = session && session.path !== null ? fieldKeyOf(context.surfaceKey, session.path) : null;
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const previous = lastKey.current;
    lastKey.current = openKey;
    if (previous !== null && previous !== openKey) void dictations.interrupt(previous, "editor");
  }, [openKey]);
  useEffect(
    () => () => {
      if (lastKey.current !== null) void dictations.interrupt(lastKey.current, "editor");
    },
    [],
  );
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
    // The page has its microphone in the header, beside "Done".
    const pageMic = session && view ? <EditorMic session={session} editable={view.editable} name={name} /> : null;
    const body = (dock: boolean) =>
      session && view ? <EditorBody session={session} view={view} field={field} context={header.context} onDone={editor.close} page dock={dock} inputRef={inputRef} /> : null;
    return (
      <>
        <EditorPage
          context={context}
          open={session !== null && container === "page"}
          header={shown.current.header}
          editable={shown.current.editable}
          onClose={editor.close}
          inputRef={inputRef}
          headerAction={container === "page" ? pageMic : null}
        >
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
          pageAction={container === "dock" && expanded ? pageMic : null}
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
