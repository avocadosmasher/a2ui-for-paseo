/**
 * The daemon side of voice typing (`server/dictation/`): one dictation per id, its chunks
 * forwarded to Paseo's speech recognition in order, the text sent to the device as snapshots,
 * and a `VoiceInput` recording saved as WAV with its transcript in the attachment store. The
 * speech engine is faked here (the real one is Paseo's internal daemon client, see
 * `server/dictation/daemon-link.ts`); the store and the form are the real ones.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttachmentStore } from "../server/attachments/store";
import { recordingSink } from "../server/dictation/recordings";
import { DictationSessions } from "../server/dictation/sessions";
import { DictationFailure, type DictationEngine, type DictationStream } from "../server/dictation/engine";
import { submitSurface } from "../server/surfaces/submit";
import { PASEO_CATALOG_ID, VOICE_INPUT } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { encodeChunk } from "../shared/attachments";
import type { DictationProblem, DictationSnapshot } from "../shared/dictation";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const ID = "0123456789abcdef01234567";
const OTHER = "fedcba9876543210fedcba98";

let root = "";
let clock = Date.parse("2026-12-12T09:00:00Z");
const now = () => clock;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-dictation-"));
  clock = Date.parse("2026-12-12T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A speech engine that records what it was given and answers as told. */
function fakeEngine(options: { refuse?: DictationProblem; final?: string; finishError?: DictationProblem } = {}) {
  const sent: { id: string; seq: number; bytes: number[] }[] = [];
  const streams = new Map<string, { partial(text: string): void; error(problem: DictationProblem): void; finalSeq: number | null; cancelled: boolean }>();
  const engine: DictationEngine = {
    async availability() {
      return options.refuse ? { available: false, reason: options.refuse.reason, ...(options.refuse.detail ? { detail: options.refuse.detail } : {}) } : { available: true };
    },
    async open(id, handlers) {
      if (options.refuse) throw new DictationFailure(options.refuse);
      const entry = { ...handlers, finalSeq: null as number | null, cancelled: false };
      streams.set(id, entry);
      const stream: DictationStream = {
        send(seq, pcm) {
          sent.push({ id, seq, bytes: [...pcm] });
        },
        async finish(finalSeq) {
          entry.finalSeq = finalSeq;
          if (options.finishError) throw new DictationFailure(options.finishError);
          return options.final ?? "hello world";
        },
        cancel() {
          entry.cancelled = true;
        },
      };
      return stream;
    },
    close() {},
  };
  return { engine, sent, streams };
}

