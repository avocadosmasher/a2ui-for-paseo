/**
 * A `VoiceInput` recording plays on every device, also after the app started again, on another
 * device, and for a recording continued (a new file): the device that has no copy of its own asks
 * the daemon for the stored bytes in parts (`attachment.audio`, base64, at most
 * `AUDIO_PART_BYTES` a request, a recording of at most 25 MB), and plays them from a file in the
 * app's cache (a phone, expo-audio's `AudioPlayer`) or an object URL (the desktop, HTML audio).
 *
 * - the daemon side: only an id its store gave for this form, only audio, the part asked for;
 * - the device: the parts put together and checked (`fetchRecording`), asked once per recording
 *   at a time and again after a failure (`PlaybackCache`);
 * - a continued recording plays as a whole: the device's copy of only its new part is not taken
 *   as the combined recording's.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PcmRecorder, RecordedAudio } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import { PlaybackCache, fetchRecording, type AskAudio } from "../client/state/playback";
import { readAudioPart } from "../server/attachments/rpc";
import { AttachmentStore } from "../server/attachments/store";
import { AUDIO_PART_BYTES, base64ToBytes, bytesToBase64, type AttachmentRef } from "../shared/attachments";
import { attachmentAudioRpc } from "../shared/protocol/rpc";
import { pcmToWav } from "../shared/pcm";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-play-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("base64 both ways", () => {
  it("round-trips any bytes, every length", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 255, 1000]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + 11) & 0xff);
      expect([...base64ToBytes(bytesToBase64(bytes))!]).toEqual([...bytes]);
    }
    expect(bytesToBase64(Uint8Array.from([0xfb, 0xff]))).toBe("+/8=");
  });
});

describe("the daemon side hands back a stored recording in parts", () => {
  async function stored() {
    const files = new AttachmentStore(root);
    const wav = pcmToWav([Uint8Array.from({ length: 3000 }, (_, i) => i & 0xff)]);
    const ref = await files.saveFile({ agentId: "agent", surfaceId: "form", name: "voice.wav", mimeType: "audio/wav", size: wav.length, kind: "audio", durationMs: 94 }, wav, 1e9);
    return { files, wav, ref };
  }

  it("the part asked for, with the whole size and the type", async () => {
    const { files, wav, ref } = await stored();
    const part = await readAudioPart(files, { agentId: "agent", surfaceId: "form", id: ref.id, offset: 1000, length: 500 });
    expect(part).toMatchObject({ ok: true, size: wav.length, mimeType: "audio/wav" });
    expect([...base64ToBytes(part.data!)!]).toEqual([...wav.subarray(1000, 1500)]);
    // The last part is what is left.
    const last = await readAudioPart(files, { agentId: "agent", surfaceId: "form", id: ref.id, offset: wav.length - 10, length: 500 });
    expect(base64ToBytes(last.data!)!.length).toBe(10);
    expect(await readAudioPart(files, { agentId: "agent", surfaceId: "form", id: ref.id, offset: wav.length + 1, length: 5 })).toMatchObject({ ok: false, reason: "range" });
  });

  it("only a recording of this form", async () => {
    const { files, ref } = await stored();
    expect(await readAudioPart(files, { agentId: "agent", surfaceId: "other", id: ref.id, offset: 0, length: 10 })).toMatchObject({ ok: false, reason: "missing" });
    const image = await files.saveFile({ agentId: "agent", surfaceId: "form", name: "a.png", mimeType: "image/png", size: 4, kind: "image" }, new Uint8Array(4), 1e9);
    expect(await readAudioPart(files, { agentId: "agent", surfaceId: "form", id: image.id, offset: 0, length: 4 })).toMatchObject({ ok: false, reason: "not_audio" });
  });

  it("the request bounds a part", () => {
    const input = { agentId: "a", surfaceId: "s", id: "c".repeat(24), offset: 0, length: AUDIO_PART_BYTES };
    expect(attachmentAudioRpc.input.parse(input)).toEqual(input);
    expect(() => attachmentAudioRpc.input.parse({ ...input, length: AUDIO_PART_BYTES + 1 })).toThrow();
    expect(() => attachmentAudioRpc.input.parse({ ...input, offset: -1 })).toThrow();
    expect(() => attachmentAudioRpc.input.parse({ ...input, id: "../x" })).toThrow();
  });
});

describe("the device puts the parts together", () => {
  function daemon(bytes: Uint8Array, options: { lie?: boolean; fail?: string } = {}) {
    const asked: number[] = [];
    const ask: AskAudio = async (input) => {
      asked.push(input.offset);
      if (options.fail) return { ok: false, reason: options.fail as "missing" };
      const slice = bytes.subarray(input.offset, input.offset + input.length);
      return { ok: true, size: options.lie && input.offset > 0 ? bytes.length + 7 : bytes.length, mimeType: "audio/wav", data: bytesToBase64(slice) };
    };
    return { ask, asked };
  }
  const place = { agentId: "a", surfaceId: "s", id: "c".repeat(24) };

  it("asks part by part and hands back the whole recording", async () => {
    const bytes = Uint8Array.from({ length: 2 * AUDIO_PART_BYTES + 5 }, (_, i) => i & 0xff);
    const { ask, asked } = daemon(bytes);
    const got = await fetchRecording(ask, place);
    expect(asked).toEqual([0, AUDIO_PART_BYTES, 2 * AUDIO_PART_BYTES]);
    expect(got?.mimeType).toBe("audio/wav");
    expect(got?.bytes.length).toBe(bytes.length);
    expect(got?.bytes[AUDIO_PART_BYTES + 3]).toBe(bytes[AUDIO_PART_BYTES + 3]);
  });

  it("nothing for a recording that is gone, larger than a recording may be, or that changed while it was read", async () => {
    expect(await fetchRecording(daemon(new Uint8Array(10), { fail: "missing" }).ask, place)).toBeNull();
    expect(await fetchRecording(daemon(new Uint8Array(100)).ask, place, 50)).toBeNull();
    expect(await fetchRecording(daemon(new Uint8Array(AUDIO_PART_BYTES + 10), { lie: true }).ask, place)).toBeNull();
  });

  it("is asked once per recording at a time; a failure may be asked again; an answer is kept", async () => {
    const cache = new PlaybackCache();
    let loads = 0;
    let fail = true;
    const load = async () => {
      loads += 1;
      return fail ? null : "file:///cache/a.wav";
    };
    const [one, two] = await Promise.all([cache.prepare("x", load), cache.prepare("x", load)]);
    expect([one, two, loads]).toEqual([null, null, 1]);
    fail = false;
    expect(await cache.prepare("x", load)).toBe("file:///cache/a.wav");
    expect(await cache.prepare("x", load)).toBe("file:///cache/a.wav");
    expect(cache.get("x")).toBe("file:///cache/a.wav");
    expect(loads).toBe(2);
  });
});

describe("a continued recording plays as a whole", () => {
  it("the device's copy of the new part is not handed over as the combined recording's", async () => {
    const adopted: { ref: AttachmentRef; preview: string | null }[] = [];
    const released: string[] = [];
    const recorder: PcmRecorder = {
      permission: async () => true,
      start: async () => undefined,
      elapsedMs: () => 0,
      stop: async (): Promise<RecordedAudio> => ({ name: "voice.wav", mimeType: "audio/wav", size: 44, previewUri: "blob:new-part", durationMs: 0, read: async () => new Uint8Array(44) }),
      cancel: async () => undefined,
      onData: () => () => undefined,
      onInterrupted: () => () => undefined,
    };
    const ok = async () => ({ ok: true });
    const transport: DictationTransport = { status: async () => ({ available: true }), start: ok, chunk: ok, finish: ok, cancel: ok, resolve: ok, held: async () => ({ held: [] }) };
    const controller = new DictationController({
      createRecorder: () => recorder,
      onBackground: () => () => undefined,
      adopt: (_key, ref, preview) => adopted.push({ ref, preview }),
      releasePreview: (uri) => released.push(uri),
    });
    const stored: AttachmentRef = { id: "c".repeat(24), name: "voice.wav", mimeType: "audio/wav", size: 44 + 32_000, kind: "audio", durationMs: 1000 };
    const target = { kind: "voice" as const, agentId: "a", surfaceId: "s", componentId: "m", maxSeconds: 60 };
    await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60, append: stored, keep: () => undefined });
    const id = controller.sessionIdOf("memo")!;
    await controller.stop("memo");
    const combined = { ...stored, id: "d".repeat(24), durationMs: 2000 };
    controller.onSnapshot("memo", id, { state: "done", text: "", ref: combined });
    expect(adopted).toEqual([{ ref: combined, preview: null }]);
    expect(released).toEqual(["blob:new-part"]);

    // A recording that is not continued keeps its copy to play here.
    await controller.start({ key: "other", role: "voice", target, transport, maxSeconds: 60, keep: () => undefined });
    const other = controller.sessionIdOf("other")!;
    await controller.stop("other");
    controller.onSnapshot("other", other, { state: "done", text: "", ref: stored });
    expect(adopted.at(-1)).toEqual({ ref: stored, preview: "blob:new-part" });
  });
});
