/**
 * This device's edits of one surface that the server has not confirmed yet.
 *
 * Kept outside React on purpose: timeline rows are virtualised, the app can go to the
 * background, and a form moves to a new row when a turn ends. An edit must survive all of
 * that, so the outbox of a surface lives for as long as it holds something:
 * - a row that mounts again (or the form's new row) shows the same unsaved edits;
 * - a save that did not reach the server is sent again with a growing delay, also while no
 *   row is mounted (a limited number of times, then again when the form is next shown);
 * - requests run one after another, so saves reach the server in the order the edits were
 *   made and a submit follows the saves before it;
 * - a drag (a Slider) writes every value it passes at once, as `transient` edits: they are
 *   drawn like any edit but share one entry and are not saved after the usual pause, so the
 *   whole drag is one edit and one request, sent after the write that ends it.
 *
 * No React, no platform APIs except timers (injectable for tests).
 */
import type { JsonValue } from "../../shared/model/json";
import { getAt, setAt } from "../../shared/model/pointer";
import type { DraftOp, SurfaceRpcResult } from "../../shared/protocol/rpc";
import type { Message } from "../message";
import { MAX_UNATTENDED_RETRIES, retryDelayMs, saveOutcome, type SaveState } from "./save-policy";

export const SAVE_DELAY_MS = 700;
/**
 * How long a `transient` edit waits for the write that ends its gesture before it is saved
 * anyway. Only a safety net (a release that never came): a drag ends with a normal edit,
 * which saves after `SAVE_DELAY_MS`, and an unmount or the background flushes at once.
 */
export const DRAG_SAVE_DELAY_MS = 10000;

export interface LocalEdit {
  seq: number;
  path: string;
  value: JsonValue;
  /** What the row showed at `path` before this device's first unsaved edit of it. */
  base: { value?: JsonValue };
  /** Typed into an `obscured` input: the server never words the value as text (`DraftOp.masked`). */
  masked?: boolean;
  /** Written while a gesture is still going on (a drag); the next write of the path replaces it. */
  transient?: boolean;
}

export interface OutboxSnapshot {
  /** Edits to draw on top of the row until the row reports them applied. */
  edits: readonly LocalEdit[];
  saveState: SaveState;
  /** Why the server refused edits (messages for the form to word); null otherwise. */
  error: readonly Message[] | null;
}

export interface OutboxTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export type SendDrafts = (input: { seq: number; ops: DraftOp[] }) => Promise<SurfaceRpcResult>;

const systemTimers: OutboxTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** The row model with `edits` written over it; an edit that cannot be written is skipped. */
export function applyEdits(model: JsonValue, edits: readonly LocalEdit[]): JsonValue {
  let next = model;
  for (const edit of edits) {
    try {
      next = setAt(next, edit.path, edit.value);
    } catch {
      // The server will reject the same edit; keep the model readable.
    }
  }
  return next;
}

/**
 * Last write per path wins (with the base of the first); keeps the batch small. The `masked`
 * flag is kept when any of the merged edits had it: a value that was once hidden stays hidden.
 */
export function toOps(edits: readonly LocalEdit[]): DraftOp[] {
  const byPath = new Map<string, DraftOp>();
  for (const edit of edits) {
    const earlier = byPath.get(edit.path);
    const masked = earlier?.masked === true || edit.masked === true;
    byPath.set(edit.path, { path: edit.path, value: edit.value, base: earlier?.base ?? edit.base, ...(masked ? { masked: true } : {}) });
  }
  return [...byPath.values()];
}

export class SurfaceOutbox {
  private live: LocalEdit[] = [];
  private unsent: LocalEdit[] = [];
  private saveState: SaveState = "idle";
  private error: readonly Message[] | null = null;
  private attempt = 0;
  private saveTimer: unknown = null;
  private retryTimer: unknown = null;
  private queue: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private current: OutboxSnapshot = { edits: this.live, saveState: "idle", error: null };

  /** How to send a save; set by the mounted row and kept after it unmounts. */
  send: SendDrafts | null = null;

  constructor(
    private readonly timers: OutboxTimers = systemTimers,
    private readonly saveDelayMs = SAVE_DELAY_MS,
  ) {}

  readonly getSnapshot = (): OutboxSnapshot => this.current;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A row of this surface is on screen. */
  get attended(): boolean {
    return this.listeners.size > 0;
  }

  /** Nothing to keep: no edits, no request, no timer. */
  get empty(): boolean {
    return this.live.length === 0 && this.unsent.length === 0 && this.saveTimer === null && this.retryTimer === null;
  }

  get hasUnsent(): boolean {
    return this.unsent.length > 0;
  }

  private publish(change: Partial<Pick<OutboxSnapshot, "saveState" | "error">> = {}): void {
    if (change.saveState !== undefined) this.saveState = change.saveState;
    if (change.error !== undefined) this.error = change.error;
    this.current = { edits: this.live, saveState: this.saveState, error: this.error };
    for (const listener of [...this.listeners]) listener();
  }

  private clearTimers(): void {
    if (this.saveTimer !== null) this.timers.clear(this.saveTimer);
    if (this.retryTimer !== null) this.timers.clear(this.retryTimer);
    this.saveTimer = null;
    this.retryTimer = null;
  }

  /** The row reports this device's edits up to `applied` as stored: they need no overlay. */
  markApplied(applied: number): void {
    if (!this.live.some((edit) => edit.seq <= applied)) return;
    this.live = this.live.filter((edit) => edit.seq > applied);
    this.publish();
  }

