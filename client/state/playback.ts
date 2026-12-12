/**
 * Playing a `VoiceInput` recording on any device. The desktop that made it keeps its own WAV copy
 * (`uploads.previewOf`); a phone keeps no file of its recordings, and another device or an app
 * started again has none. So the bytes come from the daemon in parts (`attachment.audio`,
 * `fetchRecording`) and become something this device plays (`../media/sources.ts`
 * `playableUri`: a file in the app's cache on a phone, an object URL in a browser), once per
 * recording and app session (`PlaybackCache`). A recording continued is a new file with a new id,
 * so it is fetched as a whole.
 */
import { AUDIO_PART_BYTES, MAX_ATTACHMENT_BYTES, base64ToBytes } from "../../shared/attachments";
import type { AudioRpcResult } from "../../shared/protocol/rpc";

export type AskAudio = (input: { agentId: string; surfaceId: string; id: string; offset: number; length: number }) => Promise<AudioRpcResult>;

/**
 * The stored recording `id` of the form, part by part; null when it is gone, not audio, larger
 * than `maxBytes`, or changed while it was read (a part of another size than the first said).
 */
export async function fetchRecording(ask: AskAudio, place: { agentId: string; surfaceId: string; id: string }, maxBytes: number = MAX_ATTACHMENT_BYTES): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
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

/** What plays each recording here, by id: prepared once at a time, kept for the app session; a failure may be tried again. */
export class PlaybackCache {
  private readonly uris = new Map<string, string>();
  private readonly loading = new Map<string, Promise<string | null>>();

  get(id: string): string | undefined {
    return this.uris.get(id);
  }

  prepare(id: string, load: () => Promise<string | null>): Promise<string | null> {
    const known = this.uris.get(id);
    if (known) return Promise.resolve(known);
    let pending = this.loading.get(id);
    if (!pending) {
      pending = load()
        .catch(() => null)
        .then((uri) => {
          this.loading.delete(id);
          if (uri) this.uris.set(id, uri);
          return uri;
        });
      this.loading.set(id, pending);
    }
    return pending;
  }
}

/** The one cache of this app session. */
export const playback = new PlaybackCache();
