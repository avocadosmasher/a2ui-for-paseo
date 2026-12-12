/**
 * iOS and Android: the photo library, the camera, the document picker, the microphone and the
 * file system, through the Expo modules the Paseo app itself bundles.
 *
 * UNDOCUMENTED PATH. The plugin SDK offers none of this. A plugin's client code runs in the
 * app's JavaScript context, so the Expo module registry (`globalThis.expo.modules`, what
 * `requireNativeModule` of expo-modules-core reads first) is reachable. On Android (Paseo
 * 0.19.1, Expo SDK 57, bridgeless Hermes) a probe on the owner's phone called, with these
 * exact shapes: `ExponentImagePicker.launchImageLibraryAsync` / `launchCameraAsync` /
 * `requestCameraPermissionsAsync`, `ExpoDocumentPicker.getDocumentAsync`, `ExpoAudio`'s
 * `AudioRecorder` and `requestRecordingPermissionsAsync`, and
 * `new FileSystem.FileSystemFile(uri).base64()`. `ExpoImageManipulator` was present but not
 * called; `ExpoAudio.AudioPlayer` was not tried. iOS: written to the same Expo APIs, not
 * verified. Any Paseo update may change or remove this, so every module and every function
 * is looked up at run time; a control whose module is missing is not drawn (the field says
 * where else to attach), and every call is wrapped.
 *
 * Paseo's own composer records with a different engine (`ExpoTwoWayAudio`, raw PCM for its
 * dictation). The file recorder here does not touch it; voice typing does, through
 * `createNativePcmRecorder` at the end of this file, with the care described there.
 */
import { Platform, TurboModuleRegistry } from "react-native";
import { IMAGE_MAX_SIDE, base64ToBytes, mimeOfName, scaledSize } from "../../shared/attachments";
import { PCM_BYTES_PER_SECOND, pcmToWav } from "../../shared/pcm";
import { MediaError, type AudioPlayback, type MediaCapabilities, type PcmRecorder, type PickedFile, type RecordedAudio, type VoiceRecorder } from "./types";

/** A native module or one of its objects: untyped by nature. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Native = any;

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** The first of `names` that resolves, in the order expo-modules-core looks. */
function expoModule(names: readonly string[]): Native | null {
  for (const name of names) {
    const found =
      attempt(() => (globalThis as { expo?: { modules?: Record<string, Native> } }).expo?.modules?.[name]) ?? attempt(() => TurboModuleRegistry.get(name));
    if (found) return found;
  }
  return null;
}

const hasFunction = (target: Native, name: string): boolean => attempt(() => typeof target?.[name] === "function") === true;

const imagePicker = () => expoModule(["ExponentImagePicker", "ExpoImagePicker"]);
const documentPicker = () => expoModule(["ExpoDocumentPicker"]);
const audioModule = () => expoModule(["ExpoAudio"]);
const fileSystem = () => expoModule(["FileSystem"]);
const legacyFileSystem = () => expoModule(["ExponentFileSystem"]);
const imageManipulator = () => expoModule(["ExpoImageManipulator"]);

function canReadFiles(): boolean {
  return hasFunction(fileSystem(), "FileSystemFile") || hasFunction(legacyFileSystem(), "readAsStringAsync");
}

export function nativeCapabilities(): MediaCapabilities {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return { gallery: false, camera: false, files: false, record: false, play: false };
  const read = canReadFiles();
  const picker = imagePicker();
  const audio = audioModule();
  return {
    gallery: read && hasFunction(picker, "launchImageLibraryAsync"),
    camera: read && hasFunction(picker, "launchCameraAsync") && hasFunction(picker, "requestCameraPermissionsAsync"),
    files: read && hasFunction(documentPicker(), "getDocumentAsync"),
    record: read && hasFunction(audio, "AudioRecorder") && hasFunction(audio, "requestRecordingPermissionsAsync"),
    play: hasFunction(audio, "AudioPlayer"),
  };
}

/** The whole file through expo-file-system: the new `FileSystemFile` (verified), else the legacy module. */
async function readBytes(uri: string): Promise<Uint8Array> {
  const fs = fileSystem();
  if (hasFunction(fs, "FileSystemFile")) {
    let file: Native = null;
    try {
      file = new fs.FileSystemFile(uri);
      const text: unknown = await file.base64();
      const bytes = typeof text === "string" ? base64ToBytes(text) : null;
      if (bytes) return bytes;
    } catch {
      // Try the legacy module below.
    } finally {
      if (file && hasFunction(file, "release")) attempt(() => file.release());
    }
  }
  const legacy = legacyFileSystem();
  if (hasFunction(legacy, "readAsStringAsync")) {
    const text: unknown = await legacy.readAsStringAsync(uri, { encoding: "base64" });
    const bytes = typeof text === "string" ? base64ToBytes(text) : null;
    if (bytes) return bytes;
  }
  throw new MediaError("read", "The file could not be read on this device.");
}

