/** The mix-in catalog's `VoiceInput`: a spoken answer the user records.
 *
 * Record, stop (or it stops by itself at `maxSeconds`), and the recording is uploaded like an
 * attachment (`../state/uploads.ts`); its reference is then written to the bound path with
 * `setValue`, one edit of one path. Recording again replaces it once the new one is stored;
 * removing it writes null. A recording made on this device can be played here; other devices
 * show its length and size (the audio lives on the daemon).
 *
 * The recorder is the small interface of `../media/types.ts` (`VoiceRecorder`). Recording stops
 * when the app goes to the background (the recording made so far is kept): Paseo's own
 * dictation uses the microphone with another engine, and two recorders must not hold it at once.
 *
 * With voice typing on (`../state/voice-typing.ts`), the recording is made by the raw-audio
 * recorder (`PcmRecorder`) through the voice typing controller instead: the audio streams to
 * Paseo's speech recognition while it is recorded, and the daemon side saves it as a WAV file
 * with its transcript (no upload afterwards); the reference it hands back carries `transcript`
 * and goes into the field like a finished upload. When voice typing cannot start (Paseo's
 * dictation off, its model missing, the daemon unreachable), the field says why and records the
 * file as before, without a transcript. When it fails on the way (a chunk or the finish refused,
 * the daemon side could not store it), or the user stops waiting for the words, the device's own
 * copy of the recording is uploaded like a file recording (`keep`), without its words. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Text, View } from "react-native";
import { attachmentJson, formatDuration, readAttachmentRef, voiceRefusal, voiceSeconds } from "../../shared/attachments";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { createPlayer, createRecorder, mediaCapabilities, releasePreview } from "../media/sources";
import type { AudioPlayback, VoiceRecorder } from "../media/types";
import { msg, say, type Message } from "../message";
import { dictation } from "../state/dictation-instance";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, FONT_SMALL, leafMargin } from "../renderer/styles";
import type { UploadTarget } from "../state/uploads";
import { subscribeUploads, uploads, uploadsVersion } from "../state/uploads-instance";
import { ActionButton, Detail, ProgressBar, SquareButton, Thumbnail } from "./attachment-parts";
import { mediaErrorMessage, recordingClock, recordingDetail, recordingDone, refusalMessage, voicePhase } from "./attachment-logic";
import { DictationLine, DictationListener, useFieldDictation } from "./DictationButton";
import { problemMessage } from "./dictation-logic";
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
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState<Message | null>(null);
  const recorder = useRef<VoiceRecorder | null>(null);
  const player = useRef<{ uri: string; playback: AudioPlayback } | null>(null);
  const latest = useRef(value);
  latest.current = value;

  const target: UploadTarget | null = uploadTransport && path ? { transport: uploadTransport, agentId, surfaceId, componentId: def.id, fieldKey } : null;
  const targetRef = useRef(target);
  targetRef.current = target;
  const disabled = locked || target === null;
  // A recording made with voice typing: its state lives in the controller, by this field's key.
  const spoken = useFieldDictation(fieldKey);
  const spokenListening = spoken.view.phase === "listening";
  const spokenBusy = spoken.view.phase === "starting" || spoken.view.phase === "stopping" || spoken.view.phase === "transcribing";
  const fieldKeyRef = useRef(fieldKey);
  fieldKeyRef.current = fieldKey;
  // Whether the field is still drawn after an await (a recorder it started may not be left running).
  const mounted = useRef(true);

  /** Stops the recording and uploads it; works also after the field unmounted (the upload lives outside React). */
  const finish = async (mounted: boolean) => {
    const current = recorder.current;
    const destination = targetRef.current;
    recorder.current = null;
    if (mounted) setRecording(false);
    if (!current) return;
    try {
      const audio = await current.stop();
      const refused = voiceRefusal(audio);
      if (refused) {
        if (audio.previewUri) releasePreview(audio.previewUri);
        if (mounted) setNotice(refusalMessage(refused, audio.name));
        return;
      }
      if (destination) void uploads.start(destination, audio, "audio", audio.durationMs);
    } catch (error) {
      if (mounted) setNotice(mediaErrorMessage(error));
    }
  };

  // The clock, and the stop at maxSeconds.
  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => {
      const ms = recorder.current?.elapsedMs() ?? 0;
      setElapsed(ms);
      if (recordingDone(ms, maxSeconds)) void finish(true);
    }, 250);
    return () => clearInterval(timer);
  }, [recording, maxSeconds]);

  // The app going to the background ends the recording (and keeps it).
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" && recorder.current) void finish(true);
    });
    return () => subscription.remove();
  }, []);

  // Unmounted while recording (the row scrolled away): stop and upload what was recorded; a
  // voice typing recording still starting is cancelled (nothing was recorded yet).
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current) void finish(false);
      const phase = dictation.viewOf(fieldKeyRef.current).phase;
      if (phase === "listening" || phase === "starting") void dictation.stop(fieldKeyRef.current);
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

  const record = async () => {
    setNotice(null);
    const destination = targetRef.current;
    if (voiceTyping?.available && destination) {
      const view = await dictation.start({
        key: fieldKey,
        role: "voice",
        target: { kind: "voice", agentId, surfaceId, componentId: def.id, maxSeconds },
        transport: voiceTyping.transport,
        maxSeconds,
        // The daemon side could not store it: the device's copy goes as an upload (outside React).
        keep: (audio) => void uploads.start(destination, audio, "audio", audio.durationMs),
      });
      if (view.phase !== "failed" || !view.problem || !mounted.current) return;
      // The microphone itself failed: the file recorder would fail the same way (the line says why).
      if (view.problem.reason === "microphone" || view.problem.reason === "busy" || view.problem.reason === "no_microphone") return;
      // The reason goes into the notice; the line under the field is not drawn twice.
      dictation.forget(fieldKey);
      setNotice(msg("voiceTyping.voiceFallback", { reason: say(t, problemMessage(view.problem)) }));
    }
    const created = createRecorder();
    if (!created) {
      setNotice(msg("attach.unavailable"));
      return;
    }
    setAsking(true);
    try {
      // A refused permission may still have opened the microphone: cancel lets go of it.
      if (!(await created.permission())) {
        await created.cancel().catch(() => undefined);
        if (mounted.current) setNotice(msg("attach.microphone"));
        return;
      }
      // Removed from the screen meanwhile: nothing was recorded; let go of the microphone.
      if (!mounted.current) {
        await created.cancel().catch(() => undefined);
        return;
      }
      await created.start();
      if (!mounted.current) {
        await created.cancel().catch(() => undefined);
        return;
      }
      recorder.current = created;
      setElapsed(0);
      setRecording(true);
    } catch (error) {
      await created.cancel().catch(() => undefined);
      if (mounted.current) setNotice(mediaErrorMessage(error));
    } finally {
      if (mounted.current) setAsking(false);
    }
  };

  const localUri = ref ? (uploads.previewOf(ref.id) ?? null) : null;
  const togglePlay = () => {
    if (!localUri || !ref) return;
    if (player.current?.uri !== localUri) {
      player.current?.playback.release();
      const playback = createPlayer(localUri);
      player.current = playback ? { uri: localUri, playback } : null;
    }
    const current = player.current;
    if (!current) {
      setNotice(msg("voice.cannotPlay"));
      return;
    }
    if (playing) {
      current.playback.pause();
      setPlaying(false);
      return;
    }
    current.playback.play();
    setPlaying(true);
    // The player's end is not reported the same way everywhere: the length says it.
    setTimeout(() => setPlaying(false), Math.max(1000, ref.durationMs ?? 0));
  };

  const phase = voicePhase({ recording: recording || spokenListening, asking: asking || spokenBusy, upload, value });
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
            {ref.transcript !== undefined && ref.transcript !== "" ? <Detail text={t("voiceTyping.transcript", { text: ref.transcript })} theme={theme} selectable={selectable} /> : null}
          </View>
          {localUri && caps.play ? <SquareButton icon={playing ? "Pause" : "Play"} label={t(playing ? "voice.pause" : "voice.play")} onPress={togglePlay} theme={theme} /> : null}
          <SquareButton
            icon="X"
            label={t("voice.remove")}
            disabled={disabled || recording}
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
      {locked ? null : !caps.record ? (
        <Text selectable={selectable} style={muted}>
          {t("voice.noneHere")}
        </Text>
      ) : phase === "recording" && spokenListening ? (
        // Voice typing: the line under the button has the clock and what was heard so far.
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <ActionButton icon="Square" label={t("voice.stop")} onPress={() => void dictation.stop(fieldKey)} theme={theme} primary />
        </View>
      ) : phase === "recording" ? (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <ActionButton icon="Square" label={t("voice.stop")} onPress={() => void finish(true)} theme={theme} primary />
          <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_BODY, fontVariant: ["tabular-nums"] }}>
            {t("voice.clock", { clock: recordingClock(elapsed, maxSeconds) })}
          </Text>
        </View>
      ) : spoken.view.phase === "stopping" || spoken.view.phase === "transcribing" ? (
        // The words are being recognized: the recording can be kept without them.
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <ActionButton icon="X" label={t("voiceTyping.keepWithoutWords")} onPress={() => void dictation.cancel(fieldKey)} theme={theme} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <ActionButton
            icon={ref ? "RotateCcw" : "Mic"}
            label={t(ref ? "voice.again" : "voice.record")}
            onPress={() => void record()}
            theme={theme}
            disabled={disabled || phase === "asking" || phase === "uploading"}
          />
          <Text selectable={selectable} style={[muted, { alignSelf: "center" }]}>
            {t("voice.limit", { clock: formatDuration(maxSeconds * 1000) })}
          </Text>
        </View>
      )}
      <DictationLine fieldKey={fieldKey} maxSeconds={maxSeconds} />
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
