/**
 * A photo taken or picked on a phone must survive the app being ended while the camera or the
 * photo library is in front. The pure parts; `./native.ts` does the device's side.
 *
 * Why it is needed. On Android the camera is another app. While it is in front the system may end
 * Paseo's process (memory) or its activity; the JavaScript that awaited `launchCameraAsync` is
 * then gone, so its promise never resolves, and everything the plugin kept in memory (the
 * thumbnails, a running upload) with it. expo-image-picker keeps the result of a pick whose
 * launching activity was destroyed, for `getPendingResultAsync` (ImagePickerModule.kt,
 * `handleResultUponActivityDestruction`); its registry saves what it needs only when the activity
 * is destroyed (`AppContextActivityResultRegistry.persistInstanceState`, called from
 * `onHostDestroy`), so after the process itself was ended it may have nothing. The camera has
 * still written the photo into the file the picker made for it, `<cache>/ImagePicker/<uuid>.jpeg`
 * (`launchCameraAsync`: its `finally` that deletes it never ran).
 *
 * So, before the picker opens, the field the pick is for is written to a small file in the app's
 * document folder (`PickIntent`); after a restart, when an attachment field is drawn, the device
 * reads it, takes the result Android kept (`assetOfPendingResult`), else the photo the camera
 * wrote (`leftoverCapture`), and hands the file to that field (`UploadRegistry.offer`). The
 * intent is deleted when the field took the file, or when the pick ended normally.
 */

/** How long a written intent counts (a pick left for longer is not resumed). */
export const PICK_INTENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A file the camera wrote may carry a time a little before the intent's (clocks, rounding). */
const CLOCK_SLACK_MS = 2000;
/** Back in the app for this long and this session's own pick still has no answer: it was orphaned. */
export const ORPHANED_PICK_MS = 10_000;

export interface PickIntent {
  version: 1;
  /** Random, so the session's own late answer and a recovery do not both take the same pick. */
  id: string;
  /** The field's key on the device (`<surfaceKey>\n<data path>`, `../state/uploads.ts`). */
  fieldKey: string;
  agentId: string;
  surfaceId: string;
  componentId: string;
  source: "camera" | "gallery";
  /** When the picker was opened (the device clock). */
  at: number;
  /** The recovered file, once found, so a second restart before the field took it still finds it. */
  uri?: string;
}

export function encodeIntent(intent: PickIntent): string {
  return JSON.stringify(intent);
}

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 4096;

/** The intent written in `text`, or null for anything else or one older than `PICK_INTENT_MAX_AGE_MS`. */
export function decodeIntent(text: unknown, now: number): PickIntent | null {
  if (typeof text !== "string" || text === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || !isText(v.id) || !isText(v.fieldKey) || !isText(v.agentId) || !isText(v.surfaceId) || !isText(v.componentId)) return null;
  if (v.source !== "camera" && v.source !== "gallery") return null;
  if (typeof v.at !== "number" || !Number.isFinite(v.at) || now - v.at > PICK_INTENT_MAX_AGE_MS) return null;
  if (v.uri !== undefined && !isText(v.uri)) return null;
  return {
    version: 1,
    id: v.id,
    fieldKey: v.fieldKey,
    agentId: v.agentId,
    surfaceId: v.surfaceId,
    componentId: v.componentId,
    source: v.source,
    at: v.at,
    ...(typeof v.uri === "string" ? { uri: v.uri } : {}),
  };
}

/** One picked image, as expo-image-picker describes it. */
export interface RecoveredAsset {
  uri: string;
  width: number;
  height: number;
  fileName?: string;
  mimeType?: string;
}

/** The image of a result of `getPendingResultAsync` (a pick, an error result, or null). */
export function assetOfPendingResult(result: unknown): RecoveredAsset | null {
  if (typeof result !== "object" || result === null) return null;
  const r = result as { canceled?: unknown; assets?: unknown };
  if (r.canceled !== false || !Array.isArray(r.assets)) return null;
  const asset = r.assets[0] as Record<string, unknown> | undefined;
  if (!asset || typeof asset.uri !== "string" || asset.uri === "") return null;
  return {
    uri: asset.uri,
    width: typeof asset.width === "number" ? asset.width : 0,
    height: typeof asset.height === "number" ? asset.height : 0,
    ...(typeof asset.fileName === "string" && asset.fileName ? { fileName: asset.fileName } : {}),
    ...(typeof asset.mimeType === "string" && asset.mimeType ? { mimeType: asset.mimeType } : {}),
  };
}

/** A file of the picker's cache folder: its URI, last change (ms) and size, null when unknown. */
export interface CacheEntry {
  uri: string;
  modified: number | null;
  size: number | null;
}

/**
 * The photo the camera wrote since the picker opened at `since`: the newest non-empty JPEG of
 * the picker's cache folder changed since then (the folder also holds the copies of earlier
 * picks, all older).
 */
export function leftoverCapture(entries: readonly CacheEntry[], since: number): string | null {
  let best: CacheEntry | null = null;
  for (const entry of entries) {
    if (!/\.jpe?g$/i.test(entry.uri)) continue;
    if (entry.size === null || entry.size <= 0 || entry.modified === null) continue;
    if (entry.modified < since - CLOCK_SLACK_MS) continue;
    if (!best || entry.modified > best.modified!) best = entry;
  }
  return best?.uri ?? null;
}

/**
 * How long the app has been in front: 0 while it is not (`activeSince` null: it went to the
 * background again, as it does around the camera), so a look scheduled by a short "active" does
 * not count time spent behind the camera.
 */
export function activeFor(activeSince: number | null, now: number): number {
  return activeSince === null ? 0 : Math.max(0, now - activeSince);
}

/**
 * Whether to look for a lost pick now: only when an intent is written, and not while this app
 * session's own pick still waits for its answer, unless the app has been back for
 * `ORPHANED_PICK_MS` without one (Android made the activity again and dropped the answer).
 */
export function shouldRecover(input: { intent: PickIntent | null; waiting: boolean; activeForMs: number }): boolean {
  if (!input.intent) return false;
  return !input.waiting || input.activeForMs >= ORPHANED_PICK_MS;
}
