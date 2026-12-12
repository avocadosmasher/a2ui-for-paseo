/**
 * A `VoiceInput` records 16 kHz PCM and the daemon side writes the WAV, also when voice typing is
 * off: the device streams the same chunks through `dictation.*`, but asks for no words
 * (`transcribe: false`), and the daemon side then starts no speech recognition (Paseo's dictation
 * is never opened). So one recorder per platform (the phone's `ExpoTwoWayAudio`, the desktop's Web
 * Audio), "Continue recording" in both modes, and a held recording kept on the daemon (listed for a
 * device that started again) in both modes. With voice typing on but Paseo's dictation unable to
 * start, the recording goes on without words and the device is told why.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dictationLine } from "../client/components/dictation-logic";
import type { PcmRecorder, RecordedAudio } from "../client/media/types";
import { DictationController, type DictationTransport } from "../client/state/dictation";
import { AttachmentStore } from "../server/attachments/store";
import { recordingSink } from "../server/dictation/recordings";
import { DictationSessions } from "../server/dictation/sessions";
import { DictationFailure, type DictationEngine } from "../server/dictation/engine";
import { PASEO_CATALOG_ID, VOICE_INPUT } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { MAX_VOICE_SECONDS, encodeChunk, voiceRefusal } from "../shared/attachments";
import type { DictationProblem, DictationSnapshot, DictationTarget } from "../shared/dictation";
import { dictationStartRpc } from "../shared/protocol/dictation";
import { PCM_BYTES_PER_SECOND } from "../shared/pcm";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const ID = "0123456789abcdef01234567";
const NEXT = "fedcba9876543210fedcba98";
let root = "";
let clock = Date.parse("2026-12-12T09:00:00Z");
const now = () => clock;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-wav-"));
  clock = Date.parse("2026-12-12T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function engine(options: { refuse?: DictationProblem } = {}) {
  const opened: string[] = [];
  const recognizer: DictationEngine = {
    availability: async () => ({ available: true }),
    open: async (id) => {
      opened.push(id);
      if (options.refuse) throw new DictationFailure(options.refuse);
      return { send() {}, finish: async () => "spoken words", cancel() {} };
    },
    close() {},
  };
  return { recognizer, opened };
}

async function form(enabled: boolean, options: { refuse?: DictationProblem } = {}) {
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
  const speech = engine(options);
  const sessions = new DictationSessions(speech.recognizer, () => enabled, { now });
  const sink = recordingSink(app.store, fake.paseo, files);
  const target = (transcribe: boolean): DictationTarget => ({ kind: "voice", agentId: AGENT_ID, surfaceId: "s", componentId: "memo", maxSeconds: 120, transcribe, place: { agentId: AGENT_ID, surfaceId: "s", path: "/memo" } });
  return { files, sessions, sink, target, opened: speech.opened };
}

async function settled(sessions: DictationSessions, id: string): Promise<DictationSnapshot> {
  for (let i = 0; i < 200; i += 1) {
    let last: DictationSnapshot | undefined;
    sessions.watch(id, (snapshot) => (last = snapshot))();
    if (last && (last.state === "done" || last.state === "failed" || last.state === "held")) return last;
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 5));
  }
  throw new Error("The dictation did not end.");
}

function send(sessions: DictationSessions, id: string, fills: number[], hold = false): void {
  fills.forEach((fill, seq) => sessions.chunk(encodeChunk(id, seq, new Uint8Array(PCM_BYTES_PER_SECOND / 2).fill(fill))));
  sessions.finish(id, fills.length - 1, hold);
}

describe("a VoiceInput recording without speech recognition", () => {
  it("the request says whether words are wanted (an older device asks for them)", () => {
    const target = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "m", maxSeconds: 60 };
    expect(dictationStartRpc.input.parse({ sessionId: ID, target: { ...target, transcribe: false } }).target).toMatchObject({ transcribe: false });
    expect(dictationStartRpc.input.parse({ sessionId: ID, target }).target).not.toHaveProperty("transcribe");
  });

  it("with voice typing off: the WAV is written from the chunks, Paseo's dictation is never opened, no transcript, no note", async () => {
    const t = await form(false);
    expect(await t.sessions.start(ID, t.target(false), t.sink)).toEqual({ ok: true });
    send(t.sessions, ID, [1, 2]);
    const done = await settled(t.sessions, ID);
    expect(done).toMatchObject({ state: "done", text: "", ref: { mimeType: "audio/wav", size: 44 + 32_000, durationMs: 1000 } });
    expect(done.ref!.transcript).toBeUndefined();
    expect(done.reason).toBeUndefined();
    expect(t.opened).toEqual([]);
    const stored = await t.files.lookup(AGENT_ID, "s", done.ref!.id);
    const bytes = await readFile(stored!.path);
    expect([bytes[44], bytes[44 + 16_000]]).toEqual([1, 2]);
  });

  it("a device that asks for words while the setting is off records without them; a text field is still refused", async () => {
    const t = await form(false);
    expect(await t.sessions.start(ID, t.target(true), t.sink)).toEqual({ ok: true });
    expect(t.opened).toEqual([]);
    expect(await t.sessions.start(NEXT, { kind: "text" })).toMatchObject({ ok: false, reason: "disabled" });
  });

  it("with voice typing on, a recording that asks for no words opens no speech recognition", async () => {
    const t = await form(true);
    expect(await t.sessions.start(ID, t.target(false), t.sink)).toEqual({ ok: true });
    expect(t.opened).toEqual([]);
  });

  it("when Paseo's dictation cannot start, the recording goes on without words and says why, at once and at the end", async () => {
    const t = await form(true, { refuse: { reason: "models_missing", detail: "sense-voice" } });
    expect(await t.sessions.start(ID, t.target(true), t.sink)).toEqual({ ok: true, reason: "models_missing", detail: "sense-voice" });
    send(t.sessions, ID, [1]);
    expect(await settled(t.sessions, ID)).toMatchObject({ state: "done", reason: "no_transcript", detail: "sense-voice", ref: { durationMs: 500 } });
  });

  it("an interrupted recording is held on the daemon side in both modes, listed for a device that started again", async () => {
    const t = await form(false);
    await t.sessions.start(ID, t.target(false), t.sink);
    send(t.sessions, ID, [1], true);
    const held = await settled(t.sessions, ID);
    expect(held).toMatchObject({ state: "held", text: "", durationMs: 500, ref: { mimeType: "audio/wav" } });
    expect(t.sessions.heldOf(AGENT_ID, "s")).toMatchObject([{ sessionId: ID, kind: "voice", path: "/memo" }]);
  });

  it("is continued in both modes: one WAV; a part without speech recognition adds no words", async () => {
    const t = await form(true);
    await t.sessions.start(ID, t.target(true), t.sink);
    send(t.sessions, ID, [1]);
    const first = await settled(t.sessions, ID);
    expect(first.ref!.transcript).toBe("spoken words");
    expect(await t.sessions.start(NEXT, t.target(false), t.sink, { ref: first.ref!.id })).toEqual({ ok: true });
    send(t.sessions, NEXT, [2]);
    expect(await settled(t.sessions, NEXT)).toMatchObject({ state: "done", ref: { durationMs: 1000, size: 44 + 32_000, transcript: "spoken words" } });
  });

  it("the longest a field allows (600 s) is 19.2 MB of WAV: under the 25 MB a recording may have", () => {
    const size = 44 + MAX_VOICE_SECONDS * PCM_BYTES_PER_SECOND;
    expect(size).toBe(19_200_044);
    expect(voiceRefusal({ mimeType: "audio/wav", size })).toBeNull();
  });
});

describe("the device", () => {
  it("a recording without words says Recording and Saving, not Listening and Recognizing", () => {
    const listening = { phase: "listening" as const, partial: "", text: null, problem: null };
    expect(dictationLine(listening, 4200, 120, { recordOnly: true })).toEqual({ message: { key: "voice.clock", values: { clock: "0:04 / 2:00" } }, danger: false });
    expect(dictationLine({ ...listening, phase: "transcribing" }, 0, 120, { recordOnly: true })).toEqual({ message: { key: "voice.saving" }, danger: false });
    expect(dictationLine(listening, 4200, 120)?.message.key).toBe("voiceTyping.listening");
  });

  function recorder(): PcmRecorder {
    return {
      permission: async () => true,
      start: async () => undefined,
      elapsedMs: () => 0,
      stop: async (): Promise<RecordedAudio> => ({ name: "voice.wav", mimeType: "audio/wav", size: 44, previewUri: null, durationMs: 0, read: async () => new Uint8Array(44) }),
      cancel: async () => undefined,
      onData: () => () => undefined,
      onInterrupted: () => () => undefined,
    };
  }

  it("is told when the words will not come (the recording goes on), as a note of the recording under way", async () => {
    const transport: DictationTransport = {
      status: async () => ({ available: true }),
      start: async () => ({ ok: true, reason: "models_missing", detail: "sense-voice" }),
      chunk: async () => ({ ok: true }),
      finish: async () => ({ ok: true }),
      cancel: async () => ({ ok: true }),
      resolve: async () => ({ ok: true }),
      held: async () => ({ held: [] }),
    };
    const controller = new DictationController({ createRecorder: recorder, onBackground: () => () => undefined, adopt: () => undefined });
    const target: DictationTarget = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "m", maxSeconds: 60, transcribe: true };
    const view = await controller.start({ key: "memo", role: "voice", target, transport, maxSeconds: 60, keep: () => undefined });
    expect(view).toMatchObject({ phase: "listening", note: { reason: "models_missing", detail: "sense-voice" } });
  });
});
