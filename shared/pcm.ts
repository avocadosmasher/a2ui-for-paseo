/**
 * Raw audio for voice typing: the format Paseo's own dictation takes, 16 kHz, 16-bit
 * little-endian, mono PCM (`PCM_FORMAT`, the string the daemon parses its rate from). The
 * phone's audio engine records it as it is; a browser records floats at its own rate, which
 * `Pcm16Resampler` turns into it. The stream goes to the daemon in chunks of about 250 ms
 * (`PcmChunker`); a `VoiceInput` recording is written on the daemon as WAV from the same bytes
 * (`pcmToWav`).
 *
 * Shared by the devices and the server; no platform code, no `Intl`, no recursion.
 */

export const PCM_RATE = 16000;
/** The format string of Paseo's dictation stream (`dictation_stream_start.format`). */
export const PCM_FORMAT = "audio/pcm;rate=16000;bits=16";
export const PCM_BYTES_PER_SECOND = PCM_RATE * 2;
/** One chunk of the stream: 250 ms. */
export const DICTATION_CHUNK_MS = 250;
export const DICTATION_CHUNK_BYTES = (PCM_BYTES_PER_SECOND * DICTATION_CHUNK_MS) / 1000;

/** Length of `bytes` of 16 kHz 16-bit mono PCM, in whole milliseconds. */
export function pcmDurationMs(bytes: number): number {
  return Math.round((Math.max(0, bytes) * 1000) / PCM_BYTES_PER_SECOND);
}

function toInt16(sample: number): number {
  if (!(sample === sample)) return 0;
  const clipped = sample > 1 ? 1 : sample < -1 ? -1 : sample;
  return clipped < 0 ? Math.round(clipped * 32768) : Math.round(clipped * 32767);
}

function writeSamples(samples: readonly number[]): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) {
    const value = toInt16(samples[i]!) & 0xffff;
    out[i * 2] = value & 0xff;
    out[i * 2 + 1] = value >> 8;
  }
  return out;
}

/** Float samples (-1 to 1) as 16-bit little-endian PCM; beyond ±1 is clipped, NaN is silence. */
export function floatToPcm16(samples: ArrayLike<number>): Uint8Array {
  const list: number[] = [];
  for (let i = 0; i < samples.length; i += 1) list.push(samples[i]!);
  return writeSamples(list);
}

/**
 * Resamples a stream of float samples to 16 kHz 16-bit PCM, piece by piece, with the same
 * result as one buffer. Downsampling averages the input samples of each output sample (a box
 * filter, enough to keep speech free of the worst aliasing); a slower input holds each sample.
 * Output sample `k` covers input samples `[floor(k * ratio), floor((k + 1) * ratio))`, counted
 * from the start of the stream, so a long recording does not drift.
 */
export class Pcm16Resampler {
  private readonly ratio: number;
  /** Input samples received and not yet needed by a finished output sample. */
  private pending: number[] = [];
  /** Index, in the whole input, of `pending[0]`. */
  private offset = 0;
  /** The next output sample. */
  private next = 0;

  constructor(
    readonly inputRate: number,
    readonly outputRate: number = PCM_RATE,
  ) {
    if (!(inputRate > 0) || !(outputRate > 0) || !Number.isFinite(inputRate) || !Number.isFinite(outputRate)) {
      throw new Error(`Cannot resample from ${inputRate} Hz to ${outputRate} Hz.`);
    }
    this.ratio = inputRate / outputRate;
  }

  push(samples: ArrayLike<number>): Uint8Array {
    for (let i = 0; i < samples.length; i += 1) this.pending.push(samples[i]!);
    const out: number[] = [];
    const available = this.offset + this.pending.length;
    if (this.ratio === 1) {
      for (const sample of this.pending) out.push(sample);
      this.offset = available;
      this.pending = [];
      return writeSamples(out);
    }
    if (this.ratio > 1) {
      for (;;) {
        const start = Math.floor(this.next * this.ratio);
        const end = Math.floor((this.next + 1) * this.ratio);
        if (end > available) break;
        let sum = 0;
        for (let at = start; at < end; at += 1) sum += this.pending[at - this.offset]!;
        out.push(end > start ? sum / (end - start) : 0);
        this.next += 1;
      }
    } else {
      for (;;) {
        const at = Math.floor(this.next * this.ratio);
        if (at >= available) break;
        out.push(this.pending[at - this.offset]!);
        this.next += 1;
      }
    }
    // Drop what no later output sample reads.
    const keepFrom = Math.min(Math.floor(this.next * this.ratio), available);
    if (keepFrom > this.offset) {
      this.pending = this.pending.slice(keepFrom - this.offset);
      this.offset = keepFrom;
    }
    return writeSamples(out);
  }
}

/**
 * Cuts a byte stream into chunks of `chunkBytes` (even, so a 16-bit sample is never split).
 * `flush` hands out what is left, without an odd last byte.
 */
export class PcmChunker {
  private buffer: Uint8Array = new Uint8Array(0);

  constructor(readonly chunkBytes: number = DICTATION_CHUNK_BYTES) {
    if (!Number.isInteger(chunkBytes) || chunkBytes <= 0 || chunkBytes % 2 !== 0) throw new Error(`A chunk must be a positive even number of bytes, not ${chunkBytes}.`);
  }

