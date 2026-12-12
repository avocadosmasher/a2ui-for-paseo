/**
 * A review step after every stop of voice typing into a text field (the inline field on the web,
 * the phone's docked card, the full-screen page, the desktop dialog): stopping the microphone no
 * longer writes the words. The dictation is held for review, with the same choices as one held
 * because it was interrupted (use it, continue it, record again, discard it), and its audio can be
 * played until the user chose. Using or discarding it deletes the audio on the daemon side.
 *
 * - the states (`shared/dictation.ts`): `held` reached after a stop, marked `review`;
 * - the line and the button (`client/components/dictation-logic.ts`);
 * - the device (`client/state/dictation.ts`): `stop` finishes a text dictation with `hold` and
 *   `review`; use, discard, continue, record again; the audio let go of when it is resolved;
 * - the daemon side (`server/dictation/sessions.ts`): a held text dictation keeps its audio
 *   (`heldAudio`), joined with a continuation's, dropped on use, discard, cancel and the sweep, and
 *   bounded in memory.
 */
import { describe, expect, it } from "vitest";
import { dictationLine, micButton } from "../client/components/dictation-logic";
import type { PcmRecorder, RecordedAudio } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import type { DictationEngine } from "../server/dictation/engine";
import { DictationSessions } from "../server/dictation/sessions";
import { base64ToBytes, decodeChunk, encodeChunk } from "../shared/attachments";
import { DICTATION_IDLE, dictationStep, fromSnapshot, type DictationTarget, type DictationView } from "../shared/dictation";
import { pcmOfWav } from "../shared/pcm";
import { dictationAudioRpc, dictationEvents, dictationFinishRpc, dictationHeldRpc } from "../shared/protocol/dictation";

const run = (...events: Parameters<typeof dictationStep>[1][]): DictationView => events.reduce(dictationStep, DICTATION_IDLE);
const TRANSCRIBING = run({ type: "start" }, { type: "started" }, { type: "stop" }, { type: "sent" });

describe("the review state", () => {
  it("a stopped dictation that the daemon side holds for review is held, marked review", () => {
    expect(TRANSCRIBING.phase).toBe("transcribing");
    const review = fromSnapshot(TRANSCRIBING, { state: "held", text: "ship it", durationMs: 4000, review: true });
    expect(review).toMatchObject({ phase: "held", text: "ship it", heldMs: 4000, review: true });
    // Also while the stop is still being sent.
    expect(dictationStep(run({ type: "start" }, { type: "started" }, { type: "stop" }), { type: "held", text: "x", review: true }).phase).toBe("held");
    // An interrupted one is not a review.
    expect(fromSnapshot(run({ type: "start" }, { type: "started" }, { type: "hold" }), { state: "held", text: "x" }).review).toBeUndefined();
  });

  it("use puts the words in (done), discard drops them; nothing else moves it", () => {
    const review = dictationStep(TRANSCRIBING, { type: "held", text: "ship it", review: true });
    expect(dictationStep(review, { type: "final", text: "other" })).toBe(review);
    expect(dictationStep(review, { type: "use" })).toMatchObject({ phase: "done", text: "ship it" });
    expect(dictationStep(review, { type: "discard" }).phase).toBe("cancelled");
  });

  it("the line says it waits for review, and where the choices are; the microphone waits", () => {
    const review = dictationStep(TRANSCRIBING, { type: "held", text: "ship it", durationMs: 12_000, review: true });
    expect(dictationLine(review, 0, 300, { choicesHere: true })?.message).toEqual({ key: "voiceTyping.review", values: { length: "0:12" } });
    expect(dictationLine(review, 0, 300)?.message).toEqual({ key: "voiceTyping.reviewOpen", values: { length: "0:12" } });
    expect(micButton(review, false)).toMatchObject({ disabled: true, action: "none", hint: "voiceTyping.reviewHint" });
  });

  it("the requests carry it", () => {
    expect(dictationFinishRpc.input.parse({ sessionId: "a".repeat(24), finalSeq: 3, hold: true, review: true })).toMatchObject({ review: true });
    expect(dictationEvents.event.parse({ state: "held", text: "x", review: true })).toMatchObject({ review: true });
    const audio = { sessionId: "a".repeat(24), agentId: "agent", surfaceId: "form", offset: 0, length: 1024 };
    expect(dictationAudioRpc.input.parse(audio)).toEqual(audio);
    expect(() => dictationAudioRpc.input.parse({ ...audio, length: 2 * 1024 * 1024 })).toThrow();
  });
});