  /**
   * A user edit: shown at once, saved after a short pause in typing.
   *
   * `transient` marks a value written while a gesture is still going on (a Slider being
   * dragged). It is drawn at once like any edit, but the gesture stays one edit: the next
   * write of the same path, transient or not, takes the place of the transient one (same
   * entry, same `base`), and no save is started until the write that ends the gesture
   * (only after `DRAG_SAVE_DELAY_MS`, so a gesture that never ends is not lost).
   */
  edit(input: { seq: number; path: string; value: JsonValue; rowModel: JsonValue; applied: number; masked?: boolean; transient?: boolean }): LocalEdit {
    // The gesture's earlier value, when it is still waiting to be sent and nothing was written after it.
    const last = this.unsent[this.unsent.length - 1];
    const replaced = last !== undefined && last.transient === true && last.path === input.path ? last : null;
    const pending = this.live.filter((edit) => edit.seq > input.applied && edit !== replaced);
    let base = replaced?.base ?? pending.find((edit) => edit.path === input.path)?.base;
    if (!base) {
      try {
        base = { value: getAt(input.rowModel, input.path) };
      } catch {
        base = {};
      }
    }
    const masked = input.masked === true || replaced?.masked === true;
    const edit: LocalEdit = {
      seq: input.seq,
      path: input.path,
      value: input.value,
      base,
      ...(masked ? { masked: true } : {}),
      ...(input.transient === true ? { transient: true } : {}),
    };
    this.live = [...pending, edit];
    if (replaced) this.unsent.pop();
    this.unsent.push(edit);
    if (this.saveTimer !== null) this.timers.clear(this.saveTimer);
    this.saveTimer = this.timers.set(
      () => {
        this.saveTimer = null;
        void this.flush();
      },
      input.transient === true ? DRAG_SAVE_DELAY_MS : this.saveDelayMs,
    );
    this.publish({ saveState: "pending", error: null });
    return edit;
  }

  /** Takes the edits that still have to be sent (for a save or to send with a submit). */
  take(): LocalEdit[] {
    return this.unsent.splice(0);
  }

  /** Puts back edits whose request did not reach the server. */
  restore(batch: readonly LocalEdit[]): void {
    this.unsent.unshift(...batch);
  }

  /** Removes edits the server refused: they are not in the row and will not be. */
  drop(batch: readonly LocalEdit[]): void {
    if (batch.length === 0) return;
    this.live = this.live.filter((edit) => !batch.includes(edit));
    this.publish();
  }

  /** A request that carried the edits has been answered. */
  settle(): void {
    this.attempt = 0;
    this.publish({ saveState: this.unsent.length > 0 ? "pending" : "idle" });
  }

  /** Runs `task` after the requests already queued; never rejects. */
  enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task).catch(() => undefined);
    this.queue = next;
    return next;
  }

  /** Like `enqueue`, for a request that sends the waiting edits itself (a submit). */
  run(task: () => Promise<void>): Promise<void> {
    this.clearTimers();
    return this.enqueue(task);
  }

  /** Sends the waiting edits now (unmount, app in the background, before another request). */
  flush(): Promise<void> {
    this.clearTimers();
    return this.enqueue(() => this.sendDrafts());
  }

  /** A row mounted: try again what could not be saved while nothing was on screen. */
  resume(): void {
    if (this.unsent.length > 0 && this.saveTimer === null && this.retryTimer === null) {
      this.attempt = 0;
      void this.flush();
    }
  }

  /** Saves the waiting edits later, with a delay that grows with every failed attempt. */
  retryLater(): void {
    this.attempt += 1;
    if (this.unsent.length === 0) return;
    this.publish({ saveState: "retrying" });
    // With no row on screen nobody sees the state; stop after a while and wait for `resume`.
    if (!this.attended && this.attempt > MAX_UNATTENDED_RETRIES) return;
    if (this.retryTimer !== null) this.timers.clear(this.retryTimer);
    this.retryTimer = this.timers.set(() => {
      this.retryTimer = null;
      void this.flush();
    }, retryDelayMs(this.attempt));
  }

  private async sendDrafts(): Promise<void> {
    if (this.unsent.length === 0 || !this.send) return;
    const batch = this.take();
    this.publish({ saveState: "saving" });
    let result: SurfaceRpcResult;
    try {
      result = await this.send({ seq: batch[batch.length - 1]!.seq, ops: toOps(batch) });
    } catch {
      // Connection problem: keep the edits on screen and send them again.
      this.restore(batch);
      this.retryLater();
      return;
    }
    const outcome = saveOutcome(result);
    this.attempt = 0;
    if (outcome.dropEdits) {
      this.live = this.live.filter((edit) => !batch.includes(edit));
      this.publish({ saveState: this.unsent.length > 0 ? "pending" : "error", error: outcome.message });
      return;
    }
    this.publish({ saveState: this.unsent.length > 0 ? "pending" : "idle" });
  }
}

const outboxes = new Map<string, SurfaceOutbox>();

/** The outbox of a surface on this device (one per agent and surface id). */
export function outboxFor(key: string): SurfaceOutbox {
  let box = outboxes.get(key);
  if (!box) {
    box = new SurfaceOutbox();
    outboxes.set(key, box);
  }
  return box;
}

/** Forgets outboxes that hold nothing and have no row on screen. */
export function sweepOutboxes(): void {
  for (const [key, box] of outboxes) {
    if (!box.attended && box.empty) outboxes.delete(key);
  }
}
