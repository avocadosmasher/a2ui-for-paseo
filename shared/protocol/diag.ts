/**
 * DIAG (temporary: the camera's diagnostics trail; remove this file with `server/diag/` and
 * `client/diag/` and their few call sites, all marked DIAG).
 *
 * A phone sends small events about the camera and the JavaScript around it; the plugin's server
 * writes them as lines to `$PASEO_HOME/plugin-data/a2ui-for-paseo/diag/camera.log`. An event holds
 * no image data and nothing personal: a fixed kind, the JavaScript context's random id, and at
 * most a few fields whose values are numbers, booleans or short plain words (random ids, an app
 * state, a source, a result). A path, a file name or any text with spaces or slashes cannot pass.
 */
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const DIAG_EVENT_KINDS = [
  /** The plugin's client bundle was evaluated (`rt`: the JS runtime's id, `evals`: evaluations in it, `perf`: performance.now()). */
  "bundle_eval",
  /** The app's state changed (`state`). */
  "app_state",
  /** An AttachmentInput was drawn / no longer drawn (`id`: its instance). */
  "attach_mount",
  "attach_unmount",
  /** A form's timeline row was drawn / no longer drawn (`id`: its instance). */
  "form_mount",
  "form_unmount",
  /** The picker was opened (`pick`: the pick's id, `src`). */
  "pick_launch",
  /** Its promise resolved (`result`: asset | cancelled | none, `ms`) or rejected (`err`: the error's name, `ms`). */
  "pick_resolve",
  "pick_reject",
  /** Back in the app with a pick still unanswered (`pick`, `ms` since it opened). */
  "pick_pending",
  /** A look for a pick the app was ended during (`intent`: one was written, `pick`, `age` ms, `waiting`, `active` ms). */
  "recover_check",
  /** What it found: the result Android kept, the camera's file in the cache, or nothing. */
  "recover_pending_hit",
  "recover_cache_hit",
  "recover_none",
  /** The recovered file was handed to its field. */
  "recover_offered",
  /** The plugin's server started (written by the server itself). */
  "server_start",
  /** The rate dropped events (written by the server itself, `n`). */
  "diag_dropped",
  /** The device let go of events it could not send (`n`). */
  "diag_lost",
] as const;
export type DiagEventKind = (typeof DIAG_EVENT_KINDS)[number];

const diagValue = z.union([z.number().finite(), z.boolean(), z.string().regex(/^[A-Za-z0-9_-]{0,40}$/)]);

export const diagEventSchema = z.object({
  /** The device's clock (ms). */
  t: z.number(),
  /** The JavaScript context's id, made once per evaluation of the plugin's client bundle. */
  ctx: z.string().regex(/^[0-9a-f]{1,16}$/),
  ev: z.enum(DIAG_EVENT_KINDS),
  data: z
    .record(z.string().regex(/^[a-z]{1,12}$/), diagValue)
    .refine((data) => Object.keys(data).length <= 8)
    .optional(),
});
export type DiagEvent = z.infer<typeof diagEventSchema>;

export const diagCameraRpc = defineRpc({
  name: "diag.camera",
  input: z.object({ events: z.array(diagEventSchema).max(50) }),
  output: z.object({ ok: z.boolean(), written: z.number().int() }),
});
