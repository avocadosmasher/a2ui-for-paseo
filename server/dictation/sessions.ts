/**
 * The dictations the devices run, on the plugin's server. A device starts one with an id it
 * chose (`dictation.start`), sends its 16 kHz PCM in numbered chunks (`dictation.chunk`), and
 * ends it (`dictation.finish`); what was heard comes back through the subscription
 * `dictation.events` as snapshots (`watch`), whole each time, so a device that subscribes again
 * after a reconnect simply gets the latest.
 *
 * Text fields: the chunks go to the recognizer and are kept in memory only while the dictation runs
 * and, once it is held (stopped for review, or interrupted), as one WAV the device may play
 * (`heldAudio`, `dictation.audio`) until the user uses or discards it, which deletes it; at most
 * `maxHeldAudioBytes` of such audio is kept (the oldest goes first, its words stay). A dictation
 * finished without `hold` (an older device) keeps none. A `VoiceInput` recording: the
 * chunks are also kept in memory and, at the end, saved as one WAV file with the transcript in
 * the attachment store (`./recordings.ts`); if the recognizer fails, the recording is still
 * saved, without words, and the snapshot says why (`no_transcript`). A recording that asks for
 * no words (`transcribe: false`: voice typing is off on the device), or that is made while the
 * setting is off, opens no recognizer at all: the same chunks, the same WAV, no transcript. One
 * whose recognizer cannot start goes on without words, and the start's answer says why.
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
 *
 * Held: a recording interrupted on the device (its field closed, the app went to the background,
 * the phone's audio engine was taken) is finished with `hold`, and a device that goes silent
 * while recording is held the same way instead of dropped. What was heard is recognized as usual
 * (a recording saved as a file the form does not hold yet), but the snapshot is `held`, not
 * `done`: the device puts nothing in until the user chooses (`resolve`: use it, or throw it away,
 * which deletes a stored recording). A held dictation is kept `heldMs` (a day), and the held
 * dictations of a form are listed (`heldOf`) for a device that started again.
 *
 * Continued ("Continue recording", `start` with `continueFrom`): a new dictation appends its audio
 * and words to a held dictation (`held`) or to a `VoiceInput` recording the field holds (`ref`).
 * The result is one recording (one WAV: the old PCM, then the new, `pcmToWav`) and one text
 * (`joinTranscripts`); the combined length is the form's `maxSeconds` (a recording at it is refused,
 * `at_limit`; the new audio is cut to the room left). A held dictation is claimed by one
 * continuation at a time and is not listed, resolved or swept meanwhile; when the continuation
 * makes the combined result (done, or held again) the held one and its stored file go, otherwise
 * (nothing recorded, failed, cancelled) it stays held as it was. A recording in the field is never
 * deleted here: the device lets go of it once it wrote the combined one in its place.
 */
import { bytesToBase64, decodeChunk, type AttachmentRef } from "../../shared/attachments";
import { MIN_CONTINUE_MS, joinTranscripts, type ContinueFrom, type DictationProblem, type DictationSnapshot, type DictationTarget } from "../../shared/dictation";
import { PCM_BYTES_PER_SECOND, continuationRoom, pcmDurationMs, pcmOfWav, pcmToWav } from "../../shared/pcm";
import { MAX_CHUNK_SEQ, type DictationAudioResult } from "../../shared/protocol/dictation";
import { DictationFailure, problemOf, type DictationAvailability, type DictationEngine, type DictationStream } from "./engine";

export type VoiceTarget = Extract<DictationTarget, { kind: "voice" }>;

/** Whether a form takes a recording now, and how long it may be (the form's `VoiceInput.maxSeconds`). */
export type RecordingCheck = { ok: true; maxSeconds: number } | { ok: false; problem: DictationProblem };

/** Where a `VoiceInput` recording goes: the form's attachment store. */
export interface RecordingSink {
  /** Whether the form and the field take a recording now, and its length there. */
  check(target: VoiceTarget): Promise<RecordingCheck>;
  save(target: VoiceTarget, wav: Uint8Array, durationMs: number, transcript: string | null): Promise<AttachmentRef>;
  /** Deletes a stored recording the user threw away (held, never put in the form). */
  remove(target: VoiceTarget, id: string): Promise<void>;
  /**
   * A stored recording of the form to continue: its PCM (a WAV of voice typing's format) and its
   * transcript as the daemon stored it; null when there is none such.
   */
  read(target: VoiceTarget, id: string): Promise<{ pcm: Uint8Array; transcript: string | null } | null>;
}

