/** The mix-in catalog's `VoiceInput`: a spoken answer the user records.
 *
 * Record, stop (or it stops by itself at `maxSeconds`), and the recording goes into the field: its
 * reference is written to the bound path with `setValue`, one edit of one path. Recording again
 * replaces it once the new one is stored; removing it writes null. A recording made in the desktop
 * app or a browser can be played here; other devices show its length and size (the audio lives on
 * the daemon).
 *
 * One recorder on every platform: the raw-audio recorder (`PcmRecorder`: the phone's
 * `ExpoTwoWayAudio`, the desktop's Web Audio) through the voice typing controller
 * (`../state/dictation.ts`). The 16 kHz PCM streams to the plugin's server while it is recorded,
 * and the daemon side writes it as a WAV file (no upload afterwards); the reference it hands back
 * goes into the field like a finished upload. With voice typing on and available
 * (`../state/voice-typing.ts`) the same audio also goes to Paseo's speech recognition and the
 * reference carries its `transcript`; with it off, the recording is made the same way without
 * words (`transcribe: false`: the daemon side starts no dictation). When Paseo's dictation cannot
 * start, the recording goes on without words and the field says why. When the daemon side fails
 * on the way (a chunk or the finish refused, it could not store it), or the user stops waiting for
 * the words, the device's own copy of the recording is uploaded through `attachment.*` (`keep`),
 * without its words.
 *
 * A recording interrupted (the app going to the background, the field no longer drawn, the phone's
 * audio engine taken) stops at once and is held on the daemon, in both modes, until the user uses
 * it, continues it, records again or discards it; a device that started again shows it again.
 *
 * "Continue recording" (a WAV with room left in `maxSeconds`; also on a held one): more is
 * recorded after it, and the daemon side makes one recording of both parts with one transcript;
 * the combined reference replaces the field's like any new recording (the old file is let go of
 * once it is written). The device's copy of a continuation is only the new part, so if the daemon
 * side cannot store it, that copy is held for the user's choice (`../state/uploads.ts`), never put
 * in the field over the recording it continued. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { attachmentJson, formatDuration, readAttachmentRef, voiceSeconds } from "../../shared/attachments";
import { continuableRecording, type DictationTarget } from "../../shared/dictation";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { createPlayer, mediaCapabilities, playableUri } from "../media/sources";
import { fetchRecording, playback } from "../state/playback";
import type { AudioPlayback, RecordedAudio } from "../media/types";
import { msg, say, type Message } from "../message";
import { dictation } from "../state/dictation-instance";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, FONT_SMALL, leafMargin } from "../renderer/styles";
import type { UploadTarget } from "../state/uploads";
import { subscribeUploads, uploads, uploadsVersion } from "../state/uploads-instance";
import { ActionButton, Detail, ProgressBar, SquareButton, Thumbnail } from "./attachment-parts";
import { recordingDetail, voicePhase } from "./attachment-logic";
import { DictationLine, DictationListener, HeldChoiceRow, useFieldDictation } from "./DictationButton";
import { problemMessage, transcriptLine } from "./dictation-logic";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

export function VoiceInputComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths, surfaceKey, agentId, surfaceId, uploadTransport, voiceTyping } = useRenderContext();
  const selectable = useSelectableText();
  const label = def.label !== undefined ? evaluateString(def.label, scope).value : "";
  const shownName = useShownLabel(label);
  const name = useInputName(label);
  const path = boundPath(def.value, scope);
  const value = evaluateSafe(def.value, scope).value;
  const ref = readAttachmentRef(value);
  const maxSeconds = voiceSeconds(def);
  const failures = useFailingChecks(def, scope);
  const fieldKey = `${surfaceKey}\n${path ?? def.id}`;
  useSyncExternalStore(subscribeUploads, uploadsVersion);
  const pending = uploads.uploadsOf(fieldKey);
  const upload = pending[pending.length - 1] ?? null;
  const caps = useMemo(mediaCapabilities, []);
  const [playing, setPlaying] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [notice, setNotice] = useState<Message | null>(null);
  const player = useRef<{ uri: string; playback: AudioPlayback } | null>(null);
  const latest = useRef(value);
  latest.current = value;

  const target: UploadTarget | null = uploadTransport && path ? { transport: uploadTransport, agentId, surfaceId, componentId: def.id, fieldKey } : null;
  const targetRef = useRef(target);
  targetRef.current = target;
  const disabled = locked || target === null || !voiceTyping;
  // The recording's state lives in the controller, by this field's key.
  const spoken = useFieldDictation(fieldKey);
  const listening = spoken.view.phase === "listening";
  const busy = spoken.view.phase === "starting" || spoken.view.phase === "stopping" || spoken.view.phase === "transcribing" || spoken.view.phase === "holding";
  // Words come with it: voice typing is available, and Paseo's dictation started.
  const words = voiceTyping?.available === true && spoken.view.note === undefined;
  const fieldKeyRef = useRef(fieldKey);
  fieldKeyRef.current = fieldKey;
  const mounted = useRef(true);

  // Never playing while a recording runs on this device (a phone's audio engine is the composer's
  // too): the player lets go when one starts here or elsewhere, and when the recording changes.
  const recordingHere = spoken.active || spoken.elsewhere || spoken.view.phase === "starting";
  const stopPlayback = () => {
    player.current?.playback.release();
    player.current = null;
    setPlaying(false);
  };
  useEffect(() => {
    if (recordingHere) stopPlayback();
  }, [recordingHere]);
  const refId = ref?.id ?? null;
  useEffect(
    () => () => {
      player.current?.playback.release();
      player.current = null;
    },
    [refId],
  );

  // No longer drawn while recording (the row scrolled away, the form went): the recording is held;
  // one still starting is cancelled (nothing was recorded yet).
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void dictation.interrupt(fieldKeyRef.current, "voice");
      player.current?.playback.release();
      player.current = null;
    };
  }, []);

  // A stored recording replaces the one the field held, once.
  const finished = uploads.hasFinished(fieldKey);
  useEffect(() => {
    if (!finished || !path || locked) return;
    const refs = uploads.take(fieldKey);
    const next = refs[refs.length - 1];
    if (!next) return;
    const before = readAttachmentRef(latest.current);
    for (const stale of [...refs.slice(0, -1), ...(before && before.id !== next.id ? [before] : [])]) if (target) uploads.forget(target, stale.id);
    setValue(path, attachmentJson(next));
  });

  const voiceTarget: DictationTarget = {
    kind: "voice",
    agentId,
    surfaceId,
    componentId: def.id,
    maxSeconds,
    // Without voice typing: the same recording, without speech recognition.
    transcribe: voiceTyping?.available === true,
    ...(path ? { place: { agentId, surfaceId, path } } : {}),
  };

  /** The recording goes on without words (Paseo's dictation could not start): the field says why. */
  const sayNoWords = (view: { phase: string; note?: Parameters<typeof problemMessage>[0] }) => {
    if (mounted.current && view.phase === "listening" && view.note && voiceTyping?.available) setNotice(msg("voiceTyping.voiceFallback", { reason: say(t, problemMessage(view.note)) }));
  };

  /**
   * "Continue recording": the recording the field holds (`append`), or the held one (null). The
   * device's copy of the new part, if the daemon side cannot store the whole, is held, not put in.
   */
  const continueRecording = (append: typeof ref) => {
    const destination = targetRef.current;
    if (!voiceTyping || !destination) return;
    setNotice(null);
    stopPlayback();
    const input = {
      role: "voice" as const,
      target: voiceTarget,
      transport: voiceTyping.transport,
      maxSeconds,
      keep: (audio: RecordedAudio) => void uploads.start(destination, audio, "audio", audio.durationMs, { hold: true }),
    };
    void (append ? dictation.start({ ...input, key: fieldKey, append }) : dictation.continueHeld(fieldKey, input)).then(sayNoWords);
  };

  const record = async () => {
    setNotice(null);
    const destination = targetRef.current;
    if (!voiceTyping || !destination) return;
    stopPlayback();
    const view = await dictation.start({
      key: fieldKey,
      role: "voice",
      target: voiceTarget,
      transport: voiceTyping.transport,
      maxSeconds,
      // The daemon side could not store it: the device's copy goes as an upload (outside React).
      keep: (audio) => void uploads.start(destination, audio, "audio", audio.durationMs),
    });
    sayNoWords(view);
  };

  const transcript = ref ? transcriptLine(ref) : null;
  /**
   * Plays the recording: the copy this device made (the desktop), else the stored bytes fetched
   * from the daemon (a phone, another device, the app started again, a recording continued) as a
   * cache file or an object URL (`../state/playback.ts`). Never while a recording runs here.
   */
  const togglePlay = async () => {
    if (!ref || recordingHere) return;
    const current = player.current;
    if (playing && current) {
      current.playback.pause();
      setPlaying(false);
      return;
    }
    const id = ref.id;
    const ask = uploadTransport?.audio;
    setFetching(true);
    const uri =
      uploads.previewOf(id) ??
      (await playback.prepare(id, async () => {
        if (!ask) return null;
        const got = await fetchRecording(ask, { agentId, surfaceId, id });
        return got ? playableUri(id, got.bytes, got.mimeType) : null;
      }));
    if (!mounted.current) return;
    setFetching(false);
    // A recording started meanwhile, or the field holds another one now.
    if (dictation.holder() !== null || readAttachmentRef(latest.current)?.id !== id) return;
    if (!uri) {
      setNotice(msg("voice.cannotPlay"));
      return;
    }
    if (player.current?.uri !== uri) {
      player.current?.playback.release();
      const created = createPlayer(uri);
      player.current = created ? { uri, playback: created } : null;
    }
    if (!player.current) {
      setNotice(msg("voice.cannotPlay"));
      return;
    }
    player.current.playback.play();
    setPlaying(true);
    // The player's end is not reported the same way everywhere: the length says it.
    setTimeout(() => setPlaying(false), Math.max(1000, ref.durationMs ?? 0));
  };

  const phase = voicePhase({ recording: listening, asking: busy, upload, value });
  // A recording held (interrupted) on the daemon side, or the device's copy of a continuation held here.
  const heldFile = uploads.heldOf(fieldKey);
  const held = spoken.view.phase === "held" || heldFile !== null;
  const showErrors = showAllErrors || (path !== null && touchedPaths.has(path));
  const muted = { color: theme.colors.foregroundMuted, fontSize: FONT_SMALL };

  return (
    <View style={{ margin: leafMargin(layout), gap: 8 }}>
      {shownName ? (
        <Text selectable={selectable} accessibilityRole="header" accessibilityLabel={a11y.label ?? name} accessibilityHint={a11y.hint} style={{ color: theme.colors.foregroundMuted, fontSize: FONT_CAPTION }}>
          {shownName}
        </Text>
      ) : null}
      {ref ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}>
          <Thumbnail uri={null} icon="FileAudio" theme={theme} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text selectable={selectable} numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: FONT_BODY }}>
              {t("voice.recording")}
            </Text>
            <Detail text={say(t, recordingDetail(ref))} theme={theme} selectable={selectable} />
            {transcript ? <Detail text={say(t, transcript)} theme={theme} selectable={selectable} /> : null}
          </View>
          {caps.play ? (
            <SquareButton icon={playing ? "Pause" : "Play"} label={t(playing ? "voice.pause" : "voice.play")} onPress={() => void togglePlay()} theme={theme} disabled={recordingHere || fetching} />
          ) : null}
          <SquareButton
            icon="X"
            label={t("voice.remove")}
            // Not while it is continued: the combined recording would put it back.
            disabled={disabled || listening || dictation.continuing(fieldKey)}
            theme={theme}
            onPress={() => {
              if (!path || !target) return;
              player.current?.playback.release();
              player.current = null;
              setValue(path, null);
              uploads.forget(target, ref.id);
            }}
          />
        </View>
      ) : null}
      {upload ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Detail text={say(t, upload.state === "failed" ? (upload.error ?? msg("attach.failed")) : msg("voice.uploading", { percent: Math.floor(upload.progress * 100) }))} danger={upload.state === "failed"} theme={theme} selectable={selectable} />
            {upload.state === "uploading" ? <ProgressBar progress={upload.progress} theme={theme} /> : null}
          </View>
          {upload.state === "failed" ? <SquareButton icon="RefreshCw" label={t("attach.retry", { name: upload.name })} onPress={() => void uploads.retry(fieldKey, upload.localId)} theme={theme} disabled={locked} /> : null}
          <SquareButton icon="X" label={t("attach.stop", { name: upload.name })} onPress={() => uploads.cancel(fieldKey, upload.localId)} theme={theme} />
        </View>
      ) : null}
      {locked ? null : !caps.record || !voiceTyping ? (
        <Text selectable={selectable} style={muted}>
          {t("voice.noneHere")}
        </Text>
      ) : phase === "recording" ? (
        // The line under the button has the clock (and what was heard so far, with words).
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <ActionButton icon="Square" label={t("voice.stop")} onPress={() => void dictation.stop(fieldKey)} theme={theme} primary />
        </View>
      ) : held ? (
        // The choices are on the line below (held on the daemon side) or here (the device's copy).
        heldFile !== null ? (
          <View style={{ gap: 6 }}>
            <Text selectable={selectable} accessibilityLiveRegion="polite" style={muted}>
              {t("voiceTyping.held", { length: formatDuration(heldFile.durationMs ?? 0) })}
            </Text>
            <HeldChoiceRow
              kind="voice"
              disabled={disabled}
              onUse={() => uploads.useHeld(fieldKey)}
              onAgain={() => {
                if (target) uploads.discardHeld(target);
                void record();
              }}
              onDiscard={() => {
                if (target) uploads.discardHeld(target);
              }}
            />
          </View>
        ) : null
      ) : spoken.view.phase === "stopping" || spoken.view.phase === "transcribing" ? (
        // The words are being recognized: the recording can be kept without them (not a
        // continuation: only the daemon side has both of its parts; nor one without words).
        dictation.continuing(fieldKey) || !words ? null : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <ActionButton icon="X" label={t("voiceTyping.keepWithoutWords")} onPress={() => void dictation.cancel(fieldKey)} theme={theme} />
          </View>
        )
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <ActionButton
            icon={ref ? "RotateCcw" : "Mic"}
            label={t(ref ? "voice.again" : "voice.record")}
            onPress={() => void record()}
            theme={theme}
            disabled={disabled || phase === "asking" || phase === "uploading"}
          />
          {ref && continuableRecording(ref, maxSeconds) ? (
            <ActionButton
              icon="Mic"
              label={t("voice.continue")}
              hint={t("voice.continueHint")}
              onPress={() => continueRecording(ref)}
              theme={theme}
              disabled={disabled || phase === "asking" || phase === "uploading"}
            />
          ) : null}
          <Text selectable={selectable} style={[muted, { alignSelf: "center" }]}>
            {t("voice.limit", { clock: formatDuration(maxSeconds * 1000) })}
          </Text>
        </View>
      )}
      <DictationLine
        fieldKey={fieldKey}
        maxSeconds={maxSeconds}
        recordOnly={!words}
        held={{
          kind: "voice",
          again: () => void record(),
          ...(spoken.view.ref && continuableRecording(spoken.view.ref, maxSeconds) ? { continue: () => continueRecording(null) } : {}),
        }}
      />
      <DictationListener fieldKey={fieldKey} />
      {notice ? (
        <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {say(t, notice)}
        </Text>
      ) : null}
      <CheckMessages failures={failures} visible={showErrors} />
    </View>
  );
}
