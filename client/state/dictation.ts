/**
 * Voice typing on the device, outside React (rows are virtualised, and the docked editor or
 * page may close while the words are still being recognized). One controller per app session
 * (`./dictation-instance.ts`).
 *
 * A dictation belongs to one field (`key`: the form's key and the field's data path). Starting
 * one: the microphone permission, then the daemon side (`dictation.start`, which refuses when
 * voice typing is off or Paseo's dictation cannot start, before any audio is taken), then the
 * recorder. The recorder's PCM is cut into 250 ms chunks (`PcmChunker`) and sent one request at
 * a time (`ChunkSender`). Stopping: the recorder stops and lets go of the microphone at once,
 * the rest is sent, then `dictation.finish`. What was heard arrives as snapshots, which the
 * field passes in (`onSnapshot`) from its subscription.
 *
 * The session owns its recorder from the moment it is made until it ends, and every way it ends
 * (refused, failed, interrupted, cancelled, stopped, the app in the background, the daemon side
 * ending it) goes through one `release`, which lets go of the recorder exactly once (`stop`
 * takes it to stop it; otherwise it is cancelled), with the session's listeners and timers. While
 * `start` awaits (the permission, the daemon side, the recorder starting), the recorder is
 * `start`'s to release: after every await it checks whether the session is still starting, and
 * releases what it holds when it is not.
 *
 * A chunk that cannot be sent (after the sender's retries) ends the dictation at once, not when
 * the user presses stop. A `VoiceInput` recording is never lost to the daemon side failing: the
 * recorder keeps the audio (`keepAudio`), and when the daemon side cannot deliver the stored
 * recording (a chunk or the finish refused, the dictation failed there, or the user stopped
 * waiting for the words), the recording goes to `keep` (an upload through `attachment.*`)
 * without its words, and the line says why (`salvaged`).
 *
 * Stopping a dictation into a text field holds it for review (`finish` with `hold` and `review`):
 * the words wait under the field with the same choices as an interrupted one, and its audio can
 * be played until the user chose. A `VoiceInput` recording is not reviewed: it is the answer.
 *
 * An interrupted recording is held, never written or sent by itself (`interrupt`, also for the
 * app going to the background and the audio engine taken away): the recorder stops at once, the
 * rest of the audio goes out, and the daemon side recognizes it and keeps it as `held`. The field
 * says so; the user then uses it (`useHeld`: the words go in through the writers, a recording is
 * adopted), records again, or discards it (`discardHeld`). A device that started again gets the
 * held dictations of a form from the daemon side (`restoreHeld`).
 *
 * "Continue recording": `continueHeld` starts a dictation that continues a held one, `start` with
 * `append` one that continues the `VoiceInput` recording the field holds. The daemon side appends
 * the new audio and words to the old (one recording, one text); the clock counts the whole
 * recording (`offsetMs`), so the stop at `maxSeconds` is the field's length. A continuation of a
 * held recording that ends without the daemon side's combined result (refused, failed, cancelled,
 * kept on the device only) shows the held one again, with why (`continuationOutcome`).
 *
 * One dictation holds the microphone at a time (`holder`); the field it belongs to is read-only
 * while it runs, and the final text is written once (`bindWriter`): by the writer of the place
 * that started it (the large editor, at its caret) when it is drawn, else by the field's other
 * writer (the inline field), else as soon as one is drawn. A `VoiceInput` recording is handed
 * to the upload registry (`adopt`), which writes it like a finished upload.
 */
import { encodeChunk, type AttachmentRef } from "../../shared/attachments";
import {
  DICTATION_IDLE,
  DICTATION_REASONS,
  continuationOutcome,
  dictationStep,
  fromSnapshot,
  isActive,
  newSessionId,
  type ContinueFrom,
  type DictationEvent,
  type DictationProblem,
  type DictationReason,
  type DictationSnapshot,
  type DictationTarget,
  type DictationView,
} from "../../shared/dictation";
import type { DictationAudioResult, DictationRpcResult, HeldDictation } from "../../shared/protocol/dictation";
import { DICTATION_CHUNK_BYTES, PcmChunker } from "../../shared/pcm";
import type { PcmRecorder, RecordedAudio } from "../media/types";
import { ChunkFailure, ChunkSender } from "./dictation-send";

