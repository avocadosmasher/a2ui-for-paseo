/**
 * The large text editor of a form: Paseo's modal (a centred dialog on wide windows, a
 * bottom sheet on phones) with one big input for a `shortText` or `longText` field.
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
 * Layout: the body is not the modal's scroller (`scrollable={false}`), so it fills the
 * height the host gives it; the text area takes all the room between the context line and
 * the footer. While an on-screen keyboard shows, its height is also capped by
 * `editorInputBounds`, so "Done", the counter and the check messages stay above the keyboard
 * whether or not the host moves the sheet.
 *
 * What scrolls the text (`editorScrollOwner`): on iOS and Android the text area is the SDK's
 * `ScrollView` and the input inside it grows with its text (`scrollEnabled={false}`). The
 * phone's bottom sheet lets a swipe scroll only a scroller registered with it, which that
 * `ScrollView` is; a text scrolling inside the input itself was dragged with the sheet. On
 * the web (desktop dialog, browsers) the input scrolls itself, as before.
 */
import { Modal, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Platform, Pressable, Text, View, useWindowDimensions, type ScrollView as NativeScrollView } from "react-native";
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
  editorInputBounds,
  editorScrollOwner,
  editorTitle,
  editorView,
  lengthLimit,
  noteEditorEdit,
  noteModelText,
  SINGLE_LINE_INPUT,
  startEditorEcho,
  typedAtEnd,
  valueToStore,
  type EditorEcho,
  type EditorSession,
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

