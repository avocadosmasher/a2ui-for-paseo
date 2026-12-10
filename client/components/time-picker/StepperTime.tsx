/**
 * The time part drawn as steppers: `- 14 + : - 30 +` (each button a 44 pt circle with a faint
 * border), the quick-minute chips, and a keyboard button that swaps the two steppers for two
 * typed fields (`TypedTimeFields`, shared with the other candidates) and back. This is the
 * default, the owner's pick: it does not depend on the other candidates, only on `parts.tsx`.
 */
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Translate } from "../../message";
import type { Theme } from "../../renderer/context";
import { FONT_CAPTION, MIN_TOUCH } from "../../renderer/styles";
import { TrialIconButton, TypedTimeFields, type TimePartProps } from "./parts";
import { two, wrap } from "./time-logic";

/** `- 14 +` that wraps around at both ends. `label` names what is stepped ("hour"). */
function Stepper({ label, value, size, onChange, theme, t }: { label: string; value: number; size: number; onChange(value: number): void; theme: Theme; t: Translate }) {
  const step = (delta: number) => onChange(wrap(value + delta, size));
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }} accessible={false}>
      <TrialIconButton bordered icon="Minus" label={t("picker.decrease", { name: label })} onPress={() => step(-1)} theme={theme} />
      <Text
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: two(value) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => step(event.nativeEvent.actionName === "increment" ? 1 : -1)}
        style={{ minWidth: 40, textAlign: "center", color: theme.colors.foreground, fontSize: 22, fontWeight: "600" }}
      >
        {two(value)}
      </Text>
      <TrialIconButton bordered icon="Plus" label={t("picker.increase", { name: label })} onPress={() => step(1)} theme={theme} />
    </View>
  );
}

export function StepperTime({ time, onChange, onSubmit, theme, layout, t }: TimePartProps) {
  const [typing, setTyping] = useState(false);
  return (
    <View style={{ alignItems: "center" }}>
      {typing ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <TypedTimeFields time={time} onChange={onChange} onSubmit={onSubmit} theme={theme} layout={layout} t={t} autoFocus />
          <TrialIconButton icon="ChevronsUpDown" label={t("picker.showSteppers")} onPress={() => setTyping(false)} theme={theme} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}>
          <Stepper label={t("picker.hour")} value={time.hour} size={24} onChange={(hour) => onChange({ ...time, hour })} theme={theme} t={t} />
          <Text style={{ color: theme.colors.foreground, fontSize: 22, fontWeight: "700", marginHorizontal: 2 }}>:</Text>
          <Stepper label={t("picker.minute")} value={time.minute} size={60} onChange={(minute) => onChange({ ...time, minute })} theme={theme} t={t} />
          <TrialIconButton icon="Keyboard" label={t("picker.typeTime")} onPress={() => setTyping(true)} theme={theme} />
        </View>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center" }}>
        {[0, 15, 30, 45].map((minute) => {
          const selected = time.minute === minute;
          return (
            <Pressable
              key={minute}
              accessibilityRole="button"
              accessibilityLabel={t("picker.setMinutes", { minute })}
              accessibilityState={{ selected }}
              onPress={() => onChange({ ...time, minute })}
              style={{ minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, margin: 2, paddingHorizontal: 12, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: selected ? theme.colors.accent : theme.colors.border, backgroundColor: selected ? theme.colors.accent : theme.colors.surface2 }}
            >
              <Text style={{ color: selected ? theme.colors.accentForeground : theme.colors.foreground, fontSize: FONT_CAPTION + 1 }}>:{two(minute)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
