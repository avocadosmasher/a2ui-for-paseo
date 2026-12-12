/**
 * The dictations the devices run, on the plugin's server. A device starts one with an id it
 * chose (`dictation.start`), sends its 16 kHz PCM in numbered chunks (`dictation.chunk`), and
 * ends it (`dictation.finish`); what was heard comes back through the subscription
 * `dictation.events` as snapshots (`watch`), whole each time, so a device that subscribes again
 * after a reconnect simply gets the latest.
 *
 * Text fields: the chunks go to the recognizer and are not kept. A `VoiceInput` recording: the
 * chunks are also kept in memory and, at the end, saved as one WAV file with the transcript in
 * the attachment store (`./recordings.ts`); if the recognizer fails, the recording is still
 * saved, without words, and the snapshot says why (`no_transcript`).
 *
 * Limits: a dictation that hears nothing from its device for `idleMs` is stopped (the device
 * went away); a result is kept for `retainMs` for a device that subscribes again; audio beyond
 * the dictation's length (plus 2 s for chunks in flight) is dropped, and a recording is saved at
 * most as long as the form's own `VoiceInput.maxSeconds` (the daemon side reads it, never the
 * device's word); a recognizer that does not answer `finishTimeoutMs` after the finish ends the
 * dictation (a recording is saved without words), and the sweep reclaims one stuck longer; at
 * most `maxSessions` dictations run at once, `maxPerForm` for one form.
 *
 * The device's numbers are not trusted to bound work: a chunk sent again (a retry after a lost
 * answer) is taken once, a gap is refused, and the end is built from the chunks received.
 */
import { decodeChunk, type AttachmentRef } from "../../shared/attachments";
import type { DictationProblem, DictationSnapshot, DictationTarget } from "../../shared/dictation";
import { PCM_BYTES_PER_SECOND, pcmDurationMs, pcmToWav } from "../../shared/pcm";
import { MAX_CHUNK_SEQ } from "../../shared/protocol/dictation";
import { DictationFailure, problemOf, type DictationAvailability, type DictationEngine, type DictationStream } from "./engine";

export type VoiceTarget = Extract<DictationTarget, { kind: "voice" }>;

/** Whether a form takes a recording now, and how long it may be (the form's `VoiceInput.maxSeconds`). */
export type RecordingCheck = { ok: true; maxSeconds: number } | { ok: false; problem: DictationProblem };

/** Where a `VoiceInput` recording goes: the form's attachment store. */
export interface RecordingSink {
  /** Whether the form and the field take a recording now, and its length there. */
  check(target: VoiceTarget): Promise<RecordingCheck>;
  save(target: VoiceTarget, wav: Uint8Array, durationMs: number, transcript: string | null): Promise<AttachmentRef>;
}

export interface SessionResult {
  ok: boolean;
  reason?: string;
  detail?: string;
}

export const DICTATION_IDLE_MS = 60_000;
export const DICTATION_RETAIN_MS = 10 * 60_000;
/** The longest dictation into a text field. */
export const MAX_TEXT_DICTATION_SECONDS = 300;
/** How long the recognizer may take for the final text after the device finished. */
export const DICTATION_FINISH_TIMEOUT_MS = 60_000;
/** Dictations running at once, all devices together, and for one form. */
export const MAX_DICTATIONS = 8;
export const MAX_DICTATIONS_PER_FORM = 2;
const SLACK_BYTES = 2 * PCM_BYTES_PER_SECOND;

interface Session {
  id: string;
  target: DictationTarget;
  sink: RecordingSink | null;
  stream: DictationStream | null;
  snapshot: DictationSnapshot;
  /** Kept audio of a recording, by `seq` (received in order). */
  audio: Map<number, Uint8Array> | null;
  bytes: number;
  maxBytes: number;
  /** The longest recording saved (the form's `maxSeconds`), in bytes of PCM. */
  keepBytes: number;
  /** The last chunk received (-1: none), and the last one handed to the recognizer. */
  lastSeq: number;
  lastForwarded: number;
  /** When `finish` came; the finish timeout and the sweep count from it. */
  finishingAt: number | null;
  finishTimer: ReturnType<typeof setTimeout> | null;
  /** The recognizer gave up (a recording goes on without it). */
  failure: DictationProblem | null;
  finishing: boolean;
  lastActivity: number;
  endedAt: number | null;
  listeners: Set<(snapshot: DictationSnapshot) => void>;
}