function lastSegment(uri: string): string {
  const path = uri.split("?")[0] ?? uri;
  return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1)) || "file";
}

/** A file read into memory once; `read` slices it. */
async function loadedFile(uri: string, name: string, mimeType: string, extra: { width?: number; height?: number; preview?: boolean } = {}): Promise<PickedFile> {
  const bytes = await readBytes(uri);
  if (bytes.length === 0) throw new MediaError("empty", "The file is empty.");
  return {
    name,
    mimeType,
    size: bytes.length,
    ...(extra.width ? { width: extra.width } : {}),
    ...(extra.height ? { height: extra.height } : {}),
    previewUri: extra.preview === false ? null : uri,
    read: async (start, end) => bytes.subarray(start, end),
  };
}

/**
 * An image downscaled to `IMAGE_MAX_SIDE` on its long side, saved as JPEG, through
 * expo-image-manipulator (the context API of SDK 52 and later, else the legacy
 * `manipulateAsync`). Null when the image is small enough or the module is not there; the
 * original is uploaded then (the daemon still resizes what it sends to the agent).
 */
async function downscaled(uri: string, width: number, height: number): Promise<{ uri: string; width: number; height: number } | null> {
  const target = scaledSize(width, height, IMAGE_MAX_SIDE);
  if (!target.scaled) return null;
  const module = imageManipulator();
  try {
    if (hasFunction(module, "manipulate")) {
      const context = module.manipulate(uri);
      context.resize({ width: target.width, height: target.height });
      const image = await context.renderAsync();
      const saved = await image.saveAsync({ compress: 0.85, format: "jpeg" });
      if (typeof saved?.uri === "string") return { uri: saved.uri, width: saved.width ?? target.width, height: saved.height ?? target.height };
    } else if (hasFunction(module, "manipulateAsync")) {
      const saved = await module.manipulateAsync(uri, [{ resize: { width: target.width, height: target.height } }], { compress: 0.85, format: "jpeg" });
      if (typeof saved?.uri === "string") return { uri: saved.uri, width: saved.width ?? target.width, height: saved.height ?? target.height };
    }
  } catch (error) {
    console.warn("[a2ui-for-paseo] could not downscale the image; uploading it as it is:", error);
  }
  return null;
}

function jpegName(name: string): string {
  return `${name.replace(/\.[A-Za-z0-9]{1,8}$/, "")}.jpg`;
}

/** One image from the library or the camera, downscaled when large. Null when the user cancelled. */
export async function pickNativeImage(source: "gallery" | "camera"): Promise<PickedFile | null> {
  const picker = imagePicker();
  if (!picker) throw new MediaError("unavailable", "The image picker is not available.");
  if (source === "camera") {
    const permission = await picker.requestCameraPermissionsAsync();
    if (!permission?.granted) throw new MediaError("permission", "Camera permission was not granted.");
  }
  // The shape expo-image-picker's JS wrapper passes (SDK 57), as the probe called it.
  const options = { mediaTypes: ["images"], allowsEditing: false, allowsMultipleSelection: false, quality: 0.8, base64: false, exif: false };
  const result = source === "camera" ? await picker.launchCameraAsync(options) : await picker.launchImageLibraryAsync(options);
  const asset = result?.canceled ? null : result?.assets?.[0];
  if (!asset || typeof asset.uri !== "string") return null;
  const name = typeof asset.fileName === "string" && asset.fileName ? asset.fileName : lastSegment(asset.uri);
  const width = typeof asset.width === "number" ? asset.width : 0;
  const height = typeof asset.height === "number" ? asset.height : 0;
  const smaller = await downscaled(asset.uri, width, height);
  if (smaller) return loadedFile(smaller.uri, jpegName(name), "image/jpeg", { width: smaller.width, height: smaller.height });
  return loadedFile(asset.uri, name, mimeOfName(name, asset.mimeType), { width, height });
}

/** One file from the system's document picker, copied to the app's cache. Null when cancelled. */
export async function pickNativeDocument(imagesOnly: boolean): Promise<PickedFile | null> {
  const picker = documentPicker();
  if (!picker) throw new MediaError("unavailable", "The document picker is not available.");
  const result = await picker.getDocumentAsync({ type: [imagesOnly ? "image/*" : "*/*"], copyToCacheDirectory: true, multiple: false, base64: false });
  const asset = result?.canceled ? null : result?.assets?.[0];
  if (!asset || typeof asset.uri !== "string") return null;
  const name = typeof asset.name === "string" && asset.name ? asset.name : lastSegment(asset.uri);
  const mimeType = mimeOfName(name, asset.mimeType);
  return loadedFile(asset.uri, name, mimeType, { preview: mimeType.startsWith("image/") });
}

