import { Linking, Platform } from "react-native";
import { IMAGE_MAX_SIDE, mimeOfName, scaledSize } from "../shared/attachments";
import { Pcm16Resampler, pcmDurationMs, pcmToWav } from "../shared/pcm";
import { MediaError, type AudioPlayback, type MediaCapabilities, type PcmRecorder, type PickedFile, type VoiceRecorder } from "./media/types";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}

/** What the time wheel reads of a browser `wheel` event. */
export interface WebWheelEvent {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  preventDefault(): void;
}
/** What the time pickers read of a browser `keydown` event. */
export interface WebKeyEvent {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault(): void;
}
type Listener = (event: never) => void;
interface WebElement {
  addEventListener(type: string, listener: Listener, options?: { passive?: boolean }): void;
  removeEventListener(type: string, listener: Listener): void;
  style: Record<string, string>;
}
function isWebElement(node: unknown): node is WebElement {
  return typeof node === "object" && node !== null && typeof (node as WebElement).addEventListener === "function" && typeof (node as WebElement).style === "object";
}

/**
 * Web only (a no-op elsewhere): mouse wheel and keys on the element a React Native view ref
 * holds (react-native-web hands back the DOM node). The wheel listener sits on the element
 * itself and is not passive, so `preventDefault` stops the sheet or page behind it from
 * scrolling while the element consumes the wheel (listeners on window or document are
 * passive in Chrome). `overscroll-behavior: contain` keeps a scroll from chaining to the page,
 * and `touch-action: none` leaves vertical touch drags to the element's own responder.
 * Used by the time wheels (`components/time-picker/WheelTime.tsx`).
 */
export function attachWebInput(node: unknown, handlers: { wheel?(event: WebWheelEvent): void; keydown?(event: WebKeyEvent): void }): () => void {
  if (Platform.OS !== "web" || !isWebElement(node)) return () => {};
  const element = node;
  const wheel = handlers.wheel as Listener | undefined;
  const keydown = handlers.keydown as Listener | undefined;
  if (wheel) {
    element.addEventListener("wheel", wheel, { passive: false });
    element.style.overscrollBehavior = "contain";
    element.style.touchAction = "none";
  }
  if (keydown) element.addEventListener("keydown", keydown);
  return () => {
    if (wheel) element.removeEventListener("wheel", wheel);
    if (keydown) element.removeEventListener("keydown", keydown);
  };
}

// ---------------------------------------------------------------------------------------
// Attachments (desktop app and browsers): file inputs, image downscaling, the microphone.
// The DOM is untyped here on purpose (no DOM library); every entry point checks what it uses.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dom = any;
const dom = (): Dom => globalThis as Dom;

/** A browser `File` or `Blob` as a picked file: read in slices, never whole. */
function blobFile(blob: Dom, name: string, mimeType: string, previewUri: string | null, extra: { width?: number; height?: number } = {}): PickedFile {
  return {
    name,
    mimeType,
    size: Number(blob.size) || 0,
    ...extra,
    previewUri,
    read: async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()),
  };
}

/** What the browser offers for attachment fields. The camera only where a file input opens it (a touch device). */
export function webCapabilities(): MediaCapabilities {
  if (Platform.OS !== "web") return { gallery: false, camera: false, files: false, record: false, play: false };
  const g = dom();
  const files = typeof g.document?.createElement === "function" && typeof g.File === "function";
  const touch = typeof g.matchMedia === "function" && g.matchMedia("(pointer: coarse)").matches === true;
  const record = typeof g.navigator?.mediaDevices?.getUserMedia === "function" && typeof g.MediaRecorder === "function";
  return { gallery: files, camera: files && touch, files, record, play: typeof g.Audio === "function" };
}

/**
 * Opens the browser's file dialog (`<input type="file">`, `capture` to open the camera on a
 * phone). Resolves with the chosen files, or null when the dialog was cancelled (browsers that
 * report the cancel; elsewhere the promise stays open, which costs nothing).
 */
export function pickWebFiles(accept: string, options: { capture?: boolean; multiple?: boolean } = {}): Promise<PickedFile[] | null> {
  const g = dom();
  return new Promise((resolve) => {
    const input = g.document.createElement("input");
    input.type = "file";
    input.accept = accept;
    if (options.multiple) input.multiple = true;
    if (options.capture) input.setAttribute("capture", "environment");
    input.style.display = "none";
    const done = (files: PickedFile[] | null) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => {
      const list: Dom[] = Array.from(input.files ?? []);
      done(list.map((file) => {
        const mimeType = mimeOfName(file.name, file.type);
        return blobFile(file, file.name || "file", mimeType, mimeType.startsWith("image/") ? g.URL.createObjectURL(file) : null);
      }));
    });
    input.addEventListener("cancel", () => done(null));
    g.document.body.appendChild(input);
    input.click();
  });
}

