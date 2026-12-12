/**
 * The pure parts of voice typing: where a transcript goes in a text (`insertTranscript`), the
 * states of one dictation as a device sees it (`dictationStep`, `fromSnapshot`), and how the
 * device sends its chunks (`ChunkSender`: one request at a time, in order, a backlog joined).
 */
import { describe, expect, it } from "vitest";
import { ChunkSender } from "../client/state/dictation-send";
import {
  DICTATION_IDLE,
  dictationStep,
  fromSnapshot,
  insertTranscript,
  isActive,
  newSessionId,
  type DictationView,
} from "../shared/dictation";

describe("a transcript goes in at the caret", () => {
  it("fills an empty field", () => {
    expect(insertTranscript("", null, "Hello there.", false)).toEqual({ text: "Hello there.", caret: 12 });
  });

  it("is appended, with a space, when no caret is known", () => {
    expect(insertTranscript("Ship it", null, "on Monday", false)).toEqual({ text: "Ship it on Monday", caret: 17 });
  });

  it("goes in at the caret with a space on both sides where words meet", () => {
    expect(insertTranscript("Ship it Monday", { start: 8, end: 8 }, "next", false)).toEqual({ text: "Ship it next Monday", caret: 13 });
    expect(insertTranscript("Shipit", { start: 4, end: 4 }, "big", false)).toEqual({ text: "Ship big it", caret: 9 });
  });

  it("replaces the selected text", () => {
    expect(insertTranscript("Ship it Monday", { start: 8, end: 14 }, "Friday", false)).toEqual({ text: "Ship it Friday", caret: 14 });
  });

  it("adds no space before punctuation or after an opening bracket", () => {
    expect(insertTranscript("Done", null, ", thanks", false).text).toBe("Done, thanks");
    expect(insertTranscript("Note ()", { start: 6, end: 6 }, "draft", false).text).toBe("Note (draft)");
    expect(insertTranscript("Text.", { start: 4, end: 4 }, "more", false).text).toBe("Text more.");
  });

  it("separates Korean words with a space, and Chinese or Japanese not at all", () => {
    expect(insertTranscript("회의는", null, "월요일에 합니다", false).text).toBe("회의는 월요일에 합니다");
    expect(insertTranscript("会議は", null, "月曜日です", false).text).toBe("会議は月曜日です");
  });

  it("trims the transcript, and an empty one changes nothing", () => {
    expect(insertTranscript("Keep", { start: 2, end: 2 }, "   ", false)).toEqual({ text: "Keep", caret: 2 });
    expect(insertTranscript("Keep", null, "  more  ", false).text).toBe("Keep more");
  });

  it("keeps a one-line value on one line", () => {
    expect(insertTranscript("A", null, "first line\n\nsecond line", true).text).toBe("A first line second line");
    expect(insertTranscript("A", null, "first line\nsecond line", false).text).toBe("A first line\nsecond line");
  });

  it("clamps a caret that is out of the text (the text changed meanwhile)", () => {
    expect(insertTranscript("Short", { start: 40, end: 50 }, "text", false)).toEqual({ text: "Short text", caret: 10 });
    expect(insertTranscript("Short", { start: 3, end: 1 }, "X", false).text).toBe("S X rt");
  });

  it("does not add a space after a space or a line break", () => {
    expect(insertTranscript("Line\n", null, "next", false).text).toBe("Line\nnext");
    expect(insertTranscript("End ", null, "more", false).text).toBe("End more");
  });
});

describe("one dictation, as the device sees it", () => {
  const run = (...events: Parameters<typeof dictationStep>[1][]): DictationView => events.reduce(dictationStep, DICTATION_IDLE);

  it("starts, listens, shows what was heard, stops, transcribes and ends with the text", () => {
    const starting = run({ type: "start" });
    expect(starting.phase).toBe("starting");
    const listening = dictationStep(starting, { type: "started" });
    expect(listening.phase).toBe("listening");
    const heard = dictationStep(listening, { type: "partial", text: "Hello" });
    expect(heard).toMatchObject({ phase: "listening", partial: "Hello" });
    const stopping = dictationStep(heard, { type: "stop" });
    expect(stopping.phase).toBe("stopping");
    const transcribing = dictationStep(stopping, { type: "sent" });
    expect(transcribing.phase).toBe("transcribing");
    const done = dictationStep(transcribing, { type: "final", text: "Hello world." });
    expect(done).toMatchObject({ phase: "done", text: "Hello world.", problem: null });
    expect(isActive(done)).toBe(false);
    expect(isActive(transcribing)).toBe(true);
  });

  it("a refusal or an error ends it with the reason", () => {
    expect(run({ type: "start" }, { type: "refused", problem: { reason: "models_missing", detail: "sense-voice-int8" } })).toMatchObject({
      phase: "failed",
      problem: { reason: "models_missing", detail: "sense-voice-int8" },
    });
    expect(run({ type: "start" }, { type: "started" }, { type: "error", problem: { reason: "failed" } }).phase).toBe("failed");
  });

  it("ignores what comes after the end, and events out of place", () => {
    const done = run({ type: "start" }, { type: "started" }, { type: "stop" }, { type: "sent" }, { type: "final", text: "A" });
    expect(dictationStep(done, { type: "partial", text: "B" })).toBe(done);
    expect(dictationStep(done, { type: "error", problem: { reason: "failed" } })).toBe(done);
    expect(dictationStep(DICTATION_IDLE, { type: "started" })).toBe(DICTATION_IDLE);
    expect(dictationStep(DICTATION_IDLE, { type: "sent" })).toBe(DICTATION_IDLE);
  });

  it("a stop before the microphone started cancels", () => {
    expect(run({ type: "start" }, { type: "stop" }).phase).toBe("cancelled");
    expect(run({ type: "start" }, { type: "started" }, { type: "cancel" }).phase).toBe("cancelled");
  });

  it("the daemon's word counts: its final ends the dictation even while this device still sends", () => {
    const listening = run({ type: "start" }, { type: "started" });
    expect(dictationStep(listening, { type: "final", text: "cut at the limit" })).toMatchObject({ phase: "done", text: "cut at the limit" });
  });

  it("reads the daemon's snapshots", () => {
    const listening = run({ type: "start" }, { type: "started" });
    expect(fromSnapshot(listening, { state: "listening", text: "so far" })).toMatchObject({ phase: "listening", partial: "so far" });
    expect(fromSnapshot(listening, { state: "done", text: "all" })).toMatchObject({ phase: "done", text: "all" });
    expect(fromSnapshot(listening, { state: "failed", text: "", reason: "unavailable", detail: "off" })).toMatchObject({ phase: "failed", problem: { reason: "unavailable", detail: "off" } });
    const ref = { id: "0123456789abcdef01234567", name: "voice.wav", mimeType: "audio/wav", size: 44, kind: "audio" as const, durationMs: 0 };
    expect(fromSnapshot(listening, { state: "done", text: "said", ref, reason: "no_transcript" })).toMatchObject({ phase: "done", ref, note: { reason: "no_transcript" } });
  });

  it("session ids are 24 hex digits, like attachment ids, and differ", () => {
    const a = newSessionId();
    expect(a).toMatch(/^[0-9a-f]{24}$/);
    expect(newSessionId()).not.toBe(a);
  });
});