// ---------------------------------------------------------------------------------------
// The device

function fakeRecorder(): PcmRecorder & { speak(bytes: number): void } {
  const data = new Set<(chunk: Uint8Array) => void>();
  return {
    permission: async () => true,
    start: async () => undefined,
    elapsedMs: () => 0,
    stop: async (): Promise<RecordedAudio> => ({ name: "voice.wav", mimeType: "audio/wav", size: 0, previewUri: null, durationMs: 0, read: async () => new Uint8Array(0) }),
    cancel: async () => undefined,
    onData: (listener) => {
      data.add(listener);
      return () => data.delete(listener);
    },
    onInterrupted: () => () => undefined,
    speak: (bytes) => data.forEach((listener) => listener(new Uint8Array(bytes).fill(5))),
  };
}

function setup() {
  let mic = fakeRecorder();
  const calls: { name: string; input: unknown }[] = [];
  const ok = (name: string) => async (input: unknown) => {
    calls.push({ name, input });
    return { ok: true };
  };
  const transport: DictationTransport = {
    status: async () => ({ available: true }),
    start: ok("start"),
    chunk: async (bytes) => {
      decodeChunk(bytes);
      return { ok: true };
    },
    finish: ok("finish"),
    cancel: ok("cancel"),
    resolve: ok("resolve"),
    held: async () => ({ held: [] }),
  };
  const resolved: string[] = [];
  const controller = new DictationController({
    createRecorder: () => {
      mic = fakeRecorder();
      return mic;
    },
    onBackground: () => () => undefined,
    adopt: () => undefined,
    onResolved: (sessionId) => resolved.push(sessionId),
  });
  const written: string[] = [];
  controller.bindWriter("field", "editor", (text) => {
    written.push(text);
    return true;
  });
  return { controller, transport, calls, written, resolved, mic: () => mic };
}

const TEXT: DictationTarget = { kind: "text", place: { agentId: "agent", surfaceId: "form", path: "/note" } };

