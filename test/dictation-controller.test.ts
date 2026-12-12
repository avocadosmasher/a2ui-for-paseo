/**
 * The device side of voice typing (`client/state/dictation.ts`), with a fake microphone and fake
 * requests: one dictation holds the microphone at a time; the audio goes out in numbered chunks;
 * the final text is written once, by the field that started it if it is drawn, else by the
 * field's other writer, else when a writer comes; a `VoiceInput` recording is handed to the
 * upload registry. Every way a dictation ends (refused, failed, interrupted, cancelled, stopped,
 * the app in the background) lets go of the recorder exactly once, also when it ends while
 * the recorder or the daemon side is still being started.
 */
import { describe, expect, it } from "vitest";
import type { PcmRecorder, RecordedAudio } from "../client/media/types";
import { MediaError } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import { decodeChunk, type AttachmentRef } from "../shared/attachments";
import type { DictationTarget } from "../shared/dictation";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * A microphone like the browser's: asking for permission opens the stream (`getUserMedia`), and
 * only stop or cancel closes it. `open` counts streams not closed; `releases` counts stops and
 * cancels. `gate` holds `start` until it is opened.
 */
function fakeRecorder(options: { permission?: boolean; startError?: Error; gate?: Promise<void>; audioSize?: number } = {}) {
  const data = new Set<(chunk: Uint8Array) => void>();
  const interrupted = new Set<() => void>();
  const state = { started: false, stopped: false, cancelled: false, open: 0, releases: 0 };
  const recorder: PcmRecorder = {
    permission: async () => {
      const granted = options.permission ?? true;
      if (granted) state.open = 1;
      return granted;
    },
    start: async () => {
      if (options.gate) await options.gate;
      if (options.startError) throw options.startError;
      state.open = 1;
      state.started = true;
    },
    elapsedMs: () => 0,
    stop: async (): Promise<RecordedAudio> => {
      state.stopped = true;
      state.open = 0;
      state.releases += 1;
      const size = options.audioSize ?? 0;
      return { name: "voice.wav", mimeType: "audio/wav", size, previewUri: "blob:preview", durationMs: 1000, read: async () => new Uint8Array(size) };
    },
    cancel: async () => {
      state.cancelled = true;
      state.open = 0;
      state.releases += 1;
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
  return {
    recorder,
    state,
    listeners: () => data.size + interrupted.size,
    speak: (bytes: number) => data.forEach((listener) => listener(new Uint8Array(bytes).fill(7))),
    interrupt: () => interrupted.forEach((listener) => listener()),
  };
}

function fakeTransport(
  options: { start?: { ok: boolean; reason?: string; detail?: string }; startGate?: Promise<void>; chunk?: () => Promise<{ ok: boolean; reason?: string; detail?: string }>; finish?: { ok: boolean; reason?: string } } = {},
) {
  const calls: { name: string; input: unknown }[] = [];
  const chunks: { id: string; index: number; size: number }[] = [];
  const transport: DictationTransport = {
    status: async () => ({ available: true }),
    start: async (input) => {
      calls.push({ name: "start", input });
      if (options.startGate) await options.startGate;
      return options.start ?? { ok: true };
    },
    chunk: async (bytes) => {
      const frame = decodeChunk(bytes)!;
      chunks.push({ id: frame.id, index: frame.index, size: frame.payload.length });
      return options.chunk ? options.chunk() : { ok: true };
    },
    finish: async (input) => {
      calls.push({ name: "finish", input });
      return options.finish ?? { ok: true };
    },
    cancel: async (input) => {
      calls.push({ name: "cancel", input });
      return { ok: true };
    },
    resolve: async (input) => {
      calls.push({ name: "resolve", input });
      return { ok: true };
    },
    held: async () => ({ held: [] }),
  };
  return { transport, calls, chunks };
}

function setup(recorderOptions: Parameters<typeof fakeRecorder>[0] = {}) {
  let mic = fakeRecorder(recorderOptions);
  const mics = [mic];
  const adopted: { key: string; ref: AttachmentRef; preview: string | null }[] = [];
  let background: (() => void) | null = null;
  let created = 0;
  const controller = new DictationController({
    // A new recorder for each dictation, as the app makes one.
    createRecorder: () => {
      created += 1;
      if (created > 1) {
        mic = fakeRecorder(recorderOptions);
        mics.push(mic);
      }
      return mic.recorder;
    },
    onBackground: (listener) => {
      background = listener;
      return () => {
        background = null;
      };
    },
    adopt: (key, ref, preview) => adopted.push({ key, ref, preview }),
  });
  return {
    controller,
    get mic() {
      return mic;
    },
    mics,
    adopted,
    goBackground: () => background?.(),
    hasBackgroundListener: () => background !== null,
  };
}

const TEXT: DictationTarget = { kind: "text" };
const flush = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 0));