/** Lets go of a preview this module made: a browser object URL is revoked; anything else is left alone. */
export function releaseWebPreview(uri: string): void {
  if (Platform.OS !== "web" || !uri.startsWith("blob:")) return;
  try {
    dom().URL?.revokeObjectURL?.(uri);
  } catch {
    // Already revoked.
  }
}

/** An image downscaled to `IMAGE_MAX_SIDE` on its long side as JPEG (a canvas); the file itself when it is small or cannot be decoded. */
export async function downscaleWebImage(file: PickedFile): Promise<PickedFile> {
  const g = dom();
  if (Platform.OS !== "web" || typeof g.createImageBitmap !== "function" || !file.mimeType.startsWith("image/")) return file;
  try {
    const blob = new g.Blob([await file.read(0, file.size)], { type: file.mimeType });
    const bitmap = await g.createImageBitmap(blob);
    const target = scaledSize(bitmap.width, bitmap.height, IMAGE_MAX_SIDE);
    if (!target.scaled) {
      bitmap.close?.();
      return { ...file, width: bitmap.width, height: bitmap.height };
    }
    const canvas = g.document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, target.width, target.height);
    bitmap.close?.();
    const jpeg: Dom = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!jpeg) return file;
    const name = `${file.name.replace(/\.[A-Za-z0-9]{1,8}$/, "")}.jpg`;
    const scaled = blobFile(jpeg, name, "image/jpeg", g.URL.createObjectURL(jpeg), { width: target.width, height: target.height });
    // The original's preview is replaced by the downscaled one's.
    if (file.previewUri) releaseWebPreview(file.previewUri);
    return scaled;
  } catch (error) {
    console.warn("[a2ui-for-paseo] could not downscale the image; uploading it as it is:", error);
    return file;
  }
}

