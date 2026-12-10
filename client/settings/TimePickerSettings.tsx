/** Settings > Plugins > A2UI for Paseo > "Time picker": steppers or wheels, on every device. */
import { useCallback, useMemo } from "react";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { timePickerSettings, type TimePickerStyle } from "../../shared/time-picker-settings";
import type { MessageKey } from "../message";
import { useT } from "../messages";

const STYLE_OPTIONS: readonly { value: TimePickerStyle; key: MessageKey }[] = [
  { value: "steppers", key: "settings.timePickerSteppers" },
  { value: "wheels", key: "settings.timePickerWheels" },
];

export function TimePickerSettings() {
  const t = useT();
  const settings = useSettings(timePickerSettings);
  const options = useMemo(() => STYLE_OPTIONS.map(({ value, key }) => ({ label: t(key), value })), [t]);
  const change = useCallback(
    (style: TimePickerStyle) => {
      if (settings.status !== "ready" || style === settings.values.style) return;
      void settings.save({ ...settings.values, style }, settings.revision);
    },
    [settings],
  );
  // While loading, and when the document cannot be read, the picker draws the steppers; so does this row.
  const value = settings.status === "ready" ? settings.values.style : "steppers";
  return (
    <SettingsSection title={t("settings.timePickerTitle")}>
      <SettingsCard>
        <SettingsSelect
          label={t("settings.timePicker")}
          hint={t("settings.timePickerHint")}
          value={value}
          options={options}
          disabled={settings.status !== "ready" || settings.saving}
          error={settings.status === "error" || settings.status === "invalid" ? settings.error : settings.saveError}
          onValueChange={change}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
