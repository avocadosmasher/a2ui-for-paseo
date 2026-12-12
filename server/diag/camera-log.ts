/**
 * DIAG (temporary: the camera's diagnostics trail; see `shared/protocol/diag.ts`). The plugin's
 * server writes the events a phone sends as lines to `<data root>/diag/camera.log`:
 *
 *   2026-12-12T09:00:00.000Z dev=2026-12-12T08:59:58.500Z ctx=a1b2c3d4 pick_resolve pick=ab12 ms=5321 result=asset
 *
 * (the server's time, the device's, the JavaScript context, the kind, the fields). At most
 * `DIAG_EVENTS_PER_MINUTE` events a minute are written (the rest are counted and the count is
 * written once it writes again); the file never grows beyond `DIAG_MAX_BYTES`: a full one becomes
 * `camera.log.1` (the one before goes). Writes run one at a time.
 */
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { diagCameraRpc, type DiagEvent } from "../../shared/protocol/diag";

export const DIAG_EVENTS_PER_MINUTE = 120;
export const DIAG_MAX_BYTES = 256 * 1024;
const LINE_MAX_CHARS = 400;

function iso(ms: number): string {
  return Number.isFinite(ms) && Math.abs(ms) < 8.64e15 ? new Date(ms).toISOString() : "?";
}

/** One event as a line of the log (the values were checked by the request's schema). */
export function formatDiagLine(event: DiagEvent, receivedAt: number): string {
  const fields = Object.entries(event.data ?? {}).map(([key, value]) => `${key}=${typeof value === "number" ? Math.round(value * 1000) / 1000 : String(value)}`);
  const line = [iso(receivedAt), `dev=${iso(event.t)}`, `ctx=${event.ctx}`, event.ev, ...fields].join(" ");
  return `${line.slice(0, LINE_MAX_CHARS)}\n`;
}

/** At most `perMinute` events in a minute (a window that starts with its first event); the rest are counted. */
export class DiagRate {
  private windowStart = Number.NEGATIVE_INFINITY;
  private used = 0;
  private droppedCount = 0;

  constructor(private readonly perMinute: number = DIAG_EVENTS_PER_MINUTE) {}

  /** How many of `count` events may be written now. */
  take(count: number, now: number): number {
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now;
      this.used = 0;
    }
    const allowed = Math.max(0, Math.min(count, this.perMinute - this.used));
    this.used += allowed;
    this.droppedCount += count - allowed;
    return allowed;
  }

  /** Events dropped since the count was last written (and forgets the count). */
  dropped(): number {
    const count = this.droppedCount;
    this.droppedCount = 0;
    return count;
  }
}

export class CameraDiagLog {
  private readonly rate: DiagRate;
  private readonly maxBytes: number;
  private queue: Promise<unknown> = Promise.resolve();
  private pendingDropped = 0;

  constructor(
    private readonly root: string,
    private readonly now: () => number = Date.now,
    options: { perMinute?: number; maxBytes?: number } = {},
  ) {
    this.rate = new DiagRate(options.perMinute ?? DIAG_EVENTS_PER_MINUTE);
    this.maxBytes = options.maxBytes ?? DIAG_MAX_BYTES;
  }

  private get dir(): string {
    return join(this.root, "diag");
  }

  append(events: readonly DiagEvent[]): Promise<{ ok: boolean; written: number }> {
    const at = this.now();
    const allowed = this.rate.take(events.length, at);
    this.pendingDropped += this.rate.dropped();
    if (allowed === 0) return Promise.resolve({ ok: true, written: 0 });
    let text = "";
    if (this.pendingDropped > 0) {
      text += formatDiagLine({ t: at, ctx: "0", ev: "diag_dropped", data: { n: this.pendingDropped } }, at);
      this.pendingDropped = 0;
    }
    for (const event of events.slice(0, allowed)) text += formatDiagLine(event, at);
    const task = this.queue.then(() => this.write(text)).then(
      () => ({ ok: true, written: allowed }),
      (error: unknown) => {
        console.error("[a2ui-for-paseo] DIAG: could not write the camera log:", error);
        return { ok: false, written: 0 };
      },
    );
    this.queue = task;
    return task;
  }

  private async write(text: string): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file = join(this.dir, "camera.log");
    // The lines are ASCII (the request's schema lets nothing else in): one byte a character.
    const kept = text.length > this.maxBytes ? text.slice(-this.maxBytes) : text;
    const size = (await stat(file).catch(() => null))?.size ?? 0;
    if (size > 0 && size + kept.length > this.maxBytes) await rename(file, `${file}.1`);
    await appendFile(file, Uint8Array.from(kept, (char) => char.charCodeAt(0) & 0x7f));
  }
}

/** DIAG: the request, and a line when the plugin's server starts (a restart of the daemon or the plugin shows). */
export function registerCameraDiag(server: PluginServerContext, root: string): void {
  const log = new CameraDiagLog(root);
  void log.append([{ t: Date.now(), ctx: "0", ev: "server_start", data: {} }]);
  server.handle(diagCameraRpc, (input) => log.append(input.events));
}