describe("sending the chunks", () => {
  function recorder(answers: ((seq: number) => Promise<boolean>) | null = null) {
    const sent: { seq: number; bytes: number[] }[] = [];
    const pending: (() => void)[] = [];
    const sender = new ChunkSender(
      (seq, bytes) => {
        sent.push({ seq, bytes: [...bytes] });
        if (answers) return answers(seq);
        return new Promise<boolean>((resolve) => pending.push(() => resolve(true)));
      },
      { maxBatchBytes: 4, wait: () => Promise.resolve() },
    );
    const release = async () => {
      while (pending.length) {
        pending.shift()!();
        await Promise.resolve();
        await Promise.resolve();
      }
    };
    return { sent, sender, release };
  }

  it("sends one chunk at a time, in order, numbered from 0", async () => {
    const { sent, sender, release } = recorder();
    sender.push(new Uint8Array([1, 2]));
    expect(sent).toEqual([{ seq: 0, bytes: [1, 2] }]);
    sender.push(new Uint8Array([3, 4]));
    expect(sent.length).toBe(1);
    const drained = sender.drain();
    await release();
    expect(await drained).toBe(1);
    expect(sent).toEqual([
      { seq: 0, bytes: [1, 2] },
      { seq: 1, bytes: [3, 4] },
    ]);
  });

  it("joins a backlog into one request, up to the batch size", async () => {
    const { sent, sender, release } = recorder();
    sender.push(new Uint8Array([1, 2]));
    sender.push(new Uint8Array([3, 4]));
    sender.push(new Uint8Array([5, 6]));
    sender.push(new Uint8Array([7, 8]));
    const drained = sender.drain();
    await release();
    expect(await drained).toBe(2);
    expect(sent.map((entry) => entry.bytes)).toEqual([[1, 2], [3, 4, 5, 6], [7, 8]]);
  });

  it("drains at once when nothing was sent: no chunk is -1", async () => {
    const { sender } = recorder();
    expect(await sender.drain()).toBe(-1);
  });

  it("stops at the first refused chunk and reports it", async () => {
    const { sent, sender } = recorder(async (seq) => seq === 0);
    sender.push(new Uint8Array([1, 2]));
    sender.push(new Uint8Array([3, 4]));
    await expect(sender.drain()).rejects.toThrow();
    sender.push(new Uint8Array([5, 6]));
    expect(sent.length).toBe(2);
    expect(sender.failed).not.toBeNull();
  });

  it("a send that throws is a failure too, after three tries", async () => {
    let tries = 0;
    const { sender } = recorder(() => {
      tries += 1;
      return Promise.reject(new Error("offline"));
    });
    sender.push(new Uint8Array([1, 2]));
    await expect(sender.drain()).rejects.toThrow("offline");
    expect(tries).toBe(3);
  });

  it("retries a chunk that could not be sent, with a growing pause, like an upload's chunk", async () => {
    const pauses: number[] = [];
    let tries = 0;
    const sent: number[] = [];
    const sender = new ChunkSender(
      async (seq) => {
        tries += 1;
        if (seq === 0 && tries < 3) throw new Error("connection lost");
        sent.push(seq);
        return true;
      },
      { maxBatchBytes: 4, wait: async (ms) => void pauses.push(ms) },
    );
    sender.push(new Uint8Array([1, 2]));
    sender.push(new Uint8Array([3, 4]));
    expect(await sender.drain()).toBe(1);
    expect(sent).toEqual([0, 1]);
    expect(pauses).toEqual([500, 1000]);
  });

  it("a refused chunk is not retried, and the failure is told at once with the daemon side's reason", async () => {
    const failures: unknown[] = [];
    let tries = 0;
    const sender = new ChunkSender(
      async () => {
        tries += 1;
        return { ok: false, reason: "no_session", detail: "gone" };
      },
      { maxBatchBytes: 4, wait: () => Promise.resolve(), onFail: (error) => failures.push(error.problem) },
    );
    sender.push(new Uint8Array([1, 2]));
    await expect(sender.drain()).rejects.toThrow();
    expect(tries).toBe(1);
    expect(failures).toEqual([{ reason: "no_session", detail: "gone" }]);
  });
});