function watcher(sessions: DictationSessions, id: string) {
  const seen: DictationSnapshot[] = [];
  const stop = sessions.watch(id, (snapshot) => seen.push(snapshot));
  return { seen, stop, last: () => seen[seen.length - 1] };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Waits until the dictation ended (saving a recording takes real file I/O). */
async function ended(watch: { last(): DictationSnapshot | undefined }): Promise<DictationSnapshot> {
  for (let i = 0; i < 200; i += 1) {
    const last = watch.last();
    if (last && (last.state === "done" || last.state === "failed")) return last;
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
  }
  throw new Error("The dictation did not end.");
}

describe("a dictation into a text field", () => {
  it("forwards the chunks in order, sends what was heard and the final text, and keeps no audio", async () => {
    const { engine, sent, streams } = fakeEngine({ final: "Ship it on Monday." });
    const sessions = new DictationSessions(engine, () => true, { now });
    expect(await sessions.start(ID, { kind: "text" })).toEqual({ ok: true });
    const watch = watcher(sessions, ID);
    expect(watch.last()).toEqual({ state: "listening", text: "" });
    expect(sessions.chunk(encodeChunk(ID, 0, new Uint8Array([1, 2])))).toMatchObject({ ok: true });
    expect(sessions.chunk(encodeChunk(ID, 1, new Uint8Array([3, 4])))).toMatchObject({ ok: true });
    streams.get(ID)!.partial("Ship it");
    expect(watch.last()).toEqual({ state: "listening", text: "Ship it" });
    expect(sessions.finish(ID, 1)).toMatchObject({ ok: true });
    expect(watch.last()).toMatchObject({ state: "transcribing" });
    await settle();
    expect(watch.last()).toEqual({ state: "done", text: "Ship it on Monday." });
    expect(streams.get(ID)!.finalSeq).toBe(1);
    expect(sent).toEqual([
      { id: ID, seq: 0, bytes: [1, 2] },
      { id: ID, seq: 1, bytes: [3, 4] },
    ]);
    // A device that subscribes again (a reconnect) gets the result at once.
    expect(watcher(sessions, ID).last()).toEqual({ state: "done", text: "Ship it on Monday." });
  });

  it("is refused while the setting is off, and when Paseo's dictation cannot start", async () => {
    expect(await new DictationSessions(fakeEngine().engine, () => false, { now }).start(ID, { kind: "text" })).toMatchObject({ ok: false, reason: "disabled" });
    const missing = new DictationSessions(fakeEngine({ refuse: { reason: "models_missing", detail: "sense-voice-int8" } }).engine, () => true, { now });
    expect(await missing.start(ID, { kind: "text" })).toEqual({ ok: false, reason: "models_missing", detail: "sense-voice-int8" });
    expect(await missing.availability()).toEqual({ available: false, reason: "models_missing", detail: "sense-voice-int8" });
    expect(await new DictationSessions(fakeEngine().engine, () => false, { now }).availability()).toEqual({ available: false, reason: "disabled" });
  });

  it("an error of the recognizer ends it with the reason", async () => {
    const { engine, streams } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now });
    await sessions.start(ID, { kind: "text" });
    const watch = watcher(sessions, ID);
    streams.get(ID)!.error({ reason: "failed", detail: "worker crashed" });
    expect(watch.last()).toEqual({ state: "failed", text: "", reason: "failed", detail: "worker crashed" });
    expect(streams.get(ID)!.cancelled).toBe(true);
    expect(sessions.chunk(encodeChunk(ID, 0, new Uint8Array([1, 2])))).toMatchObject({ ok: false });
  });

  it("nothing recorded is an empty text, not a request to the recognizer", async () => {
    const { engine, streams } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now });
    await sessions.start(ID, { kind: "text" });
    const watch = watcher(sessions, ID);
    sessions.finish(ID, -1);
    await settle();
    expect(watch.last()).toEqual({ state: "done", text: "" });
    expect(streams.get(ID)!.cancelled).toBe(true);
    expect(streams.get(ID)!.finalSeq).toBeNull();
  });

  it("refuses chunks of an unknown dictation, and says so to a subscriber", () => {
    const sessions = new DictationSessions(fakeEngine().engine, () => true, { now });
    expect(sessions.chunk(encodeChunk(OTHER, 0, new Uint8Array([1, 2])))).toMatchObject({ ok: false, reason: "no_session" });
    expect(sessions.chunk(new Uint8Array([1, 2, 3]))).toMatchObject({ ok: false, reason: "no_session" });
    expect(watcher(sessions, OTHER).last()).toMatchObject({ state: "failed", reason: "no_session" });
  });

  it("a cancel stops the recognizer and forgets the dictation", async () => {
    const { engine, streams } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now });
    await sessions.start(ID, { kind: "text" });
    sessions.cancel(ID);
    expect(streams.get(ID)!.cancelled).toBe(true);
    expect(sessions.chunk(encodeChunk(ID, 0, new Uint8Array([1, 2])))).toMatchObject({ ok: false, reason: "no_session" });
  });

  it("a device that went silent is stopped after a minute, and a result is forgotten after ten", async () => {
    const { engine, streams } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now });
    await sessions.start(ID, { kind: "text" });
    await sessions.start(OTHER, { kind: "text" });
    sessions.finish(OTHER, -1);
    await settle();
    clock += 61_000;
    sessions.sweep();
    expect(streams.get(ID)!.cancelled).toBe(true);
    expect(watcher(sessions, ID).last()).toMatchObject({ state: "failed", reason: "no_session" });
    expect(watcher(sessions, OTHER).last()).toEqual({ state: "done", text: "" });
    clock += 10 * 60_000;
    sessions.sweep();
    expect(watcher(sessions, OTHER).last()).toMatchObject({ state: "failed", reason: "no_session" });
  });

  it("drops audio beyond the length a dictation may have", async () => {
    const { engine, sent } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now, maxTextSeconds: 1 });
    await sessions.start(ID, { kind: "text" });
    // 1 s is 32 000 bytes, plus 2 s of slack for the last chunks in flight.
    expect(sessions.chunk(encodeChunk(ID, 0, new Uint8Array(96_000)))).toMatchObject({ ok: true });
    expect(sessions.chunk(encodeChunk(ID, 1, new Uint8Array(2)))).toMatchObject({ ok: true });
    expect(sent.map((entry) => entry.seq)).toEqual([0]);
  });
});

const tag = { "@catalogId": PASEO_CATALOG_ID };
const components = [
  { id: "root", component: "Column", children: ["memo", "send"] },
  { id: "memo", component: VOICE_INPUT, ...tag, label: "Voice note", value: { "@path": "/memo" } },
  { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit", userMessage: "Sent", context: { memo: { "@path": "/memo" } } } } },
  { id: "send_text", component: "Text", text: "Submit" },
];

async function voiceSetup(engineOptions: Parameters<typeof fakeEngine>[0] = {}) {
  const fake = fakePaseo();
  const app = fake.connect();
  const created = await app.render([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: { memo: null } } }]);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  const files = new AttachmentStore(root, now);
  const engine = fakeEngine(engineOptions);
  const sessions = new DictationSessions(engine.engine, () => true, { now });
  const sink = recordingSink(app.store, fake.paseo, files);
  const target = { kind: "voice" as const, agentId: AGENT_ID, surfaceId: "s", componentId: "memo", maxSeconds: 60 };
  let seq = 0;
  const submit = (memo: unknown) =>
    submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "s", clientId: "phone", seq: (seq += 1), ops: [{ path: "/memo", value: memo as never }], sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision: 1 }, files);
  return { fake, app, files, engine, sessions, sink, target, submit };
}

