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
 * called; `ExpoAudio.AudioPlayer` was not tried. `ExponentImagePicker.getPendingResultAsync`
 * was listed on the device but not called; it and the file system calls of a lost pick
 * (`FileSystemFile.write` / `text` / `delete`, `FileSystemDirectory.listAsRecords`, the
 * `documentDirectory` and `cacheDirectory` constants) are written to expo-file-system 57.0.7 and
 * expo-image-picker 57.0.20 as Paseo 0.21.1 pins them, not verified on a device. iOS: written to the same Expo APIs, not
 * verified. Any Paseo update may change or remove this, so every module and every function
 * is looked up at run time; a control whose module is missing is not drawn (the field says
 * where else to attach), and every call is wrapped.
 *
 * Paseo's own composer records with a different engine (`ExpoTwoWayAudio`, raw PCM for its
 * dictation). The file recorder here does not touch it; voice typing does, through
 * `createNativePcmRecorder` at the end of this file, with the care described there.
 */
import { Image, Platform, TurboModuleRegistry } from "react-native";
import { IMAGE_MAX_SIDE, base64ToBytes, mimeOfName, scaledSize } from "../../shared/attachments";
import { PCM_BYTES_PER_SECOND, pcmToWav } from "../../shared/pcm";
import { assetOfPendingResult, decodeIntent, encodeIntent, leftoverCapture, type CacheEntry, type PickIntent, type RecoveredAsset } from "./pending-pick";
import { diag, diagPickEnd, diagPickLaunch } from "../diag/camera-diag"; // DIAG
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

/** The size of a local image (React Native's own `Image.getSize`), or 0 x 0 when it cannot tell. */
function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    try {
      Image.getSize(
        uri,
        (width, height) => resolve({ width, height }),
        () => resolve({ width: 0, height: 0 }),
      );
    } catch {
      resolve({ width: 0, height: 0 });
    }
  });
}

/** A picked or recovered image as a file to upload, downscaled when large. */
async function imageFile(asset: RecoveredAsset, fallbackName: string): Promise<PickedFile> {
  const name = asset.fileName ?? (lastSegment(asset.uri) || fallbackName);
  const size = asset.width > 0 && asset.height > 0 ? { width: asset.width, height: asset.height } : await imageSize(asset.uri);
  const smaller = await downscaled(asset.uri, size.width, size.height);
  if (smaller) return loadedFile(smaller.uri, jpegName(name), "image/jpeg", { width: smaller.width, height: smaller.height });
  return loadedFile(asset.uri, name, mimeOfName(name, asset.mimeType), size);
}

/** Where a pick is for, written before the picker opens (`./pending-pick.ts`). */
export type PickPlace = Omit<PickIntent, "version" | "id" | "source" | "at" | "uri">;

/**
 * One image from the library or the camera, downscaled when large. Null when the user cancelled.
 * Before the picker opens, `place` is written to the device (`writeIntent`) so the image finds its
 * field if the app is ended meanwhile; the pick that ends here deletes it. `claim` is asked when
 * the answer comes: false when a recovery took this pick already (`recoverNativePick`).
 */
