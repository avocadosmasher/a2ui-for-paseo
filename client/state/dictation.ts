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
  dictationStep,
  fromSnapshot,
  isActive,
  newSessionId,
  type DictationEvent,
  type DictationProblem,
  type DictationReason,
  type DictationSnapshot,
  type DictationTarget,
  type DictationView,
} from "../../shared/dictation";
import type { DictationRpcResult } from "../../shared/protocol/dictation";
import { DICTATION_CHUNK_BYTES, PcmChunker } from "../../shared/pcm";
import type { PcmRecorder } from "../media/types";
import { ChunkSender } from "./dictation-send";

/** The requests, as a form's surface view binds them (`useRpc`). */
export interface DictationTransport {
  status(): Promise<{ available: boolean; reason?: string; detail?: string }>;
  start(input: { sessionId: string; target: DictationTarget }): Promise<DictationRpcResult>;
  chunk(bytes: Uint8Array): Promise<DictationRpcResult>;
  finish(input: { sessionId: string; finalSeq: number }): Promise<DictationRpcResult>;
  cancel(input: { sessionId: string }): Promise<DictationRpcResult>;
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
  recorder: PcmRecorder | null;
  chunker: PcmChunker;
  sender: ChunkSender | null;
  startedAt: number;
  previewUri: string | null;
  delivered: boolean;
  cleanups: (() => void)[];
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
  private holderKey: string | null = null;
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
    return this.holderKey;
  }

  elapsedMs(key: string): number {
    const session = this.sessions.get(key);
    return session && session.startedAt > 0 ? this.now() - session.startedAt : 0;
  }

  async start(input: { key: string; role: DictationRole; target: DictationTarget; transport: DictationTransport; maxSeconds: number }): Promise<DictationView> {
    const existing = this.sessions.get(input.key);
    if (existing && isActive(existing.view)) return existing.view;
    const session: Session = {
      key: input.key,
      id: newSessionId(),
      role: input.role,
      target: input.target,
      transport: input.transport,
      maxSeconds: input.maxSeconds,
      view: dictationStep(DICTATION_IDLE, { type: "start" }),
      recorder: null,
      chunker: new PcmChunker(DICTATION_CHUNK_BYTES),
      sender: null,
      startedAt: 0,
      previewUri: null,
      delivered: false,
      cleanups: [],
    };
    this.sessions.set(input.key, session);
    if (this.holderKey !== null && this.holderKey !== input.key) return this.refuse(session, { reason: "busy" });
    this.holderKey = input.key;
    this.changed();

    const recorder = this.deps.createRecorder(input.role === "voice");
    if (!recorder) return this.refuse(session, { reason: "no_microphone" });
    let granted = false;
    try {
      granted = await recorder.permission();
    } catch {
      granted = false;
    }
    if (!granted) return this.refuse(session, { reason: "microphone" });
    if (phaseOf(session) !== "starting") return this.abandon(session, recorder);

    let started: DictationRpcResult;
    try {
      started = await input.transport.start({ sessionId: session.id, target: input.target });
    } catch (error) {
      started = { ok: false, reason: "daemon", detail: detailOf(error) };
    }
    if (!started.ok) return this.refuse(session, problemOfResult(started, "failed"));
    if (phaseOf(session) !== "starting") {
      this.tellCancel(session);
      return this.abandon(session, recorder);
    }

    const sender = new ChunkSender(
      (seq, bytes) => input.transport.chunk(encodeChunk(session.id, seq, bytes)).then((result) => result.ok),
      { maxBatchBytes: MAX_BATCH_BYTES },
    );
    session.sender = sender;
    session.cleanups.push(
      recorder.onData((chunk) => {
        for (const part of session.chunker.push(chunk)) sender.push(part);
      }),
      recorder.onInterrupted(() => void this.stop(input.key)),
    );
    try {
      await recorder.start();
    } catch (error) {
      this.tellCancel(session);
      return this.refuse(session, problemOfMediaError(error));
    }
    session.recorder = recorder;
    session.startedAt = this.now();
    session.cleanups.push(this.deps.onBackground(() => void this.stop(input.key)));
    const timer = setInterval(() => {
      if (this.elapsedMs(input.key) >= session.maxSeconds * 1000) void this.stop(input.key);
    }, 250);
    session.cleanups.push(() => clearInterval(timer));
    this.step(session, { type: "started" });
    return session.view;
  }

  /** Stops the recording; the words follow. A dictation still starting is cancelled. */
  async stop(key: string): Promise<void> {
    const session = this.sessions.get(key);
    if (!session) return;
    if (session.view.phase === "starting") {
      this.step(session, { type: "stop" });
      return;
    }
    if (session.view.phase !== "listening") return;
    this.step(session, { type: "stop" });
    const recorder = session.recorder;
    session.recorder = null;
    try {
      const audio = recorder ? await recorder.stop() : null;
      session.previewUri = audio?.previewUri ?? null;
    } catch {
      // The audio sent so far still counts.
    }
    this.cleanup(session);
    this.releaseMicrophone(session);
    const sender = session.sender!;
    const rest = session.chunker.flush();
    if (rest) sender.push(rest);
    let finalSeq: number;
    try {
      finalSeq = await sender.drain();
    } catch (error) {
      this.tellCancel(session);
      this.step(session, { type: "error", problem: { reason: "daemon", detail: detailOf(error) } });
      return;
    }
    // Cancelled meanwhile, or ended by the daemon side.
    if (phaseOf(session) !== "stopping") return;
    let finished: DictationRpcResult;
    try {
      finished = await session.transport.finish({ sessionId: session.id, finalSeq });
    } catch (error) {
      finished = { ok: false, reason: "daemon", detail: detailOf(error) };
    }
    if (!finished.ok) {
      this.step(session, { type: "error", problem: problemOfResult(finished, "failed") });
      return;
    }
    this.step(session, { type: "sent" });
  }

  /** Throws the dictation away, here and on the daemon side. */
  async cancel(key: string): Promise<void> {
    const session = this.sessions.get(key);
    if (!session || !isActive(session.view)) return;
    const recorder = session.recorder;
    session.recorder = null;
    this.cleanup(session);
    this.releaseMicrophone(session);
    this.step(session, { type: "cancel" });
    if (session.sender) this.tellCancel(session);
    await recorder?.cancel().catch(() => undefined);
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
    const before = session.view;
    const after = fromSnapshot(before, snapshot);
    if (after === before) return;
    session.view = after;
    if (!isActive(after)) {
      // The daemon side ended it (its limit, an error) while this device still recorded.
      const recorder = session.recorder;
      session.recorder = null;
      this.cleanup(session);
      this.releaseMicrophone(session);
      void recorder?.cancel().catch(() => undefined);
    }
    if (after.phase === "done") this.deliver(session);
    this.changed();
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
      this.deps.adopt(session.key, view.ref, session.previewUri);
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

  private refuse(session: Session, problem: DictationProblem): DictationView {
    this.cleanup(session);
    this.releaseMicrophone(session);
    this.step(session, { type: "refused", problem });
    return session.view;
  }

  private abandon(session: Session, recorder: PcmRecorder): DictationView {
    void recorder.cancel().catch(() => undefined);
    this.cleanup(session);
    this.releaseMicrophone(session);
    this.changed();
    return session.view;
  }

  private tellCancel(session: Session): void {
    void session.transport.cancel({ sessionId: session.id }).catch(() => undefined);
  }

  private releaseMicrophone(session: Session): void {
    if (this.holderKey === session.key) this.holderKey = null;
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

  private step(session: Session, event: DictationEvent): void {
    const next = dictationStep(session.view, event);
    if (next === session.view) return;
    session.view = next;
    this.changed();
  }

  private changed(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }
}
