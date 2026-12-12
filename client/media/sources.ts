/**
 * The device side of attachment fields, one API for every platform: what the device can do,
 * picking images and files, recording, playing. iOS and Android use the app's Expo modules
 * (`./native.ts`, undocumented, found at run time); the desktop app and browsers use web APIs
 * (`../web.ts`).
 */
import { AppState, Platform } from "react-native";
import { createWebPcmRecorder, createWebPlayer, webObjectUrl, downscaleWebImage, pickWebFiles, releaseWebPreview, webCapabilities, webPcmCapable } from "../web";
import { clearIntent, createNativePcmRecorder, createNativePlayer, writeCacheFile, nativeCapabilities, nativeExpoPlayer, nativePcmCapable, pickNativeDocument, pickNativeImage, readPickIntent, recoverNativePick, type PickPlace } from "./native";
import { activeFor, shouldRecover, type PickIntent } from "./pending-pick";
import { cameraPhotoName } from "../../shared/attachments";
import { hostPlayAudio } from "../state/host-audio";
import { playbackRoute, type PlaybackRoute } from "../state/playback";
import { MediaError, type AudioPlayback, type MediaCapabilities, type PcmRecorder, type PickedFile } from "./types";

export type PickSource = "gallery" | "camera" | "files";

export function mediaCapabilities(): MediaCapabilities {
  if (Platform.OS === "web") return webCapabilities();
  const caps = nativeCapabilities();
  return { ...caps, play: playbackRouteHere() !== "none" };
}

/** How this device plays a recording (`playbackRoute`). */
export function playbackRouteHere(): PlaybackRoute {
  if (Platform.OS !== "web" && Platform.OS !== "ios" && Platform.OS !== "android") return "none";
  return playbackRoute({ web: Platform.OS === "web", hostPlayAudio: hostPlayAudio() !== null, expoPlayer: Platform.OS !== "web" && nativeExpoPlayer() });
}

/**
 * Lets the user pick (or take) files from `source`. `imagesOnly` limits the file picker to
 * images. Images are downscaled on the device before they are handed over. An empty list:
 * the user cancelled.
 */
export async function pickFiles(source: PickSource, imagesOnly: boolean, room: number, place?: PickPlace): Promise<PickedFile[]> {
  if (Platform.OS === "web") {
    const accept = source === "files" && !imagesOnly ? "" : "image/*";
    const picked = (await pickWebFiles(accept, { capture: source === "camera", multiple: source !== "camera" && room > 1 })) ?? [];
    const files = await Promise.all(picked.slice(0, Math.max(room, 0)).map(downscaleWebImage));
    // A photo the camera took is named after its time, like a phone's (`cameraPhotoName`).
    return source === "camera" ? files.map((file) => (file.mimeType === "image/jpeg" ? { ...file, name: cameraPhotoName(new Date()) } : file)) : files;
  }
  if (source === "files") {
    const one = await pickNativeDocument(imagesOnly);
    return one ? [one] : [];
  }
  watchAppState();
  waiting += 1;
  try {
    const one = await pickNativeImage(source, place, claim);
    return one ? [one] : [];
  } finally {
    waiting -= 1;
  }
}

// ---------------------------------------------------------------------------------------
// A pick the app was ended during (`./pending-pick.ts`)

/** Picks of this app session still waiting for their answer. */
let waiting = 0;
/** Picks taken (by their answer or by a recovery): the other one leaves it. */
const claimed = new Set<string>();
const claim = (id: string): boolean => {
  if (claimed.has(id)) return false;
  claimed.add(id);
  return true;
};
/** Since when the app is in front; null while it is not (behind the camera, in the background). */
let activeSince: number | null = Date.now();
let watching = false;
function watchAppState(): void {
  if (watching) return;
  watching = true;
  if (AppState.currentState !== "active") activeSince = null;
  AppState.addEventListener("change", (state) => {
    // Around the camera the state flips background, active, background, active: only the time
    // the app is in front now counts (`activeFor`).
    if (state === "active") activeSince ??= Date.now();
    else activeSince = null;
  });
}
let recovering: Promise<void> | null = null;

