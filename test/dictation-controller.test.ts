/**
 * The device side of voice typing (`client/state/dictation.ts`), with a fake microphone and fake
 * requests: one dictation holds the microphone at a time; the audio goes out in numbered chunks;
 * the final text is written once, by the field that started it if it is drawn, else by the
 * field's other writer, else when a writer comes; a `VoiceInput` recording is handed to the
 * upload registry. Refusals end it without opening the microphone.
 */
import { describe, expect, it } from "vitest";
import type { PcmRecorder, RecordedAudio } from "../client/media/types";
import { MediaError } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import { decodeChunk, type AttachmentRef } from "../shared/attachments";
import type { DictationTarget } from "../shared/dictation";

function fakeRecorder(options: { permission?: boolean; startError?: Error } = {}) {
  const data = new Set<(chunk: Uint8Array) => void>();
  const interrupted = new Set<() => void>();
  const state = { started: false, stopped: false, cancelled: false };
  const recorder: PcmRecorder = {
    permission: async () => options.permission ?? true,
    start: async () => {
      if (options.startError) throw options.startError;
      state.started = true;
    },
    elapsedMs: () => 0,
    stop: async (): Promise<RecordedAudio> => {
      state.stopped = true;
      return { name: "voice.wav", mimeType: "audio/wav", size: 0, previewUri: "blob:preview", durationMs: 1000, read: async () => new Uint8Array(0) };
    },
    cancel: async () => {
      state.cancelled = true;
    },
    onData: (listener) => {
      data.add(listener);
      return () => data.delete(listener);
    },
    onInterrupted: (listener) => {
      interrupted.add(listener);
      return () => interrupted.delete(listener);
    },
  };
  return { recorder, state, speak: (bytes: number) => data.forEach((listener) => listener(new Uint8Array(bytes).fill(7))), interrupt: () => interrupted.forEach((listener) => listener()) };
}

function fakeTransport(options: { start?: { ok: boolean; reason?: string; detail?: string } } = {}) {
  const calls: { name: string; input: unknown }[] = [];
  const chunks: { id: string; index: number; size: number }[] = [];
  const transport: DictationTransport = {
    status: async () => ({ available: true }),
    start: async (input) => {
      calls.push({ name: "start", input });
      return options.start ?? { ok: true };
    },
    chunk: async (bytes) => {
      const frame = decodeChunk(bytes)!;
      chunks.push({ id: frame.id, index: frame.index, size: frame.payload.length });
      return { ok: true };
    },
    finish: async (input) => {
      calls.push({ name: "finish", input });
      return { ok: true };
    },
    cancel: async (input) => {
      calls.push({ name: "cancel", input });
      return { ok: true };
    },
  };
  return { transport, calls, chunks };
}

function setup(recorderOptions: Parameters<typeof fakeRecorder>[0] = {}) {
  const mic = fakeRecorder(recorderOptions);
  const adopted: { key: string; ref: AttachmentRef; preview: string | null }[] = [];
  let background: (() => void) | null = null;
  const controller = new DictationController({
    createRecorder: () => mic.recorder,
    onBackground: (listener) => {
      background = listener;
      return () => {
        background = null;
      };
    },
    adopt: (key, ref, preview) => adopted.push({ key, ref, preview }),
  });
  return { controller, mic, adopted, goBackground: () => background?.() };
}

const TEXT: DictationTarget = { kind: "text" };
const flush = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 0));

