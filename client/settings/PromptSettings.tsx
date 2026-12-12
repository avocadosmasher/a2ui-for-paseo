/**
 * Settings > Plugins > A2UI for Paseo: which input format agents are taught, and what agents
 * started by another agent get.
 * Built from Paseo's settings rows (adaptive menu, 44 pt targets) so it works on phones.
 */
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useSettings, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { promptSettings, type PromptFormatSetting, type SubAgentMode } from "../../shared/settings";
import type { MessageKey } from "../message";
import { useT } from "../messages";
import { TimePickerSettings } from "./TimePickerSettings";
import { VoiceTypingSettings } from "./VoiceTypingSettings";

/** The names of the two formats are names: the same in every language. */
const FORMAT_OPTIONS: readonly { label: string; value: PromptFormatSetting }[] = [
  { label: "A2UI JSON", value: "json" },
  { label: "A2UI Express", value: "express" },
];

const FORMAT_HINT: Record<PromptFormatSetting, MessageKey> = {
  json: "settings.hintJson",
  express: "settings.hintExpress",
};

/** The two modes: the message of the option and the message explaining the chosen one. */
const SUB_AGENT_MODES_UI: readonly { value: SubAgentMode; optionKey: MessageKey; explainKey: MessageKey }[] = [
  { value: "noTool", optionKey: "settings.subAgentsNoTool", explainKey: "settings.hintNoTool" },
  { value: "hint", optionKey: "settings.subAgentsHint", explainKey: "settings.hintSubAgentsHint" },
];

type ReadySettings = Extract<SettingsState<typeof promptSettings.schema>, { status: "ready" }>;

function FormatControls({ settings, theme, layout }: { settings: ReadySettings } & Pick<PluginSurfaceProps, "theme" | "layout">) {
  const t = useT();
  const styles = useMemo(
    () => ({
      notes: { paddingHorizontal: layout.compact ? 4 : 8, paddingTop: layout.compact ? 10 : 12, gap: 8 },
      note: { color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 },
      error: { color: theme.colors.statusDanger, fontSize: 13, lineHeight: 19 },
    }),
    [theme, layout.compact],
  );
  // A failed save is shown under the control the user changed last, not under both.
  const [lastChanged, setLastChanged] = useState<"format" | "subAgents">("format");
  const changeFormat = useCallback(
    (format: PromptFormatSetting) => {
      if (format === settings.values.format) return;
      setLastChanged("format");
      void settings.save({ ...settings.values, format }, settings.revision);
    },
    [settings],
  );
  const changeSubAgents = useCallback(
    (subAgents: SubAgentMode) => {
      if (subAgents === settings.values.subAgents) return;
      setLastChanged("subAgents");
      void settings.save({ ...settings.values, subAgents }, settings.revision);
    },
    [settings],
  );
  const subAgentOptions = useMemo(
    () => SUB_AGENT_MODES_UI.map(({ value, optionKey }) => ({ label: t(optionKey), value })),
    [t],
  );
  return (
    <>
      <SettingsSection title={t("settings.title")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.format")}
            hint={t(FORMAT_HINT[settings.values.format])}
            value={settings.values.format}
            options={FORMAT_OPTIONS}
            disabled={settings.saving}
            error={lastChanged === "format" ? settings.saveError : undefined}
            onValueChange={changeFormat}
          />
        </SettingsCard>
        <View style={styles.notes}>
          <Text style={styles.note}>{t("settings.noteFormats")}</Text>
          <Text style={styles.note}>{t("settings.noteApplies")}</Text>
        </View>
      </SettingsSection>
      <SettingsSection title={t("settings.subAgentsTitle")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.subAgents")}
            hint={t(SUB_AGENT_MODES_UI.find((mode) => mode.value === settings.values.subAgents)!.explainKey)}
            value={settings.values.subAgents}
            options={subAgentOptions}
            disabled={settings.saving}
            error={lastChanged === "subAgents" ? settings.saveError : undefined}
            onValueChange={changeSubAgents}
          />
        </SettingsCard>
        <View style={styles.notes}>
          <Text style={styles.note}>{t("settings.noteSubAgents")}</Text>
        </View>
      </SettingsSection>
    </>
  );
}

/** The screen: the prompt settings, the time picker setting, then voice typing. */
export function PromptSettings(props: PluginSurfaceProps) {
  return (
    <>
      <PromptFormatSettings {...props} />
      <TimePickerSettings />
      <VoiceTypingSettings muted={props.theme.colors.foregroundMuted} danger={props.theme.colors.statusDanger} />
    </>
  );
}

function PromptFormatSettings({ theme, layout }: PluginSurfaceProps) {
  const t = useT();
  const settings = useSettings(promptSettings);
  const style = useMemo(
    () => ({ color: theme.colors.foreground, fontSize: 14, padding: layout.compact ? 12 : 16 }),
    [theme, layout.compact],
  );
  if (settings.status === "loading") return <Text style={style}>{t("settings.loading")}</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("settings.title")}>
        {/* The reason comes from Paseo's settings store and is shown as it is. */}
        <Text accessibilityRole="alert" style={style}>
          {settings.error}
        </Text>
        <SettingsCard>
          <SettingsAction label={t("settings.reload")} actionLabel={t("settings.reloadAction")} onPress={settings.reload} />
          {settings.status === "invalid" ? <SettingsAction label={t("settings.reset")} actionLabel={t("settings.resetAction")} onPress={settings.reset} /> : null}
        </SettingsCard>
      </SettingsSection>
    );
  }
  return <FormatControls settings={settings} theme={theme} layout={layout} />;
}
