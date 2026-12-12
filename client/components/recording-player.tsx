/**
 * The ▶ button of a recording: a `VoiceInput` recording, and the audio of a dictation held or
 * waiting for review. One path on every device (`../state/playback.ts`): this device's own copy
 * when it has one (the desktop that made it), else the bytes fetched from the daemon; played with
 * HTML audio (the desktop app, browsers), Paseo's own audio output (a phone: it plays to the end
 * and cannot be paused) or expo-audio's player (a phone on a Paseo without it). A failure is
 * said under the field with its reason, never silent. Nothing plays while a recording runs on the
 * device (`blocked`: the phone's audio engine is the composer's too).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { bytesToBase64 } from "../../shared/attachments";
import { createPlayer, playableUri, playbackRouteHere, releasePreview } from "../media/sources";
import type { AudioPlayback } from "../media/types";
import { msg, type Message, type MessageKey, type Translate } from "../message";
import { hostPlayAudio } from "../state/host-audio";
import { PlaybackCache } from "../state/playback";
import { SquareButton } from "./attachment-parts";
import type { Theme } from "../renderer/context";

/** What one button plays. */
export interface RecordingSource {
  /** The key it is kept by: the attachment id, or `dictation<id>` for a dictation's audio. */
  key: string;
  /** This device's own copy (the desktop that recorded it), if any. */
  localUri: string | null;
  /** Its length, when known: the button shows "playing" that long where the end is not reported. */
  durationMs?: number;
  /** The bytes from the daemon; null when it has none to give. */
  fetch(): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
}

/** URIs prepared here (an object URL, a file in the phone's cache), and audio for Paseo's output. */
const uris = new PlaybackCache<string>({ limit: 8, drop: releasePreview });
const files = new PlaybackCache<{ base64: string; mimeType: string }>({ limit: 2 });

/** The key a held dictation's audio is kept by (an attachment id is 24 hex digits: never this). */
export function dictationAudioKey(sessionId: string): string {
  return `dictation${sessionId}`;
}

/** Lets go of what was prepared for `key` (a held dictation used or discarded: its audio is gone). */
export function forgetRecording(key: string): void {
  uris.forget(key);
  files.forget(key);
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface RecordingPlayer {
  phase: "idle" | "loading" | "playing";
  /** It can be paused (not through Paseo's own output, which plays to the end). */
  pausable: boolean;
  /** Why it could not play; null when it could. */
  notice: Message | null;
  toggle(): void;
  stop(): void;
}

export function useRecordingPlayer(source: RecordingSource | null, blocked: boolean): RecordingPlayer {
  const route = useMemo(playbackRouteHere, []);
  const [phase, setPhase] = useState<RecordingPlayer["phase"]>("idle");
  const [notice, setNotice] = useState<Message | null>(null);
  const player = useRef<{ uri: string; playback: AudioPlayback } | null>(null);
  /** The run a late answer belongs to: a newer run, a stop or a recording starting makes it stale. */
  const run = useRef(0);
  const mounted = useRef(true);
  const latest = useRef({ source, blocked });
  latest.current = { source, blocked };

  const stop = () => {
    run.current += 1;
    player.current?.playback.release();
    player.current = null;
    if (mounted.current) setPhase("idle");
  };
  useEffect(() => {
    if (blocked) stop();
  }, [blocked]);
  const key = source?.key ?? null;
  useEffect(() => () => stop(), [key]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      run.current += 1;
      player.current?.playback.release();
      player.current = null;
    };
  }, []);

  const toggle = async () => {
    const current = latest.current.source;
    if (!current || latest.current.blocked || phase === "loading") return;
    if (phase === "playing") {
      if (route === "host") return;
      run.current += 1;
      player.current?.playback.pause();
      setPhase("idle");
      return;
    }
    const mine = (run.current += 1);
    const alive = () => mounted.current && run.current === mine && !latest.current.blocked && latest.current.source?.key === current.key;
    setNotice(null);
    if (route === "none") {
      setNotice(msg("voice.cannotPlay"));
      return;
    }
    setPhase("loading");
    try {
      if (route === "host") {
        const play = hostPlayAudio();
        const audio = await files.prepare(current.key, async () => {
          const got = await current.fetch();
          return got ? { base64: bytesToBase64(got.bytes), mimeType: got.mimeType } : null;
        });
        if (!alive()) return;
        if (!audio || audio.base64 === "") throw new FetchFailed();
        if (!play) throw new Error("Paseo's audio output is not available.");
        setPhase("playing");
        await play(audio);
        if (alive()) setPhase("idle");
        return;
      }
      const uri =
        current.localUri ??
        (await uris.prepare(current.key, async () => {
          const got = await current.fetch();
          return got ? playableUri(current.key, got.bytes, got.mimeType) : null;
        }));
      if (!alive()) return;
      if (!uri) throw new FetchFailed();
      if (player.current?.uri !== uri) {
        player.current?.playback.release();
        player.current = null;
        player.current = { uri, playback: createPlayer(uri) };
      }
      player.current.playback.play();
      setPhase("playing");
      // The player's end is not reported the same way everywhere: the length says it.
      setTimeout(() => {
        if (alive()) setPhase("idle");
      }, Math.max(1000, current.durationMs ?? 0));
    } catch (error) {
      if (!mounted.current || run.current !== mine) return;
      setPhase("idle");
      setNotice(error instanceof FetchFailed ? msg("voice.cannotFetch") : msg("voice.cannotPlayDetail", { detail: detailOf(error) }));
    }
  };

  return { phase, pausable: route !== "host", notice, toggle: () => void toggle(), stop };
}

class FetchFailed extends Error {
  constructor() {
    super("The recording could not be fetched.");
  }
}

/** The 44 pt ▶ button of `useRecordingPlayer`: play, pause (or "playing" where it cannot pause). */
export function PlayButton({ player, theme, t, disabled, playLabel = "voice.play" }: { player: RecordingPlayer; theme: Theme; t: Translate; disabled?: boolean; playLabel?: MessageKey }) {
  const playing = player.phase === "playing";
  return (
    <SquareButton
      icon={playing ? (player.pausable ? "Pause" : "Volume2") : "Play"}
      label={t(playing ? (player.pausable ? "voice.pause" : "voice.playing") : player.phase === "loading" ? "voice.loading" : playLabel)}
      onPress={player.toggle}
      theme={theme}
      disabled={disabled || player.phase === "loading" || (playing && !player.pausable)}
    />
  );
}
