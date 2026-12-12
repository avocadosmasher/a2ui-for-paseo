/**
 * How a device sends the chunks of one dictation: one request at a time, in order, numbered
 * from 0 (`seq`, which the daemon also orders by). Chunks that pile up while a request is
 * under way (a slow connection) go together in the next one, up to `maxBatchBytes`, so the
 * stream never falls further behind than one request.
 *
 * A request that could not be made (it threw: the connection dropped, the request timed out) is
 * tried again, three times in all with a growing pause, like an upload's chunk (the daemon side
 * takes a chunk sent twice once). A chunk the daemon side refused is not tried again. When a
 * chunk is given up, the sending stops, `onFail` is told at once (the device stops recording
 * then, without waiting for the user to press stop) and `drain` rejects. No React, no platform
 * code.
 */
import type { DictationProblem, DictationReason } from "../../shared/dictation";
import { DICTATION_REASONS } from "../../shared/dictation";

/** The daemon side's answer to a chunk (`true`: taken). */
export type ChunkAnswer = boolean | { ok: boolean; reason?: string; detail?: string };

/** Why the sending stopped. */
export class ChunkFailure extends Error {
  constructor(readonly problem: DictationProblem) {
    super(problem.detail ?? problem.reason);
  }
}

export const CHUNK_TRIES = 3;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function reasonOf(value: string | undefined): DictationReason {
  return value !== undefined && (DICTATION_REASONS as readonly string[]).includes(value) ? (value as DictationReason) : "failed";
}

export class ChunkSender {
  private readonly queue: Uint8Array[] = [];
  private sending = false;
  private seq = 0;
  private error: ChunkFailure | null = null;
  private waiters: { resolve(seq: number): void; reject(error: Error): void }[] = [];
  private readonly maxBatchBytes: number;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly onFail: ((error: ChunkFailure) => void) | undefined;

  constructor(
    private readonly send: (seq: number, bytes: Uint8Array) => Promise<ChunkAnswer>,
    options: { maxBatchBytes: number; wait?: (ms: number) => Promise<void>; onFail?: (error: ChunkFailure) => void },
  ) {
    this.maxBatchBytes = options.maxBatchBytes;
    this.wait = options.wait ?? pause;
    this.onFail = options.onFail;
  }

  /** The failure that stopped the sending, if any. */
  get failed(): ChunkFailure | null {
    return this.error;
  }

  push(bytes: Uint8Array): void {
    if (this.error || bytes.length === 0) return;
    this.queue.push(bytes);
    this.pump();
  }

  /** Resolves with the last `seq` sent (-1 when none) once everything pushed is sent. */
  drain(): Promise<number> {
    if (this.error) return Promise.reject(this.error);
    if (!this.sending && this.queue.length === 0) return Promise.resolve(this.seq - 1);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  private batch(): Uint8Array {
    let size = 0;
    let count = 0;
    while (count < this.queue.length && (count === 0 || size + this.queue[count]!.length <= this.maxBatchBytes)) {
      size += this.queue[count]!.length;
      count += 1;
    }
    const parts = this.queue.splice(0, count);
    if (parts.length === 1) return parts[0]!;
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  /** One chunk, tried again while the request itself fails; the daemon side's answer otherwise. */
  private async deliver(seq: number, bytes: Uint8Array): Promise<ChunkFailure | null> {
    for (let attempt = 1; ; attempt += 1) {
      let answer: ChunkAnswer;
      try {
        answer = await this.send(seq, bytes);
      } catch (error) {
        if (attempt >= CHUNK_TRIES) return new ChunkFailure({ reason: "daemon", detail: error instanceof Error ? error.message : String(error) });
        await this.wait(500 * attempt);
        continue;
      }
      if (answer === true || (typeof answer === "object" && answer.ok)) return null;
      if (typeof answer === "object") return new ChunkFailure({ reason: reasonOf(answer.reason), ...(answer.detail ? { detail: answer.detail } : { detail: `Chunk ${seq} was refused.` }) });
      return new ChunkFailure({ reason: "failed", detail: `Chunk ${seq} was refused.` });
    }
  }

  private pump(): void {
    if (this.sending || this.error || this.queue.length === 0) return;
    this.sending = true;
    const seq = this.seq;
    this.seq += 1;
    const bytes = this.batch();
    void this.deliver(seq, bytes).then((failure) => {
      this.sending = false;
      if (failure) return this.fail(failure);
      if (this.queue.length > 0) return this.pump();
      this.settle();
    });
  }

  private settle(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter.resolve(this.seq - 1);
  }

  private fail(error: ChunkFailure): void {
    this.error = error;
    this.queue.length = 0;
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter.reject(error);
    try {
      this.onFail?.(error);
    } catch {
      // The listener's own failure changes nothing here.
    }
  }
}