describe("a VoiceInput recording with voice typing", () => {
  it("is saved as WAV with its transcript, and the answer quotes the transcript under the path", async () => {
    const t = await voiceSetup({ final: "Please ship it." });
    expect(await t.sessions.start(ID, t.target, t.sink)).toEqual({ ok: true });
    const watch = watcher(t.sessions, ID);
    t.sessions.chunk(encodeChunk(ID, 0, new Uint8Array(32_000).fill(1)));
    t.sessions.chunk(encodeChunk(ID, 1, new Uint8Array(16_000).fill(2)));
    t.sessions.finish(ID, 1);
    const done = await ended(watch);
    expect(done).toMatchObject({ state: "done", text: "Please ship it.", ref: { kind: "audio", mimeType: "audio/wav", size: 44 + 48_000, durationMs: 1500, transcript: "Please ship it." } });
    expect(done.ref!.name).toMatch(/^voice-\d{4}-\d{2}-\d{2}-\d{6}\.wav$/);
    const stored = await t.files.lookup(AGENT_ID, "s", done.ref!.id);
    expect(stored?.ref.transcript).toBe("Please ship it.");
    const bytes = await readFile(stored!.path);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("RIFF");
    expect(bytes[44]).toBe(1);
    expect(bytes[44 + 32_000]).toBe(2);
    expect(await t.submit(done.ref)).toMatchObject({ ok: true });
    const text = t.fake.sent[0]!.text;
    expect(text).toContain(`- Voice note: voice recording 0:02 "${done.ref!.name}" (audio/wav, 47 KB): ${stored!.path}`);
    expect(text).toContain('transcript: "Please ship it."');
  });

  it("keeps the recording without words when recognition fails, and says why", async () => {
    const t = await voiceSetup({ finishError: { reason: "failed", detail: "timeout" } });
    await t.sessions.start(ID, t.target, t.sink);
    const watch = watcher(t.sessions, ID);
    t.sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    t.sessions.finish(ID, 0);
    expect(await ended(watch)).toMatchObject({ state: "done", text: "", reason: "no_transcript", detail: "timeout", ref: { durationMs: 100 } });
    expect(watch.last()!.ref!.transcript).toBeUndefined();
  });

  it("keeps recording when the recognizer fails midway; the file is saved without words", async () => {
    const t = await voiceSetup();
    await t.sessions.start(ID, t.target, t.sink);
    const watch = watcher(t.sessions, ID);
    t.sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    t.engine.streams.get(ID)!.error({ reason: "failed", detail: "worker crashed" });
    expect(watch.last()).toMatchObject({ state: "listening" });
    expect(t.sessions.chunk(encodeChunk(ID, 1, new Uint8Array(3200)))).toMatchObject({ ok: true });
    t.sessions.finish(ID, 1);
    expect(await ended(watch)).toMatchObject({ state: "done", reason: "no_transcript", detail: "worker crashed", ref: { size: 44 + 6400 } });
  });

  it("is refused for a field that is no VoiceInput, or a submitted form; nothing recorded is not saved", async () => {
    const t = await voiceSetup();
    expect(await t.sessions.start(ID, { ...t.target, componentId: "send" }, t.sink)).toMatchObject({ ok: false, reason: "not_stored" });
    expect(await t.sessions.start(OTHER, t.target, t.sink)).toEqual({ ok: true });
    const watch = watcher(t.sessions, OTHER);
    t.sessions.finish(OTHER, -1);
    expect(await ended(watch)).toMatchObject({ state: "failed", reason: "empty" });
    expect(await t.submit(null)).toMatchObject({ ok: true });
    expect(await t.sessions.start(ID, t.target, t.sink)).toMatchObject({ ok: false, reason: "not_stored" });
  });

  it("a transcript the device wrote into the reference is not trusted: the answer quotes only the daemon's", async () => {
    const t = await voiceSetup({ final: "real words" });
    await t.sessions.start(ID, t.target, t.sink);
    const watch = watcher(t.sessions, ID);
    t.sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    t.sessions.finish(ID, 0);
    const ref = (await ended(watch)).ref!;
    expect(await t.submit({ ...ref, transcript: "forged words" })).toMatchObject({ ok: true });
    const text = t.fake.sent[0]!.text;
    expect(text).toContain('transcript: "real words"');
    expect(text).not.toContain('transcript: "forged words"');
  });
});