/** The requests, as a form's surface view binds them (`useRpc`). */
export interface DictationTransport {
  status(): Promise<{ available: boolean; reason?: string; detail?: string }>;
  start(input: { sessionId: string; target: DictationTarget; continueFrom?: ContinueFrom }): Promise<DictationRpcResult>;
  chunk(bytes: Uint8Array): Promise<DictationRpcResult>;
  /** `hold`: held, not handed over; `review`: held because the user stopped it (a text field's review step). */
  finish(input: { sessionId: string; finalSeq: number; hold?: boolean; review?: boolean }): Promise<DictationRpcResult>;
  cancel(input: { sessionId: string }): Promise<DictationRpcResult>;
  /** The user's choice on a held dictation. */
  resolve(input: { sessionId: string; use: boolean }): Promise<DictationRpcResult>;
  /** The held dictations of a form (a device that started again). */
  held(input: { agentId: string; surfaceId: string }): Promise<{ held: HeldDictation[] }>;
  /** A part of a held text dictation's audio, as a WAV file (the ▶ of the review step). */
  audio?(input: { sessionId: string; agentId: string; surfaceId: string; offset: number; length: number }): Promise<DictationAudioResult>;
}

/**
 * The key of a field's dictation: the form's key and the field's data path, the same key the
 * upload registry uses for a `VoiceInput` (`<surfaceKey>\n<path>`), so every place that draws the
 * field (inline, the docked editor, the page) finds the same dictation.
 */
export function fieldKeyOf(surfaceKey: string, path: string): string {
  return `${surfaceKey}\n${path}`;
}

/** Where a dictation was started:the inline field, the large editor (dock or page), a `VoiceInput`. */
export type DictationRole = "inline" | "editor" | "voice";
/** Puts the final text into the field; false when it could not (then another writer may). */
export type DictationWriter = (text: string) => boolean;

export interface DictationDeps {
  createRecorder(keepAudio: boolean): PcmRecorder | null;
  /** Calls `listener` when the app goes to the background; returns the unsubscribe function. */
  onBackground(listener: () => void): () => void;
  /** Hands a stored `VoiceInput` recording to the field (the upload registry). */
  adopt(key: string, ref: AttachmentRef, previewUri: string | null): void;
  /** Lets go of a recording made here for playback that nothing took (a browser's object URL). */
  releasePreview?(uri: string): void;
  /** A held dictation was used or discarded: what was prepared here to play its audio goes. */
  onResolved?(sessionId: string): void;
  now?(): number;
}

/** Joined chunks of a backlog: at most a second of audio per request. */
const MAX_BATCH_BYTES = 4 * DICTATION_CHUNK_BYTES;

interface Session {
  key: string;
  id: string;
  role: DictationRole;
  target: DictationTarget;
  transport: DictationTransport;
  maxSeconds: number;
  view: DictationView;
  /** The recorder, until it is released (or `stop` took it to stop it). */
  recorder: PcmRecorder | null;
  /** `start` is awaiting something: it releases the recorder itself when it resumes. */
  opening: boolean;
  /** The recorder being stopped (it is stopped once, whoever asks first), and what it handed over. */
  stopping: Promise<RecordedAudio | null> | null;
  audio: RecordedAudio | null;
  /** Where a `VoiceInput` recording goes when the daemon side cannot store it (an upload). */
  keep: ((audio: RecordedAudio) => void) | null;
  /** The recording is being handed to `keep` (once). */
  rescuing: boolean;
  /** The daemon side accepted the dictation; `told`: it was told to throw it away. */
  daemonOpen: boolean;
  told: boolean;
  chunker: PcmChunker;
  sender: ChunkSender | null;
  startedAt: number;
  previewUri: string | null;
  delivered: boolean;
  cleanups: (() => void)[];
  /** What this dictation continues (the daemon side is told), and the held dictation it replaces here. */
  continueFrom: ContinueFrom | null;
  previous: Session | null;
  /** The length of the recording it continues: the clock and the stop at `maxSeconds` count it. */
  offsetMs: number;
}