const NO_SESSION: DictationSnapshot = { state: "failed", text: "", reason: "no_session" };

export class DictationSessions {
  private readonly sessions = new Map<string, Session>();
  private readonly now: () => number;
  private readonly idleMs: number;
  private readonly retainMs: number;
  private readonly maxTextSeconds: number;
  private readonly finishTimeoutMs: number;
  private readonly maxSessions: number;
  private readonly maxPerForm: number;

  constructor(
    private readonly engine: DictationEngine,
    private readonly enabled: () => boolean,
    options: { now?: () => number; idleMs?: number; retainMs?: number; maxTextSeconds?: number; finishTimeoutMs?: number; maxSessions?: number; maxPerForm?: number } = {},
  ) {
    this.now = options.now ?? Date.now;
    this.idleMs = options.idleMs ?? DICTATION_IDLE_MS;
    this.retainMs = options.retainMs ?? DICTATION_RETAIN_MS;
    this.maxTextSeconds = options.maxTextSeconds ?? MAX_TEXT_DICTATION_SECONDS;
    this.finishTimeoutMs = options.finishTimeoutMs ?? DICTATION_FINISH_TIMEOUT_MS;
    this.maxSessions = options.maxSessions ?? MAX_DICTATIONS;
    this.maxPerForm = options.maxPerForm ?? MAX_DICTATIONS_PER_FORM;
  }

  async availability(): Promise<DictationAvailability> {
    if (!this.enabled()) return { available: false, reason: "disabled" };
    try {
      return await this.engine.availability();
    } catch (error) {
      const problem = problemOf(error, "unavailable");
      return { available: false, reason: problem.reason, ...(problem.detail ? { detail: problem.detail } : {}) };
    }
  }

  async start(id: string, target: DictationTarget, sink?: RecordingSink): Promise<SessionResult> {
    if (!this.enabled()) return { ok: false, reason: "disabled" };
    if (this.sessions.has(id)) return { ok: false, reason: "busy", detail: "This dictation id is in use." };
    const full = this.full(target);
    if (full) return { ok: false, reason: "busy", detail: full };
    let seconds = this.maxTextSeconds;
    if (target.kind === "voice") {
      if (!sink) return { ok: false, reason: "not_stored", detail: "Recordings cannot be stored here." };
      const checked = await sink.check(target);
      if (!checked.ok) return refusal(checked.problem);
      // The form's own length, not the one the device named.
      seconds = checked.maxSeconds;
      const fullNow = this.full(target);
      if (fullNow) return { ok: false, reason: "busy", detail: fullNow };
    }
    const session: Session = {
      id,
      target,
      sink: sink ?? null,
      stream: null,
      snapshot: { state: "listening", text: "" },
      audio: target.kind === "voice" ? new Map() : null,
      bytes: 0,
      maxBytes: seconds * PCM_BYTES_PER_SECOND + SLACK_BYTES,
      keepBytes: seconds * PCM_BYTES_PER_SECOND,
      lastSeq: -1,
      lastForwarded: -1,
      finishingAt: null,
      finishTimer: null,
      failure: null,
      finishing: false,
      lastActivity: this.now(),
      endedAt: null,
      listeners: new Set(),
    };
    this.sessions.set(id, session);
    try {
      session.stream = await this.engine.open(id, {
        partial: (text) => this.heard(session, text),
        error: (problem) => this.recognizerFailed(session, problem),
      });
    } catch (error) {
      this.sessions.delete(id);
      return refusal(problemOf(error, "unavailable"));
    }
    if (this.sessions.get(id) !== session) {
      // Cancelled while it started.
      session.stream.cancel();
      return { ok: false, reason: "no_session" };
    }
    return { ok: true };
  }

