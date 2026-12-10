/**
 * TRIAL candidate B, "Grid". Two big fields "09 : 45". The hour field shows a 0-23 grid
 * (6 x 4), the minute field 00, 05 ... 55 (4 x 3), in the style of the month grid; picking an
 * hour moves on to the minutes. Small - / + beside the minute set exact minutes.
 *
 * - Desktop: the fields take the keyboard focus (Tab); digits typed into a focused field set it
 *   and move on from hour to minute once no other digit can follow; Up/Down step by one;
 *   Return finishes.
 * - Phone: tap a field, then a cell. The keyboard button swaps fields and grids for two typed
 *   fields with the number pad, and back.
 * - Cells outside min/max are greyed; picking an hour keeps the minute when it is allowed,
 *   else takes the nearest allowed minute of that hour.
 */
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { attachWebInput, focusWebElement, type WebKeyEvent } from "../../web";
import { FONT_BODY, MIN_TOUCH } from "../../renderer/styles";
import { Colon, TrialIconButton, TypedTimeFields, type TimePartProps } from "./parts";
import { fitMinute, hourHasAllowed, two, typeDigit, wrap } from "./time-logic";

type Field = "hour" | "minute";
const HOUR: Field = "hour";
const MINUTE: Field = "minute";

const HOUR_ROWS = [0, 1, 2, 3].map((row) => Array.from({ length: 6 }, (_, column) => row * 6 + column));
const MINUTE_ROWS = [0, 1, 2].map((row) => Array.from({ length: 4 }, (_, column) => (row * 4 + column) * 5));

export function GridTime(props: TimePartProps) {
  const { time, onChange, allowed, theme, layout, t } = props;
  const [active, setActive] = useState<Field>("hour");
  const [typing, setTyping] = useState(false);
  const hourRef = useRef<View | null>(null);
  const minuteRef = useRef<View | null>(null);
  const buffer = useRef("");
  const live = useRef(props);
  live.current = props;

  const setHour = (hour: number) => {
    const current = live.current.time;
    live.current.onChange({ ...current, hour, minute: fitMinute(hour, current.minute, live.current.allowed) });
  };
  const setMinute = (minute: number) => live.current.onChange({ ...live.current.time, minute });
  const focusField = (field: Field) => {
    buffer.current = "";
    setActive(field);
    focusWebElement(field === "hour" ? hourRef.current : minuteRef.current);
  };

  // Web: keys on the focused field. The handler reads the latest props through `live`.
  const onKey = useRef((_field: Field, _event: WebKeyEvent) => {});
  onKey.current = (field, event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const value = field === "hour" ? live.current.time.hour : live.current.time.minute;
    const size = field === "hour" ? 24 : 60;
    const set = field === "hour" ? setHour : setMinute;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      buffer.current = "";
      set(wrap(value + (event.key === "ArrowUp" ? 1 : -1), size));
    } else if (/^\d$/.test(event.key)) {
      event.preventDefault();
      const typed = typeDigit(buffer.current, event.key, size);
      buffer.current = typed.buffer;
      if (typed.value !== null) set(typed.value);
      if (typed.advance && field === "hour") focusField("minute");
    } else if (event.key === "Enter") {
      event.preventDefault();
      live.current.onSubmit(live.current.time);
    } else if (event.key === "Backspace") {
      buffer.current = "";
    }
  };
  useEffect(() => {
    if (typing) return;
    const offHour = attachWebInput(hourRef.current, { keydown: (event) => onKey.current("hour", event) });
    const offMinute = attachWebInput(minuteRef.current, { keydown: (event) => onKey.current("minute", event) });
    return () => {
      offHour();
      offMinute();
    };
  }, [typing]);

  if (typing) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <TypedTimeFields time={time} onChange={onChange} onSubmit={props.onSubmit} theme={theme} layout={layout} t={t} autoFocus />
        <TrialIconButton icon="LayoutGrid" label={t("picker.showGrid")} onPress={() => setTyping(false)} theme={theme} />
      </View>
    );
  }

  const field = (which: Field) => {
    const value = which === "hour" ? time.hour : time.minute;
    const size = which === "hour" ? 24 : 60;
    const set = which === "hour" ? setHour : setMinute;
    const selected = active === which;
    return (
      <Pressable
        ref={which === "hour" ? hourRef : minuteRef}
        focusable
        accessibilityRole="adjustable"
        accessibilityLabel={t(which === "hour" ? "picker.hour" : "picker.minute")}
        accessibilityValue={{ text: two(value) }}
        accessibilityState={{ selected }}
        accessibilityHint={t("picker.gridFieldHint")}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }]}
        onAccessibilityAction={(event) => {
          const action = event.nativeEvent.actionName;
          if (action === "activate") setActive(which);
          else set(wrap(value + (action === "increment" ? 1 : -1), size));
        }}
        onPress={() => focusField(which)}
        onFocus={() => {
          buffer.current = "";
          setActive(which);
        }}
        style={({ pressed }) => ({
          minWidth: layout.compact ? 68 : 76,
          height: 60,
          paddingHorizontal: 8,
          borderRadius: 10,
          borderWidth: 2,
          alignItems: "center",
          justifyContent: "center",
          borderColor: selected ? theme.colors.accent : theme.colors.border,
          backgroundColor: theme.colors.surface2,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 30, fontWeight: "700" }}>{two(value)}</Text>
      </Pressable>
    );
  };

  const cell = (value: number, selected: boolean, enabled: boolean, onPress: () => void) => (
    <Pressable
      key={value}
      accessibilityRole="button"
      accessibilityLabel={two(value)}
      accessibilityState={{ selected, disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        height: MIN_TOUCH,
        margin: 1,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 8,
        backgroundColor: selected ? theme.colors.accent : "transparent",
        opacity: !enabled ? 0.3 : pressed ? 0.7 : 1,
      })}
    >
      <Text style={{ color: selected ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_BODY, fontWeight: selected ? "700" : "400" }}>{two(value)}</Text>
    </Pressable>
  );

  const rows =
    active === "hour"
      ? HOUR_ROWS.map((row, index) => (
          <View key={index} style={{ flexDirection: "row" }}>
            {row.map((hour) =>
              cell(hour, time.hour === hour, hourHasAllowed(hour, allowed), () => {
                setHour(hour);
                focusField("minute");
              }),
            )}
          </View>
        ))
      : MINUTE_ROWS.map((row, index) => (
          <View key={index} style={{ flexDirection: "row" }}>
            {row.map((minute) => cell(minute, time.minute === minute, allowed({ ...time, minute }), () => setMinute(minute)))}
          </View>
        ));

  return (
    <View style={{ gap: 10, alignSelf: "stretch" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}>
        {field(HOUR)}
        <Colon theme={theme} />
        <TrialIconButton icon="Minus" label={t("picker.decrease", { name: t("picker.minute") })} onPress={() => setMinute(wrap(time.minute - 1, 60))} theme={theme} />
        {field(MINUTE)}
        <TrialIconButton icon="Plus" label={t("picker.increase", { name: t("picker.minute") })} onPress={() => setMinute(wrap(time.minute + 1, 60))} theme={theme} />
        <TrialIconButton icon="Keyboard" label={t("picker.typeTime")} onPress={() => setTyping(true)} theme={theme} />
      </View>
      <View>{rows}</View>
    </View>
  );
}