describe("the device: a stop goes to review, nothing is written by itself", () => {
  it("stop finishes with hold and review; the held answer writes nothing", async () => {
    const { controller, transport, calls, written } = setup();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    await controller.stop("field");
    expect(calls.find((call) => call.name === "finish")?.input).toMatchObject({ sessionId: id, hold: true, review: true });
    expect(controller.viewOf("field").phase).toBe("transcribing");
    controller.onSnapshot("field", id, { state: "held", text: "ship it", durationMs: 1000, review: true });
    expect(controller.viewOf("field")).toMatchObject({ phase: "held", review: true });
    expect(controller.heldIdOf("field")).toBe(id);
    expect(written).toEqual([]);
  });

  it("use writes at the editor's caret once, tells the daemon side, and lets go of the audio", async () => {
    const { controller, transport, calls, written, resolved } = setup();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    await controller.stop("field");
    controller.onSnapshot("field", id, { state: "held", text: "ship it", review: true });
    controller.useHeld("field");
    expect(written).toEqual(["ship it"]);
    expect(calls.filter((call) => call.name === "resolve")).toEqual([{ name: "resolve", input: { sessionId: id, use: true } }]);
    expect(resolved).toEqual([id]);
    expect(controller.heldIdOf("field")).toBeNull();
  });

  it("discard writes nothing, tells the daemon side, and lets go of the audio", async () => {
    const { controller, transport, calls, written, resolved } = setup();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const id = controller.sessionIdOf("field")!;
    await controller.stop("field");
    controller.onSnapshot("field", id, { state: "held", text: "ship it", review: true });
    controller.discardHeld("field");
    expect(written).toEqual([]);
    expect(calls.filter((call) => call.name === "resolve")).toEqual([{ name: "resolve", input: { sessionId: id, use: false } }]);
    expect(resolved).toEqual([id]);
    expect(controller.viewOf("field")).toBe(DICTATION_IDLE);
  });

  it("continue starts a dictation that continues it; its stop is a review again, of both parts", async () => {
    const { controller, transport, calls, written } = setup();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const first = controller.sessionIdOf("field")!;
    await controller.stop("field");
    controller.onSnapshot("field", first, { state: "held", text: "ship it", durationMs: 2000, review: true });
    await controller.continueHeld("field", { role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const second = controller.sessionIdOf("field")!;
    expect(calls.filter((call) => call.name === "start").at(-1)?.input).toMatchObject({ sessionId: second, continueFrom: { held: first } });
    // The clock counts the held part.
    expect(controller.elapsedMs("field")).toBeGreaterThanOrEqual(2000);
    await controller.stop("field");
    controller.onSnapshot("field", second, { state: "held", text: "ship it today", durationMs: 3000, review: true });
    expect(controller.viewOf("field")).toMatchObject({ phase: "held", text: "ship it today", review: true });
    expect(written).toEqual([]);
  });

  it("record again throws the reviewed one away first, then records anew", async () => {
    const { controller, transport, calls } = setup();
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    const first = controller.sessionIdOf("field")!;
    await controller.stop("field");
    controller.onSnapshot("field", first, { state: "held", text: "ship it", review: true });
    controller.discardHeld("field");
    await controller.start({ key: "field", role: "editor", target: TEXT, transport, maxSeconds: 300 });
    expect(controller.viewOf("field").phase).toBe("listening");
    expect(calls.map((call) => call.name)).toEqual(["start", "finish", "resolve", "start"]);
  });

  it("a VoiceInput recording is not reviewed: its stop finishes as before (the recording is the answer)", async () => {
    const { controller, transport, calls } = setup();
    const target: DictationTarget = { kind: "voice", agentId: "agent", surfaceId: "form", componentId: "memo", maxSeconds: 60 };
    await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60, keep: () => undefined });
    await controller.stop("memo");
    expect(calls.find((call) => call.name === "finish")?.input).not.toHaveProperty("hold");
  });

  it("a review restored after the app started again says it is a review", () => {
    const { controller, transport } = setup();
    controller.restoreHeld("field", { sessionId: "d".repeat(24), kind: "text", text: "kept", durationMs: 2000, review: true }, transport);
    expect(controller.viewOf("field")).toMatchObject({ phase: "held", review: true });
  });
});

// ---------------------------------------------------------------------------------------
// The daemon side

const ID = "0123456789abcdef01234567";
const NEXT = "fedcba9876543210fedcba98";
const PLACE = { agentId: "agent", surfaceId: "form" };
const settle = async () => {
  for (let i = 0; i < 40; i += 1) await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
};
function engine(...finals: string[]): DictationEngine {
  let next = 0;
  return {
    availability: async () => ({ available: true }),
    open: async () => {
      const final = finals[Math.min(next, finals.length - 1)] ?? "";
      next += 1;
      return { send() {}, finish: async () => final, cancel() {} };
    },
    close() {},
  };
}

async function heldText(sessions: DictationSessions, id: string, bytes: Uint8Array, options: { review?: boolean; continueFrom?: { held: string } } = {}) {
  expect(await sessions.start(id, TEXT, undefined, options.continueFrom)).toEqual({ ok: true });
  sessions.chunk(encodeChunk(id, 0, bytes));
  sessions.finish(id, 0, true, options.review ?? true);
  await settle();
}

async function audioOf(sessions: DictationSessions, id: string, place = PLACE): Promise<Uint8Array | null> {
  const first = sessions.heldAudio(id, place, 0, 1024 * 1024);
  if (!first.ok) return null;
  return base64ToBytes(first.data!);
}

