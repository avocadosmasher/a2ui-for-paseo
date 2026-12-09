/** `OpenChoicePicker` of the plugin's mix-in catalog (`urn:a2ui-for-paseo:catalog:v1`): a
 * ChoicePicker with one more row, in which the user types an answer of their own.
 *
 * The options are drawn with the marker, rows, chips and filter box of `./ChoicePicker.tsx`.
 * The free-text row comes after them and is never hidden by the filter; with
 * `displayStyle: "chips"` it is the last chip. Its one-line text box sits on a line of its
 * own below, so it has the full width on a narrow phone. The box can be typed in only while
 * the row is selected; otherwise it is greyed out and shows the text typed before, which is
 * kept on this device and is not part of the answer (`../state/other-text-memory.ts`).
 *
 * Every decision (what the array holds, what the box shows, what is kept) is a pure function
 * in `./open-choice-logic.ts`; this file only draws them. */
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View, type TextInput as NativeTextInput } from "react-native";
import { evaluateString, evaluateStringList } from "../../shared/eval/evaluate";
import { useRenderContext } from "../renderer/context";
import { FONT_BODY, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { otherTextMemory } from "../state/other-text-memory";
import { CHIP_GROUP_STYLE, ChoiceFilter, ChoiceLabel, NoMatches, OptionChip, OptionRow, choiceOptions, filterChoiceOptions } from "./ChoicePicker";
import { groupName } from "./question-logic";
import {
  otherRowLabel,
  choiceSignature,
  initialView,
  pressOption,
  pressOther,
  readSelection,
  syncView,
  textToKeep,
  typeOther,
  type OtherView,
  type Step,
} from "./open-choice-logic";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useQuestionTitle, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

/** Width of an option row's marker with its gap: the box lines up with the option labels. */
const MARKER_INDENT = 32;

export function OpenChoicePickerComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths, surfaceKey, revision } = useRenderContext();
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
    if (step.focus) focusNext.current = true;
    // A deselected row's box cannot be typed in: give the keyboard back. The input may still
    // report a last change as it loses the focus (an autocorrection); `typeOther` then only
    // updates the kept text.
    else if (wasActive && !step.view.active) input.current?.blur();
    if (step.value !== null) {
      selectedNow.current = step.value;
      setValue(path, step.value);
    }
  };

  const editable = !disabled && view.active;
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
      {/* Pressing the greyed-out box selects the row; a selected row's box takes the press itself. */}
      <Pressable
        accessible={false}
        disabled={disabled || view.active}
        onPress={() => apply(pressOther(latest.current, selectedNow.current, optionValues, single))}
        style={{ marginLeft: chips ? 0 : MARKER_INDENT, marginTop: chips ? 4 : 0, marginBottom: 2 }}
      >
        <View style={{ pointerEvents: editable ? "auto" : "none" }}>
          <TextInput
            ref={input}
            value={view.text}
            // Stored exactly as the input reports it: rewriting the text of an input resets
            // an IME composition (a Korean syllable loses its final consonant).
            onChangeText={(text) => apply(typeOther(latest.current, selectedNow.current, optionValues, single, text))}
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
              paddingHorizontal: 12,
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
      <CheckMessages failures={failures} visible={showAllErrors || (path !== null && touchedPaths.has(path))} />
    </View>
  );
}