/**
 * expo-audio's high-quality preset, mono, flattened for this platform as its
 * `createRecordingOptions` does (the native constructor takes the flat shape): AAC in an
 * MPEG-4 container (`.m4a`).
 */
function recordingOptions(): Record<string, unknown> {
  const common = { extension: ".m4a", sampleRate: 44100, numberOfChannels: 1, bitRate: 64000, isMeteringEnabled: false };
  if (Platform.OS === "ios") return { ...common, outputFormat: "aac ", audioQuality: 0x7f, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false };
  return { ...common, outputFormat: "mpeg4", audioEncoder: "aac" };
}

/** The microphone through expo-audio's `AudioRecorder` (verified on Android), as an `.m4a` file. */
export function createNativeRecorder(): VoiceRecorder | null {
  const audio = audioModule();
  if (!hasFunction(audio, "AudioRecorder") || !hasFunction(audio, "requestRecordingPermissionsAsync")) return null;
  let recorder: Native = null;
  let startedAt = 0;
  let modeChanged = false;

  const restoreMode = async () => {
    if (!modeChanged) return;
    modeChanged = false;
    try {
      await audio.setAudioModeAsync({ allowsRecording: false });
    } catch {
      // Nothing to restore.
    }
  };
  const release = async () => {
    const current = recorder;
    recorder = null;
    if (!current) return;
    try {
      if (current.isRecording) await current.stop();
    } catch {
      // Already stopped.
    }
    if (hasFunction(current, "release")) attempt(() => current.release());
    await restoreMode();
  };

  return {
    async permission() {
      const answer = await audio.requestRecordingPermissionsAsync();
      return answer?.granted === true;
    },
    async start() {
      await release();
      if (Platform.OS === "ios" && hasFunction(audio, "setAudioModeAsync")) {
        await audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        modeChanged = true;
      }
      recorder = new audio.AudioRecorder(recordingOptions());
      // No options here: Paseo's expo-audio JS patches this method to flatten them.
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt = Date.now();
    },
    elapsedMs() {
      return recorder ? Date.now() - startedAt : 0;
    },
    async stop() {
      const current = recorder;
      if (!current) throw new MediaError("failed", "Nothing is being recorded.");
      const status = attempt(() => current.getStatus());
      const wallClock = Date.now() - startedAt;
      await current.stop();
      const uri: unknown = current.uri;
      const durationMs = typeof status?.durationMillis === "number" && status.durationMillis > 0 ? status.durationMillis : wallClock;
      recorder = null;
      if (hasFunction(current, "release")) attempt(() => current.release());
      await restoreMode();
      if (typeof uri !== "string" || uri === "") throw new MediaError("failed", "The recording was not saved.");
      const file = await loadedFile(uri, `voice-${stamp()}.m4a`, "audio/mp4");
      return { ...file, durationMs: Math.round(durationMs) };
    },
    async cancel() {
      await release();
    },
  };
}

