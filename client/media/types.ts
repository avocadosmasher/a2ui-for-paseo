/**
 * What the attachment fields get from a device, whatever the platform: a picked file they can
 * read in pieces, a recorder, a player. `./sources.ts` chooses the backend (`./native.ts` on
 * iOS and Android, `../web.ts` in the desktop app and browsers).
 */

/** A file the user picked, took or recorded on this device. */
export interface PickedFile {
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  /** A URI this device can draw or play (a thumbnail, playback); null when there is none. */
  previewUri: string | null;
  /** The bytes `[start, end)`. */
  read(start: number, end: number): Promise<Uint8Array>;
}

/** A recording, as a file, with its length. */
export interface RecordedAudio extends PickedFile {
  durationMs: number;
}

/**
 * A microphone recorder. The file backends (`createRecorder`: WebM or MP4 in a browser, `.m4a` on
 * a phone) never call `onData`; the raw-audio backends of voice typing (`PcmRecorder` below)
 * deliver PCM through it while recording and may still hand a WAV file to `stop`.
 *
 * `permission` may already open the microphone (a browser's `getUserMedia`), so whoever asked
 * must end with `stop` or `cancel`, also when it never calls `start`. `cancel` is safe before
 * `start` and safe to call twice.
 */
export interface VoiceRecorder {
  /** Asks for the microphone; false when the user refused. */
  permission(): Promise<boolean>;
  start(): Promise<void>;
  /** Milliseconds recorded so far. */
  elapsedMs(): number;
  /** Stops and hands over the recording. */
  stop(): Promise<RecordedAudio>;
  /** Stops and throws the recording away. */
  cancel(): Promise<void>;
  /** Raw audio while recording (unused by the file backends); returns the unsubscribe function. */
  onData?(listener: (chunk: Uint8Array) => void): () => void;
}

/**
 * A recorder of raw 16 kHz 16-bit mono PCM (voice typing: Paseo's dictation takes exactly this,
 * `shared/pcm.ts`). `onData` delivers the audio while recording; `stop` hands over the recording
 * as a WAV file when it was made with `keepAudio` (else an empty one: the daemon side keeps the
 * audio itself). `onInterrupted` tells that something else stopped the microphone (on a phone,
 * Paseo's own dictation shares the one native audio engine).
 */
export interface PcmRecorder extends VoiceRecorder {
  onData(listener: (chunk: Uint8Array) => void): () => void;
  onInterrupted(listener: () => void): () => void;
}

/** Plays a recording made on this device. */
export interface AudioPlayback {
  play(): void;
  pause(): void;
  release(): void;
}

/** What this device can do for an attachment field, each found at run time. */
export interface MediaCapabilities {
  /** Pick an image from the photo library. */
  gallery: boolean;
  /** Take a photo. */
  camera: boolean;
  /** Pick any file. */
  files: boolean;
  /** Record from the microphone. */
  record: boolean;
  /** Play a recording made here. */
  play: boolean;
}

/** Why a device action failed, so the field can say it in the app's language. */
export class MediaError extends Error {
  constructor(
    readonly why: "permission" | "unavailable" | "read" | "empty" | "failed" | "busy",
    message: string,
  ) {
    super(message);
  }
}
