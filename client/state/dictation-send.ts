/**
 * How a device sends the chunks of one dictation: one request at a time, in order, numbered
 * from 0 (`seq`, which the daemon also orders by). Chunks that pile up while a request is
 * under way (a slow connection) go together in the next one, up to `maxBatchBytes`, so the
 * stream never falls further behind than one request. The first refused or failed request
 * stops the sending; `drain` then rejects. No React, no platform code.
 */

export class ChunkSender {
  private readonly queue: Uint8Array[] = [];
  private sending = false;
  private seq = 0;
  private error: Error | null = null;
  private waiters: { resolve(seq: number): void; reject(error: Error): void }[] = [];
  private readonly maxBatchBytes: number;

  constructor(
    private readonly send: (seq: number, bytes: Uint8Array) => Promise<boolean>,
    options: { maxBatchBytes: number },
  ) {
    this.maxBatchBytes = options.maxBatchBytes;
  }

  /** The failure that stopped the sending, if any. */
  get failed(): Error | null {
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

  private pump(): void {
    if (this.sending || this.error || this.queue.length === 0) return;
    this.sending = true;
    const seq = this.seq;
    this.seq += 1;
    const bytes = this.batch();
    let outcome: Promise<boolean>;
    try {
      outcome = this.send(seq, bytes);
    } catch (error) {
      outcome = Promise.reject(error);
    }
    outcome.then(
      (ok) => {
        this.sending = false;
        if (!ok) return this.fail(new Error(`Chunk ${seq} was refused.`));
        if (this.queue.length > 0) return this.pump();
        this.settle();
      },
      (error: unknown) => {
        this.sending = false;
        this.fail(error instanceof Error ? error : new Error(String(error)));
      },
    );
  }

  private settle(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter.resolve(this.seq - 1);
  }

  private fail(error: Error): void {
    this.error = error;
    this.queue.length = 0;
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter.reject(error);
  }
}