/** A held dictation, as `heldOf` lists it. */
export interface HeldInfo {
  sessionId: string;
  kind: "text" | "voice";
  path: string;
  text: string;
  ref?: AttachmentRef;
  durationMs?: number;
  /** Held because the user stopped it (a text field's review step). */
  review?: boolean;
}

export interface SessionResult {
  ok: boolean;
  reason?: string;
  detail?: string;
}

export const DICTATION_IDLE_MS = 60_000;
export const DICTATION_RETAIN_MS = 10 * 60_000;
/** How long a held dictation waits for the user's choice. */
export const DICTATION_HELD_MS = 24 * 60 * 60_000;
/** The longest dictation into a text field. */
export const MAX_TEXT_DICTATION_SECONDS = 300;
/** The audio of held text dictations kept in memory, all together (about 35 minutes). */
export const MAX_HELD_AUDIO_BYTES = 64 * 1024 * 1024;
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
  /** Finished as held (interrupted on the device, or the device went silent). */
  hold: boolean;
  /** Held because the user stopped it (a text field's review step). */
  review: boolean;
  /** A held text dictation's audio (WAV), for the device to play until the user chose; null when not kept. */
  heldWav: Uint8Array | null;
  /** A continuation of a held text dictation whose audio was no longer kept: the whole has no audio. */
  partialAudio: boolean;
  /** What this dictation continues: the held dictation it replaces (if any), and the old audio and words. */
  previous: Session | null;
  prefix: { pcm: Uint8Array | null; text: string | null; durationMs: number } | null;
  /** Held, and being continued by the dictation of this id. */
  continuedBy: string | null;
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
  private readonly heldMs: number;
  private readonly maxTextSeconds: number;
  private readonly finishTimeoutMs: number;
  private readonly maxSessions: number;
  private readonly maxPerForm: number;
  private readonly maxHeldAudioBytes: number;

  constructor(
    private readonly engine: DictationEngine,
    private readonly enabled: () => boolean,
    options: { now?: () => number; idleMs?: number; retainMs?: number; heldMs?: number; maxTextSeconds?: number; finishTimeoutMs?: number; maxSessions?: number; maxPerForm?: number; maxHeldAudioBytes?: number } = {},
  ) {
    this.now = options.now ?? Date.now;
    this.idleMs = options.idleMs ?? DICTATION_IDLE_MS;
    this.retainMs = options.retainMs ?? DICTATION_RETAIN_MS;
    this.heldMs = options.heldMs ?? DICTATION_HELD_MS;
    this.maxTextSeconds = options.maxTextSeconds ?? MAX_TEXT_DICTATION_SECONDS;
    this.finishTimeoutMs = options.finishTimeoutMs ?? DICTATION_FINISH_TIMEOUT_MS;
    this.maxSessions = options.maxSessions ?? MAX_DICTATIONS;
    this.maxPerForm = options.maxPerForm ?? MAX_DICTATIONS_PER_FORM;
    this.maxHeldAudioBytes = options.maxHeldAudioBytes ?? MAX_HELD_AUDIO_BYTES;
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

  async start(id: string, target: DictationTarget, sink?: RecordingSink, continueFrom?: ContinueFrom): Promise<SessionResult> {
    // A recording is made also without speech recognition; typing into a field needs it.
    const transcribe = this.enabled() && (target.kind === "text" || target.transcribe !== false);
    if (target.kind === "text" && !transcribe) return { ok: false, reason: "disabled" };
    if (this.sessions.has(id)) return { ok: false, reason: "busy", detail: "This dictation id is in use." };
    const full = this.full(target);
    if (full) return { ok: false, reason: "busy", detail: full };
    // A held dictation continued is claimed at once (one continuation at a time); every refusal below lets go of it.
    let previous: Session | null = null;
    if (continueFrom && "held" in continueFrom) {
      const held = this.sessions.get(continueFrom.held);
      if (!held || held.snapshot.state !== "held" || !sameField(held.target, target)) return { ok: false, reason: "no_session", detail: "The held recording is no longer there." };
      if (held.continuedBy !== null) return { ok: false, reason: "busy", detail: "This held recording is being continued already." };
      held.continuedBy = id;
      previous = held;
    }
    const refused = (result: SessionResult): SessionResult => {
      if (previous && previous.continuedBy === id) previous.continuedBy = null;
      return result;
    };
    let seconds = this.maxTextSeconds;
    let prefix: Session["prefix"] = null;
    // A held text dictation continued: its words, and its audio while it is kept.
    const previousPcm = previous && target.kind === "text" && previous.heldWav ? pcmOfWav(previous.heldWav) : null;
    if (previous && target.kind === "text") prefix = { pcm: previousPcm, text: previous.snapshot.text, durationMs: previous.snapshot.durationMs ?? 0 };
    if (target.kind === "voice") {
      if (!sink) return refused({ ok: false, reason: "not_stored", detail: "Recordings cannot be stored here." });
      const checked = await sink.check(target);
      if (!checked.ok) return refused(refusal(checked.problem));
      // The form's own length, not the one the device named.
      seconds = checked.maxSeconds;
      if (continueFrom) {
        const refId = "held" in continueFrom ? previous?.snapshot.ref?.id : continueFrom.ref;
        const stored = refId ? await sink.read(target, refId).catch(() => null) : null;
        if (!stored) return refused({ ok: false, reason: "not_stored", detail: "This recording cannot be continued: it is gone, or not a WAV recording of voice typing." });
        prefix = { pcm: stored.pcm, text: stored.transcript, durationMs: pcmDurationMs(stored.pcm.length) };
      }
      const fullNow = this.full(target);
      if (fullNow) return refused({ ok: false, reason: "busy", detail: fullNow });
    }
    if (this.sessions.has(id)) return refused({ ok: false, reason: "busy", detail: "This dictation id is in use." });
    // The whole recording within the form's length: only the room left is taken.
    const keepBytes = continuationRoom(seconds, prefix?.pcm?.length ?? 0);
    if (prefix?.pcm && keepBytes < (MIN_CONTINUE_MS * PCM_BYTES_PER_SECOND) / 1000) return refused({ ok: false, reason: "at_limit" });
    const session: Session = {
      id,
      target,
      sink: sink ?? null,
      stream: null,
      snapshot: { state: "listening", text: "" },
      audio: new Map(),
      bytes: 0,
      maxBytes: keepBytes + SLACK_BYTES,
      keepBytes,
      lastSeq: -1,
      lastForwarded: -1,
      finishingAt: null,
      finishTimer: null,
      failure: null,
      finishing: false,
      hold: false,
      review: false,
      heldWav: null,
      partialAudio: previous !== null && target.kind === "text" && previousPcm === null,
      previous,
      prefix,
      continuedBy: null,
      lastActivity: this.now(),
      endedAt: null,
      listeners: new Set(),
    };
    this.sessions.set(id, session);
    // Without speech recognition: no recognizer is opened; the recording is the chunks.
    if (!transcribe) return { ok: true };
    let stream: DictationStream;
    try {
      stream = await this.engine.open(id, {
        partial: (text) => this.heard(session, text),
        error: (problem) => this.recognizerFailed(session, problem),
      });
    } catch (error) {
      const problem = problemOf(error, "unavailable");
      if (target.kind === "voice" && this.sessions.get(id) === session) {
        // A recording goes on without words; the device is told why now, and the end says it too.
        session.failure = { reason: problem.reason, detail: problem.detail ?? problem.reason };
        return { ok: true, reason: problem.reason, ...(problem.detail ? { detail: problem.detail } : {}) };
      }
      this.sessions.delete(id);
      return refused(refusal(problem));
    }
    if (this.sessions.get(id) !== session) {
      // Cancelled while it started.
      stream.cancel();
      return { ok: false, reason: "no_session" };
    }
    session.stream = stream;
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

  /**
   * No chunk after `finalSeq` (-1: none was sent). The result follows as a snapshot: `done`, or
   * `held` with `hold` (the recording was interrupted on the device).
   */
  finish(id: string, finalSeq: number, hold = false, review = false): SessionResult {
    const session = this.sessions.get(id);
    if (!session || session.endedAt !== null) return { ok: false, reason: "no_session" };
    if (session.snapshot.state === "failed") return { ok: false, reason: session.snapshot.reason ?? "failed" };
    if (!Number.isInteger(finalSeq) || finalSeq < -1 || finalSeq > MAX_CHUNK_SEQ) return { ok: false, reason: "failed", detail: "No such chunk number." };
    if (session.finishing) return { ok: true };
    session.hold = hold;
    session.review = hold && review;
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
    this.releasePrevious(session);
    session.audio = null;
    session.listeners.clear();
    this.clearTimer(session);
    if (session.endedAt === null) attempt(() => session.stream?.cancel());
  }

  /**
   * The user's choice on a held dictation: `use` (the device put it in) forgets it; otherwise a
   * stored recording is deleted too (it was never in the form).
   */
  async resolve(id: string, use: boolean): Promise<SessionResult> {
    const session = this.sessions.get(id);
    if (!session || session.snapshot.state !== "held") return { ok: false, reason: "no_session" };
    if (session.continuedBy !== null) return { ok: false, reason: "busy", detail: "This held recording is being continued." };
    this.sessions.delete(id);
    session.listeners.clear();
    // Its audio goes with it, used or not: nothing is kept after the choice.
    session.heldWav = null;
    const ref = session.snapshot.ref;
    if (!use && ref && session.target.kind === "voice" && session.sink) {
      try {
        await session.sink.remove(session.target, ref.id);
      } catch (error) {
        console.error("[a2ui-for-paseo] voice typing: could not delete a discarded recording:", error);
      }
    }
    return { ok: true };
  }

  /** The held dictations of one form (by the place their device named), oldest first. */
  heldOf(agentId: string, surfaceId: string): HeldInfo[] {
    const out: HeldInfo[] = [];
    for (const session of this.sessions.values()) {
      const place = session.target.place;
      const snapshot = session.snapshot;
      // One being continued is the continuation's until it ends.
      if (snapshot.state !== "held" || session.continuedBy !== null || !place || place.agentId !== agentId || place.surfaceId !== surfaceId) continue;
      out.push({
        sessionId: session.id,
        kind: session.target.kind,
        path: place.path,
        text: snapshot.text,
        ...(snapshot.ref ? { ref: snapshot.ref } : {}),
        ...(snapshot.durationMs !== undefined ? { durationMs: snapshot.durationMs } : {}),
        ...(snapshot.review ? { review: true } : {}),
      });
    }
    return out;
  }

  /**
   * A part of a held text dictation's audio, as a WAV file: only while it is held, only for the
   * form it was made in. `gone` when its audio is no longer kept.
   */
  heldAudio(id: string, place: { agentId: string; surfaceId: string }, offset: number, length: number): DictationAudioResult {
    const session = this.sessions.get(id);
    const where = session?.target.place;
    if (!session || session.snapshot.state !== "held" || session.target.kind !== "text" || !where || where.agentId !== place.agentId || where.surfaceId !== place.surfaceId) return { ok: false, reason: "missing" };
    const wav = session.heldWav;
    if (!wav) return { ok: false, reason: "gone" };
    if (!Number.isInteger(offset) || offset < 0 || offset > wav.length || !Number.isInteger(length) || length <= 0) return { ok: false, reason: "range" };
    return { ok: true, size: wav.length, mimeType: "audio/wav", data: bytesToBase64(wav.subarray(offset, offset + length)) };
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
        if (session.continuedBy !== null) continue;
        const keep = session.snapshot.state === "held" ? this.heldMs : this.retainMs;
        if (now - session.endedAt > keep) this.sessions.delete(session.id);
      } else if (session.finishing) {
        // The finish timeout ends a recognizer that does not answer; this reclaims one stuck
        // beyond it (saving the recording, say, never came back).
        if (now - (session.finishingAt ?? session.lastActivity) > 2 * this.finishTimeoutMs) {
          attempt(() => session.stream?.cancel());
          this.end(session, failed({ reason: "failed", detail: "The dictation did not finish." }));
        }
      } else if (now - session.lastActivity > this.idleMs) {
        if (session.bytes > 0 && session.snapshot.state !== "failed") {
          // The device went silent while recording (the app was ended, the connection lost):
          // what it sent is held for the user, like an interruption on the device.
          session.hold = true;
          session.finishing = true;
          session.finishingAt = now;
          void this.complete(session, session.lastSeq);
          continue;
        }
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
    const prefix = session.prefix;
    const durationMs = (prefix?.durationMs ?? 0) + pcmDurationMs(session.bytes);
    // The chunks received, in their order (they arrive in order), up to `finalSeq` and the
    // form's length (the room the recording continued leaves): never a count up to a number the
    // device chose. A recording continued has its old audio first.
    const parts: Uint8Array[] = prefix?.pcm ? [prefix.pcm] : [];
    let size = 0;
    for (const [seq, part] of session.audio ?? []) {
      if (seq > finalSeq || size >= session.keepBytes) break;
      const room = session.keepBytes - size;
      const kept = part.length > room ? part.subarray(0, room - (room % 2)) : part;
      parts.push(kept);
      size += kept.length;
    }
    session.audio = null;
    if (target.kind === "text") {
      if (text !== null && prefix) text = joinTranscripts(prefix.text, text) ?? "";
      if (text === null) return this.end(session, failed(session.failure ?? { reason: "failed" }));
      if (!session.hold) return this.end(session, { state: "done", text });
      // Held (for review, or interrupted): its audio is kept for the device to play until the
      // user chose; a continuation of one whose audio is gone keeps none (not a part as the whole).
      const total = size + (prefix?.pcm?.length ?? 0);
      session.heldWav = session.partialAudio || total === 0 ? null : pcmToWav(parts);
      this.end(session, { state: "held", text, durationMs, ...(session.review ? { review: true } : {}) });
      this.boundHeldAudio();
      return;
    }
    if (size === 0) {
      this.end(session, failed({ reason: "empty" }));
      return;
    }
    try {
      const heard = text === null ? null : text.trim();
      const transcript = prefix ? joinTranscripts(prefix.text, heard) : heard;
      const total = size + (prefix?.pcm?.length ?? 0);
      const ref = await session.sink!.save(target, pcmToWav(parts), pcmDurationMs(total), transcript);
      // Reclaimed by the sweep meanwhile: the device was told; the file stays like any unsent one.
      if (session.endedAt !== null) return;
      const note = session.failure ? { reason: "no_transcript", ...(session.failure.detail ? { detail: session.failure.detail } : {}) } : {};
      this.end(session, session.hold ? { state: "held", text: transcript ?? "", ref, durationMs: ref.durationMs ?? durationMs, ...note } : { state: "done", text: transcript ?? "", ref, ...note });
    } catch (error) {
      if (session.endedAt === null) this.end(session, failed(problemOf(error, "not_stored")));
    }
  }

  /** At most `maxHeldAudioBytes` of held audio: the oldest goes first (its words stay held). */
  private boundHeldAudio(): void {
    const kept = [...this.sessions.values()].filter((session) => session.heldWav !== null).sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0));
    let total = kept.reduce((sum, session) => sum + session.heldWav!.length, 0);
    for (const session of kept) {
      if (total <= this.maxHeldAudioBytes) break;
      total -= session.heldWav!.length;
      session.heldWav = null;
    }
  }

  private end(session: Session, snapshot: DictationSnapshot): void {
    session.endedAt = this.now();
    session.audio = null;
    session.prefix = null;
    this.clearTimer(session);
    if (snapshot.state === "done" || snapshot.state === "held") this.retirePrevious(session);
    else this.releasePrevious(session);
    this.publish(session, snapshot);
  }

  /** The continuation ended without its result: the held dictation it continued is held again, as it was. */
  private releasePrevious(session: Session): void {
    const previous = session.previous;
    session.previous = null;
    if (previous && previous.continuedBy === session.id) previous.continuedBy = null;
  }

  /** The continuation made the combined result: the held dictation it continued, and its stored recording, go. */
  private retirePrevious(session: Session): void {
    const previous = session.previous;
    session.previous = null;
    if (!previous || this.sessions.get(previous.id) !== previous) return;
    this.sessions.delete(previous.id);
    previous.listeners.clear();
    const ref = previous.snapshot.ref;
    if (ref && previous.target.kind === "voice" && previous.sink) {
      const target = previous.target;
      void previous.sink.remove(target, ref.id).catch((error: unknown) => console.error("[a2ui-for-paseo] voice typing: could not delete a continued recording:", error));
    }
  }

  private publish(session: Session, snapshot: DictationSnapshot): void {
    session.snapshot = snapshot;
    for (const listener of [...session.listeners]) attempt(() => listener(snapshot));
  }
}

/** Whether a dictation for `next` may continue one held for `held`: the same kind of field, of the same form. */
function sameField(held: DictationTarget, next: DictationTarget): boolean {
  const samePlace = (held.place?.agentId ?? null) === (next.place?.agentId ?? null) && (held.place?.surfaceId ?? null) === (next.place?.surfaceId ?? null) && (held.place?.path ?? null) === (next.place?.path ?? null);
  if (held.kind === "text" || next.kind === "text") return held.kind === next.kind && samePlace;
  return held.agentId === next.agentId && held.surfaceId === next.surfaceId && held.componentId === next.componentId && samePlace;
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
