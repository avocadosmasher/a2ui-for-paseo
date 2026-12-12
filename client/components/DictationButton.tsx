/**
 * Voice typing in a field (renderer behaviour, not a catalog component: the A2UI data and the
 * component definitions are untouched; the field still writes one string with `setValue`).
 *
 * - `MicButton`: 44 pt, "Mic" to start, "Square" to stop, "X" to stop waiting while the words
 *   are recognized; off while another field holds the microphone.
 * - `DictationLine`: the line under the field: the clock and what was heard so far, the
 *   recognizing, or why it failed (`./dictation-logic.ts`).
 * - `DictationListener`: the subscription to the daemon side's snapshots while a dictation of
 *   the field is under way. Drawn by the field itself (always drawn while the form is), so the
 *   words arrive also when the editor that started it was closed.
 *
 * The state lives outside React (`../state/dictation-instance.ts`).
 */
import { useSubscription } from "@getpaseo/plugin/client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { isActive, type DictationTarget, type DictationView } from "../../shared/dictation";
import { dictationEvents } from "../../shared/protocol/dictation";
import { say } from "../message";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_SMALL, MIN_TOUCH } from "../renderer/styles";
import type { DictationRole } from "../state/dictation";
import { dictation, dictationVersion, subscribeDictation } from "../state/dictation-instance";
import { dictationLine, micButton } from "./dictation-logic";
import { SafeIcon } from "./shared";

/** The longest dictation into a text field (the daemon side drops audio beyond it). */
export const TEXT_DICTATION_SECONDS = 300;

/** The dictation state of one field, and whether another field holds the microphone. */
export function useFieldDictation(key: string | null): { view: DictationView; active: boolean; elsewhere: boolean } {
  useSyncExternalStore(subscribeDictation, dictationVersion);
  if (key === null) return { view: dictation.viewOf(""), active: false, elsewhere: false };
  const view = dictation.viewOf(key);
  const holder = dictation.holder();
  return { view, active: isActive(view), elsewhere: holder !== null && holder !== key };
}

/** Lets `writer` put the final text of the field's dictation in, while this is drawn. */
export function useDictationWriter(key: string | null, role: DictationRole, writer: (text: string) => boolean): void {
  const latest = useLatest(writer);
  useEffect(() => {
    if (key === null) return undefined;
    return dictation.bindWriter(key, role, (text) => latest.current(text));
  }, [key, role, latest]);
}

function useLatest<T>(value: T): { current: T } {
  const [box] = useState(() => ({ current: value }));
  box.current = value;
  return box;
}

export function MicButton({ fieldKey, name, role, target = { kind: "text" }, maxSeconds = TEXT_DICTATION_SECONDS }: { fieldKey: string; name: string; role: DictationRole; target?: DictationTarget; maxSeconds?: number }) {
  const { theme, t, voiceTyping } = useRenderContext();
  const { view, elsewhere } = useFieldDictation(fieldKey);
  const button = micButton(view, elsewhere);
  const transport = voiceTyping?.transport ?? null;
  const press = () => {
    if (!transport) return;
    if (button.action === "start") void dictation.start({ key: fieldKey, role, target, transport, maxSeconds });
    else if (button.action === "stop") void dictation.stop(fieldKey);
    else if (button.action === "cancel") void dictation.cancel(fieldKey);
  };
  const listening = view.phase === "listening";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(button.label, { name: name || t("field.unnamed") })}
      accessibilityHint={t(button.hint)}
      accessibilityState={{ disabled: button.disabled || !transport, busy: view.phase === "stopping" || view.phase === "transcribing" }}
      disabled={button.disabled || !transport}
      onPress={press}
      style={({ pressed }) => ({
        width: MIN_TOUCH,
        height: MIN_TOUCH,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: MIN_TOUCH / 2,
        backgroundColor: listening ? theme.colors.statusDanger : "transparent",
        opacity: button.disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <SafeIcon
        name={button.icon}
        size={listening ? 16 : 18}
        color={listening ? theme.colors.accentForeground : theme.colors.foregroundMuted}
        fallback={
          <Text numberOfLines={1} style={{ color: listening ? theme.colors.accentForeground : theme.colors.foregroundMuted, fontSize: 11 }}>
            {t(button.label, { name: "" })}
          </Text>
        }
      />
    </Pressable>
  );
}

/** The line under a field while it is dictated into, or why it failed. Nothing otherwise. */
export function DictationLine({ fieldKey, maxSeconds = TEXT_DICTATION_SECONDS }: { fieldKey: string; maxSeconds?: number }) {
  const { theme, t } = useRenderContext();
  const selectable = useSelectableText();
  const { view } = useFieldDictation(fieldKey);
  const listening = view.phase === "listening";
  // The clock ticks only here, and only while listening: nothing else redraws for it.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!listening) return undefined;
    const timer = setInterval(() => setTick((tick) => tick + 1), 500);
    return () => clearInterval(timer);
  }, [listening]);
  const line = dictationLine(view, dictation.elapsedMs(fieldKey), maxSeconds);
  if (!line) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
      {listening ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.statusDanger }} /> : null}
      <Text
        selectable={selectable}
        accessibilityLiveRegion="polite"
        style={{ flex: 1, minWidth: 0, color: line.danger ? theme.colors.statusDanger : theme.colors.foregroundMuted, fontSize: FONT_SMALL }}
      >
        {say(t, line.message)}
      </Text>
    </View>
  );
}

/** The subscription to the field's running dictation; draws nothing. */
export function DictationListener({ fieldKey }: { fieldKey: string }) {
  useSyncExternalStore(subscribeDictation, dictationVersion);
  const sessionId = dictation.sessionIdOf(fieldKey);
  return sessionId ? <Listen key={sessionId} fieldKey={fieldKey} sessionId={sessionId} /> : null;
}

function Listen({ fieldKey, sessionId }: { fieldKey: string; sessionId: string }) {
  useSubscription(dictationEvents, { sessionId }, (snapshot) => dictation.onSnapshot(fieldKey, sessionId, snapshot));
  return null;
}