export async function pickNativeImage(source: "gallery" | "camera", place?: PickPlace, claim?: (id: string) => boolean): Promise<PickedFile | null> {
  const picker = imagePicker();
  if (!picker) throw new MediaError("unavailable", "The image picker is not available.");
  if (source === "camera") {
    const permission = await picker.requestCameraPermissionsAsync();
    if (!permission?.granted) throw new MediaError("permission", "Camera permission was not granted.");
  }
  // The shape expo-image-picker's JS wrapper passes (SDK 57), as the probe called it.
  const options = { mediaTypes: ["images"], allowsEditing: false, allowsMultipleSelection: false, quality: 0.8, base64: false, exif: false };
  const intent: PickIntent | null = place ? { version: 1, id: randomId(), ...place, source, at: Date.now() } : null;
  if (intent) await writeIntent(intent);
  const diagId = intent?.id ?? randomId(); // DIAG
  diagPickLaunch(diagId, source); // DIAG
  let result: unknown;
  try {
    result = source === "camera" ? await picker.launchCameraAsync(options) : await picker.launchImageLibraryAsync(options);
  } catch (error) {
    diagPickEnd(diagId, { error }); // DIAG
    if (intent) await clearIntent(intent.id);
    throw error;
  }
  // DIAG (temporary): how the picker answered.
  diagPickEnd(diagId, { result: assetOfPendingResult(result) ? "asset" : (result as { canceled?: unknown } | null)?.canceled === true ? "cancelled" : "none" });
  // A recovery took it while this waited (the answer came late): it is that field's already.
  if (intent && claim && !claim(intent.id)) return null;
  if (intent) await clearIntent(intent.id);
  const asset = assetOfPendingResult(result);
  return asset ? imageFile(asset, source === "camera" ? `photo-${stamp()}.jpg` : `image-${stamp()}.jpg`) : null;
}

// ---------------------------------------------------------------------------------------
// A pick the app was ended during (`./pending-pick.ts`)

const INTENT_FILE = "a2ui-for-paseo-pending-pick.json";
/** expo-image-picker's own folder in the app's cache (`ImagePickerConstants.CACHE_DIR_NAME`). */
const PICKER_CACHE = "ImagePicker/";

