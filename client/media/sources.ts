/**
 * The device side of attachment fields, one API for every platform: what the device can do,
 * picking images and files, recording, playing. iOS and Android use the app's Expo modules
 * (`./native.ts`, undocumented, found at run time); the desktop app and browsers use web APIs
 * (`../web.ts`).
 */
import { Platform } from "react-native";
import { createWebPcmRecorder, createWebPlayer, createWebRecorder, downscaleWebImage, pickWebFiles, releaseWebPreview, webCapabilities, webPcmCapable } from "../web";
import { createNativePcmRecorder, createNativePlayer, createNativeRecorder, nativeCapabilities, nativePcmCapable, pickNativeDocument, pickNativeImage } from "./native";
import type { AudioPlayback, MediaCapabilities, PcmRecorder, PickedFile, VoiceRecorder } from "./types";

export type PickSource = "gallery" | "camera" | "files";

export function mediaCapabilities(): MediaCapabilities {
  return Platform.OS === "web" ? webCapabilities() : nativeCapabilities();
}

/**
 * Lets the user pick (or take) files from `source`. `imagesOnly` limits the file picker to
 * images. Images are downscaled on the device before they are handed over. An empty list:
 * the user cancelled.
 */
export async function pickFiles(source: PickSource, imagesOnly: boolean, room: number): Promise<PickedFile[]> {
  if (Platform.OS === "web") {
    const accept = source === "files" && !imagesOnly ? "" : "image/*";
    const picked = (await pickWebFiles(accept, { capture: source === "camera", multiple: source !== "camera" && room > 1 })) ?? [];
    return Promise.all(picked.slice(0, Math.max(room, 0)).map(downscaleWebImage));
  }
  const one = source === "files" ? await pickNativeDocument(imagesOnly) : await pickNativeImage(source);
  return one ? [one] : [];
}

export function createRecorder(): VoiceRecorder | null {
  return Platform.OS === "web" ? createWebRecorder() : createNativeRecorder();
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

export function createPlayer(uri: string): AudioPlayback | null {
  return Platform.OS === "web" ? createWebPlayer(uri) : createNativePlayer(uri);
}
