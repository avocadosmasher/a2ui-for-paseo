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
 * - A held recording (interrupted when its field closed, or stopped and waiting for review): the
 *   line says so; where the field can offer the choices (the editor, a web field, a `VoiceInput`),
 *   `DictationLine` draws what was heard, a ▶ to listen to it (the held dictation's audio, or the
 *   held recording, from the daemon) and `HeldChoiceRow` (use it, continue it, record again,
 *   discard), else it says to open the field. A continuation that ended without its result shows
 *   the held one again, with why.
 * - `useRestoreHeld`: a form drawn again asks the daemon side for its held dictations once.
 *
 * The state lives outside React (`../state/dictation-instance.ts`).
 */
import { useSubscription } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { isActive, type DictationPlace, type DictationTarget, type DictationView } from "../../shared/dictation";
import { dictationEvents } from "../../shared/protocol/dictation";
import { say } from "../message";
import type { DictationTransport } from "../state/dictation";
import { fieldKeyOf } from "../state/dictation";
import { ActionButton } from "./attachment-parts";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_SMALL, MIN_TOUCH } from "../renderer/styles";
import type { DictationRole } from "../state/dictation";
import { dictation, dictationVersion, subscribeDictation } from "../state/dictation-instance";
import { dictationLine, heldChoices, micButton, problemMessage, transcriptLine } from "./dictation-logic";
import { mediaCapabilities } from "../media/sources";
import { fetchRecording } from "../state/playback";
import { dictationAudioKey, PlayButton, useRecordingPlayer, type RecordingSource } from "./recording-player";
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

/**
 * The field a key names, for the daemon side to list a held dictation by (`fieldKeyOf`: the form's
 * key, then the data path); undefined when the key is not this form's.
 */
export function placeOfField(context: { surfaceKey: string; agentId: string; surfaceId: string }, fieldKey: string): DictationPlace | undefined {
  const prefix = `${context.surfaceKey}\n`;
  return fieldKey.startsWith(prefix) ? { agentId: context.agentId, surfaceId: context.surfaceId, path: fieldKey.slice(prefix.length) } : undefined;
}

/** Starts typing by voice into the text field `fieldKey` from `role` (the button, "Record again"). */
export function startTextDictation(input: { fieldKey: string; role: DictationRole; transport: DictationTransport; place: DictationPlace | undefined; maxSeconds?: number }): void {
  const target: DictationTarget = input.place ? { kind: "text", place: input.place } : { kind: "text" };
  void dictation.start({ key: input.fieldKey, role: input.role, target, transport: input.transport, maxSeconds: input.maxSeconds ?? TEXT_DICTATION_SECONDS });
}

/** "Continue recording" on the text field's held dictation: the new words are joined to the held ones. */
export function continueTextDictation(input: { fieldKey: string; role: DictationRole; transport: DictationTransport; place: DictationPlace | undefined; maxSeconds?: number }): void {
  const target: DictationTarget = input.place ? { kind: "text", place: input.place } : { kind: "text" };
  void dictation.continueHeld(input.fieldKey, { role: input.role, target, transport: input.transport, maxSeconds: input.maxSeconds ?? TEXT_DICTATION_SECONDS });
}

/**
 * The microphone of a field. `beforeStart`: what the press does first when it starts a dictation
 * (a phone's inline field opens its docked card, which the dictation then belongs to: `role`
 * `editor`, so the card's line shows it and closing the card holds it).
 */