describe("the daemon side keeps a reviewed dictation's audio until the user chose", () => {
  it("held for review: the snapshot and the list say so, and its audio is a WAV of what was sent", async () => {
    const sessions = new DictationSessions(engine("ship it"), () => true);
    const pcm = Uint8Array.from({ length: 3200 }, (_, i) => i & 0xff);
    await heldText(sessions, ID, pcm);
    const seen: unknown[] = [];
    sessions.watch(ID, (snapshot) => seen.push(snapshot));
    expect(seen.at(-1)).toEqual({ state: "held", text: "ship it", durationMs: 100, review: true });
    const listed = sessions.heldOf("agent", "form");
    expect(listed).toEqual([{ sessionId: ID, kind: "text", path: "/note", text: "ship it", durationMs: 100, review: true }]);
    expect(dictationHeldRpc.output.parse({ held: listed })).toEqual({ held: listed });
    const wav = await audioOf(sessions, ID);
    expect(wav?.length).toBe(44 + 3200);
    expect([...pcmOfWav(wav!)!]).toEqual([...pcm]);
    // Parts, like a stored recording's.
    const part = sessions.heldAudio(ID, PLACE, 40, 10);
    expect(part).toMatchObject({ ok: true, size: 44 + 3200, mimeType: "audio/wav" });
    expect(base64ToBytes(part.data!)!.length).toBe(10);
    expect(sessions.heldAudio(ID, PLACE, 44 + 3201, 10)).toMatchObject({ ok: false, reason: "range" });
  });

  it("only for the form it was made in", async () => {
    const sessions = new DictationSessions(engine("ship it"), () => true);
    await heldText(sessions, ID, new Uint8Array(3200));
    expect(sessions.heldAudio(ID, { agentId: "agent", surfaceId: "other" }, 0, 10)).toMatchObject({ ok: false, reason: "missing" });
    expect(sessions.heldAudio(NEXT, PLACE, 0, 10)).toMatchObject({ ok: false, reason: "missing" });
  });

  it("use and discard both delete it; nothing is kept after use", async () => {
    for (const use of [true, false]) {
      const sessions = new DictationSessions(engine("ship it"), () => true);
      await heldText(sessions, ID, new Uint8Array(3200));
      expect(await sessions.resolve(ID, use)).toEqual({ ok: true });
      expect(sessions.heldAudio(ID, PLACE, 0, 10)).toMatchObject({ ok: false, reason: "missing" });
    }
  });

  it("a stop that is not held (an older device) keeps no audio; a cancel drops it", async () => {
    const sessions = new DictationSessions(engine("ship it"), () => true);
    await sessions.start(ID, TEXT);
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    sessions.finish(ID, 0);
    await settle();
    expect(sessions.heldAudio(ID, PLACE, 0, 10)).toMatchObject({ ok: false, reason: "missing" });
    await heldText(sessions, NEXT, new Uint8Array(3200));
    sessions.cancel(NEXT);
    expect(sessions.heldAudio(NEXT, PLACE, 0, 10)).toMatchObject({ ok: false, reason: "missing" });
  });

  it("continue: one text and one recording of both parts; the reviewed one goes", async () => {
    const sessions = new DictationSessions(engine("ship it", "today"), () => true);
    const before = new Uint8Array(3200).fill(1);
    const after = new Uint8Array(1600).fill(2);
    await heldText(sessions, ID, before);
    await heldText(sessions, NEXT, after, { continueFrom: { held: ID } });
    const seen: unknown[] = [];
    sessions.watch(NEXT, (snapshot) => seen.push(snapshot));
    expect(seen.at(-1)).toMatchObject({ state: "held", text: "ship it today", durationMs: 150, review: true });
    const pcm = pcmOfWav((await audioOf(sessions, NEXT))!)!;
    expect(pcm.length).toBe(4800);
    expect([pcm[0], pcm[3199], pcm[3200], pcm[4799]]).toEqual([1, 1, 2, 2]);
    expect(sessions.heldAudio(ID, PLACE, 0, 10)).toMatchObject({ ok: false, reason: "missing" });
    expect(sessions.heldOf("agent", "form").map((held) => held.sessionId)).toEqual([NEXT]);
  });

  it("held audio is bounded in memory: the oldest reviewed audio goes first, its words stay", async () => {
    const sessions = new DictationSessions(engine("one", "two"), () => true, { maxHeldAudioBytes: 5000 });
    await heldText(sessions, ID, new Uint8Array(3200));
    await heldText(sessions, NEXT, new Uint8Array(3200), {});
    expect(sessions.heldAudio(ID, PLACE, 0, 10)).toMatchObject({ ok: false, reason: "gone" });
    expect(sessions.heldAudio(NEXT, PLACE, 0, 10)).toMatchObject({ ok: true });
    expect(sessions.heldOf("agent", "form").map((held) => held.text)).toEqual(["one", "two"]);
  });
});