describe("a dictation into a text field", () => {
  it("records, sends numbered chunks of 250 ms, finishes for review, and writes the final text once when used", async () => {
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
    // Held for review: nothing goes in until the user chose (`test/dictation-review.test.ts`).
    expect(calls[1]).toEqual({ name: "finish", input: { sessionId: id, finalSeq: 1, hold: true, review: true } });
    expect(controller.viewOf("field").phase).toBe("transcribing");
    // The microphone is free again while the words are recognized.
    expect(controller.holder()).toBeNull();
    controller.onSnapshot("field", id, { state: "held", text: "hello there", review: true });
    expect(written).toEqual([]);
    controller.useHeld("field");
    expect(controller.viewOf("field")).toMatchObject({ phase: "done", text: "hello there" });
    // The field that started it writes; the other writer does not.
    expect(written).toEqual(["editor:hello there"]);
    controller.useHeld("field");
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

  it("a refusal of the daemon side closes the microphone the permission opened, every time", async () => {
    const t = setup();
    const { transport } = fakeTransport({ start: { ok: false, reason: "models_missing", detail: "sense-voice-int8" } });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const view = await t.controller.start({ key: "field", role: "inline", target: TEXT, transport, maxSeconds: 300 });
      expect(view).toMatchObject({ phase: "failed", problem: { reason: "models_missing", detail: "sense-voice-int8" } });
    }
    expect(t.mics).toHaveLength(3);
    for (const mic of t.mics) {
      expect(mic.state.started).toBe(false);
      // The browser's stream from getUserMedia is closed: the microphone light goes off.
      expect(mic.state.open).toBe(0);
      expect(mic.state.releases).toBe(1);
    }
    expect(t.controller.holder()).toBeNull();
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

  it("stops at once and is held (not written) when the app goes to the background, or when the engine is taken away", async () => {
    const first = setup();
    await first.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    first.goBackground();
    await flush();
    expect(first.mic.state.stopped).toBe(true);
    expect(first.controller.viewOf("f").phase).toBe("holding");
    const second = setup();
    await second.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    second.mic.interrupt();
    await flush();
    expect(second.mic.state.stopped).toBe(true);
    expect(second.controller.viewOf("f").phase).toBe("holding");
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

describe("letting go of the recorder", () => {
  it("a refused microphone and a recorder that fails to start release it once", async () => {
    const denied = setup({ permission: false });
    await denied.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    expect(denied.mic.state).toMatchObject({ open: 0, releases: 1 });
    const broken = setup({ startError: new MediaError("failed", "no") });
    await broken.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    expect(broken.mic.state).toMatchObject({ open: 0, releases: 1 });
    expect(broken.mic.listeners()).toBe(0);
    expect(broken.hasBackgroundListener()).toBe(false);
  });

  it("a cancel while the recorder is starting: once it started, it is released, and nothing keeps running", async () => {
    const gate = deferred();
    const t = setup({ gate: gate.promise });
    const { transport, calls } = fakeTransport();
    const starting = t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await flush();
    expect(t.controller.viewOf("f").phase).toBe("starting");
    await t.controller.cancel("f");
    expect(t.controller.holder()).toBeNull();
    // The recorder is still starting: it is released when it has.
    expect(t.mic.state.releases).toBe(0);
    gate.resolve();
    const view = await starting;
    expect(view.phase).toBe("cancelled");
    expect(t.mic.state).toMatchObject({ started: true, open: 0, releases: 1 });
    expect(t.mic.listeners()).toBe(0);
    expect(t.hasBackgroundListener()).toBe(false);
    expect(t.controller.elapsedMs("f")).toBe(0);
    expect(t.controller.sessionIdOf("f")).toBeNull();
    // The daemon side, which had accepted it, is told once.
    expect(calls.map((call) => call.name)).toEqual(["start", "cancel"]);
    // Stopping it now does nothing; the recorder is not released twice.
    await t.controller.stop("f");
    await t.controller.cancel("f");
    expect(t.mic.state.releases).toBe(1);
  });

  it("a stop (the button, the app going to the background) while the daemon side is starting", async () => {
    const gate = deferred();
    const t = setup();
    const { transport, calls } = fakeTransport({ startGate: gate.promise });
    const starting = t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await flush();
    t.goBackground();
    await flush();
    gate.resolve();
    expect((await starting).phase).toBe("cancelled");
    expect(t.mic.state).toMatchObject({ started: false, open: 0, releases: 1 });
    expect(calls.map((call) => call.name)).toEqual(["start", "cancel"]);
    expect(t.controller.holder()).toBeNull();
  });

  it("a stop while the permission is asked", async () => {
    const t = setup();
    const { transport, calls } = fakeTransport();
    const starting = t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await t.controller.stop("f");
    expect((await starting).phase).toBe("cancelled");
    expect(t.mic.state).toMatchObject({ open: 0, releases: 1 });
    expect(calls).toEqual([]);
  });

  it("the daemon side ending a dictation while it starts releases the recorder once it started", async () => {
    const gate = deferred();
    const t = setup({ gate: gate.promise });
    const { transport } = fakeTransport();
    const starting = t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await flush();
    const id = (t.controller as unknown as { sessions: Map<string, { id: string }> }).sessions.get("f")!.id;
    t.controller.onSnapshot("f", id, { state: "failed", text: "", reason: "no_session" });
    gate.resolve();
    expect((await starting).phase).toBe("failed");
    expect(t.mic.state).toMatchObject({ open: 0, releases: 1 });
    expect(t.mic.listeners()).toBe(0);
  });

  it("an interruption, a stop and the daemon side ending it each release it once", async () => {
    const interrupted = setup();
    await interrupted.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    interrupted.mic.interrupt();
    await flush();
    expect(interrupted.mic.state).toMatchObject({ open: 0, releases: 1 });
    expect(interrupted.mic.listeners()).toBe(0);
    expect(interrupted.hasBackgroundListener()).toBe(false);

    const ended = setup();
    await ended.controller.start({ key: "f", role: "inline", target: TEXT, transport: fakeTransport().transport, maxSeconds: 300 });
    const id = ended.controller.sessionIdOf("f")!;
    ended.controller.onSnapshot("f", id, { state: "failed", text: "", reason: "failed" });
    await ended.controller.stop("f");
    await ended.controller.cancel("f");
    expect(ended.mic.state).toMatchObject({ open: 0, releases: 1 });
    expect(ended.hasBackgroundListener()).toBe(false);
  });

  it("a new dictation of the same field does not lose the microphone to the old one ending late", async () => {
    const gate = deferred();
    const t = setup({ gate: gate.promise });
    const { transport } = fakeTransport();
    const first = t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await flush();
    await t.controller.cancel("f");
    t.controller.forget("f");
    gate.resolve();
    const second = t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await first;
    await second;
    expect(t.controller.viewOf("f").phase).toBe("listening");
    expect(t.controller.holder()).toBe("f");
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

describe("a chunk that cannot be sent", () => {
  const VOICE: DictationTarget = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "memo", maxSeconds: 60 };

  function voiceSetup(transportOptions: Parameters<typeof fakeTransport>[0]) {
    const t = setup({ audioSize: 64_044 });
    const kept: RecordedAudio[] = [];
    const { transport, calls } = fakeTransport(transportOptions);
    const start = () => t.controller.start({ key: "memo", role: "voice", target: VOICE, transport, maxSeconds: 60, keep: (audio) => kept.push(audio) });
    return { ...t, kept, calls, start };
  }

  it("ends a dictation into a text field at once, says why, and lets go of the microphone", async () => {
    const t = setup();
    const { transport, calls } = fakeTransport({ chunk: async () => ({ ok: false, reason: "no_session" }) });
    await t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    t.mic.speak(8000);
    await flush();
    // Without pressing stop.
    expect(t.controller.viewOf("f")).toMatchObject({ phase: "failed", problem: { reason: "no_session" } });
    expect(t.mic.state).toMatchObject({ open: 0, releases: 1 });
    expect(t.controller.holder()).toBeNull();
    expect(calls.map((call) => call.name)).toEqual(["start", "cancel"]);
  });

  it("keeps a VoiceInput recording: it stops and is uploaded as a file, without its words", async () => {
    const t = voiceSetup({ chunk: async () => ({ ok: false, reason: "failed", detail: "Chunk 0 was refused." }) });
    await t.start();
    t.mic.speak(8000);
    await flush();
    await flush();
    expect(t.mic.state).toMatchObject({ stopped: true, cancelled: false, open: 0, releases: 1 });
    expect(t.kept).toHaveLength(1);
    expect(t.kept[0]!.size).toBe(64_044);
    expect(t.controller.viewOf("memo")).toMatchObject({ phase: "done", note: { reason: "salvaged", detail: "Chunk 0 was refused." } });
    expect(t.calls.map((call) => call.name)).toEqual(["start", "cancel"]);
  });

  it("keeps it when the finish is refused, or the daemon side fails it after the stop", async () => {
    const refused = voiceSetup({ finish: { ok: false, reason: "no_session" } });
    await refused.start();
    await refused.controller.stop("memo");
    await flush();
    expect(refused.kept).toHaveLength(1);
    expect(refused.controller.viewOf("memo")).toMatchObject({ phase: "done", note: { reason: "salvaged" } });

    const failed = voiceSetup({});
    await failed.start();
    const id = failed.controller.sessionIdOf("memo")!;
    await failed.controller.stop("memo");
    failed.controller.onSnapshot("memo", id, { state: "failed", text: "", reason: "not_stored", detail: "disk full" });
    await flush();
    expect(failed.kept).toHaveLength(1);
    expect(failed.controller.viewOf("memo")).toMatchObject({ phase: "done", note: { reason: "salvaged", detail: "disk full" } });
  });

  it("keeps it when the daemon side ends it while it records", async () => {
    const t = voiceSetup({});
    await t.start();
    const id = t.controller.sessionIdOf("memo")!;
    t.controller.onSnapshot("memo", id, { state: "failed", text: "", reason: "no_session" });
    await flush();
    expect(t.mic.state).toMatchObject({ stopped: true, cancelled: false, releases: 1 });
    expect(t.kept).toHaveLength(1);
  });

  it("does not upload a recording that is empty", async () => {
    const t = setup({ audioSize: 0 });
    const kept: RecordedAudio[] = [];
    const { transport } = fakeTransport({ finish: { ok: false, reason: "no_session" } });
    await t.controller.start({ key: "memo", role: "voice", target: VOICE, transport, maxSeconds: 60, keep: (audio) => kept.push(audio) });
    await t.controller.stop("memo");
    await flush();
    expect(kept).toEqual([]);
    expect(t.controller.viewOf("memo")).toMatchObject({ phase: "failed", problem: { reason: "no_session" } });
  });
});

describe("cancelling while the words are recognized", () => {
  it("a text field's dictation is thrown away on both sides", async () => {
    const t = setup();
    const { transport, calls } = fakeTransport();
    await t.controller.start({ key: "f", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await t.controller.stop("f");
    expect(t.controller.viewOf("f").phase).toBe("transcribing");
    await t.controller.cancel("f");
    expect(t.controller.viewOf("f").phase).toBe("cancelled");
    expect(calls.map((call) => call.name)).toEqual(["start", "finish", "cancel"]);
    expect(t.mic.state.releases).toBe(1);
  });

  it("a VoiceInput recording is kept, without its words", async () => {
    const t = setup({ audioSize: 3244 });
    const kept: RecordedAudio[] = [];
    const { transport } = fakeTransport();
    const target: DictationTarget = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "memo", maxSeconds: 60 };
    await t.controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60, keep: (audio) => kept.push(audio) });
    await t.controller.stop("memo");
    await t.controller.cancel("memo");
    expect(kept).toHaveLength(1);
    expect(t.controller.viewOf("memo")).toMatchObject({ phase: "done", note: { reason: "salvaged" } });
    // The user chose it: no reason to add.
    expect(t.controller.viewOf("memo").note!.detail).toBeUndefined();
  });
});

describe("the recording made here, for playback", () => {
  it("goes to the field with the stored recording, and is let go of when the dictation ends without one", async () => {
    const released: string[] = [];
    const adopted: (string | null)[] = [];
    const mic = fakeRecorder({ audioSize: 3244 });
    const controller = new DictationController({
      createRecorder: () => mic.recorder,
      onBackground: () => () => undefined,
      adopt: (_key, _ref, preview) => adopted.push(preview),
      releasePreview: (uri) => released.push(uri),
    });
    const target: DictationTarget = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "memo", maxSeconds: 60 };
    const { transport } = fakeTransport();
    await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60 });
    let id = controller.sessionIdOf("memo")!;
    await controller.stop("memo");
    controller.onSnapshot("memo", id, { state: "done", text: "", ref: { id: "0123456789abcdef01234567", name: "v.wav", mimeType: "audio/wav", size: 44, kind: "audio" } });
    expect(adopted).toEqual(["blob:preview"]);
    expect(released).toEqual([]);

    // Ended without a recording to show (here: refused, and nowhere to keep it).
    controller.forget("memo");
    await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60 });
    id = controller.sessionIdOf("memo")!;
    await controller.stop("memo");
    controller.onSnapshot("memo", id, { state: "failed", text: "", reason: "not_stored" });
    expect(released).toEqual(["blob:preview"]);
  });
});
