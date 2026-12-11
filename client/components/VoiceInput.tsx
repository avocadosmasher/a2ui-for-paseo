/** The mix-in catalog's `VoiceInput`: a spoken answer the user records.
 *
 * Record, stop (or it stops by itself at `maxSeconds`), and the recording is uploaded like an
 * attachment (`../state/uploads.ts`); its reference is then written to the bound path with
 * `setValue`, one edit of one path. Recording again replaces it once the new one is stored;
 * removing it writes null. A recording made on this device can be played here; other devices
 * show its length and size (the audio lives on the daemon).
 *
 * The recorder is the small interface of `../media/types.ts` (`VoiceRecorder`), so a backend
 * that streams raw audio for speech-to-text can replace the file recorder later without a
 * change here. Recording stops when the app goes to the background (the recording made so far
 * is kept): Paseo's own dictation uses the microphone with another engine, and two recorders
 * must not hold it at once. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Text, View } from "react-native";
import { attachmentJson, formatDuration, readAttachmentRef, voiceRefusal, voiceSeconds } from "../../shared/attachments";
import { evaluateSafe, evaluateString } from "../../shared/eval/evaluate";
import { createPlayer, createRecorder, mediaCapabilities } from "../media/sources";
import type { AudioPlayback, VoiceRecorder } from "../media/types";
import { msg, say, type Message } from "../message";
import { useRenderContext, useSelectableText } from "../renderer/context";
import { FONT_BODY, FONT_CAPTION, FONT_SMALL, leafMargin } from "../renderer/styles";
import { subscribeUploads, uploads, uploadsVersion, type UploadTarget } from "../state/uploads";
import { ActionButton, Detail, ProgressBar, SquareButton, Thumbnail } from "./attachment-parts";
import { mediaErrorMessage, recordingClock, recordingDetail, recordingDone, refusalMessage, voicePhase } from "./attachment-logic";
import { boundPath, CheckMessages, useFailingChecks, useInputName, useShownLabel } from "./shared";
import type { ComponentProps } from "./types";

export function VoiceInputComponent({ def, scope, a11y }: ComponentProps) {
  const { theme, layout, t, locked, setValue, showAllErrors, touchedPaths, surfaceKey, agentId, surfaceId, uploadTransport } = useRenderContext();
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

  // Unmounted while recording (the row scrolled away): stop and upload what was recorded.
  useEffect(
    () => () => {
      if (recorder.current) void finish(false);
      player.current?.playback.release();
      player.current = null;
    },
    [],
  );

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
    const created = createRecorder();
    if (!created) {
      setNotice(msg("attach.unavailable"));
      return;
    }
    setAsking(true);
    try {
      if (!(await created.permission())) {
        setNotice(msg("attach.microphone"));
        return;
      }
      await created.start();
      recorder.current = created;
      setElapsed(0);
      setRecording(true);
    } catch (error) {
      await created.cancel().catch(() => undefined);
      setNotice(mediaErrorMessage(error));
    } finally {
      setAsking(false);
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

  const phase = voicePhase({ recording, asking, upload, value });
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
      ) : phase === "recording" ? (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <ActionButton icon="Square" label={t("voice.stop")} onPress={() => void finish(true)} theme={theme} primary />
          <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_BODY, fontVariant: ["tabular-nums"] }}>
            {t("voice.clock", { clock: recordingClock(elapsed, maxSeconds) })}
          </Text>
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
      {notice ? (
        <Text selectable={selectable} accessibilityLiveRegion="polite" style={{ color: theme.colors.statusDanger, fontSize: FONT_SMALL }}>
          {say(t, notice)}
        </Text>
      ) : null}
      <CheckMessages failures={failures} visible={showErrors} />
    </View>
  );
}
