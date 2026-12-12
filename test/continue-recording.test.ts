/**
 * "Continue recording": more audio appended to a recording, so the result is one recording (one
 * WAV) and one transcript.
 *
 * - The pure parts: the PCM of a WAV file and a WAV with more PCM after it (`shared/pcm.ts`: the
 *   header's sizes are written again), the room a field's `maxSeconds` leaves, whether a
 *   recording can be continued, the transcripts joined with a space, and whether a continuation
 *   of a held recording replaced it (`shared/dictation.ts`).
 * - The daemon side (`server/dictation/sessions.ts`): a held dictation continued (text and
 *   `VoiceInput`), a `VoiceInput` recording in the field continued, the combined length cut to
 *   the form's own `maxSeconds`, the held one kept when the continuation brings nothing.
 * - The device (`client/state/dictation.ts`): `continueHeld` and `start` with `append`, the clock
 *   counting the whole recording, the held one shown again when its continuation failed.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { heldChoices } from "../client/components/dictation-logic";
import type { PcmRecorder, RecordedAudio } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import { AttachmentStore } from "../server/attachments/store";
import { recordingSink } from "../server/dictation/recordings";
import { DictationSessions } from "../server/dictation/sessions";
import type { DictationEngine } from "../server/dictation/engine";
import { PASEO_CATALOG_ID, VOICE_INPUT } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { decodeChunk, encodeChunk, type AttachmentRef } from "../shared/attachments";
import { continuableRecording, continuationOutcome, DICTATION_IDLE, dictationStep, joinTranscripts, type DictationSnapshot, type DictationTarget, type DictationView } from "../shared/dictation";
import { dictationStartRpc } from "../shared/protocol/dictation";
import { appendPcmToWav, continuationRoom, PCM_BYTES_PER_SECOND, pcmOfWav, pcmToWav, wavHeader } from "../shared/pcm";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const run = (...events: Parameters<typeof dictationStep>[1][]): DictationView => events.reduce(dictationStep, DICTATION_IDLE);

describe("a WAV file with more audio after it", () => {
  it("reads the PCM of a 16 kHz 16-bit mono WAV, and nothing else", () => {
    const pcm = new Uint8Array([1, 2, 3, 4, 5, 6]);
    expect([...pcmOfWav(pcmToWav([pcm]))!]).toEqual([1, 2, 3, 4, 5, 6]);
    // Another rate, stereo, 8-bit, not a WAV: not ours to continue.
    expect(pcmOfWav(pcmToWav([pcm], 44_100))).toBeNull();
    const stereo = pcmToWav([pcm]);
    stereo[22] = 2;
    expect(pcmOfWav(stereo)).toBeNull();
    const eight = pcmToWav([pcm]);
    eight[34] = 8;
    expect(pcmOfWav(eight)).toBeNull();
    expect(pcmOfWav(Uint8Array.from("not a wav file at all, really not", (char) => char.charCodeAt(0)))).toBeNull();
    // A data chunk that says more than the file holds is read up to the file's end, in whole samples.
    const cut = pcmToWav([pcm]).subarray(0, 44 + 5);
    expect([...pcmOfWav(cut)!]).toEqual([1, 2, 3, 4]);
  });

  it("appends PCM after it: one WAV whose header has the new sizes", () => {
    const joined = appendPcmToWav(pcmToWav([new Uint8Array([1, 2])]), [new Uint8Array([3, 4]), new Uint8Array([5, 6])])!;
    expect(joined.length).toBe(44 + 6);
    expect([...joined.subarray(0, 44)]).toEqual([...wavHeader(6)]);
    expect([...joined.subarray(44)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(appendPcmToWav(new Uint8Array(10), [new Uint8Array(2)])).toBeNull();
  });

  it("the room a field's maxSeconds leaves after a recording, in whole samples, never below nothing", () => {
    expect(continuationRoom(60, 0)).toBe(60 * PCM_BYTES_PER_SECOND);
    expect(continuationRoom(60, 10 * PCM_BYTES_PER_SECOND + 1)).toBe(50 * PCM_BYTES_PER_SECOND - 2);
    expect(continuationRoom(5, 6 * PCM_BYTES_PER_SECOND)).toBe(0);
    // 600 s, the longest a field allows, is 19.2 MB of WAV: under the 25 MB a recording may have.
    expect(44 + continuationRoom(600, 0)).toBeLessThan(25 * 1024 * 1024);
  });

  it("a recording can be continued when it is a WAV and at least a second of the field's length is left", () => {
    const ref: AttachmentRef = { id: "a".repeat(24), name: "voice.wav", mimeType: "audio/wav", size: 44 + 32_000, kind: "audio", durationMs: 1000 };
    expect(continuableRecording(ref, 60)).toBe(true);
    expect(continuableRecording({ ...ref, durationMs: 59_500 }, 60)).toBe(false);
    expect(continuableRecording({ ...ref, durationMs: 59_000 }, 60)).toBe(true);
    expect(continuableRecording({ ...ref, mimeType: "audio/mp4", name: "voice.m4a" }, 60)).toBe(false);
    expect(continuableRecording({ ...ref, durationMs: undefined }, 60)).toBe(false);
  });
});

describe("the transcripts of the parts", () => {
  it("are joined with one space; an empty part adds nothing", () => {
    expect(joinTranscripts("Ship it", "on Monday")).toBe("Ship it on Monday");
    expect(joinTranscripts(" Ship it ", "  on Monday ")).toBe("Ship it on Monday");
    expect(joinTranscripts("", "on Monday")).toBe("on Monday");
    expect(joinTranscripts("Ship it", "")).toBe("Ship it");
    expect(joinTranscripts("", "")).toBe("");
  });

  it("a part recorded without speech recognition adds no words; with none on either side there is no transcript", () => {
    expect(joinTranscripts(null, "on Monday")).toBe("on Monday");
    expect(joinTranscripts("Ship it", null)).toBe("Ship it");
    expect(joinTranscripts(undefined, null)).toBeNull();
  });
});

describe("the choices on a held recording", () => {
  it("continue comes right after use it, where the field can continue", () => {
    expect(heldChoices("text", { canContinue: true }).map((choice) => choice.action)).toEqual(["use", "continue", "again", "discard"]);
    expect(heldChoices("voice", { canContinue: true })[1]).toMatchObject({ action: "continue", label: "voiceTyping.continue", hint: "voiceTyping.continueVoiceHint", primary: false });
    expect(heldChoices("text", { canContinue: true })[1]).toMatchObject({ hint: "voiceTyping.continueHint" });
    expect(heldChoices("text").map((choice) => choice.action)).toEqual(["use", "again", "discard"]);
  });

  it("a continuation replaced the held recording when it is done or held again; otherwise the held one comes back", () => {
    const started = run({ type: "start" }, { type: "started" });
    expect(continuationOutcome(dictationStep(started, { type: "final", text: "x" }))).toBe("replaced");
    expect(continuationOutcome(dictationStep(dictationStep(started, { type: "hold" }), { type: "held", text: "x" }))).toBe("replaced");
    expect(continuationOutcome(dictationStep(started, { type: "error", problem: { reason: "failed" } }))).toBe("restore");
    expect(continuationOutcome(dictationStep(started, { type: "cancel" }))).toBe("restore");
    expect(continuationOutcome(run({ type: "start" }, { type: "refused", problem: { reason: "microphone" } }))).toBe("restore");
    // Kept on the device without the daemon side's combined recording (salvaged): the held one comes back too.
    expect(continuationOutcome(dictationStep(started, { type: "final", text: "", note: { reason: "salvaged" } }))).toBe("restore");
    expect(continuationOutcome(started)).toBe("running");
  });
});

// ---------------------------------------------------------------------------------------
// The daemon side

const ID = "0123456789abcdef01234567";
const NEXT = "fedcba9876543210fedcba98";
const THIRD = "aaaaaaaaaaaabbbbbbbbbbbb";
let root = "";
let clock = Date.parse("2026-12-12T09:00:00Z");
const now = () => clock;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-continue-"));
  clock = Date.parse("2026-12-12T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A recognizer that answers each dictation with the next of `finals`. */
