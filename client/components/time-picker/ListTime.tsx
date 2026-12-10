/**
 * TRIAL candidate A, "Type + list". A large time field above a list of times every 15 minutes
 * (scrolled to the current value), with "Now" and "+30 min" chips.
 *
 * - Desktop: the field has the focus when the picker opens; it reads `9`, `930`, `9:30`,
 *   `21.30`, `9pm`, `오후 9시` (`parseTimeText`); Up/Down move one list row; Return finishes.
 * - Phone: tap a row, or tap the field for the number pad (no focus on open: the keyboard
 *   would cover the list).
 * - Rows outside min/max are greyed and cannot be chosen; Up/Down skip them.
 */
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View, type ScrollView as NativeScrollView } from "react-native";
import { FONT_CAPTION, FONT_SMALL, MIN_TOUCH } from "../../renderer/styles";
import { hmText, type Hms } from "../datetime-value";
import { pressedKey, preventKey, TIME_KEYBOARD, type TimePartProps } from "./parts";
import { addMinutes, LIST_STEP, listIndexOf, listStep, listTimes, parseTimeText } from "./time-logic";

const ROW = MIN_TOUCH;

const same = (a: Hms | null, b: Hms): boolean => a !== null && a.hour === b.hour && a.minute === b.minute;

export function ListTime({ time, onChange, allowed, onSubmit, theme, layout, t }: TimePartProps) {
  const [text, setText] = useState(hmText(time));
  const parsed = parseTimeText(text);
  const invalid = text.trim() !== "" && parsed === null;
  const times = useMemo(() => listTimes(LIST_STEP), []);
  const list = useRef<NativeScrollView | null>(null);
  const visibleRows = layout.compact ? 4 : 5;

  // A time set elsewhere (a row, a chip, "Now") replaces the typed text, unless it already reads that time.
  useEffect(() => {
    if (!same(parseTimeText(text), time)) setText(hmText(time));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time.hour, time.minute]);

  // Keeps the current time's row in the middle of the list.
  const scrollToTime = (animated: boolean) => {
    const index = listIndexOf(time, LIST_STEP);
    list.current?.scrollTo({ y: Math.max(0, (index - Math.floor(visibleRows / 2)) * ROW), animated });
  };
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current) scrollToTime(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time.hour, time.minute]);

  const step = (direction: 1 | -1) => {
    const next = listStep(parsed ?? time, direction, LIST_STEP, allowed);
    if (next) onChange(next);
  };
  const plus30 = addMinutes(time, 30);
  const now = new Date();
  const nowTime: Hms = { hour: now.getHours(), minute: now.getMinutes(), second: 0 };

  const chip = (label: string, accessibilityLabel: string, target: Hms | null) => {
    const enabled = target !== null && allowed(target);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: !enabled }}
        disabled={!enabled}
        onPress={() => target && onChange(target)}
        style={({ pressed }) => ({
          minHeight: MIN_TOUCH,
          minWidth: MIN_TOUCH,
          paddingHorizontal: 14,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
          opacity: !enabled ? 0.4 : pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: FONT_CAPTION + 1 }}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={{ gap: 8, alignSelf: "stretch" }}>
      <TextInput
        value={text}
        autoFocus={!layout.compact}
        selectTextOnFocus
        keyboardType={TIME_KEYBOARD}
        returnKeyType="done"
        accessibilityLabel={t("picker.timeField")}
        accessibilityHint={t("picker.timeFieldHint")}
        accessibilityValue={{ text: hmText(time) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => step(event.nativeEvent.actionName === "increment" ? 1 : -1)}
        placeholder={t("picker.timeFieldPlaceholder")}
        placeholderTextColor={theme.colors.foregroundMuted}
        onChangeText={(next) => {
          setText(next);
          const read = parseTimeText(next);
          if (read) onChange(read);
        }}
        onKeyPress={(event) => {
          const key = pressedKey(event);
          if (key === "ArrowUp" || key === "ArrowDown") {
            preventKey(event);
            step(key === "ArrowDown" ? 1 : -1);
          }
        }}
        onSubmitEditing={() => {
          if (parsed) onSubmit(parsed);
        }}
        style={{
          alignSelf: "center",
          minWidth: 160,
          height: 60,
          paddingHorizontal: 16,
          borderRadius: 10,
          borderWidth: 2,
          borderColor: invalid ? theme.colors.statusDanger : theme.colors.accent,
          backgroundColor: theme.colors.surface2,
          color: theme.colors.foreground,
          fontSize: 30,
          fontWeight: "700",
          textAlign: "center",
        }}
      />
      {invalid ? (
        <Text selectable accessibilityLiveRegion="polite" style={{ textAlign: "center", color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {t("picker.timeFieldInvalid")}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        {chip(t("picker.now"), t("picker.now"), nowTime)}
        {chip(t("picker.plus30"), t("picker.plus30Label"), plus30)}
      </View>
      <View style={{ height: ROW * visibleRows, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border, overflow: "hidden" }}>
        <ScrollView
          ref={list}
          nestedScrollEnabled
          onContentSizeChange={() => {
            if (scrolled.current) return;
            scrolled.current = true;
            scrollToTime(false);
          }}
        >
          {times.map((row) => {
            const selected = same(row, time);
            const enabled = allowed(row);
            return (
              <Pressable
                key={row.hour * 60 + row.minute}
                accessibilityRole="button"
                accessibilityLabel={hmText(row)}
                accessibilityState={{ selected, disabled: !enabled }}
                disabled={!enabled}
                onPress={() => onChange(row)}
                style={({ pressed }) => ({
                  height: ROW,
                  justifyContent: "center",
                  paddingHorizontal: 16,
                  backgroundColor: selected ? theme.colors.accent : pressed ? theme.colors.surface2 : "transparent",
                  opacity: enabled ? 1 : 0.3,
                })}
              >
                <Text style={{ color: selected ? theme.colors.accentForeground : theme.colors.foreground, fontSize: 17, fontWeight: selected ? "700" : "400", textAlign: "center" }}>
                  {hmText(row)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}
