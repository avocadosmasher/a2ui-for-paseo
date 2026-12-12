/**
 * Playing a recording on any device: a `VoiceInput` recording, and the audio of a dictation held
 * or waiting for review. The desktop that made a recording keeps its own WAV copy
 * (`uploads.previewOf`); a phone keeps no file of its recordings, and another device or an app
 * started again has none. So the bytes come from the daemon in parts (`attachment.audio` for a
 * stored recording, `dictation.audio` for a dictation's; `fetchRecording`) and are played the way
 * the device plays audio (`playbackRoute`): HTML audio on an object URL in the desktop app and
 * browsers; on a phone Paseo's own audio output (`playAudio` of the plugin SDK, the path Paseo
 * plays its own audio files on), else expo-audio's player on a file in the app's cache. What a
 * device prepared is kept for the app session (`PlaybackCache`), once per recording. A recording
 * continued is a new file with a new id, so it is fetched as a whole.
 */
import { AUDIO_PART_BYTES, MAX_ATTACHMENT_BYTES, base64ToBytes } from "../../shared/attachments";
import type { AudioRpcResult } from "../../shared/protocol/rpc";

/**
 * How this device plays a recording: `html` (the desktop app, browsers), `host` (a phone through
 * Paseo's own audio output; it cannot pause), `expo` (a phone through expo-audio's `AudioPlayer`,
 * on a Paseo without `playAudio`), or `none`.
 */
export type PlaybackRoute = "html" | "host" | "expo" | "none";

export function playbackRoute(input: { web: boolean; hostPlayAudio: boolean; expoPlayer: boolean }): PlaybackRoute {
  if (input.web) return "html";
  if (input.hostPlayAudio) return "host";
  if (input.expoPlayer) return "expo";
  return "none";
}

/** A part of a recording as the daemon hands it back (`attachment.audio`, `dictation.audio`). */
export type AudioPart = Pick<AudioRpcResult, "ok" | "size" | "mimeType" | "data">;

export type AskAudio<Place extends object = { agentId: string; surfaceId: string; id: string }> = (input: Place & { offset: number; length: number }) => Promise<AudioPart>;

/**
 * The recording `place` names (a stored recording of the form, or a dictation's audio), part by
 * part; null when it is gone, not audio, larger than `maxBytes`, or changed while it was read (a
 * part of another size than the first said).
 */
export async function fetchRecording<Place extends object>(ask: AskAudio<Place>, place: Place, maxBytes: number = MAX_ATTACHMENT_BYTES): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  let out: Uint8Array | null = null;
  let mimeType = "audio/wav";
  let size = -1;
  for (let offset = 0; size < 0 || offset < size; ) {
    const answer = await ask({ ...place, offset, length: AUDIO_PART_BYTES });
    if (!answer.ok || answer.size === undefined || answer.data === undefined) return null;
    if (size < 0) {
      size = answer.size;
      if (size > maxBytes) return null;
      out = new Uint8Array(size);
      mimeType = answer.mimeType ?? mimeType;
    } else if (answer.size !== size) {
      return null;
    }
    const part = base64ToBytes(answer.data);
    const expected = Math.min(AUDIO_PART_BYTES, size - offset);
    if (!part || part.length !== expected) return null;
    out!.set(part, offset);
    offset += part.length;
    if (size === 0) break;
  }
  return out ? { bytes: out, mimeType } : null;
}

/**
 * What plays each recording here, by key (an attachment id, or `dictation:<id>`): prepared once at
 * a time, kept for the app session; a failure may be tried again. With `limit`, only that many
 * are kept (the least recently used goes first, handed to `drop`).
 */
export class PlaybackCache<T = string> {
  private readonly values = new Map<string, T>();
  private readonly loading = new Map<string, Promise<T | null>>();

  constructor(private readonly options: { limit?: number; drop?: (value: T) => void } = {}) {}

  get(key: string): T | undefined {
    return this.values.get(key);
  }

  prepare(key: string, load: () => Promise<T | null>): Promise<T | null> {
    const known = this.values.get(key);
    if (known !== undefined) {
      // The most recently used goes last.
      this.values.delete(key);
      this.values.set(key, known);
      return Promise.resolve(known);
    }
    let pending = this.loading.get(key);
    if (!pending) {
      pending = load()
        .catch(() => null)
        .then((value) => {
          this.loading.delete(key);
          if (value !== null) this.keep(key, value);
          return value;
        });
      this.loading.set(key, pending);
    }
    return pending;
  }

  /** Lets go of one (the dictation it was for is used or discarded). */
  forget(key: string): void {
    const value = this.values.get(key);
    if (value === undefined) return;
    this.values.delete(key);
    this.options.drop?.(value);
  }

  private keep(key: string, value: T): void {
    this.values.set(key, value);
    const limit = this.options.limit;
    if (limit === undefined) return;
    for (const [oldest, old] of this.values) {
      if (this.values.size <= limit) break;
      this.values.delete(oldest);
      this.options.drop?.(old);
    }
  }
}
