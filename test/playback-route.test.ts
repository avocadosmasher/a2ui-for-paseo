/**
 * How a device plays a recording (`client/state/playback.ts`).
 *
 * The phone's player failed: expo-audio SDK 57's `AudioPlayer` constructor takes four arguments
 * (source, update interval, keep the audio session active, preferred forward buffer duration:
 * `Constructor { source: AudioSource?, updateInterval: Double, keepAudioSessionActive: Boolean,
 * preferredForwardBufferDuration: Double -> }` in `AudioModule.kt` 57.0.5), all but the source
 * required (expo-modules-core 57.0.23 `AnyFunction.requiredArgumentsCount`: every argument up to
 * the last non-nullable one), and the plugin passed three, so `new AudioPlayer(...)` threw
 * "Received 3 arguments, but 4 was expected" and no player was made. A phone now plays through
 * Paseo's own audio output (`playAudio` of the plugin SDK), the path Paseo plays its own audio
 * files on; the expo-audio player, with its four arguments, is left for a Paseo without it.
 */
import { describe, expect, it } from "vitest";
import { PlaybackCache, fetchRecording, playbackRoute } from "../client/state/playback";
import { AUDIO_PART_BYTES, bytesToBase64 } from "../shared/attachments";
import type { AudioRpcResult } from "../shared/protocol/rpc";

describe("the way a device plays a recording", () => {
  it("the desktop app and browsers: HTML audio", () => {
    expect(playbackRoute({ web: true, hostPlayAudio: true, expoPlayer: false })).toBe("html");
  });

  it("a phone: Paseo's own audio output first, then expo-audio's player, else none", () => {
    expect(playbackRoute({ web: false, hostPlayAudio: true, expoPlayer: true })).toBe("host");
    expect(playbackRoute({ web: false, hostPlayAudio: false, expoPlayer: true })).toBe("expo");
    expect(playbackRoute({ web: false, hostPlayAudio: false, expoPlayer: false })).toBe("none");
  });
});

describe("the bytes of a held dictation come the same way as a stored recording's", () => {
  it("any place the request names, part by part", async () => {
    const wav = Uint8Array.from({ length: AUDIO_PART_BYTES + 3 }, (_, i) => i & 0xff);
    const asked: { sessionId: string; offset: number }[] = [];
    const ask = async (input: { agentId: string; surfaceId: string; sessionId: string; offset: number; length: number }): Promise<AudioRpcResult> => {
      asked.push({ sessionId: input.sessionId, offset: input.offset });
      return { ok: true, size: wav.length, mimeType: "audio/wav", data: bytesToBase64(wav.subarray(input.offset, input.offset + input.length)) };
    };
    const got = await fetchRecording(ask, { agentId: "a", surfaceId: "s", sessionId: "e".repeat(24) });
    expect(asked).toEqual([
      { sessionId: "e".repeat(24), offset: 0 },
      { sessionId: "e".repeat(24), offset: AUDIO_PART_BYTES },
    ]);
    expect(got?.bytes.length).toBe(wav.length);
  });
});

describe("what a phone keeps to play again", () => {
  it("at most `limit` recordings: the oldest goes first, and is let go of", async () => {
    const dropped: string[] = [];
    const cache = new PlaybackCache<string>({ limit: 2, drop: (value) => dropped.push(value) });
    await cache.prepare("a", async () => "A");
    await cache.prepare("b", async () => "B");
    // Used again: no longer the oldest.
    await cache.prepare("a", async () => "never");
    await cache.prepare("c", async () => "C");
    expect([cache.get("a"), cache.get("b"), cache.get("c")]).toEqual(["A", undefined, "C"]);
    expect(dropped).toEqual(["B"]);
  });

  it("forgets one by its key (a held dictation used or discarded)", async () => {
    const dropped: string[] = [];
    const cache = new PlaybackCache<string>({ drop: (value) => dropped.push(value) });
    await cache.prepare("dictation:x", async () => "X");
    cache.forget("dictation:x");
    expect(cache.get("dictation:x")).toBeUndefined();
    expect(dropped).toEqual(["X"]);
  });
});