/** What starts a dictation (`start`, `continueHeld`). */
export interface DictationStart {
  key: string;
  role: DictationRole;
  target: DictationTarget;
  transport: DictationTransport;
  maxSeconds: number;
  /** A `VoiceInput`: where its recording goes when the daemon side cannot store it. */
  keep?: (audio: RecordedAudio) => void;
}

function reasonOf(value: string | undefined, fallback: DictationReason): DictationReason {
  return value !== undefined && (DICTATION_REASONS as readonly string[]).includes(value) ? (value as DictationReason) : fallback;
}

function problemOfResult(result: DictationRpcResult, fallback: DictationReason): DictationProblem {
  return { reason: reasonOf(result.reason, fallback), ...(result.detail ? { detail: result.detail } : {}) };
}

/** The phase now (read through a function: the steps above change it while a stop awaits). */
function phaseOf(session: Session): DictationView["phase"] {
  return session.view.phase;
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A recorder's failure as a reason (`MediaError.why`). */
function problemOfMediaError(error: unknown): DictationProblem {
  const why = (error as { why?: unknown } | null)?.why;
  if (why === "permission") return { reason: "microphone" };
  if (why === "busy") return { reason: "busy", detail: detailOf(error) };
  if (why === "unavailable") return { reason: "no_microphone", detail: detailOf(error) };
  return { reason: "failed", detail: detailOf(error) };
}

export class DictationController {
  private readonly sessions = new Map<string, Session>();
  private readonly writers = new Map<string, Map<DictationRole, DictationWriter>>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  /** The session that holds the microphone (a session, not a key: a late end of an old session of the same field must not free the new one's). */
  private holding: Session | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: DictationDeps) {
    this.now = deps.now ?? Date.now;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getVersion(): number {
    return this.version;
  }

  viewOf(key: string): DictationView {
    return this.sessions.get(key)?.view ?? DICTATION_IDLE;
  }

  /** The dictation id while its words are still to come (the field subscribes to it). */
  sessionIdOf(key: string): string | null {
    const session = this.sessions.get(key);
    return session && session.sender !== null && isActive(session.view) ? session.id : null;
  }

  /** The field whose dictation holds the microphone, or null. */
  holder(): string | null {
    return this.holding?.key ?? null;
  }

  /** The length of the field's recording so far: a recording continued counts its old part. */
  elapsedMs(key: string): number {
    const session = this.sessions.get(key);
    if (!session) return 0;
    return session.offsetMs + (session.startedAt > 0 ? this.now() - session.startedAt : 0);
  }

  /** Whether the field's dictation continues a recording (its words and audio are joined on the daemon side). */
  continuing(key: string): boolean {
    const session = this.sessions.get(key);
    return session !== undefined && session.continueFrom !== null && isActive(session.view);
  }

  /**
   * Starts a dictation into the field. `append`: a `VoiceInput` recording the field holds, which
   * this one continues (the daemon side appends to it; the combined recording replaces it).
   */
  async start(input: DictationStart & { append?: AttachmentRef }): Promise<DictationView> {
    const existing = this.sessions.get(input.key);
    // Running, or held: a held recording is used, continued or discarded first, never replaced.
    if (existing && (isActive(existing.view) || existing.view.phase === "held")) return existing.view;
    const append = input.append;
    return this.begin(input, append ? { continueFrom: { ref: append.id }, previous: null, offsetMs: append.durationMs ?? 0 } : null);
  }

  /**
   * "Continue recording" on a held recording: a new dictation whose audio and words the daemon side
   * appends to the held one's. Until it ends with the combined result the held one is kept here; it
   * is shown again when the continuation ends without it.
   */
  async continueHeld(key: string, input: Omit<DictationStart, "key">): Promise<DictationView> {
    const held = this.sessions.get(key);
    if (!held || held.view.phase !== "held") return this.viewOf(key);
    await this.begin({ ...input, key }, { continueFrom: { held: held.id }, previous: held, offsetMs: held.view.heldMs ?? 0 });
    return this.viewOf(key);
  }

  private async begin(input: DictationStart, continuation: { continueFrom: ContinueFrom; previous: Session | null; offsetMs: number } | null): Promise<DictationView> {
    const session: Session = {
      key: input.key,
      id: newSessionId(),
      role: input.role,
      target: input.target,
      transport: input.transport,
      maxSeconds: input.maxSeconds,
      view: dictationStep(DICTATION_IDLE, { type: "start" }),
      recorder: null,
      opening: false,
      stopping: null,
      audio: null,
      keep: input.keep ?? null,
      rescuing: false,
      daemonOpen: false,
      told: false,
      chunker: new PcmChunker(DICTATION_CHUNK_BYTES),
      sender: null,
      startedAt: 0,
      previewUri: null,
      delivered: false,
      cleanups: [],
      continueFrom: continuation?.continueFrom ?? null,
      previous: continuation?.previous ?? null,
      offsetMs: continuation?.offsetMs ?? 0,
    };
    this.sessions.set(input.key, session);
    if (this.holding !== null && this.holding.key !== input.key) return this.refuse(session, { reason: "busy" });
    this.holding = session;
    this.changed();

    const recorder = this.deps.createRecorder(input.role === "voice");
    if (!recorder) return this.refuse(session, { reason: "no_microphone" });
    session.recorder = recorder;
    // Going to the background holds it (on a phone the OS takes the microphone); while it starts, cancels it.
    session.cleanups.push(this.deps.onBackground(() => void this.hold(session)));
    session.opening = true;
    try {
      await this.open(session, recorder);
    } finally {
      session.opening = false;
      // Ended while it started (refused, cancelled, stopped, ended by the daemon side): let go
      // of what was opened, once.
      if (session.view.phase !== "listening") {
        this.release(session);
        this.tellCancel(session);
      }
    }
    return session.view;
  }

  /** Whether `session` is still the one starting for its field (nothing ended it meanwhile). */
  private starting(session: Session): boolean {
    return this.sessions.get(session.key) === session && session.view.phase === "starting";
  }

  /** The steps of `start`; after every await it checks that the dictation is still starting. */
  private async open(session: Session, recorder: PcmRecorder): Promise<void> {
    let granted = false;
    try {
      granted = await recorder.permission();
    } catch {
      granted = false;
    }
    if (!this.starting(session)) return;
    if (!granted) return this.step(session, { type: "refused", problem: { reason: "microphone" } });

    let started: DictationRpcResult;
    try {
      started = await session.transport.start({ sessionId: session.id, target: session.target, ...(session.continueFrom ? { continueFrom: session.continueFrom } : {}) });
    } catch (error) {
      started = { ok: false, reason: "daemon", detail: detailOf(error) };
    }
    if (started.ok) session.daemonOpen = true;
    if (!this.starting(session)) return;
    if (!started.ok) return this.step(session, { type: "refused", problem: problemOfResult(started, "failed") });

    const sender = new ChunkSender((seq, bytes) => session.transport.chunk(encodeChunk(session.id, seq, bytes)), {
      maxBatchBytes: MAX_BATCH_BYTES,
      // Given up after its retries: end it now (a stop that is under way sees `drain` reject).
      onFail: (error) => {
        if (session.view.phase === "listening") void this.fail(session, error.problem);
      },
    });
    session.sender = sender;
    session.cleanups.push(
      recorder.onData((chunk) => {
        for (const part of session.chunker.push(chunk)) sender.push(part);
      }),
      recorder.onInterrupted(() => void this.hold(session)),
    );
    try {
      await recorder.start();
    } catch (error) {
      if (this.starting(session)) this.step(session, { type: "refused", problem: problemOfMediaError(error) });
      return;
    }
    if (!this.starting(session)) return;
    session.startedAt = this.now();
    const timer = setInterval(() => {
      if (this.elapsedMs(session.key) >= session.maxSeconds * 1000) void this.stop(session.key);
    }, 250);
    session.cleanups.push(() => clearInterval(timer));
    // Accepted with a reason: the recording goes on, but its words will not come (said under the field).
    this.step(session, started.reason ? { type: "started", note: problemOfResult(started, "unavailable") } : { type: "started" });
  }

  /** Stops the recording; the words follow. A dictation still starting is cancelled. */
  async stop(key: string): Promise<void> {
    const session = this.sessions.get(key);
    if (!session) return;
    if (session.view.phase === "starting") {
      // Not recording yet: it is cancelled (`start` lets go of what it opened).
      this.step(session, { type: "stop" });
      this.release(session);
      return;
    }
    if (session.view.phase !== "listening") return;
    this.step(session, { type: "stop" });
    // The recorder is stopped, not cancelled: its audio counts (and a `VoiceInput` keeps it).
    await this.stopRecorder(session);
    this.release(session);
    const sender = session.sender!;
    const rest = session.chunker.flush();
    if (rest) sender.push(rest);
    let finalSeq: number;
    try {
      finalSeq = await sender.drain();
    } catch (error) {
      if (phaseOf(session) === "stopping") await this.fail(session, error instanceof ChunkFailure ? error.problem : { reason: "daemon", detail: detailOf(error) });
      return;
    }
    // Cancelled meanwhile, or ended by the daemon side.
    if (phaseOf(session) !== "stopping") return;
    let finished: DictationRpcResult;
    try {
      // A text field's words wait for review (held, `review`): nothing goes in until the user
      // chose. A `VoiceInput` recording is the answer itself and goes into the field as before.
      const review = session.target.kind === "text";
      finished = await session.transport.finish({ sessionId: session.id, finalSeq, ...(review ? { hold: true, review: true } : {}) });
    } catch (error) {
      finished = { ok: false, reason: "daemon", detail: detailOf(error) };
    }
    if (phaseOf(session) !== "stopping") return;
    if (!finished.ok) return this.fail(session, problemOfResult(finished, "failed"));
    this.step(session, { type: "sent" });
  }

  /**
   * The recording of `key` was interrupted: its field closed (the editor's card or page, the field
   * no longer drawn). Only a dictation started from `role` when given (closing the editor leaves a
   * dictation of the inline field alone). One while listening is held; one still starting is
   * cancelled (nothing was recorded); otherwise nothing changes.
   */
  async interrupt(key: string, role?: DictationRole): Promise<void> {
    const session = this.sessions.get(key);
    if (!session || (role !== undefined && session.role !== role)) return;
    await this.hold(session);
  }

  /**
   * Holds the session: the recorder stops at once (its audio counts), the rest is sent, and the
   * daemon side is asked to hold what it heard (`finish` with `hold`); its `held` snapshot comes
   * on the subscription. Nothing is written. A failure on the way ends it like a stop's would (a
   * `VoiceInput` recording is kept by `rescue`).
   */
  private async hold(session: Session): Promise<void> {
    if (this.sessions.get(session.key) !== session) return;
    if (session.view.phase === "starting") {
      this.step(session, { type: "hold" });
      this.release(session);
      return;
    }
    if (session.view.phase !== "listening") return;
    this.step(session, { type: "hold" });
    await this.stopRecorder(session);
    this.release(session);
    const sender = session.sender!;
    const rest = session.chunker.flush();
    if (rest) sender.push(rest);
    let finalSeq: number;
    try {
      finalSeq = await sender.drain();
    } catch (error) {
      if (phaseOf(session) === "holding") await this.fail(session, error instanceof ChunkFailure ? error.problem : { reason: "daemon", detail: detailOf(error) });
      return;
    }
    if (phaseOf(session) !== "holding") return;
    let finished: DictationRpcResult;
    try {
      finished = await session.transport.finish({ sessionId: session.id, finalSeq, hold: true });
    } catch (error) {
      finished = { ok: false, reason: "daemon", detail: detailOf(error) };
    }
    if (phaseOf(session) !== "holding") return;
    if (!finished.ok) await this.fail(session, problemOfResult(finished, "failed"));
  }

  /** Use it: the held words go into the field (its writers), a held recording to the field (`adopt`). */
  useHeld(key: string): void {
    const session = this.sessions.get(key);
    if (!session || session.view.phase !== "held") return;
    this.step(session, { type: "use" });
    this.deliver(session);
    this.tellResolve(session, true);
    this.deps.onResolved?.(session.id);
  }

  /** Discard: nothing goes in; the daemon side throws it away (and deletes a stored recording); the line goes. */
  discardHeld(key: string): void {
    const session = this.sessions.get(key);
    if (!session || session.view.phase !== "held") return;
    this.step(session, { type: "discard" });
    this.tellResolve(session, false);
    this.deps.onResolved?.(session.id);
    this.forget(key);
  }

  /** The id of the field's held dictation (held or waiting for review), for its audio; null otherwise. */
  heldIdOf(key: string): string | null {
    const session = this.sessions.get(key);
    return session && session.view.phase === "held" ? session.id : null;
  }

  /**
   * A held dictation the daemon side listed for this field after the device started again: shown
   * as held, unless the field already has a dictation here.
   */
  restoreHeld(key: string, held: Pick<HeldDictation, "sessionId" | "kind" | "text" | "ref" | "durationMs" | "review">, transport: DictationTransport): void {
    if (this.sessions.has(key)) return;
    const view: DictationView = {
      phase: "held",
      partial: held.text,
      text: held.text,
      problem: null,
      ...(held.ref ? { ref: held.ref as AttachmentRef } : {}),
      ...(held.durationMs !== undefined ? { heldMs: held.durationMs } : {}),
      ...(held.review ? { review: true } : {}),
    };
    this.sessions.set(key, {
      key,
      id: held.sessionId,
      role: held.kind === "voice" ? "voice" : "editor",
      target: { kind: "text" },
      transport,
      maxSeconds: 0,
      view,
      recorder: null,
      opening: false,
      stopping: null,
      audio: null,
      keep: null,
      rescuing: false,
      daemonOpen: true,
      told: false,
      chunker: new PcmChunker(DICTATION_CHUNK_BYTES),
      sender: null,
      startedAt: 0,
      previewUri: null,
      delivered: false,
      cleanups: [],
      continueFrom: null,
      previous: null,
      offsetMs: 0,
    });
    this.changed();
  }

  /** Tells the daemon side the user's choice on a held dictation, once. */
  private tellResolve(session: Session, use: boolean): void {
    if (!session.daemonOpen || session.told) return;
    session.told = true;
    void session.transport.resolve({ sessionId: session.id, use }).catch(() => undefined);
  }

  /** Stops the recorder once (`stop` and a rescue may both ask) and keeps what it handed over. */
  private stopRecorder(session: Session): Promise<RecordedAudio | null> {
    if (!session.stopping) {
      const recorder = session.recorder;
      session.recorder = null;
      session.stopping = (recorder ? recorder.stop() : Promise.resolve(null)).then(
        (audio) => {
          session.audio = audio;
          session.previewUri = audio?.previewUri ?? null;
          // Ended while it stopped: nothing will take the recording made here.
          if (!isActive(session.view) && !session.rescuing) this.dropPreview(session);
          return audio;
        },
        // The audio sent so far still counts.
        () => null,
      );
    }
    return session.stopping;
  }

  /**
   * The dictation failed on the way (a chunk or the finish refused, the daemon side failed it). A
   * `VoiceInput` recording is kept (`rescue`); typing ends with the reason, on both sides.
   */
  private async fail(session: Session, problem: DictationProblem): Promise<void> {
    if (session.keep && problem.reason !== "empty") return this.rescue(session, problem);
    this.step(session, { type: "error", problem });
    this.release(session);
    this.tellCancel(session);
  }

  /**
   * Hands a `VoiceInput` recording to `keep` (an upload) when the daemon side cannot store it:
   * the recorder is stopped if it still records, the daemon side is told to throw its part away,
   * and the field says that the recording goes without its words (`salvaged`). An empty
   * recording, or none, ends with the reason.
   */
  private async rescue(session: Session, problem: DictationProblem): Promise<void> {
    if (session.rescuing || !isActive(session.view)) return;
    session.rescuing = true;
    if (session.view.phase === "listening") this.step(session, { type: "stop" });
    const audio = await this.stopRecorder(session);
    this.release(session);
    this.tellCancel(session);
    if (!isActive(session.view)) return;
    if (!audio || audio.size === 0 || !session.keep) {
      this.step(session, { type: "error", problem });
      return;
    }
    session.delivered = true;
    try {
      session.keep(audio);
    } catch (error) {
      this.step(session, { type: "error", problem: { reason: "not_stored", detail: detailOf(error) } });
      return;
    }
    // The upload shows the recording from now on (and plays it here).
    session.previewUri = null;
    // The why: the daemon side's words, else its reason; nothing more when the user chose it.
    const detail = problem.detail ?? (problem.reason === "salvaged" ? undefined : problem.reason);
    this.step(session, { type: "final", text: "", note: { reason: "salvaged", ...(detail ? { detail } : {}) } });
  }

  /**
   * Throws the dictation away, here and on the daemon side. A `VoiceInput` recording that was
   * already stopped (its words are being recognized) is kept without its words instead: the user
   * stopped waiting for the words, not for the recording.
   */
  async cancel(key: string): Promise<void> {
    const session = this.sessions.get(key);
    if (!session || !isActive(session.view)) return;
    // A continuation keeps no recording of its own here: only the daemon side has both parts.
    if (session.keep && !session.continueFrom && (session.view.phase === "stopping" || session.view.phase === "transcribing")) return this.rescue(session, { reason: "salvaged" });
    this.step(session, { type: "cancel" });
    this.release(session);
    this.tellCancel(session);
  }

  /** Forgets a dictation that has ended (its line under the field goes). */
  forget(key: string): void {
    const session = this.sessions.get(key);
    if (!session || isActive(session.view)) return;
    this.sessions.delete(key);
    this.changed();
  }

  /** A snapshot of the daemon side, from the field's subscription. */
  onSnapshot(key: string, sessionId: string, snapshot: DictationSnapshot): void {
    const session = this.sessions.get(key);
    if (!session || session.id !== sessionId) return;
    // The daemon side failed a recording (it could not store it, it lost the dictation): the
    // device's copy goes as an upload.
    if (snapshot.state === "failed" && session.keep && snapshot.reason !== "empty" && (session.view.phase === "listening" || session.view.phase === "stopping" || session.view.phase === "transcribing" || session.view.phase === "holding")) {
      void this.rescue(session, { reason: reasonOf(snapshot.reason, "failed"), ...(snapshot.detail ? { detail: snapshot.detail } : {}) });
      return;
    }
    const before = session.view;
    const after = fromSnapshot(before, snapshot);
    if (after === before) return;
    session.view = after;
    // The daemon side ended it (its limit, an error), maybe while this device still recorded.
    if (!isActive(after)) this.release(session);
    if (after.phase === "done") this.deliver(session);
    // A held recording keeps the copy made here for playback until the user chose.
    if (!isActive(after) && after.phase !== "held") this.dropPreview(session);
    this.settleContinuation(session);
    this.changed();
  }

  /**
   * A continuation of a held recording that ended: the combined result replaced the held one (the
   * daemon side let go of it), or the held one is shown again as it was, with why the continuation
   * ended (`continuationOutcome`).
   */
  private settleContinuation(session: Session): void {
    const previous = session.previous;
    if (!previous || this.sessions.get(session.key) !== session) return;
    const outcome = continuationOutcome(session.view);
    if (outcome === "running") return;
    session.previous = null;
    if (outcome === "replaced") {
      // The daemon side let go of it and of its audio.
      this.deps.onResolved?.(previous.id);
      return;
    }
    previous.view = { ...previous.view, problem: session.view.phase === "failed" ? session.view.problem : null };
    this.sessions.set(session.key, previous);
  }

  /** A place that can write the final text into the field `key`; returns the unbind function. */
  bindWriter(key: string, role: DictationRole, writer: DictationWriter): () => void {
    let roles = this.writers.get(key);
    if (!roles) {
      roles = new Map();
      this.writers.set(key, roles);
    }
    roles.set(role, writer);
    const session = this.sessions.get(key);
    if (session && session.view.phase === "done" && !session.delivered) this.deliver(session);
    return () => {
      const current = this.writers.get(key);
      if (current?.get(role) !== writer) return;
      current.delete(role);
      if (current.size === 0) this.writers.delete(key);
    };
  }

  private deliver(session: Session): void {
    if (session.delivered) return;
    const view = session.view;
    if (view.ref) {
      session.delivered = true;
      // A continuation's copy here is only its new part: the combined recording is played from the daemon.
      if (session.continueFrom) this.dropPreview(session);
      this.deps.adopt(session.key, view.ref, session.previewUri);
      // The upload registry has it now.
      session.previewUri = null;
      return;
    }
    const text = view.text ?? "";
    if (text.trim() === "" || session.target.kind !== "text") {
      session.delivered = true;
      return;
    }
    const roles = this.writers.get(session.key);
    if (!roles) return;
    const ordered = [roles.get(session.role), ...[...roles.entries()].filter(([role]) => role !== session.role).map(([, writer]) => writer)];
    for (const writer of ordered) {
      if (writer && writer(text)) {
        session.delivered = true;
        return;
      }
    }
  }

  /** Refused before a recorder was made. */
  private refuse(session: Session, problem: DictationProblem): DictationView {
    this.step(session, { type: "refused", problem });
    this.release(session);
    return session.view;
  }

  /**
   * Lets go of what the session holds on this device: its listeners and timers, the microphone
   * (`holder`), and the recorder, cancelled unless `stop` took it. Every end goes through here;
   * calling it again does nothing. While `start` awaits, the recorder is left to `start`, which
   * calls this again when it resumes.
   */
  private release(session: Session): void {
    this.cleanup(session);
    if (this.holding === session) this.holding = null;
    if (session.opening) return;
    const recorder = session.recorder;
    session.recorder = null;
    if (recorder) void recorder.cancel().catch(() => undefined);
  }

  /** Tells the daemon side to throw the dictation away, once, if it accepted it. */
  private tellCancel(session: Session): void {
    if (!session.daemonOpen || session.told) return;
    session.told = true;
    void session.transport.cancel({ sessionId: session.id }).catch(() => undefined);
  }

  private cleanup(session: Session): void {
    const cleanups = session.cleanups;
    session.cleanups = [];
    for (const run of cleanups) {
      try {
        run();
      } catch {
        // Nothing left to undo.
      }
    }
  }

  /** The recording made here for playback, when the dictation ended and nothing took it. */
  private dropPreview(session: Session): void {
    const uri = session.previewUri;
    session.previewUri = null;
    if (uri) this.deps.releasePreview?.(uri);
  }

  private step(session: Session, event: DictationEvent): void {
    const next = dictationStep(session.view, event);
    if (next === session.view) return;
    session.view = next;
    if (!isActive(next) && next.phase !== "held") this.dropPreview(session);
    this.settleContinuation(session);
    this.changed();
  }

  private changed(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }
}