function EditorBody({ session, view, field, onDone }: { session: EditorSession; view: EditorView; field: FieldInfo | null; onDone(): void }) {
  const { theme, layout, t, stored, surfaceKey, setValue, showAllErrors, touchedPaths, review, unsavedPaths, resolveConflict, reviewBusy, locked } = useRenderContext();
  const dimensions = useWindowDimensions();
  const bounds = editorInputBounds(dimensions.height, useKeyboardHeight());

  const failures = useMemo(() => (field ? shownChecks(field.def, field.scope) : []), [field]);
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
  const size = { flex: 1, minHeight: bounds.min, maxHeight: bounds.max ?? undefined };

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
    if (!other) return setValue(path, value);
    if (otherEditorBridge.write(surfaceKey, path, value)) return;
    const next = writeOtherText(arrayNow.current, other.optionValues, other.single, value);
    if (next === null) return;
    arrayNow.current = next;
    setValue(path, next);
  };

  // Where the text scrolls (see the file comment). With the scroller, text typed at the end
  // scrolls it along so the caret stays in view (Android does this natively, iOS may not).
  const scrollOwner = editorScrollOwner(Platform.OS);
  const scroller = useRef<NativeScrollView | null>(null);
  const inputText = useRef({ key: mounted.key, text: mounted.text });
  if (inputText.current.key !== mounted.key) inputText.current = { key: mounted.key, text: mounted.text };
  const selectionEnd = useRef<number | null>(null);
  const follow = useRef({ pending: false, height: 0 });
  const onContentSizeChange = (_width: number, height: number) => {
    const grew = height > follow.current.height;
    if (follow.current.pending && grew) scroller.current?.scrollToEnd({ animated: false });
    follow.current = { pending: false, height };
  };

  const done = () => {
    Keyboard.dismiss();
    onDone();
  };
  const onChangeText = (next: string) => {
    follow.current.pending = typedAtEnd(selectionEnd.current, inputText.current.text.length);
    inputText.current = { key: mounted.key, text: next };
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

  const inputBorder = showErrors && failures.length ? theme.colors.statusDanger : theme.colors.border;
  const inputPadding = { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10 };
  // The input's props on either layout; its `key` is set on the element (see `mounted`).
  const inputProps = {
    defaultValue: mounted.text,
    onChangeText,
    onSelectionChange: (event: { nativeEvent: { selection: { end: number } } }) => {
      selectionEnd.current = event.nativeEvent.selection.end;
    },
    placeholder,
    placeholderTextColor: theme.colors.foregroundMuted,
    accessibilityLabel: fullName,
    multiline: true,
    ...(session.singleLine ? SINGLE_LINE_INPUT : null),
    autoFocus: true,
    autoCapitalize: "sentences" as const,
    textAlignVertical: "top" as const,
  };

  return (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      {/* What is being answered: the item's heading (cut when long) and the field's own name (kept). */}
      <View accessible accessibilityRole="text" accessibilityLabel={t("editor.answering", { name: fullName })} style={{ flexDirection: "row", alignItems: "center" }}>
        {prefix ? (
          <>
            <Text selectable numberOfLines={1} style={[small, { flexShrink: 1, minWidth: 0, fontSize: FONT_CAPTION }]}>
              {prefix}
            </Text>
            <Text selectable style={[small, { fontSize: FONT_CAPTION }]}>
              {LABEL_SEPARATOR}
            </Text>
          </>
        ) : null}
        <Text selectable numberOfLines={1} style={[small, { fontSize: FONT_CAPTION, fontWeight: "600", color: theme.colors.foreground, flexShrink: prefix ? 0 : 1, maxWidth: prefix ? "60%" : "100%" }]}>
          {name}
        </Text>
      </View>

      {session.singleLine && view.editable ? (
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
        scrollOwner === "scroller" ? (
          // The SDK's scroller scrolls the text, so the phone's sheet knows how far it is scrolled.
          <ScrollView
            ref={scroller}
            style={[box, size, { borderColor: inputBorder, backgroundColor: theme.colors.surface2 }]}
            contentContainerStyle={{ flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={onContentSizeChange}
          >
            <TextInput key={mounted.key} {...inputProps} scrollEnabled={false} style={[text, inputPadding, { flexGrow: 1 }]} />
          </ScrollView>
        ) : (
          <TextInput key={mounted.key} {...inputProps} style={[box, text, size, inputPadding, { borderColor: inputBorder, backgroundColor: theme.colors.surface2 }]} />
        )
      ) : (
        // Read-only: plain selectable text in a scroller, so a long answer can be read and copied.
        <ScrollView
          accessibilityLabel={t("editor.readOnlySpoken", { name: fullName })}
          style={[box, size, { backgroundColor: theme.colors.surface1 }]}
          contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10 }}
        >
          <Text selectable style={[text, session.text === "" ? { color: theme.colors.foregroundMuted } : null]}>
            {session.text === "" ? t("stored.token.empty") : session.text}
          </Text>
        </ScrollView>
      )}

      <FieldFooter failures={failures} showErrors={showErrors} counter={counter} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={view.editable ? t("common.done") : t("common.close")}
        accessibilityHint={view.editable ? t("editor.doneHint") : t("editor.closeHint")}
        onPress={done}
        style={({ pressed }) => ({
          minHeight: MIN_TOUCH,
          paddingHorizontal: 24,
          borderRadius: 8,
          alignItems: "center",
          justifyContent: "center",
          alignSelf: layout.compact ? "stretch" : "flex-end",
          backgroundColor: view.editable ? theme.colors.accent : theme.colors.surface2,
          borderWidth: view.editable ? 0 : 1,
          borderColor: theme.colors.border,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Text style={{ color: view.editable ? theme.colors.accentForeground : theme.colors.foreground, fontSize: 15, fontWeight: "600" }}>
          {view.editable ? t("common.done") : t("common.close")}
        </Text>
      </Pressable>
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
  return (
    <Modal
      title={title?.readOnly ? t("editor.titleReadOnly", { name }) : name}
      open={session !== null}
      onOpenChange={(open) => {
        if (!open) editor.close();
      }}
    >
      <Modal.Content scrollable={false} contentContainerStyle={{ padding: context.layout.compact ? 12 : 20, gap: 0 }}>
        {/* The host may draw the modal outside this React subtree; hand the form context over explicitly. */}
        <RenderContext.Provider value={context}>
          {session && view ? <EditorBody session={session} view={view} field={field} onDone={editor.close} /> : null}
        </RenderContext.Provider>
      </Modal.Content>
    </Modal>
  );
}
