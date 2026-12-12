/** `OpenChoicePicker` of the plugin's mix-in catalog (`urn:a2ui-for-paseo:catalog:v1`): a
 * ChoicePicker with one more row, in which the user types an answer of their own.
 *
 * The options are drawn with the marker, rows, chips and filter box of `./ChoicePicker.tsx`.
 * The free-text row comes after them and is never hidden by the filter; with
 * `displayStyle: "chips"` it is the last chip. Its one-line text box sits on a line of its
 * own below, so it has the full width on a narrow phone. The box can be typed in only while
 * the row is selected; otherwise it is greyed out and shows the text typed before, which is
 * kept on this device and is not part of the answer (`../state/other-text-memory.ts`).
 * An expand button at the right end of the box opens the form's large editor on the typed text
 * (`../renderer/FieldEditor.tsx`, as for a TextField); the editor hands each text to this row
 * (`../state/other-editor-bridge.ts`), which takes it as if it had been typed into the box.
 *
 * On a phone (iOS, Android) the box never takes the keyboard (see `./PressField.tsx`): it is a
 * press target that opens the docked input above the keyboard on the typed text, through the
 * same editor and bridge; selecting the row, which focuses the box on the web, opens it too.
 *
 * Every decision (what the array holds, what the box shows, what is kept) is a pure function
 * in `./open-choice-logic.ts`; this file only draws them. */
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View, type TextInput as NativeTextInput } from "react-native";
import { insertTranscript } from "../../shared/dictation";
import { evaluateString, evaluateStringList } from "../../shared/eval/evaluate";
import { useRenderContext } from "../renderer/context";
import { FONT_BODY, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { fieldKeyOf } from "../state/dictation";
import { otherEditorBridge } from "../state/other-editor-bridge";
import { otherTextMemory } from "../state/other-text-memory";
import { CHIP_GROUP_STYLE, ChoiceFilter, ChoiceLabel, NoMatches, OptionChip, OptionRow, choiceOptions, filterChoiceOptions } from "./ChoicePicker";
import { groupName } from "./question-logic";
import {
  otherEditorName,
  otherRowLabel,
  choiceSignature,
  initialView,
  isBlank,
  pressOption,
  pressOther,
  readSelection,
  syncView,
  textToKeep,
  typeOther,
  type OtherView,
  type Step,
} from "./open-choice-logic";
import { InlineDictation, MicButton, useDictationWriter, useFieldDictation } from "./DictationButton";
import { dictatable } from "./dictation-logic";
import { PressField } from "./PressField";
import { boundPath, CheckMessages, SafeIcon, useFailingChecks, useInputName, useQuestionTitle, useShownLabel } from "./shared";
import { inlineFieldMode } from "./text-field-logic";
import type { ComponentProps } from "./types";

/** Phones: the box is pressed, never typed into inline (see the file comment). */
const PRESS = inlineFieldMode(Platform.OS) === "press";

/** Width of an option row's marker with its gap: the box lines up with the option labels. */
const MARKER_INDENT = 32;

export function OpenChoicePickerComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths, surfaceKey, revision, openEditor, voiceTyping } = useRenderContext();
  const [filter, setFilter] = useState("");
  const single = def.variant !== "multipleSelection";
  const chips = def.displayStyle === "chips";
  const selected = evaluateStringList(def.value, scope).value;
  const path = boundPath(def.value, scope);
  const failures = useFailingChecks(def, scope);
  const disabled = locked || path === null;
  const label = def.label !== undefined ? evaluateString(def.label, scope).value : "";
  const shown = useShownLabel(label);
  const questionTitle = useQuestionTitle();
  const name = useInputName(label);
  const otherLabel = otherRowLabel(def.otherLabel !== undefined ? evaluateString(def.otherLabel, scope).value : "", t("choice.other"));

  const options = choiceOptions(def, scope);
  const visible = useMemo(() => filterChoiceOptions(options, filter), [options, filter]);
  const optionValues = options.map((option) => option.value);
  const selection = readSelection(selected, optionValues);

  // The text kept for this question, and what tells this question from another one.
  const inList = scope.scopePath !== "/";
  const signature = useMemo(() => choiceSignature(def), [def]);
  // Inside a list an agent update may have put another item at this position.
  const question = `${path ?? ""}\n${signature}\n${inList ? revision : ""}`;
  const kept = () => (path === null ? null : otherTextMemory.read(surfaceKey, path, revision, signature));

  const [held, setHeld] = useState<{ question: string; view: OtherView }>(() => ({ question, view: initialView(selection, kept()) }));
  // The view follows the array on every draw (the agent, another device or a resolved
  // conflict may have changed it), and starts over when the question is another one.
  const view = held.question === question ? syncView(held.view, selection) : initialView(selection, kept());
  if (held.question !== question || held.view !== view) setHeld({ question, view });

  // The latest view, also when two edits arrive before the next draw.
  const latest = useRef(view);
  latest.current = view;
  const selectedNow = useRef(selected);
  selectedNow.current = selected;

  const remember = (text: string | null | undefined) => {
    if (path === null || text === undefined) return;
    if (text === null) otherTextMemory.forget(surfaceKey, path);
    else otherTextMemory.keep(surfaceKey, path, { text, revision, signature, inList });
  };

  // The array lost the typed text somewhere else (the agent, another device): the row is
  // deselected and its text is kept like one the user deselected.
  const drawn = useRef({ question, view });
  useEffect(() => {
    const before = drawn.current;
    drawn.current = { question, view };
    if (before.question === question) remember(textToKeep(before.view, view) ?? undefined);
  });

  const input = useRef<NativeTextInput>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    // After the draw that made the box editable: an input cannot take the focus before.
    if (!focusNext.current || !view.active) return;
    focusNext.current = false;
    input.current?.focus();
  });

  const apply = (step: Step) => {
    if (!path) return;
    const wasActive = latest.current.active;
    latest.current = step.view;
    // What this step keeps or forgets is decided by the step, not by the effect above.
    drawn.current = { question, view: step.view };
    setHeld({ question, view: step.view });
    remember(step.remember);
    // On a phone the box is typed in the docked input: open it where the web focuses the box.
    if (step.focus) {
      if (PRESS) openOther();
      else focusNext.current = true;
    }
    // A deselected row's box cannot be typed in: give the keyboard back. The input may still
    // report a last change as it loses the focus (an autocorrection); `typeOther` then only
    // updates the kept text.
    else if (wasActive && !step.view.active) input.current?.blur();
    if (step.value !== null) {
      selectedNow.current = step.value;
      setValue(path, step.value);
    }
  };

  // The large editor types into this row: a row that is not selected is selected first, as
  // pressing its box does, and the text then goes in as the box's own text would.
  const selectRow = () => {
    if (latest.current.active) return;
    apply({ ...pressOther(latest.current, selectedNow.current, optionValues, single), focus: false });
  };
  const openOther = () => openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack, kind: "other" });
  const bridge = useRef((_text: string) => {});
  bridge.current = (text) => {
    selectRow();
    apply(typeOther(latest.current, selectedNow.current, optionValues, single, text));
  };
  useEffect(() => {
    if (path === null) return undefined;
    return otherEditorBridge.register(surfaceKey, path, { write: (text) => bridge.current(text) });
  }, [surfaceKey, path]);

  // Voice typing into the free-text row (renderer behaviour): a microphone button on the web,
  // the docked editor's on a phone. The row is selected first, as pressing its box does; while
  // the dictation runs the box is read-only, and the words go in at its caret (or at the end).
  const fieldKey = path === null ? null : fieldKeyOf(surfaceKey, path);
  const dictation = useFieldDictation(fieldKey);
  const micShown = !PRESS && fieldKey !== null && dictatable({ variant: "other", available: voiceTyping?.available ?? false, capable: true, editable: !disabled });
  // A phone's press box has its own microphone: one tap does what pressing the box does (select
  // the row, open the docked card) and starts dictating there.
  const pressMic = PRESS && fieldKey !== null && dictatable({ variant: "other", available: voiceTyping?.available ?? false, capable: true, editable: !disabled });
  const pressBox = () => {
    if (latest.current.active) openOther();
    else apply(pressOther(latest.current, selectedNow.current, optionValues, single));
  };
  const caret = useRef<{ start: number; end: number } | null>(null);
  useDictationWriter(fieldKey, "inline", (spoken) => {
    if (disabled || path === null) return false;
    selectRow();
    const next = insertTranscript(latest.current.text, PRESS ? null : caret.current, spoken, true);
    caret.current = { start: next.caret, end: next.caret };
    apply(typeOther(latest.current, selectedNow.current, optionValues, single, next.text));
    return true;
  });

  const editable = !disabled && view.active && !dictation.active;
  const expandName = otherEditorName(name, otherLabel, t);
  const Option = chips ? OptionChip : OptionRow;
  const filtering = filter.trim() !== "";
  return (
    <View style={{ margin: leafMargin(layout) }} accessibilityLabel={a11y.label} accessibilityHint={a11y.hint}>
      {shown ? <ChoiceLabel label={shown} /> : null}
      {def.filterable === true ? <ChoiceFilter value={filter} onChange={setFilter} name={name} /> : null}
      {/* The filter hides options only; the free-text row below always stays. */}
      {filtering && visible.length === 0 ? <NoMatches /> : null}
      <View accessibilityRole={single ? "radiogroup" : undefined} accessibilityLabel={groupName(label, shown, questionTitle)} style={chips ? CHIP_GROUP_STYLE : undefined}>
        {visible.map((option) => (
          <Option
            key={option.value}
            label={option.label}
            selected={selection.chosen.includes(option.value)}
            single={single}
            disabled={disabled}
            locked={locked}
            onPress={() => apply(pressOption(latest.current, selectedNow.current, optionValues, single, option.value))}
            theme={theme}
          />
        ))}
        <Option
          label={otherLabel}
          hint={t("choice.otherHint")}
          selected={view.active}
          single={single}
          disabled={disabled}
          locked={locked}
          onPress={() => apply(pressOther(latest.current, selectedNow.current, optionValues, single))}
          theme={theme}
        />
      </View>
      <View style={{ marginLeft: chips ? 0 : MARKER_INDENT, marginTop: chips ? 4 : 0, marginBottom: 2 }}>
        {PRESS ? (
          // Phones: pressing the box selects the row (a greyed-out one) and opens the docked input.
          <PressField
            name={t("choice.otherInput", { name: otherLabel })}
            value={view.text}
            placeholder={t("choice.otherPlaceholder")}
            editable={!disabled}
            invalid={false}
            muted={!view.active}
            lines={1}
            paddingRight={pressMic ? 2 * MIN_TOUCH : MIN_TOUCH}
            onPress={pressBox}
          />
        ) : (
        /* Pressing the greyed-out box selects the row; a selected row's box takes the press itself. */
        <Pressable accessible={false} disabled={disabled || view.active} onPress={() => apply(pressOther(latest.current, selectedNow.current, optionValues, single))}>
          <View style={{ pointerEvents: editable ? "auto" : "none" }}>
            <TextInput
              ref={input}
              value={view.text}
              // Stored exactly as the input reports it: rewriting the text of an input resets
              // an IME composition (a Korean syllable loses its final consonant).
              onChangeText={(text) => apply(typeOther(latest.current, selectedNow.current, optionValues, single, text))}
              onSelectionChange={(event) => {
                caret.current = event.nativeEvent.selection;
              }}
              editable={editable}
              placeholder={t("choice.otherPlaceholder")}
              placeholderTextColor={theme.colors.foregroundMuted}
              accessibilityLabel={t("choice.otherInput", { name: otherLabel })}
              accessibilityState={{ disabled: !editable }}
              multiline={false}
              autoCapitalize="sentences"
              textAlignVertical="center"
              style={{
                minHeight: MIN_TOUCH,
                paddingLeft: 12,
                // The right padding keeps the text clear of the expand (and microphone) button.
                paddingRight: micShown ? 2 * MIN_TOUCH : MIN_TOUCH,
                paddingVertical: 8,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: editable ? theme.colors.surface2 : theme.colors.surface1,
                // Greyed out while the row is not selected: that text is not part of the answer.
                color: view.active ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontSize: FONT_BODY,
              }}
            />
          </View>
        </Pressable>
        )}
        {micShown && fieldKey !== null ? (
          <View style={{ position: "absolute", top: 0, right: MIN_TOUCH }}>
            <MicButton fieldKey={fieldKey} name={t("choice.otherInput", { name: otherLabel })} role="inline" />
          </View>
        ) : null}
        {pressMic && fieldKey !== null ? (
          <View style={{ position: "absolute", top: 0, right: MIN_TOUCH }}>
            <MicButton fieldKey={fieldKey} name={t("choice.otherInput", { name: otherLabel })} role="editor" beforeStart={pressBox} />
          </View>
        ) : null}
        {/* Like the expand button of a TextField: 44 pt at the right end of the box, also on a submitted form (read-only). */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(!disabled ? "field.expand" : "field.read", { name: expandName })}
          accessibilityHint={!disabled ? t("field.expandHint") : t("field.readHint")}
          onPress={() => {
            // The text the box shows greyed out is the one to edit: select the row so that it is the answer.
            // An empty box leaves the row as it is until something is typed.
            if (!disabled && !isBlank(latest.current.text)) selectRow();
            openEditor({ componentId: def.id, scopePath: scope.scopePath, indexStack: scope.indexStack, kind: "other", large: true });
          }}
          style={({ pressed }) => ({
            position: "absolute",
            top: 0,
            right: 0,
            width: MIN_TOUCH,
            height: MIN_TOUCH,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <SafeIcon
            name="Maximize2"
            size={16}
            color={theme.colors.foregroundMuted}
            fallback={
              <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {t("field.open")}
              </Text>
            }
          />
        </Pressable>
      </View>
      {fieldKey !== null ? <InlineDictation fieldKey={fieldKey} choices={micShown} /> : null}
      <CheckMessages failures={failures} visible={showAllErrors || (path !== null && touchedPaths.has(path))} />
    </View>
  );
}