  push(bytes: Uint8Array): Uint8Array[] {
    const joined = new Uint8Array(this.buffer.length + bytes.length);
    joined.set(this.buffer, 0);
    joined.set(bytes, this.buffer.length);
    const out: Uint8Array[] = [];
    let at = 0;
    while (joined.length - at >= this.chunkBytes) {
      out.push(joined.slice(at, at + this.chunkBytes));
      at += this.chunkBytes;
    }
    this.buffer = joined.slice(at);
    return out;
  }

  flush(): Uint8Array | null {
    const even = this.buffer.length - (this.buffer.length % 2);
    if (even === 0) return null;
    const out = this.buffer.slice(0, even);
    this.buffer = this.buffer.slice(even);
    return out;
  }
}

function writeText(out: Uint8Array, at: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) out[at + i] = text.charCodeAt(i);
}

function writeUint(out: Uint8Array, at: number, value: number, bytes: 2 | 4): void {
  for (let i = 0; i < bytes; i += 1) out[at + i] = Math.floor(value / 2 ** (8 * i)) & 0xff;
}

/** The 44-byte header of a WAV file of `dataBytes` of 16-bit mono PCM at `rate`. */
export function wavHeader(dataBytes: number, rate: number = PCM_RATE): Uint8Array {
  const out = new Uint8Array(44);
  writeText(out, 0, "RIFF");
  writeUint(out, 4, 36 + dataBytes, 4);
  writeText(out, 8, "WAVE");
  writeText(out, 12, "fmt ");
  writeUint(out, 16, 16, 4);
  writeUint(out, 20, 1, 2); // PCM
  writeUint(out, 22, 1, 2); // mono
  writeUint(out, 24, rate, 4);
  writeUint(out, 28, rate * 2, 4); // bytes per second
  writeUint(out, 32, 2, 2); // bytes per sample frame
  writeUint(out, 34, 16, 2); // bits per sample
  writeText(out, 36, "data");
  writeUint(out, 40, dataBytes, 4);
  return out;
}

/** A WAV file of the PCM `parts`, in their order. */
export function pcmToWav(parts: readonly Uint8Array[], rate: number = PCM_RATE): Uint8Array {
  let size = 0;
  for (const part of parts) size += part.length;
  const out = new Uint8Array(44 + size);
  out.set(wavHeader(size, rate), 0);
  let at = 44;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function readUint(bytes: Uint8Array, at: number, size: 2 | 4): number {
  let value = 0;
  for (let i = size - 1; i >= 0; i -= 1) value = value * 256 + bytes[at + i]!;
  return value;
}

function readText(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
}

/**
 * The length of a WAV file from its own bytes: the `fmt ` chunk's bytes per second and the size
 * of the `data` chunk (at most what the file holds), in whole milliseconds. `head` is the start
 * of the file (the chunks before `data`; a few KB is plenty), `fileSize` its whole size. Null
 * when the bytes are not a WAV file this can read.
 */
export function wavDurationMs(head: Uint8Array, fileSize: number): number | null {
  if (head.length < 12 || readText(head, 0) !== "RIFF" || readText(head, 8) !== "WAVE") return null;
  let byteRate = 0;
  for (let at = 12; at + 8 <= head.length; ) {
    const id = readText(head, at);
    const size = readUint(head, at + 4, 4);
    if (id === "fmt " && at + 20 <= head.length) byteRate = readUint(head, at + 16, 4);
    if (id === "data") {
      if (byteRate <= 0) return null;
      const data = Math.max(0, Math.min(size, fileSize - (at + 8)));
      return Math.round((data * 1000) / byteRate);
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Continuing a recording: more PCM after a WAV file of voice typing's format

/**
 * The PCM samples of a WAV file in voice typing's format (16 kHz, 16-bit, mono, PCM), up to what
 * the file holds, in whole samples; null for anything else (another rate or layout, another
 * codec, not a WAV file). A view into `bytes`, not a copy.
 */
export function pcmOfWav(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 12 || readText(bytes, 0) !== "RIFF" || readText(bytes, 8) !== "WAVE") return null;
  let format = false;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = readText(bytes, at);
    const size = readUint(bytes, at + 4, 4);
    if (id === "fmt ") {
      if (at + 24 > bytes.length) return null;
      const codec = readUint(bytes, at + 8, 2);
      const channels = readUint(bytes, at + 10, 2);
      const rate = readUint(bytes, at + 12, 4);
      const bits = readUint(bytes, at + 22, 2);
      if (codec !== 1 || channels !== 1 || rate !== PCM_RATE || bits !== 16) return null;
      format = true;
    }
    if (id === "data") {
      if (!format) return null;
      const start = at + 8;
      const length = Math.max(0, Math.min(size, bytes.length - start));
      return bytes.subarray(start, start + length - (length % 2));
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** One WAV file of `wav`'s audio followed by `parts` (the header's sizes written anew); null when `wav` is not of voice typing's format. */
export function appendPcmToWav(wav: Uint8Array, parts: readonly Uint8Array[]): Uint8Array | null {
  const before = pcmOfWav(wav);
  return before ? pcmToWav([before, ...parts]) : null;
}

/** Bytes of PCM a field of `maxSeconds` still takes after `usedBytes` were recorded: whole samples, never below 0. */
export function continuationRoom(maxSeconds: number, usedBytes: number): number {
  const room = Math.max(0, maxSeconds * PCM_BYTES_PER_SECOND - Math.max(0, usedBytes));
  return room - (room % 2);
}