function randomId(): string {
  let out = "";
  for (let i = 0; i < 16; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

/** A folder of the app (`documentDirectory`, `cacheDirectory`: `file:///.../`), from expo-file-system. */
function appFolder(name: "documentDirectory" | "cacheDirectory"): string | null {
  for (const module of [fileSystem(), legacyFileSystem()]) {
    const folder = attempt(() => module?.[name]);
    if (typeof folder === "string" && folder !== "") return folder.endsWith("/") ? folder : `${folder}/`;
  }
  return null;
}

async function readText(uri: string): Promise<string | null> {
  const fs = fileSystem();
  if (hasFunction(fs, "FileSystemFile")) {
    try {
      const file = new fs.FileSystemFile(uri);
      if (file.exists !== true) return null;
      const text: unknown = await file.text();
      return typeof text === "string" ? text : null;
    } catch {
      // Try the legacy module below.
    }
  }
  const legacy = legacyFileSystem();
  if (hasFunction(legacy, "readAsStringAsync")) {
    try {
      const text: unknown = await legacy.readAsStringAsync(uri);
      return typeof text === "string" ? text : null;
    } catch {
      return null;
    }
  }
  return null;
}

async function writeText(uri: string, text: string): Promise<void> {
  const fs = fileSystem();
  if (hasFunction(fs, "FileSystemFile")) {
    try {
      new fs.FileSystemFile(uri).write(text);
      return;
    } catch {
      // Try the legacy module below.
    }
  }
  const legacy = legacyFileSystem();
  if (hasFunction(legacy, "writeAsStringAsync")) await legacy.writeAsStringAsync(uri, text).catch(() => undefined);
}

async function deleteFile(uri: string): Promise<void> {
  const fs = fileSystem();
  if (hasFunction(fs, "FileSystemFile")) {
    try {
      const file = new fs.FileSystemFile(uri);
      if (file.exists === true) file.delete();
      return;
    } catch {
      // Try the legacy module below.
    }
  }
  const legacy = legacyFileSystem();
  if (hasFunction(legacy, "deleteAsync")) await legacy.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

/** The files of a folder with their last change and size (unknown: null). */
async function listFolder(uri: string): Promise<CacheEntry[]> {
  const fs = fileSystem();
  if (hasFunction(fs, "FileSystemDirectory") && hasFunction(fs, "FileSystemFile")) {
    try {
      const folder = new fs.FileSystemDirectory(uri);
      if (folder.exists !== true) return [];
      const records: unknown = folder.listAsRecords();
      if (Array.isArray(records)) {
        return records
          .filter((record): record is { uri: string; isDirectory?: boolean } => typeof record?.uri === "string" && record.isDirectory !== true)
          .map((record) => {
            const file = attempt(() => new fs.FileSystemFile(record.uri));
            const modified = attempt(() => file?.modificationTime);
            const size = attempt(() => file?.size);
            return { uri: record.uri, modified: typeof modified === "number" ? modified : null, size: typeof size === "number" ? size : null };
          });
      }
    } catch {
      // Try the legacy module below.
    }
  }
  const legacy = legacyFileSystem();
  if (!hasFunction(legacy, "readDirectoryAsync") || !hasFunction(legacy, "getInfoAsync")) return [];
  try {
    const names: unknown = await legacy.readDirectoryAsync(uri);
    if (!Array.isArray(names)) return [];
    const entries: CacheEntry[] = [];
    for (const name of names) {
      if (typeof name !== "string") continue;
      const info = await legacy.getInfoAsync(`${uri}${name}`).catch(() => null);
      // The legacy module gives seconds.
      const modified = typeof info?.modificationTime === "number" ? info.modificationTime * 1000 : null;
      entries.push({ uri: `${uri}${name}`, modified, size: typeof info?.size === "number" ? info.size : null });
    }
    return entries;
  } catch {
    return [];
  }
}

function intentUri(): string | null {
  const folder = appFolder("documentDirectory");
  return folder ? `${folder}${INTENT_FILE}` : null;
}

async function writeIntent(intent: PickIntent): Promise<void> {
  const uri = intentUri();
  if (uri) await writeText(uri, encodeIntent(intent));
}

/** The intent written on this device, if any (and not too old). */
export async function readPickIntent(): Promise<PickIntent | null> {
  const uri = intentUri();
  return uri ? decodeIntent(await readText(uri), Date.now()) : null;
}

/** Deletes the written intent; with `id`, only when it is still that pick's. */
export async function clearIntent(id?: string): Promise<void> {
  const uri = intentUri();
  if (!uri) return;
  if (id !== undefined) {
    const current = decodeIntent(await readText(uri), Date.now());
    if (current && current.id !== id) return;
  }
  await deleteFile(uri);
}

/**
 * The image of a pick the app was ended during, for the written `intent`: the file found on an
 * earlier try (`intent.uri`), else the result Android kept (`getPendingResultAsync`), else for the
 * camera the photo it wrote into the picker's cache folder. The intent is written again with the
 * file's URI, so a second restart before the field takes it still finds it. Null when there is
 * none (the user cancelled, or Android kept nothing and the camera wrote nothing).
 */
export async function recoverNativePick(intent: PickIntent): Promise<PickedFile | null> {
  const fallbackName = intent.source === "camera" ? `photo-${stamp()}.jpg` : `image-${stamp()}.jpg`;
  let asset: RecoveredAsset | null = intent.uri ? { uri: intent.uri, width: 0, height: 0 } : null;
  const picker = imagePicker();
  if (!asset && hasFunction(picker, "getPendingResultAsync")) {
    try {
      asset = assetOfPendingResult(await picker.getPendingResultAsync());
    } catch {
      asset = null;
    }
    if (asset) diag("recover_pending_hit", { pick: intent.id }); // DIAG
  }
  if (!asset && intent.source === "camera") {
    const cache = appFolder("cacheDirectory");
    const found = cache ? leftoverCapture(await listFolder(`${cache}${PICKER_CACHE}`), intent.at) : null;
    if (found) asset = { uri: found, width: 0, height: 0, fileName: fallbackName, mimeType: "image/jpeg" };
    if (found) diag("recover_cache_hit", { pick: intent.id }); // DIAG
  }
  if (!asset) diag("recover_none", { pick: intent.id, kept: intent.uri !== undefined }); // DIAG
  if (!asset) return null;
  if (intent.uri !== asset.uri) await writeIntent({ ...intent, uri: asset.uri });
  return imageFile(asset, fallbackName);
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