/**
 * Looks for an image picked for a field that the field did not get, because the app was ended
 * (or its activity made again) while the camera or the photo library was in front, and hands it
 * to `deliver` with the intent that names the field. Called when an attachment field is drawn and
 * when the app comes back; runs one at a time, and never while this session's own pick still
 * waits for its answer, unless that answer was lost (`shouldRecover`). When the field took the
 * file, `pickRecovered` deletes the written intent.
 */
export function recoverPick(deliver: (intent: PickIntent, file: PickedFile) => void): Promise<void> {
  if (Platform.OS === "web") return Promise.resolve();
  watchAppState();
  recovering ??= (async () => {
    const intent = await readPickIntent();
    const go = intent !== null && shouldRecover({ intent, waiting: waiting > 0, activeForMs: activeFor(activeSince, Date.now()) });
    if (!intent || !go) return;
    // Taken already in this session: by its own answer, or by a recovery whose file waits for its field.
    if (claimed.has(intent.id)) return;
    const file = await recoverNativePick(intent);
    if (!file) {
      // Nothing to recover (cancelled, or nothing was kept); a pick still waiting deletes it itself.
      if (waiting === 0) await clearIntent(intent.id);
      return;
    }
    // Taken only once the file is in hand: a late answer of this session's own pick that came
    // meanwhile keeps it (the picker deletes the camera's file once it answered).
    if (!claim(intent.id)) return;
    deliver(intent, file);
  })()
    .catch((error: unknown) => console.warn("[a2ui-for-paseo] could not recover a picked image:", error))
    .finally(() => {
      recovering = null;
    });
  return recovering;
}

/** The field took the recovered file: the written intent goes. */
export function pickRecovered(intent: PickIntent): void {
  void clearIntent(intent.id);
}

/** Whether this device can record raw audio for voice typing. */
export function pcmCapable(): boolean {
  return Platform.OS === "web" ? webPcmCapable() : nativePcmCapable();
}

/** A raw 16 kHz PCM recorder for voice typing (`PcmRecorder`); null where the device has none. */
export function createPcmRecorder(options: { keepAudio: boolean }): PcmRecorder | null {
  return Platform.OS === "web" ? createWebPcmRecorder(options) : createNativePcmRecorder(options);
}

/**
 * Lets go of a preview URI this device made (a thumbnail, a recording to play here): a browser's
 * object URL is revoked. A phone's previews are files in the app's cache, which the OS clears.
 */
export function releasePreview(uri: string): void {
  if (Platform.OS === "web") releaseWebPreview(uri);
}

/**
 * Plays a recording from a URI `playableUri` or the recorder made: HTML audio, or expo-audio's
 * player on a phone without Paseo's own audio output. Throws a `MediaError` with why it cannot.
 */
export function createPlayer(uri: string): AudioPlayback {
  if (Platform.OS !== "web") return createNativePlayer(uri);
  const player = createWebPlayer(uri);
  if (!player) throw new MediaError("unavailable", "This browser has no audio player.");
  return player;
}

/**
 * A URI this device plays the stored recording `id` from: an object URL in a browser, a file in
 * the app's cache on a phone (named by the id: a recording continued has a new one). Null when it
 * cannot make one.
 */
export async function playableUri(id: string, bytes: Uint8Array, mimeType: string): Promise<string | null> {
  if (Platform.OS === "web") return webObjectUrl(bytes, mimeType);
  const extension = mimeType === "audio/wav" || mimeType === "audio/x-wav" ? "wav" : mimeType === "audio/mp4" ? "m4a" : mimeType === "audio/webm" ? "webm" : "audio";
  return writeCacheFile(`a2ui-for-paseo-recording-${id.replace(/[^0-9a-z]/g, "")}.${extension}`, bytes);
}