describe("a dictation into a text field", () => {
  it("records, sends numbered chunks of 250 ms, finishes, and writes the final text once", async () => {
    const { controller, mic } = setup();
    const { transport, calls, chunks } = fakeTransport();
    const written: string[] = [];
    controller.bindWriter("field", "inline", (text) => {
      written.push(`inline:${text}`);
      return true;
    });
    controller.bindWriter("field", "editor", (text) => {
      written.push(`editor:${text}`);
      return true;
    });
    const view = await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    expect(view.phase).toBe("listening");
    expect(mic.state.started).toBe(true);
    const id = controller.sessionIdOf("field")!;
    expect(calls[0]).toEqual({ name: "start", input: { sessionId: id, target: TEXT } });
    mic.speak(12_000);
    await flush();
    await controller.stop("field");
    expect(mic.state.stopped).toBe(true);
    expect(chunks).toEqual([
      { id, index: 0, size: 8000 },
      { id, index: 1, size: 4000 },
    ]);
    expect(calls[1]).toEqual({ name: "finish", input: { sessionId: id, finalSeq: 1 } });
    expect(controller.viewOf("field").phase).toBe("transcribing");
    // The microphone is free again while the words are recognized.
    expect(controller.holder()).toBeNull();
    controller.onSnapshot("field", id, { state: "done", text: "hello there" });
    expect(controller.viewOf("field")).toMatchObject({ phase: "done", text: "hello there" });
    // The field that started it writes; the other writer does not.
    expect(written).toEqual(["editor:hello there"]);
    controller.onSnapshot("field", id, { state: "done", text: "hello there" });
    expect(written.length).toBe(1);
  });

  it("waits for a writer when no field is drawn, and the field's other writer takes it", async () => {
    const { controller } = setup();
    const { transport } = fakeTransport();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    await controller.stop("field");
    controller.onSnapshot("field", id, { state: "done", text: "later" });
    const written: string[] = [];
    controller.bindWriter("field", "inline", (text) => {
      written.push(text);
      return true;
    });
    expect(written).toEqual(["later"]);
  });

  it("shows what was heard while listening, and ignores snapshots of another dictation", async () => {
    const { controller } = setup();
    const { transport } = fakeTransport();
    await controller.start({ key: "field", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    controller.onSnapshot("field", id, { state: "listening", text: "so far" });
    expect(controller.viewOf("field").partial).toBe("so far");
    controller.onSnapshot("field", "ffffffffffffffffffffffff", { state: "done", text: "other" });
    expect(controller.viewOf("field").phase).toBe("listening");
  });

  it("a refusal of the daemon side ends it before the microphone opens", async () => {
    const { controller, mic } = setup();
    const { transport } = fakeTransport({ start: { ok: false, reason: "models_missing", detail: "sense-voice-int8" } });
    const view = await controller.start({ key: "field", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    expect(view).toMatchObject({ phase: "failed", problem: { reason: "models_missing", detail: "sense-voice-int8" } });
    expect(mic.state.started).toBe(false);
    expect(controller.holder()).toBeNull();
  });

  it("a refused microphone, or one Paseo's dictation holds, says so", async () => {
    const denied = setup({ permission: false });
    expect(await denied.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 })).toMatchObject({ phase: "failed", problem: { reason: "microphone" } });
    const busy = setup({ startError: new MediaError("busy", "Paseo's own dictation is using the microphone.") });
    const { transport, calls } = fakeTransport();
    expect(await busy.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 })).toMatchObject({ phase: "failed", problem: { reason: "busy" } });
    // The daemon side was told to forget it.
    expect(calls.map((call) => call.name)).toEqual(["start", "cancel"]);
  });

  it("one field at a time holds the microphone", async () => {
    const { controller } = setup();
    const { transport } = fakeTransport();
    await controller.start({ key: "a", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    expect(controller.holder()).toBe("a");
    expect(await controller.start({ key: "b", role: "inline", target: TEXT, transport, maxSeconds: 300 })).toMatchObject({ phase: "failed", problem: { reason: "busy" } });
  });

  it("stops when the app goes to the background, or when the engine is taken away", async () => {
    const first = setup();
    await first.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    first.goBackground();
    await flush();
    expect(first.mic.state.stopped).toBe(true);
    const second = setup();
    await second.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    second.mic.interrupt();
    await flush();
    expect(second.mic.state.stopped).toBe(true);
  });

  it("a cancel throws the dictation away on both sides", async () => {
    const { controller, mic } = setup();
    const { transport, calls } = fakeTransport();
    await controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await controller.cancel("f");
    expect(mic.state.cancelled).toBe(true);
    expect(calls.map((call) => call.name)).toEqual(["start", "cancel"]);
    expect(controller.viewOf("f").phase).toBe("cancelled");
    expect(controller.holder()).toBeNull();
  });
});

describe("a VoiceInput recording", () => {
  it("hands the stored reference and the recording made here to the upload registry", async () => {
    const { controller, adopted } = setup();
    const { transport } = fakeTransport();
    const target: DictationTarget = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "memo", maxSeconds: 60 };
    await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60 });
    const id = controller.sessionIdOf("memo")!;
    await controller.stop("memo");
    const ref: AttachmentRef = { id: "0123456789abcdef01234567", name: "voice.wav", mimeType: "audio/wav", size: 44, kind: "audio", durationMs: 1000, transcript: "hi" };
    controller.onSnapshot("memo", id, { state: "done", text: "hi", ref });
    expect(adopted).toEqual([{ key: "memo", ref, preview: "blob:preview" }]);
  });
});