function engine(finals: string[]): DictationEngine {
  let next = 0;
  return {
    availability: async () => ({ available: true }),
    open: async () => {
      const text = finals[next] ?? "";
      next += 1;
      return { send() {}, finish: async () => text, cancel() {} };
    },
    close() {},
  };
}

async function settled(sessions: DictationSessions, id: string): Promise<DictationSnapshot> {
  for (let i = 0; i < 200; i += 1) {
    let last: DictationSnapshot | undefined;
    const stop = sessions.watch(id, (snapshot) => (last = snapshot));
    stop();
    if (last && (last.state === "done" || last.state === "failed" || last.state === "held")) return last;
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
  }
  throw new Error("The dictation did not end.");
}

const PLACE = { agentId: AGENT_ID, surfaceId: "s", path: "/memo" };

/** Whether a stored file was deleted (the held one's file goes after the combined one is published). */
async function gone(files: AttachmentStore, id: string): Promise<boolean> {
  for (let i = 0; i < 200; i += 1) {
    if ((await files.lookup(AGENT_ID, "s", id)) === null) return true;
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
  }
  return false;
}

async function voiceForm(maxSeconds: number, finals: string[]) {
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
          { id: "memo", component: VOICE_INPUT, ...tag, label: "Voice note", value: { "@path": "/memo" }, maxSeconds },
        ],
        dataModel: { memo: null },
      },
    },
  ]);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  const files = new AttachmentStore(root, now);
  const sessions = new DictationSessions(engine(finals), () => true, { now });
  const sink = recordingSink(app.store, fake.paseo, files);
  // The device names a length; the daemon side reads the form's own.
  const target: DictationTarget = { kind: "voice", agentId: AGENT_ID, surfaceId: "s", componentId: "memo", maxSeconds: 600, place: PLACE };
  return { files, sessions, sink, target };
}