/** `2026-12-11-1530`, from the device clock, for a recording's name. */
function stamp(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

/** Plays a local recording through expo-audio's `AudioPlayer` (not verified on a device); null when it cannot. */
export function createNativePlayer(uri: string): AudioPlayback | null {
  const audio = audioModule();
  if (!hasFunction(audio, "AudioPlayer")) return null;
  const player: Native = attempt(() => new audio.AudioPlayer({ uri }, 500, false));
  if (!player) return null;
  return {
    play() {
      attempt(() => {
        if (hasFunction(player, "seekTo") && player.currentTime > 0 && player.currentTime >= player.duration - 0.05) void player.seekTo(0);
        player.play();
      });
    },
    pause() {
      attempt(() => player.pause());
    },
    release() {
      attempt(() => (hasFunction(player, "remove") ? player.remove() : player.release?.()));
    },
  };
}

export type { RecordedAudio };

// ---------------------------------------------------------------------------------------
// Raw PCM for voice typing: the app's own audio engine

/**
 * `ExpoTwoWayAudio`, the one native audio engine Paseo's composer dictates with: 16 kHz 16-bit
 * mono PCM through its `onMicrophoneData` event, exactly what Paseo's dictation takes. Same
 * undocumented path as above (`globalThis.expo.modules`), every function looked up at run time.
 *
 * The engine is shared with Paseo's composer and voice mode, so this recorder:
 * - refuses to start while the engine is already recording (`isRecording`: the composer is
 *   dictating) rather than take the microphone from it;
 * - starts with `startDictation` (the capture mode the composer uses for dictation), else
 *   `toggleRecording(true)` on an older engine;
 * - when done, stops the capture (`toggleRecording(false)`) and hands the OS audio session back
 *   (`releaseAudioSession`), so other apps' audio resumes. It never calls `tearDown`: the app
 *   counts its own holders of the engine (`native-engine-lease.ts` in Paseo) and frees it when
 *   the last of them lets go; freeing it here could pull it from under the composer (Paseo
 *   issue #4147 was that bug between dictation and voice mode). `initialize` reuses an engine
 *   that exists.
 * - reports `onInterrupted` when the engine stops recording without being asked (the composer
 *   started and stopped its own dictation meanwhile, or the OS took the microphone).
 */
const twoWayAudio = () => expoModule(["ExpoTwoWayAudio"]);

export function nativePcmCapable(): boolean {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return false;
  const audio = twoWayAudio();
  return ["initialize", "toggleRecording", "addListener", "requestMicrophonePermissionsAsync"].every((name) => hasFunction(audio, name));
}

function bytesOfEvent(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return Uint8Array.from(data as number[]);
  return null;
}

export function createNativePcmRecorder(options: { keepAudio: boolean }): PcmRecorder | null {
  if (!nativePcmCapable()) return null;
  const audio = twoWayAudio();
  const dataListeners = new Set<(chunk: Uint8Array) => void>();
  const interruptListeners = new Set<() => void>();
  let subscriptions: Native[] = [];
  let recording = false;
  let stopping = false;
  let startedAt = 0;
  let kept: Uint8Array[] = [];
  let bytes = 0;
  /** This recorder took the app's audio session (`initialize`) and has not handed it back. */
  let sessionHeld = false;

  const unsubscribeAll = () => {
    for (const subscription of subscriptions) attempt(() => subscription?.remove?.());
    subscriptions = [];
  };
  // Idempotent, and safe before `start`: the session is handed back only if this took it (the
  // app counts the session's holders; a release it never took could free the composer's).
  const release = () => {
    const wasRecording = recording;
    recording = false;
    unsubscribeAll();
    if (wasRecording) attempt(() => audio.toggleRecording(false));
    if (!sessionHeld) return;
    sessionHeld = false;
    if (hasFunction(audio, "releaseAudioSession")) attempt(() => audio.releaseAudioSession());
  };

  return {
    async permission() {
      const current = hasFunction(audio, "getMicrophonePermissionsAsync") ? await audio.getMicrophonePermissionsAsync().catch(() => null) : null;
      if (current?.granted === true) return true;
      const answer = await audio.requestMicrophonePermissionsAsync();
      return answer?.granted === true;
    },
    async start() {
      if (hasFunction(audio, "isRecording") && attempt(() => audio.isRecording()) === true) {
        throw new MediaError("busy", "Paseo's own dictation is using the microphone.");
      }
      const ready = await audio.initialize();
      if (ready === false) throw new MediaError("unavailable", "The audio engine did not start.");
      sessionHeld = true;
      kept = [];
      bytes = 0;
      stopping = false;
      subscriptions = [
        audio.addListener("onMicrophoneData", (event: Native) => {
          if (!recording) return;
          const chunk = bytesOfEvent(event?.data);
          if (!chunk || chunk.length === 0) return;
          bytes += chunk.length;
          if (options.keepAudio) kept.push(chunk.slice());
          for (const listener of [...dataListeners]) listener(chunk);
        }),
        audio.addListener("onRecordingChange", (event: Native) => {
          if (event?.data === false && recording && !stopping) {
            recording = false;
            for (const listener of [...interruptListeners]) listener();
          }
        }),
      ];
      const started = hasFunction(audio, "startDictation") ? audio.startDictation() : audio.toggleRecording(true);
      if (started !== true) {
        release();
        throw new MediaError("failed", "The microphone could not start.");
      }
      recording = true;
      startedAt = Date.now();
    },
    elapsedMs() {
      return startedAt === 0 ? 0 : Date.now() - startedAt;
    },
    async stop() {
      stopping = true;
      const durationMs = Math.round((bytes * 1000) / PCM_BYTES_PER_SECOND);
      release();
      const wav = options.keepAudio ? pcmToWav(kept) : new Uint8Array(0);
      kept = [];
      return {
        name: `voice-${stamp()}.wav`,
        mimeType: "audio/wav",
        size: wav.length,
        previewUri: null,
        durationMs,
        read: async (start: number, end: number) => wav.slice(start, end),
      };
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
