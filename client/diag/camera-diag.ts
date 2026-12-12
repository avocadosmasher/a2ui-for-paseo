/**
 * DIAG (temporary: the camera's diagnostics trail; remove this folder, `server/diag/`,
 * `shared/protocol/diag.ts` and the call sites marked DIAG).
 *
 * Why: the owner saw no splash screen when coming back from the camera, so "Android ended Paseo's
 * process" is probably not what happened, yet the photo and the thumbnails were lost (before the
 * recovery of a lost pick). This trail tells which it was:
 *
 * - `DIAG_CONTEXT`: a random id made once per evaluation of this bundle. A new id after the
 *   camera means the plugin's JavaScript started again; `rt` (kept on `globalThis`) tells whether
 *   the whole JavaScript runtime started again (a new `rt`) or Paseo evaluated the plugin again
 *   in the same runtime (the same `rt`, `evals` one higher).
 * - The app's states, the AttachmentInput and form row instances drawn and let go of (a field or a
 *   row drawn again has a new instance id), the picker's launch, its answer or failure, a pick
 *   still unanswered 3 s and 15 s after the app came back, and what a recovery looked for and found.
 *
 * Phones only. Events wait in a small buffer (`DiagBuffer`) until a form's view registers the
 * request (`useDiagSender`), then go in batches. Nothing personal and no image data: see
 * `shared/protocol/diag.ts`.
 */
import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { diagCameraRpc, type DiagEvent, type DiagEventKind } from "../../shared/protocol/diag";
import { DiagBuffer } from "./diag-buffer";

const ENABLED = Platform.OS === "ios" || Platform.OS === "android";
const BATCH_MAX = 50;
const FLUSH_DELAY_MS = 800;
/** After the app came back: when a pick still unanswered is written down. */
const PENDING_CHECKS_MS = [3000, 15_000];

function hex(digits: number): string {
  let out = "";
  for (let i = 0; i < digits; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

/** This evaluation of the plugin's client bundle. */
export const DIAG_CONTEXT = hex(8);

const buffer = new DiagBuffer();
const senders = new Set<(events: DiagEvent[]) => Promise<unknown>>();
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

function clean(data: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(data).slice(0, 8)) {
    if (!/^[a-z]{1,12}$/.test(key)) continue;
    if (typeof value === "number" ? Number.isFinite(value) : typeof value === "boolean" || /^[A-Za-z0-9_-]{0,40}$/.test(value)) out[key] = value;
  }
  return out;
}

/** DIAG: writes one event down (phones only). */
export function diag(ev: DiagEventKind, data: Record<string, string | number | boolean> = {}): void {
  if (!ENABLED) return;
  buffer.push({ t: Date.now(), ctx: DIAG_CONTEXT, ev, data: clean(data) });
  schedule();
}

function schedule(): void {
  if (timer !== null || sending || senders.size === 0 || buffer.size === 0) return;
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, FLUSH_DELAY_MS);
}

async function flush(): Promise<void> {
  const send = [...senders][senders.size - 1];
  if (!send || sending) return;
  sending = true;
  const lost = buffer.lost();
  const batch = buffer.take(lost > 0 ? BATCH_MAX - 1 : BATCH_MAX);
  if (lost > 0) batch.unshift({ t: Date.now(), ctx: DIAG_CONTEXT, ev: "diag_lost", data: { n: lost } });
  try {
    await send(batch);
  } catch {
    buffer.putBack(batch);
  } finally {
    sending = false;
  }
  schedule();
}

/** DIAG: a form's view lends its request to the trail while it is drawn. */
export function useDiagSender(): void {
  const send = useRpc(diagCameraRpc);
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    if (!ENABLED) return undefined;
    const sender = (events: DiagEvent[]) => latest.current({ events });
    senders.add(sender);
    schedule();
    return () => {
      senders.delete(sender);
    };
  }, []);
}

/** DIAG: an instance id for a component, and its mount and unmount written down. */
export function useDiagInstance(mount: DiagEventKind, unmount: DiagEventKind): string {
  const id = useRef<string | null>(null);
  id.current ??= hex(6);
  useEffect(() => {
    const instance = id.current!;
    diag(mount, { id: instance });
    return () => diag(unmount, { id: instance });
  }, []);
  return id.current;
}

// The picks under way in this context, by id, with when they opened.
const pendingPicks = new Map<string, number>();

/** DIAG: the picker opened. */
export function diagPickLaunch(pick: string, src: string): void {
  pendingPicks.set(pick, Date.now());
  diag("pick_launch", { pick, src });
}

/** DIAG: the picker's promise answered or failed. */
export function diagPickEnd(pick: string, outcome: { result: "asset" | "cancelled" | "none" } | { error: unknown }): void {
  const at = pendingPicks.get(pick);
  pendingPicks.delete(pick);
  const ms = at === undefined ? -1 : Date.now() - at;
  if ("result" in outcome) diag("pick_resolve", { pick, ms, result: outcome.result });
  else diag("pick_reject", { pick, ms, err: String((outcome.error as { name?: unknown } | null)?.name ?? "Error").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) });
}

if (ENABLED) {
  // Kept on `globalThis`: the same runtime keeps it across evaluations of this bundle.
  const holder = globalThis as { __a2uiForPaseoDiag?: { rt: string; evals: number } };
  const runtime = (holder.__a2uiForPaseoDiag ??= { rt: hex(8), evals: 0 });
  runtime.evals += 1;
  const perf = (globalThis as { performance?: { now?: () => number } }).performance?.now?.();
  diag("bundle_eval", { rt: runtime.rt, evals: runtime.evals, perf: typeof perf === "number" ? Math.round(perf) : -1 });
  try {
    AppState.addEventListener("change", (state) => {
      diag("app_state", { state: String(state) });
      if (state !== "active") return;
      for (const delay of PENDING_CHECKS_MS) {
        setTimeout(() => {
          for (const [pick, at] of pendingPicks) diag("pick_pending", { pick, ms: Date.now() - at, after: delay });
        }, delay);
      }
    });
  } catch {
    // No app state here.
  }
}