export function MicButton({ fieldKey, name, role, maxSeconds = TEXT_DICTATION_SECONDS, beforeStart }: { fieldKey: string; name: string; role: DictationRole; maxSeconds?: number; beforeStart?: () => void }) {
  const context = useRenderContext();
  const { theme, t, voiceTyping } = context;
  const { view, elsewhere } = useFieldDictation(fieldKey);
  const button = micButton(view, elsewhere);
  const transport = voiceTyping?.transport ?? null;
  const press = () => {
    if (!transport) return;
    if (button.action === "start") {
      beforeStart?.();
      startTextDictation({ fieldKey, role, transport, place: placeOfField(context, fieldKey), maxSeconds });
    }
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

/**
 * The line under a field while it is dictated into, why it failed, or that a recording is held.
 * `held`: this place offers the choices on a held recording (what was heard, then use it, continue
 * it when `continue` is given, record again, discard; `again` starts the new recording once the
 * held one is thrown away). Nothing otherwise.
 */
export function DictationLine({
  fieldKey,
  maxSeconds = TEXT_DICTATION_SECONDS,
  held,
  recordOnly = false,
}: {
  fieldKey: string;
  maxSeconds?: number;
  held?: { kind: "text" | "voice"; again(): void; continue?: () => void };
  /** A `VoiceInput` recording without speech recognition (`dictationLine`). */
  recordOnly?: boolean;
}) {
  const { theme, t, agentId, surfaceId, uploadTransport, voiceTyping } = useRenderContext();
  const selectable = useSelectableText();
  const { view } = useFieldDictation(fieldKey);
  const listening = view.phase === "listening";
  // Listening to a held recording, here where its choices are: the stored recording (a
  // `VoiceInput`), else the held dictation's audio the daemon side keeps until the user chose.
  const canPlay = useMemo(() => mediaCapabilities().play, []);
  const heldId = held && view.phase === "held" ? dictation.heldIdOf(fieldKey) : null;
  const heldRef = view.phase === "held" ? view.ref : undefined;
  const askStored = uploadTransport?.audio;
  const askHeld = voiceTyping?.transport.audio;
  const source: RecordingSource | null =
    held && heldRef && askStored
      ? { key: heldRef.id, localUri: null, ...(heldRef.durationMs !== undefined ? { durationMs: heldRef.durationMs } : {}), fetch: () => fetchRecording(askStored, { agentId, surfaceId, id: heldRef.id }) }
      : heldId && !heldRef && askHeld
        ? { key: dictationAudioKey(heldId), localUri: null, ...(view.heldMs !== undefined ? { durationMs: view.heldMs } : {}), fetch: () => fetchRecording(askHeld, { agentId, surfaceId, sessionId: heldId }) }
        : null;
  const player = useRecordingPlayer(source, dictation.holder() !== null);
  // The clock ticks only here, and only while listening: nothing else redraws for it.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!listening) return undefined;
    const timer = setInterval(() => setTick((tick) => tick + 1), 500);
    return () => clearInterval(timer);
  }, [listening]);
  const line = dictationLine(view, dictation.elapsedMs(fieldKey), maxSeconds, { choicesHere: held !== undefined, recordOnly });
  if (!line) return null;
  if (view.phase === "held" && held) {
    // What was heard: the words, or that there were none; a recording says it by its transcript
    // (none when it was made without speech recognition).
    const transcript = view.ref ? transcriptLine(view.ref) : null;
    const words = view.ref ? (transcript ? say(t, transcript) : null) : view.text?.trim() ? t("voiceTyping.heldWords", { text: view.text.trim() }) : t("voiceTyping.noSpeech");
    const onContinue = held.continue;
    return (
      <View style={{ gap: 6, marginTop: 4 }}>
        <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.foregroundMuted, fontSize: FONT_SMALL }}>
          {say(t, line.message)}
        </Text>
        {words || (canPlay && source) ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {canPlay && source ? <PlayButton player={player} theme={theme} t={t} disabled={dictation.holder() !== null} playLabel={heldRef ? "voice.play" : "voiceTyping.listenHeld"} /> : null}
            {words ? (
              <Text selectable={selectable} numberOfLines={3} style={{ flex: 1, minWidth: 0, color: theme.colors.foreground, fontSize: FONT_SMALL }}>
                {words}
              </Text>
            ) : null}
          </View>
        ) : null}
        {player.notice ? (
          <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
            {say(t, player.notice)}
          </Text>
        ) : null}
        {view.problem ? (
          // A continuation ended without its result; the held recording is as it was.
          <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
            {say(t, problemMessage(view.problem))}
          </Text>
        ) : null}
        <HeldChoiceRow
          kind={held.kind}
          onUse={() => dictation.useHeld(fieldKey)}
          {...(onContinue ? { onContinue } : {})}
          onAgain={() => {
            dictation.discardHeld(fieldKey);
            held.again();
          }}
          onDiscard={() => dictation.discardHeld(fieldKey)}
        />
      </View>
    );
  }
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

/** The choices on a held recording (`heldChoices`), as buttons; use it is the primary one; continue it only with `onContinue`. */
export function HeldChoiceRow({ kind, onUse, onContinue, onAgain, onDiscard, disabled }: { kind: "text" | "voice"; onUse(): void; onContinue?: () => void; onAgain(): void; onDiscard(): void; disabled?: boolean }) {
  const { theme, t } = useRenderContext();
  const handlers = { use: onUse, continue: onContinue ?? (() => undefined), again: onAgain, discard: onDiscard };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {heldChoices(kind, { canContinue: onContinue !== undefined }).map((choice) => (
        <ActionButton
          key={choice.action}
          icon={choice.action === "use" ? "Check" : choice.action === "continue" ? "Mic" : choice.action === "again" ? "RotateCcw" : "Trash2"}
          label={t(choice.label)}
          hint={t(choice.hint)}
          onPress={handlers[choice.action]}
          theme={theme}
          primary={choice.primary}
          disabled={disabled}
        />
      ))}
    </View>
  );
}

/**
 * A form drawn again asks the daemon side once for its held dictations (the app was ended while
 * one was held) and shows each on its field.
 */
export function useRestoreHeld(input: { agentId: string; surfaceId: string; surfaceKey: string; transport: DictationTransport | null }): void {
  const { agentId, surfaceId, surfaceKey, transport } = input;
  useEffect(() => {
    if (!transport) return undefined;
    let live = true;
    void transport
      .held({ agentId, surfaceId })
      .then(({ held }) => {
        if (!live) return;
        for (const entry of held) dictation.restoreHeld(fieldKeyOf(surfaceKey, entry.path), entry, transport);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [agentId, surfaceId, surfaceKey, transport]);
}

/**
 * The voice typing parts of an inline field (a `TextField`, the free-text row): its line and its
 * subscription. `choices`: the field offers the choices on a held recording itself (the web,
 * where its microphone button is); on a phone the line says to open the field. A recording
 * started here is interrupted (held) when the field is no longer drawn.
 */
export function InlineDictation({ fieldKey, choices }: { fieldKey: string; choices: boolean }) {
  const context = useRenderContext();
  useEffect(
    () => () => {
      void dictation.interrupt(fieldKey, "inline");
    },
    [fieldKey],
  );
  const transport = context.voiceTyping?.transport ?? null;
  const available = context.voiceTyping?.available === true;
  const held =
    choices && transport
      ? {
          kind: "text" as const,
          again: () => startTextDictation({ fieldKey, role: "inline", transport, place: placeOfField(context, fieldKey) }),
          ...(available ? { continue: () => continueTextDictation({ fieldKey, role: "inline", transport, place: placeOfField(context, fieldKey) }) } : {}),
        }
      : undefined;
  return (
    <>
      <DictationLine fieldKey={fieldKey} {...(held ? { held } : {})} />
      <DictationListener fieldKey={fieldKey} />
    </>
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
