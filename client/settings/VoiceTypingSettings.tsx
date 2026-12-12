/**
 * Settings > Plugins > A2UI for Paseo > "Voice typing (experimental)": off by default. The hint
 * says what it uses (Paseo's speech recognition on the computer that runs Paseo), what Korean
 * needs (a multilingual model in Paseo's own voice settings) and that it may stop working after
 * a Paseo update. While it is on, a line says whether Paseo's dictation answers, and why not.
 */
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { DICTATION_REASONS, type DictationReason } from "../../shared/dictation";
import { dictationStatusRpc } from "../../shared/protocol/dictation";
import { voiceTypingSettings } from "../../shared/voice-typing-settings";
import { problemMessage } from "../components/dictation-logic";
import { say } from "../message";
import { useT } from "../messages";
import { dictationStatus, type DictationStatus } from "../state/voice-typing";

function reasonOf(value: string | undefined): DictationReason {
  return value !== undefined && (DICTATION_REASONS as readonly string[]).includes(value) ? (value as DictationReason) : "unavailable";
}

export function VoiceTypingSettings({ muted, danger }: { muted: string; danger: string }) {
  const t = useT();
  const settings = useSettings(voiceTypingSettings);
  const status = useRpc(dictationStatusRpc);
  const enabled = settings.status === "ready" && settings.values.enabled;
  const [answer, setAnswer] = useState<DictationStatus | null>(null);
  useEffect(() => {
    if (!enabled) {
      setAnswer(null);
      return undefined;
    }
    let live = true;
    // Asked afresh here: the user may just have turned Paseo's dictation on or got its model.
    void dictationStatus(() => status({}), true).then((next) => {
      if (live) setAnswer(next);
    });
    return () => {
      live = false;
    };
  }, [enabled, status]);
  const change = useCallback(
    (next: boolean) => {
      if (settings.status !== "ready" || next === settings.values.enabled) return;
      void settings.save({ ...settings.values, enabled: next }, settings.revision);
    },
    [settings],
  );
  const line = !enabled
    ? null
    : answer === null
      ? { text: t("settings.voiceTypingChecking"), color: muted }
      : answer.available
        ? { text: t("settings.voiceTypingReady"), color: muted }
        : {
            text: t("settings.voiceTypingUnavailable", { reason: say(t, problemMessage({ reason: reasonOf(answer.reason), ...(answer.detail ? { detail: answer.detail } : {}) })) }),
            color: danger,
          };
  return (
    <SettingsSection title={t("settings.voiceTypingTitle")}>
      <SettingsCard>
        <SettingsSwitch
          label={t("settings.voiceTyping")}
          hint={t("settings.voiceTypingHint")}
          value={enabled}
          disabled={settings.status !== "ready" || settings.saving}
          error={settings.status === "error" || settings.status === "invalid" ? settings.error : settings.saveError}
          onValueChange={change}
        />
      </SettingsCard>
      {line ? (
        <View style={{ paddingHorizontal: 8, paddingTop: 10 }}>
          <Text selectable accessibilityLiveRegion="polite" style={{ color: line.color, fontSize: 13, lineHeight: 19 }}>
            {line.text}
          </Text>
        </View>
      ) : null}
    </SettingsSection>
  );
}
