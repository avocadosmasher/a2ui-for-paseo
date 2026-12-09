/** Basic catalog `ChoicePicker`: single (`mutuallyExclusive`) or multiple selection, drawn
 * as radio/checkbox rows (`displayStyle: "checkbox"`) or wrapping chips (`"chips"`).
 *
 * The marker, the option row, the option chip and the filter box are exported: the mix-in
 * catalog's `OpenChoicePicker` (`./OpenChoicePicker.tsx`) draws its options with the same ones. */
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ComponentDef } from "../../shared/a2ui/types";
import { evaluateString, evaluateStringList } from "../../shared/eval/evaluate";
import type { FunctionScope } from "../../shared/functions/types";
import { isJsonObject } from "../../shared/model/json";
import { useRenderContext, useSelectableText, type Theme } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, MIN_TOUCH, leafMargin } from "../renderer/styles";
import { groupName } from "./question-logic";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useQuestionTitle, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

export interface ChoiceOption {
  label: string;
  value: string;
}

/** The options of a choice component with their labels evaluated; entries without a string value are skipped. */
export function choiceOptions(def: ComponentDef, scope: FunctionScope): ChoiceOption[] {
  return (Array.isArray(def.options) ? def.options : [])
    .filter(isJsonObject)
    .filter((option) => typeof option.value === "string")
    .map((option) => ({ value: option.value as string, label: evaluateString(option.label, scope).value }));
}

/** The options whose label contains the filter text; all of them while the filter is empty. */
export function filterChoiceOptions(options: ChoiceOption[], filter: string): ChoiceOption[] {
  const needle = filter.trim().toLowerCase();
  return needle ? options.filter((option) => option.label.toLowerCase().includes(needle)) : options;
}

export function Marker({ selected, single, theme }: { selected: boolean; single: boolean; theme: Theme }) {
  return (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: single ? 11 : 5,
        borderWidth: 2,
        borderColor: selected ? theme.colors.accent : theme.colors.foregroundMuted,
        backgroundColor: selected && !single ? theme.colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
        marginRight: 10,
      }}
    >
      {selected && single ? (
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.accent }} />
      ) : null}
      {selected && !single ? <Icon name="Check" size={16} color={theme.colors.accentForeground} /> : null}
    </View>
  );
}

/** What an option row and an option chip have in common. */
export interface OptionProps {
  label: string;
  selected: boolean;
  /** One answer (a radio) or several (a check box). */
  single: boolean;
  disabled: boolean;
  /** The form is submitted: a disabled option is then drawn at full strength. */
  locked: boolean;
  onPress(): void;
  /** Spoken after the label by a screen reader. */
  hint?: string;
  theme: Theme;
}

function optionAccessibility({ label, selected, single, disabled, onPress, hint }: OptionProps) {
  return {
    accessibilityRole: (single ? "radio" : "checkbox") as "radio" | "checkbox",
    accessibilityLabel: label,
    accessibilityHint: hint,
    accessibilityState: { checked: selected, selected, disabled },
    disabled,
    onPress,
  };
}

/** One option as a chip (`displayStyle: "chips"`). */
export function OptionChip(props: OptionProps) {
  const { label, selected, disabled, locked, theme } = props;
  return (
    <Pressable
      {...optionAccessibility(props)}
      hitSlop={4}
      // No dimming while pressed: the selection changes at once, and a dim on top of
      // that reads as the option blinking.
      style={{
        minHeight: MIN_TOUCH,
        margin: 3,
        paddingHorizontal: 14,
        borderRadius: 20,
        justifyContent: "center",
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.accent : theme.colors.surface2,
        opacity: disabled && !locked ? 0.6 : 1,
      }}
    >
      <Text
        style={{
          color: selected ? theme.colors.accentForeground : theme.colors.foreground,
          fontSize: FONT_CAPTION + 1,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** One option as a radio or check box row (`displayStyle: "checkbox"`). */
export function OptionRow(props: OptionProps) {
  const { label, selected, single, disabled, locked, theme } = props;
  return (
    <Pressable
      {...optionAccessibility(props)}
      style={{
        minHeight: MIN_TOUCH,
        flexDirection: "row",
        alignItems: "center",
        opacity: disabled && !locked ? 0.6 : 1,
      }}
    >
      <Marker selected={selected} single={single} theme={theme} />
      <Text style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: FONT_BODY }}>{label}</Text>
    </Pressable>
  );
}

/** The search box of a `filterable` choice; `name` is the label of the group, when it has one. */
export function ChoiceFilter({ value, onChange, name }: { value: string; onChange(text: string): void; name: string }) {
  const { theme, t } = useRenderContext();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={t("choice.filter")}
      placeholderTextColor={theme.colors.foregroundMuted}
      accessibilityLabel={name ? t("choice.filterNamed", { name }) : t("choice.filter")}
      style={{
        minHeight: MIN_TOUCH,
        paddingHorizontal: 12,
        marginBottom: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        color: theme.colors.foreground,
        fontSize: FONT_BODY,
      }}
    />
  );
}

/** The label above a group of options. */
export function ChoiceLabel({ label }: { label: string }) {
  const { theme } = useRenderContext();
  const selectable = useSelectableText();
  return (
    <Text selectable={selectable} style={{ color: theme.colors.foreground, fontSize: FONT_BODY, fontWeight: "600", marginBottom: 4 }}>
      {label}
    </Text>
  );
}

/** Shown where the options would be when the filter hides all of them. */
export function NoMatches() {
  const { theme, t } = useRenderContext();
  const selectable = useSelectableText();
  return (
    <Text selectable={selectable} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION }}>
      {t("choice.noMatches")}
    </Text>
  );
}

/** Style of the box that holds the chips of a group. */
export const CHIP_GROUP_STYLE = { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3 } as const;

export function ChoicePickerComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, locked, setValue, showAllErrors, touchedPaths } = useRenderContext();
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

  const options = choiceOptions(def, scope);
  const visible = useMemo(() => filterChoiceOptions(options, filter), [options, filter]);

  const toggle = (value: string) => {
    if (!path) return;
    if (single) {
      if (!selected.includes(value) || selected.length !== 1) setValue(path, [value]);
      return;
    }
    setValue(path, selected.includes(value) ? selected.filter((entry) => entry !== value) : [...selected, value]);
  };

  const Option = chips ? OptionChip : OptionRow;
  return (
    <View style={{ margin: leafMargin(layout) }} accessibilityLabel={a11y.label} accessibilityHint={a11y.hint}>
      {shown ? <ChoiceLabel label={shown} /> : null}
      {def.filterable === true ? <ChoiceFilter value={filter} onChange={setFilter} name={name} /> : null}
      <View accessibilityRole={single ? "radiogroup" : undefined} accessibilityLabel={groupName(label, shown, questionTitle)} style={chips ? CHIP_GROUP_STYLE : undefined}>
        {visible.map((option) => (
          <Option
            key={option.value}
            label={option.label}
            selected={selected.includes(option.value)}
            single={single}
            disabled={disabled}
            locked={locked}
            onPress={() => toggle(option.value)}
            theme={theme}
          />
        ))}
        {visible.length === 0 ? <NoMatches /> : null}
      </View>
      <CheckMessages failures={failures} visible={showAllErrors || (path !== null && touchedPaths.has(path))} />
    </View>
  );
}