  chunk(bytes: Uint8Array): SessionResult {
    const frame = decodeChunk(bytes);
    const session = frame ? this.sessions.get(frame.id) : undefined;
    if (!frame || !session || session.endedAt !== null) return { ok: false, reason: "no_session" };
    if (session.finishing) return { ok: false, reason: "no_session", detail: "This dictation has ended." };
    if (session.snapshot.state === "failed") return { ok: false, reason: session.snapshot.reason ?? "failed" };
    session.lastActivity = this.now();
    // The same chunk again: the device retried after a lost answer; it was taken already.
    if (frame.index <= session.lastSeq) return { ok: true };
    if (frame.index !== session.lastSeq + 1) return { ok: false, reason: "failed", detail: `Expected chunk ${session.lastSeq + 1}, got ${frame.index}.` };
    session.lastSeq = frame.index;
    if (session.bytes + frame.payload.length > session.maxBytes) return { ok: true };
    session.bytes += frame.payload.length;
    const payload = frame.payload.slice();
    session.audio?.set(frame.index, payload);
    if (session.failure === null && session.stream) {
      session.stream.send(frame.index, payload);
      session.lastForwarded = frame.index;
    }
    return { ok: true };
  }

  /** No chunk after `finalSeq` (-1: none was sent). The result follows as a snapshot. */
  finish(id: string, finalSeq: number): SessionResult {
    const session = this.sessions.get(id);
    if (!session || session.endedAt !== null) return { ok: false, reason: "no_session" };
    if (session.snapshot.state === "failed") return { ok: false, reason: session.snapshot.reason ?? "failed" };
    if (!Number.isInteger(finalSeq) || finalSeq < -1 || finalSeq > MAX_CHUNK_SEQ) return { ok: false, reason: "failed", detail: "No such chunk number." };
    if (session.finishing) return { ok: true };
    session.finishing = true;
    session.lastActivity = this.now();
    session.finishingAt = this.now();
    this.publish(session, { state: "transcribing", text: session.snapshot.text });
    void this.complete(session, finalSeq);
    return { ok: true };
  }

  cancel(id: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    session.audio = null;
    session.listeners.clear();
    this.clearTimer(session);
    if (session.endedAt === null) attempt(() => session.stream?.cancel());
  }

  /** Sends the dictation's snapshot now and on every change; returns the unsubscribe function. */
  watch(id: string, listener: (snapshot: DictationSnapshot) => void): () => void {
    const session = this.sessions.get(id);
    if (!session) {
      listener(NO_SESSION);
      return () => undefined;
    }
    session.listeners.add(listener);
    listener(session.snapshot);
    return () => session.listeners.delete(listener);
  }

  /** Stops dictations whose device went silent and forgets old results. */
  sweep(): void {
    const now = this.now();
    for (const session of [...this.sessions.values()]) {
      if (session.endedAt !== null) {
        if (now - session.endedAt > this.retainMs) this.sessions.delete(session.id);
      } else if (session.finishing) {
        // The finish timeout ends a recognizer that does not answer; this reclaims one stuck
        // beyond it (saving the recording, say, never came back).
        if (now - (session.finishingAt ?? session.lastActivity) > 2 * this.finishTimeoutMs) {
          attempt(() => session.stream?.cancel());
          this.end(session, failed({ reason: "failed", detail: "The dictation did not finish." }));
        }
      } else if (now - session.lastActivity > this.idleMs) {
        attempt(() => session.stream?.cancel());
        this.end(session, NO_SESSION);
      }
    }
  }

  dispose(): void {
    for (const session of this.sessions.values()) {
      this.clearTimer(session);
      if (session.endedAt === null) attempt(() => session.stream?.cancel());
    }
    this.sessions.clear();
  }

  /** Why no other dictation may start now (too many run), or null. */
  private full(target: DictationTarget): string | null {
    const running = [...this.sessions.values()].filter((session) => session.endedAt === null);
    if (running.length >= this.maxSessions) return "Too many voice typing sessions are running; finish one first.";
    if (target.kind === "voice") {
      const sameForm = running.filter((session) => session.target.kind === "voice" && session.target.agentId === target.agentId && session.target.surfaceId === target.surfaceId);
      if (sameForm.length >= this.maxPerForm) return "This form is already recording; finish that recording first.";
    }
    return null;
  }

  private clearTimer(session: Session): void {
    if (session.finishTimer !== null) clearTimeout(session.finishTimer);
    session.finishTimer = null;
  }