/** The first recording type this browser's `MediaRecorder` makes (Chrome and Electron: WebM/Opus; Safari: MP4/AAC). */
function recordingType(g: Dom): string {
  for (const type of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (typeof g.MediaRecorder.isTypeSupported !== "function" || g.MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

/** The microphone through `getUserMedia` and `MediaRecorder`; null where the browser has neither. */
export function createWebRecorder(): VoiceRecorder | null {
  const g = dom();
  if (Platform.OS !== "web" || typeof g.navigator?.mediaDevices?.getUserMedia !== "function" || typeof g.MediaRecorder !== "function") return null;
  let stream: Dom = null;
  let recorder: Dom = null;
  let chunks: Dom[] = [];
  let startedAt = 0;
  const stopTracks = () => {
    for (const track of stream?.getTracks?.() ?? []) track.stop();
    stream = null;
  };
  return {
    async permission() {
      try {
        stream = await g.navigator.mediaDevices.getUserMedia({ audio: true });
        return true;
      } catch {
        return false;
      }
    },
    async start() {
      stream ??= await g.navigator.mediaDevices.getUserMedia({ audio: true });
      const type = recordingType(g);
      recorder = type ? new g.MediaRecorder(stream, { mimeType: type }) : new g.MediaRecorder(stream);
      chunks = [];
      recorder.addEventListener("dataavailable", (event: Dom) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      });
      recorder.start(1000);
      startedAt = Date.now();
    },
    elapsedMs() {
      return recorder ? Date.now() - startedAt : 0;
    },
    async stop() {
      const current = recorder;
      if (!current) throw new MediaError("failed", "Nothing is being recorded.");
      const durationMs = Date.now() - startedAt;
      await new Promise<void>((done) => {
        current.addEventListener("stop", () => done());
        current.stop();
      });
      recorder = null;
      stopTracks();
      const mimeType = mimeOfName("", String(current.mimeType || "audio/webm"));
      const blob = new g.Blob(chunks, { type: mimeType });
      chunks = [];
      if (!blob.size) throw new MediaError("empty", "Nothing was recorded.");
      const extension = mimeType === "audio/mp4" ? "m4a" : mimeType === "audio/ogg" ? "ogg" : "webm";
      const name = `voice-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${extension}`;
      return { ...blobFile(blob, name, mimeType, g.URL.createObjectURL(blob)), durationMs };
    },
    async cancel() {
      try {
        recorder?.stop();
      } catch {
        // Already stopped.
      }
      recorder = null;
      chunks = [];
      stopTracks();
    },
  };
}

/** Plays a recording made in this browser (an object URL). */
export function createWebPlayer(uri: string): AudioPlayback | null {
  const g = dom();
  if (Platform.OS !== "web" || typeof g.Audio !== "function") return null;
  const audio = new g.Audio(uri);
  return {
    play() {
      if (audio.ended) audio.currentTime = 0;
      void audio.play()?.catch?.(() => undefined);
    },
    pause() {
      audio.pause();
    },
    release() {
      audio.pause();
      audio.src = "";
    },
  };
}

/** Whether this browser can record raw audio for voice typing (`getUserMedia` and Web Audio). */
export function webPcmCapable(): boolean {
  if (Platform.OS !== "web") return false;
  const g = dom();
  return typeof g.navigator?.mediaDevices?.getUserMedia === "function" && typeof (g.AudioContext ?? g.webkitAudioContext) === "function";
}

/**
 * Raw audio for voice typing: the microphone through `getUserMedia`, its samples taken with a
 * Web Audio `ScriptProcessorNode` (an `AudioWorklet` needs a module URL, which an app's content
 * policy may refuse) and resampled from the context's rate (44.1 or 48 kHz) to 16 kHz 16-bit
 * PCM (`Pcm16Resampler`). With `keepAudio` the recording is also kept, and `stop` hands it over
 * as a WAV file with an object URL to play it here.
 */
export function createWebPcmRecorder(options: { keepAudio: boolean }): PcmRecorder | null {
  if (!webPcmCapable()) return null;
  const g = dom();
  const Context = g.AudioContext ?? g.webkitAudioContext;
  const dataListeners = new Set<(chunk: Uint8Array) => void>();
  const interruptListeners = new Set<() => void>();
  let stream: Dom = null;
  let context: Dom = null;
  let source: Dom = null;
  let processor: Dom = null;
  let startedAt = 0;
  let bytes = 0;
  let kept: Uint8Array[] = [];
  let stopping = false;
  const getStream = () => g.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const release = () => {
    try {
      processor?.disconnect();
      source?.disconnect();
    } catch {
      // Already disconnected.
    }
    processor = null;
    source = null;
    void context?.close?.()?.catch?.(() => undefined);
    context = null;
    for (const track of stream?.getTracks?.() ?? []) track.stop();
    stream = null;
  };
  return {
    async permission() {
      try {
        stream = await getStream();
        return true;
      } catch {
        return false;
      }
    },
    async start() {
      stream ??= await getStream();
      stopping = false;
      bytes = 0;
      kept = [];
      context = new Context();
      if (context.state === "suspended") await context.resume?.();
      const resampler = new Pcm16Resampler(Number(context.sampleRate) || 48000);
      source = context.createMediaStreamSource(stream);
      processor = context.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event: Dom) => {
        if (!processor) return;
        const pcm = resampler.push(event.inputBuffer.getChannelData(0));
        if (pcm.length === 0) return;
        bytes += pcm.length;
        if (options.keepAudio) kept.push(pcm);
        for (const listener of [...dataListeners]) listener(pcm);
      };
      source.connect(processor);
      // A processor runs only while connected to the output; it writes nothing, so it is silent.
      processor.connect(context.destination);
      for (const track of stream.getTracks?.() ?? []) {
        track.addEventListener?.("ended", () => {
          if (stopping || !processor) return;
          for (const listener of [...interruptListeners]) listener();
        });
      }
      startedAt = Date.now();
    },
    elapsedMs() {
      return startedAt === 0 ? 0 : Date.now() - startedAt;
    },
    async stop() {
      stopping = true;
      release();
      const durationMs = pcmDurationMs(bytes);
      const wav = options.keepAudio ? pcmToWav(kept) : new Uint8Array(0);
      kept = [];
      const name = `voice-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.wav`;
      if (wav.length === 0) return { name, mimeType: "audio/wav", size: 0, previewUri: null, durationMs, read: async () => new Uint8Array(0) };
      const blob = new g.Blob([wav], { type: "audio/wav" });
      return { ...blobFile(blob, name, "audio/wav", g.URL.createObjectURL(blob)), durationMs };
    },
    async cancel() {
      stopping = true;
      kept = [];
      release();
    },
    onData(listener) {
      dataListeners.add(listener);
      return () => dataListeners.delete(listener);
    },
    onInterrupted(listener) {
      interruptListeners.add(listener);
      return () => interruptListeners.delete(listener);
    },
  };
}
