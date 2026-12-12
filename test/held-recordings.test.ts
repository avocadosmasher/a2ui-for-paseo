/**
 * A recording interrupted by its field closing is held, never written or sent by itself.
 *
 * Every way a recording is interrupted (the editor card or page closed by "Done", a tap on the
 * dimmed chat, Android's back or the keyboard; the field or the VoiceInput no longer drawn; the
 * app in the background; the phone's audio engine taken away) stops it at once and ends in one
 * outcome, "held": the audio already went to the daemon side, which recognizes it and keeps the
 * result in the dictation (a `VoiceInput` recording saved as a file that the form does not hold
 * yet) until the user chooses: use it, record again, or discard it. Nothing goes into the field
 * before that. The daemon side keeps a held dictation for a day; a device that started again
 * (the app was ended) lists the held dictations of a form and shows them again.
 *
 * - the states (`shared/dictation.ts`): `holding` (stopped, waiting for the daemon side) and `held`;
 * - the button and the line (`client/components/dictation-logic.ts`);
 * - the device's controller (`client/state/dictation.ts`): `interrupt`, `useHeld`, `discardHeld`,
 *   `restoreHeld`;
 * - the daemon side (`server/dictation/sessions.ts`): `finish(..., hold)`, `resolve`, `heldOf`, the
 *   silent device held instead of dropped;
 * - the upload registry's own holding, left for the device's copy of a continuation the daemon side
 *   could not store (a `VoiceInput` recording is held on the daemon side with voice typing on or off).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dictationLine, heldChoices, micButton } from "../client/components/dictation-logic";
import type { PcmRecorder, PickedFile, RecordedAudio } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import { UploadRegistry, type UploadTransport } from "../client/state/uploads";
import { AttachmentStore } from "../server/attachments/store";
import { recordingSink } from "../server/dictation/recordings";
import { DICTATION_HELD_MS, DictationSessions } from "../server/dictation/sessions";
import type { DictationEngine } from "../server/dictation/engine";
import { PASEO_CATALOG_ID, VOICE_INPUT } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { decodeChunk, encodeChunk, type AttachmentRef } from "../shared/attachments";
import { DICTATION_IDLE, dictationStep, fromSnapshot, isActive, type DictationTarget, type DictationView } from "../shared/dictation";
import { dictationFinishRpc, dictationHeldRpc, dictationResolveRpc } from "../shared/protocol/dictation";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const run = (...events: Parameters<typeof dictationStep>[1][]): DictationView => events.reduce(dictationStep, DICTATION_IDLE);
const LISTENING = run({ type: "start" }, { type: "started" }, { type: "partial", text: "ship it" });
const REF: AttachmentRef = { id: "c".repeat(24), name: "voice.wav", mimeType: "audio/wav", size: 44 + 32_000, kind: "audio", durationMs: 1000, transcript: "ship it" };

describe("the held states", () => {
  it("an interruption while listening holds it; the daemon side's answer makes it held, with the words and the length", () => {
    const holding = dictationStep(LISTENING, { type: "hold" });
    expect(holding.phase).toBe("holding");
    expect(isActive(holding)).toBe(true);
    const held = dictationStep(holding, { type: "held", text: "ship it today", durationMs: 4200 });
    expect(held).toMatchObject({ phase: "held", text: "ship it today", heldMs: 4200 });
    expect(isActive(held)).toBe(false);
    expect(fromSnapshot(holding, { state: "held", text: "x", ref: REF, durationMs: 1000 })).toMatchObject({ phase: "held", text: "x", ref: REF, heldMs: 1000 });
    // A dictation the daemon side held while the device still listened (the device went silent).
    expect(fromSnapshot(LISTENING, { state: "held", text: "y" }).phase).toBe("held");
  });

  it("an interruption before anything was recorded cancels; one after the stop changes nothing", () => {
    expect(dictationStep(run({ type: "start" }), { type: "hold" }).phase).toBe("cancelled");
    const stopping = dictationStep(LISTENING, { type: "stop" });
    expect(dictationStep(stopping, { type: "hold" })).toBe(stopping);
  });

  it("held waits for the user: nothing but use or discard moves it, and no new dictation starts over it", () => {
    const held = run({ type: "start" }, { type: "started" }, { type: "hold" }, { type: "held", text: "words" });
    for (const event of [{ type: "start" }, { type: "stop" }, { type: "cancel" }, { type: "partial", text: "z" }, { type: "sent" }, { type: "final", text: "q" }, { type: "error", problem: { reason: "failed" } }] as const) {
      expect(dictationStep(held, event)).toBe(held);
    }
    expect(dictationStep(held, { type: "use" })).toMatchObject({ phase: "done", text: "words" });
    expect(dictationStep(held, { type: "discard" }).phase).toBe("cancelled");
    // Using empty words says so (a text field gets nothing).
    const empty = run({ type: "start" }, { type: "started" }, { type: "hold" }, { type: "held", text: "" });
    expect(dictationStep(empty, { type: "use" })).toMatchObject({ phase: "done", note: { reason: "no_speech" } });
  });
});

describe("the button, the line and the choices of a held recording", () => {
  const held = run({ type: "start" }, { type: "started" }, { type: "hold" }, { type: "held", text: "ship it", durationMs: 12_000 });

  it("the microphone waits while a recording is held or being held", () => {
    expect(micButton(held, false)).toMatchObject({ disabled: true, action: "none", hint: "voiceTyping.heldHint" });
    expect(micButton(run({ type: "start" }, { type: "started" }, { type: "hold" }), false)).toMatchObject({ disabled: true, action: "none" });
  });

  it("the line says it is on hold, and where the choices are when they are not drawn here", () => {
    expect(dictationLine(run({ type: "start" }, { type: "started" }, { type: "hold" }), 0, 300)?.message.key).toBe("voiceTyping.holding");
    expect(dictationLine(held, 0, 300, { choicesHere: true })).toEqual({ message: { key: "voiceTyping.held", values: { length: "0:12" } }, danger: false });
    expect(dictationLine(held, 0, 300)).toEqual({ message: { key: "voiceTyping.heldOpen", values: { length: "0:12" } }, danger: false });
  });

  it("three choices: use it (first), record again, discard; worded for the field's kind", () => {
    expect(heldChoices("text").map((choice) => [choice.action, choice.label, choice.hint, choice.primary])).toEqual([
      ["use", "voiceTyping.useHeld", "voiceTyping.useHeldHint", true],
      ["again", "voiceTyping.recordAgain", "voiceTyping.recordAgainHint", false],
      ["discard", "voiceTyping.discardHeld", "voiceTyping.discardHeldHint", false],
    ]);
    expect(heldChoices("voice")[0]).toMatchObject({ action: "use", hint: "voiceTyping.useHeldVoiceHint" });
  });
});

// ---------------------------------------------------------------------------------------
// The device

function fakeRecorder() {
  const data = new Set<(chunk: Uint8Array) => void>();
  const interrupted = new Set<() => void>();
  const state = { stopped: false, cancelled: false };
  const recorder: PcmRecorder = {
    permission: async () => true,
    start: async () => undefined,
    elapsedMs: () => 0,
    stop: async (): Promise<RecordedAudio> => {
      state.stopped = true;
      return { name: "voice.wav", mimeType: "audio/wav", size: 44, previewUri: null, durationMs: 1000, read: async () => new Uint8Array(44) };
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
  return { recorder, state, speak: (bytes: number) => data.forEach((listener) => listener(new Uint8Array(bytes).fill(3))), interrupt: () => interrupted.forEach((listener) => listener()) };
}

function fakeTransport() {
  const calls: { name: string; input: unknown }[] = [];
  const chunks: number[] = [];
  const transport: DictationTransport = {
    status: async () => ({ available: true }),
    start: async (input) => {
      calls.push({ name: "start", input });
      return { ok: true };
    },
    chunk: async (bytes) => {
      chunks.push(decodeChunk(bytes)!.index);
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
    resolve: async (input) => {
      calls.push({ name: "resolve", input });
      return { ok: true };
    },
    held: async () => ({ held: [] }),
  };
  return { transport, calls, chunks };
}

function setup() {
  let mic = fakeRecorder();
  const adopted: AttachmentRef[] = [];
  let background: (() => void) | null = null;
  const controller = new DictationController({
    createRecorder: () => {
      mic = fakeRecorder();
      return mic.recorder;
    },
    onBackground: (listener) => {
      background = listener;
      return () => {
        background = null;
      };
    },
    adopt: (_key, ref) => adopted.push(ref),
  });
  const written: string[] = [];
  controller.bindWriter("field", "editor", (text) => {
    written.push(text);
    return true;
  });
  return { controller, mic: () => mic, adopted, written, goBackground: () => background?.() };
}

const flush = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
const PLACE = { agentId: "agent", surfaceId: "form", path: "/note" };
const TEXT: DictationTarget = { kind: "text", place: PLACE };

describe("the device holds an interrupted recording", () => {
  it("the editor closing stops the recorder at once, sends the rest and asks the daemon side to hold it; nothing is written", async () => {
    const { controller, mic, written } = setup();
    const { transport, calls, chunks } = fakeTransport();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    mic().speak(12_000);
    await controller.interrupt("field", "editor");
    expect(mic().state.stopped).toBe(true);
    expect(chunks).toEqual([0, 1]);
    expect(calls.find((call) => call.name === "finish")).toEqual({ name: "finish", input: { sessionId: id, finalSeq: 1, hold: true } });
    expect(controller.viewOf("field").phase).toBe("holding");
    expect(controller.holder()).toBeNull();
    // Still subscribed: the held answer comes on the subscription.
    expect(controller.sessionIdOf("field")).toBe(id);
    controller.onSnapshot("field", id, { state: "held", text: "ship it", durationMs: 375 });
    expect(controller.viewOf("field")).toMatchObject({ phase: "held", text: "ship it", heldMs: 375 });
    expect(written).toEqual([]);
    // A new dictation does not start over it.
    expect((await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 })).phase).toBe("held");
    expect(calls.filter((call) => call.name === "start")).toHaveLength(1);
  });

  it("use it: the words go in once, through the field's writer, and the daemon side forgets it", async () => {
    const { controller, written } = setup();
    const { transport, calls } = fakeTransport();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    await controller.interrupt("field");
    controller.onSnapshot("field", id, { state: "held", text: "ship it" });
    controller.useHeld("field");
    expect(written).toEqual(["ship it"]);
    expect(controller.viewOf("field").phase).toBe("done");
    expect(calls.filter((call) => call.name === "resolve")).toEqual([{ name: "resolve", input: { sessionId: id, use: true } }]);
    controller.useHeld("field");
    expect(written).toEqual(["ship it"]);
  });

  it("discard: nothing is written, the daemon side throws it away, and the line goes", async () => {
    const { controller, written } = setup();
    const { transport, calls } = fakeTransport();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    await controller.interrupt("field");
    controller.onSnapshot("field", id, { state: "held", text: "ship it" });
    controller.discardHeld("field");
    expect(written).toEqual([]);
    expect(controller.viewOf("field")).toBe(DICTATION_IDLE);
    expect(calls.filter((call) => call.name === "resolve")).toEqual([{ name: "resolve", input: { sessionId: id, use: false } }]);
  });

  it("the app going to the background and the audio engine taken away hold it too (not stop and write)", async () => {
    for (const cause of ["background", "engine"] as const) {
      const { controller, mic, goBackground } = setup();
      const { transport, calls } = fakeTransport();
      await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
      mic().speak(8000);
      if (cause === "background") goBackground();
      else mic().interrupt();
      await flush();
      expect(controller.viewOf("field").phase).toBe("holding");
      expect(calls.find((call) => call.name === "finish")?.input).toMatchObject({ hold: true });
    }
  });

  it("an interruption of another place's dictation does nothing; one while starting cancels", async () => {
    const { controller, mic } = setup();
    const { transport } = fakeTransport();
    await controller.start({ key: "field", role: "inline", target: TEXT, transport, maxSeconds: 300 });
    await controller.interrupt("field", "editor");
    expect(controller.viewOf("field").phase).toBe("listening");
    await controller.stop("field");

    const gate = { open: () => undefined as void };
    const slow: DictationTransport = { ...transport, start: () => new Promise((resolve) => (gate.open = () => resolve({ ok: true }))) };
    const starting = controller.start({ key: "other", role: "editor", target: TEXT, transport: slow, maxSeconds: 300 });
    await flush();
    await controller.interrupt("other", "editor");
    gate.open();
    await starting;
    expect(controller.viewOf("other").phase).toBe("cancelled");
    expect(mic().state.cancelled).toBe(true);
  });

  it("a device that started again shows the held dictations the daemon side lists, and can use them", async () => {
    const { controller, written } = setup();
    const { transport, calls } = fakeTransport();
    const id = "d".repeat(24);
    controller.restoreHeld("field", { sessionId: id, kind: "text", text: "kept words", durationMs: 2000 }, transport);
    expect(controller.viewOf("field")).toMatchObject({ phase: "held", text: "kept words", heldMs: 2000 });
    // A dictation the device already knows is not replaced.
    controller.restoreHeld("field", { sessionId: "e".repeat(24), kind: "text", text: "other" }, transport);
    controller.useHeld("field");
    expect(written).toEqual(["kept words"]);
    expect(calls).toEqual([{ name: "resolve", input: { sessionId: id, use: true } }]);
  });

  it("a VoiceInput recording held: using it hands the stored recording to the field; nothing before", async () => {
    const { controller, adopted } = setup();
    const { transport, calls } = fakeTransport();
    const target: DictationTarget = { kind: "voice", agentId: "agent", surfaceId: "form", componentId: "memo", maxSeconds: 60, place: { agentId: "agent", surfaceId: "form", path: "/memo" } };
    await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60, keep: () => undefined });
    const id = controller.sessionIdOf("memo")!;
    await controller.interrupt("memo", "voice");
    controller.onSnapshot("memo", id, { state: "held", text: "ship it", ref: REF, durationMs: 1000 });
    expect(adopted).toEqual([]);
    controller.useHeld("memo");
    expect(adopted).toEqual([REF]);
    expect(calls.filter((call) => call.name === "resolve")).toEqual([{ name: "resolve", input: { sessionId: id, use: true } }]);
  });
});

// ---------------------------------------------------------------------------------------
// The daemon side

let root = "";
let clock = Date.parse("2026-12-12T09:00:00Z");
const now = () => clock;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-held-"));
  clock = Date.parse("2026-12-12T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function engine(final = "held words"): DictationEngine {
  return {
    availability: async () => ({ available: true }),
    open: async () => ({ send() {}, finish: async () => final, cancel() {} }),
    close() {},
  };
}

const ID = "0123456789abcdef01234567";
const OTHER = "fedcba9876543210fedcba98";
const settle = async () => {
  for (let i = 0; i < 40; i += 1) await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
};

describe("the daemon side holds a dictation the device asked it to hold", () => {
  it("recognizes it and keeps the words as held, listed by the form, until the device resolves it", async () => {
    const sessions = new DictationSessions(engine(), () => true, { now });
    await sessions.start(ID, TEXT);
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(16_000)));
    expect(dictationFinishRpc.input.parse({ sessionId: ID, finalSeq: 0, hold: true })).toMatchObject({ hold: true });
    expect(sessions.finish(ID, 0, true)).toEqual({ ok: true });
    await settle();
    const seen: unknown[] = [];
    sessions.watch(ID, (snapshot) => seen.push(snapshot));
    expect(seen.at(-1)).toEqual({ state: "held", text: "held words", durationMs: 500 });
    const listed = sessions.heldOf("agent", "form");
    expect(listed).toEqual([{ sessionId: ID, kind: "text", path: "/note", text: "held words", durationMs: 500 }]);
    expect(dictationHeldRpc.output.parse({ held: listed })).toEqual({ held: listed });
    expect(sessions.heldOf("agent", "other")).toEqual([]);
    expect(dictationResolveRpc.input.parse({ sessionId: ID, use: true })).toEqual({ sessionId: ID, use: true });
    expect(await sessions.resolve(ID, true)).toEqual({ ok: true });
    expect(sessions.heldOf("agent", "form")).toEqual([]);
    expect(await sessions.resolve(ID, true)).toMatchObject({ ok: false, reason: "no_session" });
  });

  it("a device gone silent mid-recording is held, not dropped; one that sent nothing ends as before", async () => {
    const sessions = new DictationSessions(engine(), () => true, { now });
    await sessions.start(ID, TEXT);
    await sessions.start(OTHER, { kind: "text", place: { ...PLACE, path: "/other" } });
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    clock += 61_000;
    sessions.sweep();
    await settle();
    expect(sessions.heldOf("agent", "form").map((held) => held.sessionId)).toEqual([ID]);
    const last: unknown[] = [];
    sessions.watch(OTHER, (snapshot) => last.push(snapshot));
    expect(last.at(-1)).toMatchObject({ state: "failed", reason: "no_session" });
  });

  it("is kept for a day, far beyond a finished result, then forgotten", async () => {
    const sessions = new DictationSessions(engine(), () => true, { now });
    await sessions.start(ID, TEXT);
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    sessions.finish(ID, 0, true);
    await settle();
    clock += 60 * 60_000;
    sessions.sweep();
    expect(sessions.heldOf("agent", "form")).toHaveLength(1);
    clock += DICTATION_HELD_MS;
    sessions.sweep();
    expect(sessions.heldOf("agent", "form")).toEqual([]);
  });

  it("a VoiceInput recording is saved as a file the form does not hold yet; discarding it deletes the file", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const tag = { "@catalogId": PASEO_CATALOG_ID };
    const created = await app.render([
      {
        version: "1.0",
        createSurface: {
          surfaceId: "s",
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: "root", component: "Column", children: ["memo"] },
            { id: "memo", component: VOICE_INPUT, ...tag, label: "Voice note", value: { "@path": "/memo" } },
          ],
          dataModel: { memo: null },
        },
      },
    ]);
    expect(created.isError, created.text).toBeFalsy();
    await app.endTurn();
    const files = new AttachmentStore(root, now);
    const sessions = new DictationSessions(engine("spoken"), () => true, { now });
    const sink = recordingSink(app.store, fake.paseo, files);
    const target: DictationTarget = { kind: "voice", agentId: AGENT_ID, surfaceId: "s", componentId: "memo", maxSeconds: 60, place: { agentId: AGENT_ID, surfaceId: "s", path: "/memo" } };
    expect(await sessions.start(ID, target, sink)).toEqual({ ok: true });
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    sessions.finish(ID, 0, true);
    await settle();
    const [held] = sessions.heldOf(AGENT_ID, "s");
    expect(held).toMatchObject({ sessionId: ID, kind: "voice", path: "/memo", text: "spoken", ref: { kind: "audio", transcript: "spoken" } });
    expect(await files.lookup(AGENT_ID, "s", held!.ref!.id)).not.toBeNull();
    expect(await sessions.resolve(ID, false)).toEqual({ ok: true });
    expect(await files.lookup(AGENT_ID, "s", held!.ref!.id)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// The device's copy of a continuation the daemon side could not store

describe("a recording the device uploads to be held is held by the upload registry, not put in", () => {
  function transport() {
    const removed: string[] = [];
    const upload: UploadTransport = {
      begin: async () => ({ ok: true, id: "f".repeat(24) }),
      chunk: async () => ({ ok: true }),
      finish: async (input) => ({ ok: true, ref: { id: input.id, name: "voice.m4a", mimeType: "audio/mp4", size: 3, kind: "audio", durationMs: 900 } }),
      remove: async (input) => {
        removed.push(input.id);
        return { ok: true };
      },
      preview: async () => ({ ok: false, reason: "missing" }),
    };
    return { upload, removed };
  }
  const file: PickedFile = { name: "voice.m4a", mimeType: "audio/mp4", size: 3, previewUri: "file:///voice.m4a", read: async () => new Uint8Array(3) };

  it("waits as held, not as a finished upload; use hands it to the field, discard deletes it", async () => {
    const registry = new UploadRegistry();
    const { upload, removed } = transport();
    const target = { transport: upload, agentId: "agent", surfaceId: "s", componentId: "memo", fieldKey: "agent\ns\n/memo" };
    await registry.start(target, file, "audio", 900, { hold: true });
    expect(registry.hasFinished(target.fieldKey)).toBe(false);
    expect(registry.heldOf(target.fieldKey)).toMatchObject({ id: "f".repeat(24), durationMs: 900 });
    registry.useHeld(target.fieldKey);
    expect(registry.heldOf(target.fieldKey)).toBeNull();
    expect(registry.take(target.fieldKey).map((ref) => ref.id)).toEqual(["f".repeat(24)]);

    await registry.start(target, file, "audio", 900, { hold: true });
    registry.discardHeld(target);
    expect(registry.heldOf(target.fieldKey)).toBeNull();
    expect(removed).toEqual(["f".repeat(24)]);
  });
});