  /** The recognizer's final text, or a `DictationFailure` when it does not answer in time. */
  private finalText(session: Session, stream: DictationStream, finalSeq: number): Promise<string> {
    const seconds = Math.round(this.finishTimeoutMs / 1000);
    return new Promise<string>((resolve, reject) => {
      session.finishTimer = setTimeout(() => {
        session.finishTimer = null;
        attempt(() => stream.cancel());
        reject(new DictationFailure({ reason: "failed", detail: `Speech recognition did not answer within ${seconds} s.` }));
      }, this.finishTimeoutMs);
      stream.finish(finalSeq).then(resolve, reject);
    }).finally(() => this.clearTimer(session));
  }

  private heard(session: Session, text: string): void {
    if (session.endedAt !== null || session.snapshot.state === "failed" || session.failure !== null) return;
    if (text === session.snapshot.text) return;
    this.publish(session, { state: session.snapshot.state === "transcribing" ? "transcribing" : "listening", text });
  }

  private recognizerFailed(session: Session, problem: DictationProblem): void {
    if (session.endedAt !== null || session.failure !== null) return;
    session.failure = problem;
    attempt(() => session.stream?.cancel());
    // A recording goes on without words; typing has nothing left to wait for.
    if (session.target.kind === "text") this.end(session, failed(problem));
  }

  private async complete(session: Session, finalSeq: number): Promise<void> {
    let text: string | null = null;
    // The last chunk the recognizer was given, never more than the device says it sent.
    const lastForwarded = Math.min(finalSeq, session.lastForwarded);
    if (session.failure === null && session.stream) {
      if (lastForwarded < 0) {
        attempt(() => session.stream?.cancel());
        text = "";
      } else {
        try {
          text = await this.finalText(session, session.stream, lastForwarded);
        } catch (error) {
          session.failure = problemOf(error);
        }
      }
    }
    if (session.endedAt !== null || this.sessions.get(session.id) !== session) return;
    const target = session.target;
    if (target.kind === "text") {
      this.end(session, text === null ? failed(session.failure ?? { reason: "failed" }) : { state: "done", text });
      return;
    }
    // The chunks received, in their order (they arrive in order), up to `finalSeq` and the
    // form's length: never a count up to a number the device chose.
    const parts: Uint8Array[] = [];
    let size = 0;
    for (const [seq, part] of session.audio ?? []) {
      if (seq > finalSeq || size >= session.keepBytes) break;
      const room = session.keepBytes - size;
      const kept = part.length > room ? part.subarray(0, room - (room % 2)) : part;
      parts.push(kept);
      size += kept.length;
    }
    session.audio = null;
    if (size === 0) {
      this.end(session, failed({ reason: "empty" }));
      return;
    }
    try {
      const transcript = text === null ? null : text.trim();
      const ref = await session.sink!.save(target, pcmToWav(parts), pcmDurationMs(size), transcript);
      // Reclaimed by the sweep meanwhile: the device was told; the file stays like any unsent one.
      if (session.endedAt !== null) return;
      const note = session.failure ? { reason: "no_transcript", ...(session.failure.detail ? { detail: session.failure.detail } : {}) } : {};
      this.end(session, { state: "done", text: transcript ?? "", ref, ...note });
    } catch (error) {
      if (session.endedAt === null) this.end(session, failed(problemOf(error, "not_stored")));
    }
  }

  private end(session: Session, snapshot: DictationSnapshot): void {
    session.endedAt = this.now();
    session.audio = null;
    this.clearTimer(session);
    this.publish(session, snapshot);
  }

  private publish(session: Session, snapshot: DictationSnapshot): void {
    session.snapshot = snapshot;
    for (const listener of [...session.listeners]) attempt(() => listener(snapshot));
  }
}

function failed(problem: DictationProblem): DictationSnapshot {
  return { state: "failed", text: "", reason: problem.reason, ...(problem.detail ? { detail: problem.detail } : {}) };
}

function refusal(problem: DictationProblem): SessionResult {
  return { ok: false, reason: problem.reason, ...(problem.detail ? { detail: problem.detail } : {}) };
}

function attempt(run: () => void): void {
  try {
    run();
  } catch (error) {
    console.error("[a2ui-for-paseo] voice typing:", error);
  }
}
