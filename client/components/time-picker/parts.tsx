/**
 * What the time picker styles share: their props, the 44 pt icon button, the ":" between hour
 * and minute, and the two typed fields (`TypedTimeFields`) behind the keyboard button of the
 * steppers, the grid and the wheels. The steppers (the default, `StepperTime.tsx`) use this file
 * too, so it stays when the losing candidates are removed.
 */
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Platform, Pressable, View, type NativeSyntheticEvent, type TextInput as NativeTextInput, type TextInputKeyPressEventData } from "react-native";
import type { Translate } from "../../message";
import type { Layout, Theme } from "../../renderer/context";
import { MIN_TOUCH } from "../../renderer/styles";
import type { Hms } from "../datetime-value";
import { SafeIcon } from "../shared";
import { fieldInput, two, wrap } from "./time-logic";

/** What every candidate gets from the picker. */
export interface TimePartProps {
  time: Hms;
  onChange(time: Hms): void;
  /** Whether a time is inside min/max on the picked day (`timeAllowedOn`). */
  allowed(time: Hms): boolean;
  /** Enter in a typed field: take this time and finish, as "Done" does. */
  onSubmit(time: Hms): void;
  /** The wheels hold a finger: the picker's scroller must not scroll meanwhile. */
  onGrab?(grabbed: boolean): void;
  theme: Theme;
  layout: Layout;
  t: Translate;
}

/** `bordered` draws a faint circular outline (the steppers' - and +); the border colour is the theme's, so it follows light and dark. */
export function TrialIconButton({ icon, label, onPress, theme, disabled, selected, bordered }: { icon: string; label: string; onPress(): void; theme: Theme; disabled?: boolean; selected?: boolean; bordered?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: MIN_TOUCH,
        height: MIN_TOUCH,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: MIN_TOUCH / 2,
        borderWidth: bordered ? 1 : 0,
        borderColor: theme.colors.border,
        backgroundColor: selected ? theme.colors.surface2 : "transparent",
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <SafeIcon name={icon} size={20} color={theme.colors.foreground} />
    </Pressable>
  );
}

/** The ":" between hour and minute, drawn as two dots (not text: nothing to read or select). */
export function Colon({ theme, size = 5 }: { theme: Theme; size?: number }) {
  const dot = { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.foreground };
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ gap: size * 1.6, marginHorizontal: 6, alignItems: "center" }}>
      <View style={dot} />
      <View style={dot} />
    </View>
  );
}

/** The key of a key press (`ArrowUp` on the web and on hardware keyboards). */
export function pressedKey(event: NativeSyntheticEvent<TextInputKeyPressEventData>): string {
  return event.nativeEvent.key;
}

/** Stops the browser's own handling of a key (the caret moving on ArrowUp). */
export function preventKey(event: unknown): void {
  const prevent = (event as { preventDefault?: () => void }).preventDefault;
  if (typeof prevent === "function") prevent.call(event);
}

/** iOS has a pad with digits and ":"; Android's number pad has no ":", and typing "930" works there. */
export const TIME_KEYBOARD = Platform.OS === "ios" ? "numbers-and-punctuation" : "number-pad";

function TypedField({
  value,
  size,
  label,
  onValue,
  onComplete,
  onSubmit,
  inputRef,
  autoFocus,
  theme,
  layout,
  returnKeyType,
}: {
  value: number;
  size: number;
  label: string;
  onValue(value: number): void;
  onComplete?(): void;
  onSubmit(): void;
  inputRef?: RefObject<NativeTextInput | null>;
  autoFocus?: boolean;
  theme: Theme;
  layout: Layout;
  returnKeyType: "next" | "done";
}) {
  const [text, setText] = useState(two(value));
  const [focused, setFocused] = useState(false);
  // A value set elsewhere (arrow keys, "Now") replaces what the field shows, unless it already reads that value.
  useEffect(() => {
    if (fieldInput(text, size).value !== value) setText(two(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const read = fieldInput(text, size);
  const invalid = read.digits !== "" && read.value === null;
  return (
    <TextInput
      ref={inputRef}
      value={text}
      autoFocus={autoFocus}
      accessibilityLabel={label}
      accessibilityValue={{ text: two(value) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => onValue(wrap(value + (event.nativeEvent.actionName === "increment" ? 1 : -1), size))}
      keyboardType="number-pad"
      returnKeyType={returnKeyType}
      selectTextOnFocus
      maxLength={2}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        setText(two(value));
      }}
      onChangeText={(next) => {
        const input = fieldInput(next, size);
        setText(input.digits);
        if (input.value !== null) onValue(input.value);
        if (input.complete && input.value !== null) onComplete?.();
      }}
      onKeyPress={(event) => {
        const key = pressedKey(event);
        if (key === "ArrowUp" || key === "ArrowDown") {
          preventKey(event);
          onValue(wrap(value + (key === "ArrowUp" ? 1 : -1), size));
        }
      }}
      onSubmitEditing={onSubmit}
      style={{
        width: layout.compact ? 68 : 76,
        height: 60,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: invalid ? theme.colors.statusDanger : focused ? theme.colors.accent : theme.colors.border,
        backgroundColor: theme.colors.surface2,
        color: theme.colors.foreground,
        fontSize: 30,
        fontWeight: "700",
        textAlign: "center",
        padding: 0,
      }}
    />
  );
}

/**
 * Hour and minute as two typed fields: digits only, the hour moves on to the minute once no
 * other digit can follow, arrow keys step by one, Return on the minute finishes.
 */
export function TypedTimeFields({ time, onChange, onSubmit, theme, layout, t, autoFocus }: Pick<TimePartProps, "time" | "onChange" | "onSubmit" | "theme" | "layout" | "t"> & { autoFocus?: boolean }) {
  const minuteRef = useRef<NativeTextInput | null>(null);
  const latest = useRef(time);
  latest.current = time;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
      <TypedField
        value={time.hour}
        size={24}
        label={t("picker.hour")}
        autoFocus={autoFocus}
        returnKeyType="next"
        onValue={(hour) => onChange({ ...latest.current, hour })}
        onComplete={() => minuteRef.current?.focus()}
        onSubmit={() => minuteRef.current?.focus()}
        theme={theme}
        layout={layout}
      />
      <Colon theme={theme} />
      <TypedField
        value={time.minute}
        size={60}
        label={t("picker.minute")}
        inputRef={minuteRef}
        returnKeyType="done"
        onValue={(minute) => onChange({ ...latest.current, minute })}
        onSubmit={() => onSubmit(latest.current)}
        theme={theme}
        layout={layout}
      />
    </View>
  );
}
