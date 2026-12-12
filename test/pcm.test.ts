/**
 * Raw audio for voice typing (`shared/pcm.ts`): what Paseo's dictation takes is 16 kHz, 16-bit,
 * mono PCM ("audio/pcm;rate=16000;bits=16"). A browser records at its own rate in floats, so
 * the device resamples and converts; the stream goes in chunks of about 250 ms; the daemon side
 * writes a recording as WAV from the same bytes.
 */
import { describe, expect, it } from "vitest";
import {
  DICTATION_CHUNK_BYTES,
  PCM_BYTES_PER_SECOND,
  PCM_FORMAT,
  PCM_RATE,
  Pcm16Resampler,
  PcmChunker,
  floatToPcm16,
  pcmDurationMs,
  pcmToWav,
  wavHeader,
} from "../shared/pcm";

function samplesOf(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) out.push(view.getInt16(i, true));
  return out;
}

describe("the format Paseo's dictation takes", () => {
  it("is 16 kHz, 16-bit, mono, named as the daemon parses it", () => {
    expect(PCM_FORMAT).toBe("audio/pcm;rate=16000;bits=16");
    expect(PCM_RATE).toBe(16000);
    expect(PCM_BYTES_PER_SECOND).toBe(32000);
  });

  it("a chunk is 250 ms", () => {
    expect(DICTATION_CHUNK_BYTES).toBe(8000);
    expect(pcmDurationMs(DICTATION_CHUNK_BYTES)).toBe(250);
    expect(pcmDurationMs(0)).toBe(0);
  });
});

describe("float samples to 16-bit PCM", () => {
  it("writes little-endian signed samples, full scale at ±1, clipped beyond", () => {
    const bytes = floatToPcm16([0, 1, -1, 0.5, 2, -3]);
    expect(bytes.length).toBe(12);
    expect(samplesOf(bytes)).toEqual([0, 32767, -32768, 16384, 32767, -32768]);
  });

  it("reads NaN as silence", () => {
    expect(samplesOf(floatToPcm16([Number.NaN]))).toEqual([0]);
  });
});

describe("resampling to 16 kHz", () => {
  it("keeps 16 kHz input as it is", () => {
    const resampler = new Pcm16Resampler(16000);
    expect(samplesOf(resampler.push([0.25, -0.25, 0.5]))).toEqual([8192, -8192, 16384]);
  });

  it("averages 48 kHz down to a third as many samples", () => {
    const resampler = new Pcm16Resampler(48000);
    const out = samplesOf(resampler.push([0.5, 0.5, 0.5, -0.5, -0.5, -0.5, 0, 0.3, 0.6]));
    expect(out).toEqual([16384, -16384, 9830]);
  });

  it("gives the same samples in pieces as in one buffer (44.1 kHz, uneven pieces)", () => {
    const input = Array.from({ length: 4410 }, (_, i) => Math.sin(i / 7) * 0.8);
    const whole = samplesOf(new Pcm16Resampler(44100).push(input));
    const pieces = new Pcm16Resampler(44100);
    const parts: number[] = [];
    for (let at = 0; at < input.length; ) {
      const size = 1 + ((at * 7919) % 333);
      parts.push(...samplesOf(pieces.push(input.slice(at, at + size))));
      at += size;
    }
    expect(parts).toEqual(whole);
    // 0.1 s of input is 0.1 s of output, give or take the last unfinished sample.
    expect(Math.abs(whole.length - 1600)).toBeLessThanOrEqual(1);
  });

  it("does not drift over a long recording (48 kHz, one minute)", () => {
    const resampler = new Pcm16Resampler(48000);
    let samples = 0;
    for (let i = 0; i < 600; i += 1) samples += resampler.push(new Array(4800).fill(0.1)).length / 2;
    expect(samples).toBe(16000 * 60);
  });

  it("holds samples of a slower input (8 kHz is doubled)", () => {
    const out = samplesOf(new Pcm16Resampler(8000).push([0.5, -0.5]));
    expect(out).toEqual([16384, 16384, -16384, -16384]);
  });

  it("refuses a rate it cannot use", () => {
    expect(() => new Pcm16Resampler(0)).toThrow();
    expect(() => new Pcm16Resampler(Number.NaN)).toThrow();
  });
});

describe("chunks of the stream", () => {
  it("hands out whole chunks and keeps the rest for the next push", () => {
    const chunker = new PcmChunker(4);
    expect(chunker.push(new Uint8Array([1, 2, 3]))).toEqual([]);
    expect(chunker.push(new Uint8Array([4, 5, 6, 7, 8, 9, 10]))).toEqual([new Uint8Array([1, 2, 3, 4]), new Uint8Array([5, 6, 7, 8])]);
    expect(chunker.flush()).toEqual(new Uint8Array([9, 10]));
    expect(chunker.flush()).toBeNull();
  });

  it("never splits a 16-bit sample: an odd byte waits", () => {
    const chunker = new PcmChunker(4);
    chunker.push(new Uint8Array([1, 2, 3]));
    expect(chunker.flush()).toEqual(new Uint8Array([1, 2]));
    expect(chunker.flush()).toBeNull();
    expect(chunker.push(new Uint8Array([4, 5, 6]))).toEqual([new Uint8Array([3, 4, 5, 6])]);
  });

  it("refuses an odd chunk size", () => {
    expect(() => new PcmChunker(3)).toThrow();
  });
});

describe("WAV from PCM", () => {
  it("writes the 44-byte header of 16 kHz mono 16-bit PCM", () => {
    const header = wavHeader(32000);
    const view = new DataView(header.buffer);
    const text = (at: number) => String.fromCharCode(...header.slice(at, at + 4));
    expect(header.length).toBe(44);
    expect(text(0)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 32000);
    expect(text(8)).toBe("WAVE");
    expect(text(12)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(36)).toBe("data");
    expect(view.getUint32(40, true)).toBe(32000);
  });

  it("joins the chunks after the header", () => {
    const wav = pcmToWav([new Uint8Array([1, 2]), new Uint8Array([3, 4, 5, 6])]);
    expect(wav.length).toBe(50);
    expect([...wav.slice(44)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(6);
  });
});
