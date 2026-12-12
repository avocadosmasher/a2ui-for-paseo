/**
 * Every number a device sends to the daemon side is bounded, and the daemon side does not take
 * the device's word for what it can check itself:
 * - `finalSeq` is bounded in the request and the recording is built from the chunks received,
 *   never by counting up to a number the device chose;
 * - a chunk sent again (a retry after a lost answer) is taken once; a gap is refused;
 * - a `VoiceInput` recording is as long as the form's own `maxSeconds` allows, whatever the device says;
 * - the number of dictations running at once is capped;
 * - a recognizer that does not answer ends the dictation after a while (a recording is kept
 *   without words), and the sweep reclaims one stuck while finishing;
 * - the length of an uploaded WAV is read from its bytes; another recording's length is the
 *   device's word, and the answer says so.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttachmentStore } from "../server/attachments/store";
import { DictationFailure, type DictationEngine, type DictationStream } from "../server/dictation/engine";
import { recordingSink } from "../server/dictation/recordings";
import { DictationSessions } from "../server/dictation/sessions";
import { submitSurface } from "../server/surfaces/submit";
import { PASEO_CATALOG_ID, VOICE_INPUT } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { CHUNK_BYTES, MAX_SURFACE_BYTES, encodeChunk } from "../shared/attachments";
import type { DictationProblem, DictationSnapshot } from "../shared/dictation";
import { pcmToWav, wavDurationMs } from "../shared/pcm";
import { dictationFinishRpc } from "../shared/protocol/dictation";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const ID = "0123456789abcdef01234567";
const IDS = Array.from({ length: 12 }, (_, i) => i.toString(16).padStart(24, "0"));

let root = "";
let clock = Date.parse("2026-12-12T09:00:00Z");
const now = () => clock;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-limits-"));
  clock = Date.parse("2026-12-12T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function fakeEngine(options: { hang?: boolean; final?: string; finishError?: DictationProblem } = {}) {
  const sent: { id: string; seq: number }[] = [];
  const streams = new Map<string, { finalSeq: number | null; cancelled: boolean; error(problem: DictationProblem): void }>();
  const engine: DictationEngine = {
    async availability() {
      return { available: true };
    },
    async open(id, handlers) {
      const entry = { finalSeq: null as number | null, cancelled: false, error: handlers.error };
      streams.set(id, entry);
      const stream: DictationStream = {
        send(seq) {
          sent.push({ id, seq });
        },
        finish(finalSeq) {
          entry.finalSeq = finalSeq;
          if (options.hang) return new Promise<string>(() => undefined);
          if (options.finishError) return Promise.reject(new DictationFailure(options.finishError));
          return Promise.resolve(options.final ?? "words");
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
  sessions.watch(id, (snapshot) => seen.push(snapshot));
  return { seen, last: () => seen[seen.length - 1] };
}

async function ended(watch: { last(): DictationSnapshot | undefined }, tries = 400): Promise<DictationSnapshot> {
  for (let i = 0; i < tries; i += 1) {
    const last = watch.last();
    if (last && (last.state === "done" || last.state === "failed")) return last;
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
  }
  throw new Error("The dictation did not end.");
}

const tag = { "@catalogId": PASEO_CATALOG_ID };

async function voiceSetup(maxSeconds: number, engineOptions: Parameters<typeof fakeEngine>[0] = {}, sessionOptions: ConstructorParameters<typeof DictationSessions>[2] = {}) {
  const fake = fakePaseo();
  const app = fake.connect();
  const components = [
    { id: "root", component: "Column", children: ["memo", "send"] },
    { id: "memo", component: VOICE_INPUT, ...tag, label: "Voice note", value: { "@path": "/memo" }, maxSeconds },
    { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit" } } },
    { id: "send_text", component: "Text", text: "Submit" },
  ];
  const created = await app.render([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: { memo: null } } }]);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  const files = new AttachmentStore(root, now);
  const engine = fakeEngine(engineOptions);
  const sessions = new DictationSessions(engine.engine, () => true, { now, ...sessionOptions });
  const sink = recordingSink(app.store, fake.paseo, files);
  // The device claims the longest length a request may name.
  const target = { kind: "voice" as const, agentId: AGENT_ID, surfaceId: "s", componentId: "memo", maxSeconds: 600 };
  let seq = 0;
  const submit = (memo: unknown) =>
    submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "s", clientId: "phone", seq: (seq += 1), ops: [{ path: "/memo", value: memo as never }], sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision: 1 }, files);
  return { fake, files, engine, sessions, sink, target, submit };
}

describe("finalSeq", () => {
  it("is bounded in the request like a chunk's number", () => {
    expect(dictationFinishRpc.input.safeParse({ sessionId: ID, finalSeq: 9_999_999 }).success).toBe(true);
    expect(dictationFinishRpc.input.safeParse({ sessionId: ID, finalSeq: 10_000_000 }).success).toBe(false);
    expect(dictationFinishRpc.input.safeParse({ sessionId: ID, finalSeq: Number.MAX_SAFE_INTEGER }).success).toBe(false);
  });

  it("past the request too: a number beyond any chunk is refused, and the recording is made of the chunks received", async () => {
    const t = await voiceSetup(60);
    expect(await t.sessions.start(ID, t.target, t.sink)).toEqual({ ok: true });
    expect(t.sessions.finish(ID, Number.MAX_SAFE_INTEGER)).toMatchObject({ ok: false });
    const watch = watcher(t.sessions, ID);
    t.sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    t.sessions.chunk(encodeChunk(ID, 1, new Uint8Array(3200)));
    expect(t.sessions.finish(ID, 9_999_999)).toMatchObject({ ok: true });
    const done = await ended(watch);
    expect(done).toMatchObject({ state: "done", ref: { size: 44 + 6400 } });
    // The recognizer is told the last chunk it was given, not the device's number.
    expect(t.engine.streams.get(ID)!.finalSeq).toBe(1);
  });
});

describe("chunks", () => {
  it("a chunk sent again is taken once; a gap is refused", async () => {
    const { engine, sent } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now });
    await sessions.start(ID, { kind: "text" });
    expect(sessions.chunk(encodeChunk(ID, 0, new Uint8Array(4)))).toMatchObject({ ok: true });
    expect(sessions.chunk(encodeChunk(ID, 0, new Uint8Array(4)))).toMatchObject({ ok: true });
    expect(sessions.chunk(encodeChunk(ID, 1, new Uint8Array(4)))).toMatchObject({ ok: true });
    expect(sessions.chunk(encodeChunk(ID, 3, new Uint8Array(4)))).toMatchObject({ ok: false });
    expect(sent.map((entry) => entry.seq)).toEqual([0, 1]);
  });
});

describe("the length of a VoiceInput recording", () => {
  it("is the form's maxSeconds, not the one the device names", async () => {
    const t = await voiceSetup(5);
    expect(await t.sessions.start(ID, t.target, t.sink)).toEqual({ ok: true });
    const watch = watcher(t.sessions, ID);
    for (let seq = 0; seq < 10; seq += 1) t.sessions.chunk(encodeChunk(ID, seq, new Uint8Array(32_000)));
    t.sessions.finish(ID, 9);
    const done = await ended(watch);
    expect(done).toMatchObject({ state: "done", ref: { durationMs: 5000, size: 44 + 5 * 32_000 } });
  });
});

describe("dictations at once", () => {
  it("are capped overall and per form", async () => {
    const { engine } = fakeEngine();
    const sessions = new DictationSessions(engine, () => true, { now, maxSessions: 3, maxPerForm: 1 });
    for (const id of IDS.slice(0, 3)) expect(await sessions.start(id, { kind: "text" })).toEqual({ ok: true });
    expect(await sessions.start(IDS[3]!, { kind: "text" })).toMatchObject({ ok: false, reason: "busy" });
    sessions.cancel(IDS[0]!);
    expect(await sessions.start(IDS[3]!, { kind: "text" })).toEqual({ ok: true });

    const t = await voiceSetup(60, {}, { maxPerForm: 1 });
    expect(await t.sessions.start(IDS[4]!, t.target, t.sink)).toEqual({ ok: true });
    expect(await t.sessions.start(IDS[5]!, t.target, t.sink)).toMatchObject({ ok: false, reason: "busy" });
  });
});

describe("a recognizer that does not answer", () => {
  it("ends a text dictation after the finish timeout, with the reason", async () => {
    const { engine, streams } = fakeEngine({ hang: true });
    const sessions = new DictationSessions(engine, () => true, { now, finishTimeoutMs: 20 });
    await sessions.start(ID, { kind: "text" });
    const watch = watcher(sessions, ID);
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(4)));
    sessions.finish(ID, 0);
    expect(await ended(watch)).toMatchObject({ state: "failed", reason: "failed" });
    expect(watch.last()!.detail).toMatch(/did not answer/);
    expect(streams.get(ID)!.cancelled).toBe(true);
  });

  it("keeps a VoiceInput recording without its words", async () => {
    const t = await voiceSetup(60, { hang: true }, { finishTimeoutMs: 20 });
    await t.sessions.start(ID, t.target, t.sink);
    const watch = watcher(t.sessions, ID);
    t.sessions.chunk(encodeChunk(ID, 0, new Uint8Array(3200)));
    t.sessions.finish(ID, 0);
    expect(await ended(watch)).toMatchObject({ state: "done", reason: "no_transcript", ref: { size: 44 + 3200 } });
  });

  it("the sweep reclaims a dictation stuck while finishing", async () => {
    const { engine } = fakeEngine({ hang: true });
    const sessions = new DictationSessions(engine, () => true, { now, finishTimeoutMs: 60_000 });
    await sessions.start(ID, { kind: "text" });
    const watch = watcher(sessions, ID);
    sessions.chunk(encodeChunk(ID, 0, new Uint8Array(4)));
    sessions.finish(ID, 0);
    clock += 60_000;
    sessions.sweep();
    expect(watch.last()).toMatchObject({ state: "transcribing" });
    clock += 2 * 60_000;
    sessions.sweep();
    expect(watch.last()).toMatchObject({ state: "failed", reason: "failed" });
    sessions.dispose();
  });
});

describe("the length of an uploaded recording", () => {
  it("is read from a WAV file's bytes", async () => {
    expect(wavDurationMs(pcmToWav([new Uint8Array(48_000)]), 44 + 48_000)).toBe(1500);
    expect(wavDurationMs(new Uint8Array([1, 2, 3]), 3)).toBeNull();
    const store = new AttachmentStore(root, now);
    const wav = pcmToWav([new Uint8Array(32_000)]);
    const id = await store.begin({ agentId: AGENT_ID, surfaceId: "s", name: "voice.wav", mimeType: "audio/wav", size: wav.length, kind: "audio", durationMs: 999_000 }, MAX_SURFACE_BYTES);
    for (let index = 0, start = 0; start < wav.length; index += 1, start += CHUNK_BYTES) await store.chunk(encodeChunk(id, index, wav.subarray(start, start + CHUNK_BYTES)));
    expect(await store.finish(AGENT_ID, "s", id)).toMatchObject({ durationMs: 1000 });
  });

  it("of another type is the device's word, and the answer says so", async () => {
    const t = await voiceSetup(60);
    const bytes = new Uint8Array([0, 0, 0, 24]);
    const id = await t.files.begin({ agentId: AGENT_ID, surfaceId: "s", name: "voice.m4a", mimeType: "audio/mp4", size: bytes.length, kind: "audio", durationMs: 42_000 }, MAX_SURFACE_BYTES);
    await t.files.chunk(encodeChunk(id, 0, bytes));
    const ref = await t.files.finish(AGENT_ID, "s", id);
    expect(ref.durationMs).toBe(42_000);
    expect(await t.submit(ref)).toMatchObject({ ok: true });
    expect(t.fake.sent[0]!.text).toContain('- Voice note: voice recording 0:42 (length as the device reported it) "voice.m4a" (audio/mp4, 4 B)');
  });
});