async function record(sessions: DictationSessions, id: string, bytes: number[], options: { hold?: boolean } = {}): Promise<DictationSnapshot> {
  bytes.forEach((fill, seq) => sessions.chunk(encodeChunk(id, seq, new Uint8Array(PCM_BYTES_PER_SECOND / 2).fill(fill))));
  sessions.finish(id, bytes.length - 1, options.hold === true);
  return settled(sessions, id);
}

describe("the daemon side continues a recording", () => {
  it("the start request names what it continues: a held dictation or a stored recording", () => {
    expect(dictationStartRpc.input.parse({ sessionId: ID, target: { kind: "text" }, continueFrom: { held: NEXT } })).toMatchObject({ continueFrom: { held: NEXT } });
    expect(dictationStartRpc.input.parse({ sessionId: ID, target: { kind: "text" }, continueFrom: { ref: "c".repeat(24) } })).toMatchObject({ continueFrom: { ref: "c".repeat(24) } });
    expect(() => dictationStartRpc.input.parse({ sessionId: ID, target: { kind: "text" }, continueFrom: { ref: "../x" } })).toThrow();
  });

  it("a held VoiceInput recording continued: one WAV of both parts, one transcript; the held one and its file go", async () => {
    const t = await voiceForm(60, ["ship it", "on Monday"]);
    expect(await t.sessions.start(ID, t.target, t.sink)).toEqual({ ok: true });
    const held = await record(t.sessions, ID, [1, 2], { hold: true });
    expect(held).toMatchObject({ state: "held", text: "ship it", durationMs: 1000 });
    expect(await t.sessions.start(NEXT, t.target, t.sink, { held: ID })).toEqual({ ok: true });
    // While it is continued, the held one is not listed for a device that starts again.
    expect(t.sessions.heldOf(AGENT_ID, "s")).toEqual([]);
    const done = await record(t.sessions, NEXT, [3]);
    expect(done).toMatchObject({ state: "done", text: "ship it on Monday", ref: { mimeType: "audio/wav", size: 44 + 48_000, durationMs: 1500, transcript: "ship it on Monday" } });
    const stored = await t.files.lookup(AGENT_ID, "s", done.ref!.id);
    const bytes = await readFile(stored!.path);
    expect([bytes[44], bytes[44 + 16_000], bytes[44 + 32_000]]).toEqual([1, 2, 3]);
    expect(await gone(t.files, held.ref!.id)).toBe(true);
    expect(t.sessions.heldOf(AGENT_ID, "s")).toEqual([]);
  });

  it("a continuation interrupted is held again, with both parts; the first held one is gone", async () => {
    const t = await voiceForm(60, ["one", "two"]);
    await t.sessions.start(ID, t.target, t.sink);
    const first = await record(t.sessions, ID, [1], { hold: true });
    await t.sessions.start(NEXT, t.target, t.sink, { held: ID });
    const again = await record(t.sessions, NEXT, [2], { hold: true });
    expect(again).toMatchObject({ state: "held", text: "one two", durationMs: 1000, ref: { durationMs: 1000 } });
    expect(t.sessions.heldOf(AGENT_ID, "s").map((entry) => entry.sessionId)).toEqual([NEXT]);
    expect(await gone(t.files, first.ref!.id)).toBe(true);
  });

  it("a continuation that brings nothing, fails or is cancelled leaves the held one as it was", async () => {
    const t = await voiceForm(60, ["one", "", ""]);
    await t.sessions.start(ID, t.target, t.sink);
    const held = await record(t.sessions, ID, [1], { hold: true });
    await t.sessions.start(NEXT, t.target, t.sink, { held: ID });
    t.sessions.finish(NEXT, -1);
    expect(await settled(t.sessions, NEXT)).toMatchObject({ state: "failed", reason: "empty" });
    expect(t.sessions.heldOf(AGENT_ID, "s").map((entry) => entry.sessionId)).toEqual([ID]);
    await t.sessions.start(THIRD, t.target, t.sink, { held: ID });
    t.sessions.cancel(THIRD);
    expect(t.sessions.heldOf(AGENT_ID, "s").map((entry) => entry.sessionId)).toEqual([ID]);
    expect(await t.files.lookup(AGENT_ID, "s", held.ref!.id)).not.toBeNull();
    // Still the user's to use.
    expect(await t.sessions.resolve(ID, true)).toEqual({ ok: true });
  });

  it("a held dictation is continued once at a time, by the same kind of field of the same form", async () => {
    const t = await voiceForm(60, ["one"]);
    await t.sessions.start(ID, t.target, t.sink);
    await record(t.sessions, ID, [1], { hold: true });
    expect(await t.sessions.start(NEXT, { kind: "text", place: PLACE }, undefined, { held: ID })).toMatchObject({ ok: false, reason: "no_session" });
    expect(await t.sessions.start(NEXT, t.target, t.sink, { held: THIRD })).toMatchObject({ ok: false, reason: "no_session" });
    expect(await t.sessions.start(NEXT, t.target, t.sink, { held: ID })).toEqual({ ok: true });
    expect(await t.sessions.start(THIRD, t.target, t.sink, { held: ID })).toMatchObject({ ok: false, reason: "busy" });
    // Nor resolved while it is continued.
    expect(await t.sessions.resolve(ID, false)).toMatchObject({ ok: false, reason: "busy" });
  });

  it("a recording in the field continued: a new file of both parts; the old one stays for the device to let go of", async () => {
    const t = await voiceForm(60, ["first", "second"]);
    await t.sessions.start(ID, t.target, t.sink);
    const first = await record(t.sessions, ID, [1, 1]);
    expect(first).toMatchObject({ state: "done", ref: { durationMs: 1000 } });
    expect(await t.sessions.start(NEXT, t.target, t.sink, { ref: first.ref!.id })).toEqual({ ok: true });
    const done = await record(t.sessions, NEXT, [2]);
    expect(done).toMatchObject({ state: "done", text: "first second", ref: { durationMs: 1500, transcript: "first second" } });
    expect(done.ref!.id).not.toBe(first.ref!.id);
    // The form still holds the old reference until the device writes the new one; it deletes the old one then.
    expect(await t.files.lookup(AGENT_ID, "s", first.ref!.id)).not.toBeNull();
  });

  it("the combined length is the form's maxSeconds: a recording at the limit is refused, the rest is cut", async () => {
    const t = await voiceForm(5, ["a", "b", "c"]);
    await t.sessions.start(ID, t.target, t.sink);
    const first = await record(t.sessions, ID, [1, 1, 1, 1, 1, 1, 1, 1]);
    expect(first.ref!.durationMs).toBe(4000);
    expect(await t.sessions.start(NEXT, t.target, t.sink, { ref: first.ref!.id })).toEqual({ ok: true });
    const done = await record(t.sessions, NEXT, [2, 2, 2, 2]);
    expect(done.ref).toMatchObject({ durationMs: 5000, size: 44 + 5 * PCM_BYTES_PER_SECOND });
    expect(await t.sessions.start(THIRD, t.target, t.sink, { ref: done.ref!.id })).toMatchObject({ ok: false, reason: "at_limit" });
  });

  it("refuses a recording it cannot continue: another form's, not a WAV of voice typing's format", async () => {
    const t = await voiceForm(60, []);
    expect(await t.sessions.start(ID, t.target, t.sink, { ref: "c".repeat(24) })).toMatchObject({ ok: false, reason: "not_stored" });
    const m4a = await t.files.saveFile({ agentId: AGENT_ID, surfaceId: "s", name: "voice.m4a", mimeType: "audio/mp4", size: 3, kind: "audio", durationMs: 1000 }, new Uint8Array(3), 1e9);
    expect(await t.sessions.start(ID, t.target, t.sink, { ref: m4a.id })).toMatchObject({ ok: false, reason: "not_stored" });
  });

  it("a held text dictation continued: the words heard so far and the new ones, as one text", async () => {
    const t = await voiceForm(60, ["ship it", "today"]);
    const text: DictationTarget = { kind: "text", place: { ...PLACE, path: "/note" } };
    await t.sessions.start(ID, text);
    expect(await record(t.sessions, ID, [1], { hold: true })).toMatchObject({ state: "held", text: "ship it" });
    await t.sessions.start(NEXT, text, undefined, { held: ID });
    expect(await record(t.sessions, NEXT, [1])).toMatchObject({ state: "done", text: "ship it today" });
    expect(t.sessions.heldOf(AGENT_ID, "s")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// The device

function fakeRecorder() {
  const data = new Set<(chunk: Uint8Array) => void>();
  const recorder: PcmRecorder = {
    permission: async () => true,
    start: async () => undefined,
    elapsedMs: () => 0,
    stop: async (): Promise<RecordedAudio> => ({ name: "voice.wav", mimeType: "audio/wav", size: 44, previewUri: null, durationMs: 0, read: async () => new Uint8Array(44) }),
    cancel: async () => undefined,
    onData: (listener) => {
      data.add(listener);
      return () => data.delete(listener);
    },
    onInterrupted: () => () => undefined,
  };
  return { recorder, speak: (bytes: number) => data.forEach((listener) => listener(new Uint8Array(bytes))) };
}

function device(options: { refuse?: string } = {}) {
  const calls: { name: string; input: unknown }[] = [];
  const transport: DictationTransport = {
    status: async () => ({ available: true }),
    start: async (input) => {
      calls.push({ name: "start", input });
      return options.refuse ? { ok: false, reason: options.refuse } : { ok: true };
    },
    chunk: async (bytes) => {
      decodeChunk(bytes);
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
  let mic = fakeRecorder();
  let time = 1_000_000;
  const adopted: AttachmentRef[] = [];
  const controller = new DictationController({
    createRecorder: () => {
      mic = fakeRecorder();
      return mic.recorder;
    },
    onBackground: () => () => undefined,
    adopt: (_key, ref) => adopted.push(ref),
    now: () => time,
  });
  const written: string[] = [];
  controller.bindWriter("field", "editor", (text) => {
    written.push(text);
    return true;
  });
  return { controller, transport, calls, adopted, written, mic: () => mic, tick: (ms: number) => (time += ms) };
}

const TEXT: DictationTarget = { kind: "text", place: { agentId: "agent", surfaceId: "form", path: "/note" } };
const VOICE: DictationTarget = { kind: "voice", agentId: "agent", surfaceId: "form", componentId: "memo", maxSeconds: 60, place: { agentId: "agent", surfaceId: "form", path: "/memo" } };
const STORED: AttachmentRef = { id: "c".repeat(24), name: "voice.wav", mimeType: "audio/wav", size: 44 + 64_000, kind: "audio", durationMs: 2000, transcript: "first" };

async function heldOn(t: ReturnType<typeof device>, key: string, target: DictationTarget, text: string, ref?: AttachmentRef) {
  await t.controller.start({ key, role: key === "field" ? "editor" : "voice", target, transport: t.transport, maxSeconds: 60 });
  const id = t.controller.sessionIdOf(key)!;
  await t.controller.interrupt(key);
  t.controller.onSnapshot(key, id, { state: "held", text, durationMs: 3000, ...(ref ? { ref } : {}) });
  return id;
}

describe("the device continues a recording", () => {
  it("a held dictation: the daemon side is told which one, the clock goes on from its length, the joined words go in once", async () => {
    const t = device();
    const heldId = await heldOn(t, "field", TEXT, "ship it");
    const view = await t.controller.continueHeld("field", { role: "editor", target: TEXT, transport: t.transport, maxSeconds: 300 });
    expect(view.phase).toBe("listening");
    const id = t.controller.sessionIdOf("field")!;
    expect(id).not.toBe(heldId);
    expect(t.calls.filter((call) => call.name === "start").at(-1)?.input).toEqual({ sessionId: id, target: TEXT, continueFrom: { held: heldId } });
    t.tick(2000);
    expect(t.controller.elapsedMs("field")).toBe(5000);
    await t.controller.stop("field");
    t.controller.onSnapshot("field", id, { state: "done", text: "ship it today" });
    expect(t.written).toEqual(["ship it today"]);
    // The held one was replaced on the daemon side: it is not resolved from here.
    expect(t.calls.filter((call) => call.name === "resolve")).toEqual([]);
  });

  it("a continuation that cannot start or fails shows the held recording again, with why", async () => {
    const ok = device();
    const held = await heldOn(ok, "field", TEXT, "ship it");
    const refusing = device({ refuse: "microphone" }).transport;
    const view = await ok.controller.continueHeld("field", { role: "editor", target: TEXT, transport: refusing, maxSeconds: 300 });
    expect(view).toMatchObject({ phase: "held", text: "ship it", heldMs: 3000, problem: { reason: "microphone" } });
    // Its choices still act on the held one.
    ok.controller.useHeld("field");
    expect(ok.written).toEqual(["ship it"]);
    expect(ok.calls.filter((call) => call.name === "resolve")).toEqual([{ name: "resolve", input: { sessionId: held, use: true } }]);
  });

  it("a continuation cancelled shows the held recording again", async () => {
    const t = device();
    await heldOn(t, "field", TEXT, "ship it");
    await t.controller.continueHeld("field", { role: "editor", target: TEXT, transport: t.transport, maxSeconds: 300 });
    await t.controller.cancel("field");
    expect(t.controller.viewOf("field")).toMatchObject({ phase: "held", text: "ship it" });
  });

  it("a recording in the field: the daemon side is told which one, the clock counts it, and the combined one goes to the field", async () => {
    const t = device();
    await t.controller.start({ key: "memo", role: "voice", target: VOICE, transport: t.transport, maxSeconds: 60, append: STORED, keep: () => undefined });
    const id = t.controller.sessionIdOf("memo")!;
    expect(t.calls.find((call) => call.name === "start")?.input).toEqual({ sessionId: id, target: VOICE, continueFrom: { ref: STORED.id } });
    expect(t.controller.elapsedMs("memo")).toBe(2000);
    // The clock stops it at the field's length, the recording so far counted.
    t.tick(58_000);
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 300));
    expect(t.controller.viewOf("memo").phase).not.toBe("listening");
    const combined = { ...STORED, id: "d".repeat(24), durationMs: 60_000 };
    t.controller.onSnapshot("memo", id, { state: "done", text: "first second", ref: combined });
    expect(t.adopted).toEqual([combined]);
  });
});
