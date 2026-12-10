/**
 * TRIAL SETTING: remove with `client/components/time-picker/trial-setting.ts` once the owner
 * has picked a time picker. Settings > Plugins > A2UI for Paseo: "Time picker style (trial)".
 */
import { useCallback, useMemo } from "react";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { timePickerTrialSettings, type TimePickerStyle } from "../components/time-picker/trial-setting";
import type { MessageKey } from "../message";
import { useT } from "../messages";

const STYLE_OPTIONS: readonly { value: TimePickerStyle; key: MessageKey }[] = [
  { value: "steppers", key: "settings.timePickerSteppers" },
  { value: "list", key: "settings.timePickerList" },
  { value: "grid", key: "settings.timePickerGrid" },
  { value: "wheels", key: "settings.timePickerWheels" },
];

export function TimePickerTrialSettings() {
  const t = useT();
  const settings = useSettings(timePickerTrialSettings);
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
