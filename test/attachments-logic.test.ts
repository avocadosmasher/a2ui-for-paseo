/**
 * The pure logic of attachments (`shared/attachments.ts`): what a reference is, the limits,
 * the upload framing, sizes, scaling and names. The server and every device use the same
 * functions, so a file the device accepts is one the daemon stores.
 */
import { describe, expect, it } from "vitest";
import {
  CHUNK_BYTES,
  DEFAULT_MAX_COUNT,
  DEFAULT_MAX_SIZE_MB,
  DEFAULT_VOICE_SECONDS,
  MAX_ATTACHMENT_BYTES,
  attachRefusal,
  attachmentJson,
  attachmentLimits,
  attachmentText,
  base64ToBytes,
  chunkCount,
  chunkRange,
  decodeChunk,
  encodeChunk,
  formatBytes,
  formatDuration,
  kindOfMime,
  mimeOfName,
  readAttachmentList,
  readAttachmentRef,
  scaledSize,
  storedFileName,
  voiceRefusal,
  voiceSeconds,
} from "../shared/attachments";

const ID = "0123456789abcdef01234567";
const photo = { id: ID, name: "photo.jpg", mimeType: "image/jpeg", size: 1234, kind: "image" };

describe("attachment references", () => {
  it("reads a reference and ignores keys it does not know", () => {
    expect(readAttachmentRef(photo)).toEqual(photo);
    expect(readAttachmentRef({ ...photo, extra: 1, path: "/etc/passwd" })).toEqual(photo);
    expect(readAttachmentRef({ ...photo, kind: "audio", durationMs: 42_400.4 })).toEqual({ ...photo, kind: "audio", durationMs: 42_400 });
  });

  it("reads a transcript when a later version adds one, and writes it back", () => {
    const voice = { ...photo, kind: "audio", mimeType: "audio/mp4", durationMs: 3000, transcript: "hello" };
    expect(readAttachmentRef(voice)?.transcript).toBe("hello");
    expect(attachmentJson(readAttachmentRef(voice)!)).toEqual(voice);
    expect(Object.keys(attachmentJson(readAttachmentRef(photo)!))).toEqual(["id", "name", "mimeType", "size", "kind"]);
  });

  it("refuses what is not a reference: an id the daemon would not give, a wrong kind, a size that is not a count", () => {
    for (const broken of [
      null,
      "photo.jpg",
      [photo],
      { ...photo, id: "../../etc" },
      { ...photo, id: ID.toUpperCase() },
      { ...photo, kind: "video" },
      { ...photo, size: -1 },
      { ...photo, size: 1.5 },
      { ...photo, name: 5 },
    ]) {
      expect(readAttachmentRef(broken), JSON.stringify(broken)).toBeNull();
    }
  });

  it("reads the references of a list and leaves the rest out", () => {
    expect(readAttachmentList([photo, "x", { ...photo, id: "nope" }])).toEqual([photo]);
    expect(readAttachmentList(photo)).toEqual([]);
    expect(readAttachmentList(undefined)).toEqual([]);
  });

  it("words a value for change tracking by its names, a recording with its length", () => {
    expect(attachmentText([photo, { ...photo, name: "notes.pdf" }])).toBe("photo.jpg, notes.pdf");
    expect(attachmentText({ ...photo, name: "voice.m4a", kind: "audio", durationMs: 42_000 })).toBe("voice.m4a (0:42)");
    expect(attachmentText([])).toBeNull();
    expect(attachmentText([photo, "x"])).toBeNull();
    expect(attachmentText("photo.jpg")).toBeNull();
  });
});

describe("limits", () => {
  it("reads maxCount, maxSizeMB and accept as written, with defaults and caps", () => {
    expect(attachmentLimits({})).toEqual({ accept: "file", maxCount: DEFAULT_MAX_COUNT, maxBytes: DEFAULT_MAX_SIZE_MB * 1024 * 1024 });
    expect(attachmentLimits({ accept: "image", maxCount: 3, maxSizeMB: 2.5 })).toEqual({ accept: "image", maxCount: 3, maxBytes: 2.5 * 1024 * 1024 });
    expect(attachmentLimits({ maxCount: 50, maxSizeMB: 500 })).toEqual({ accept: "file", maxCount: DEFAULT_MAX_COUNT, maxBytes: MAX_ATTACHMENT_BYTES });
    expect(attachmentLimits({ maxCount: { "@path": "/n" }, maxSizeMB: "big" }).maxCount).toBe(DEFAULT_MAX_COUNT);
  });

  it("reads maxSeconds within 5 to 600, else 120", () => {
    expect(voiceSeconds({})).toBe(DEFAULT_VOICE_SECONDS);
    expect(voiceSeconds({ maxSeconds: 30 })).toBe(30);
    expect(voiceSeconds({ maxSeconds: 2 })).toBe(DEFAULT_VOICE_SECONDS);
    expect(voiceSeconds({ maxSeconds: 601 })).toBe(DEFAULT_VOICE_SECONDS);
  });

  it("says why a file may not be attached: count first, then type, then size", () => {
    const images = attachmentLimits({ accept: "image", maxCount: 2, maxSizeMB: 1 });
    expect(attachRefusal({ mimeType: "image/png", size: 1000, kind: "image" }, images, 0)).toBeNull();
    expect(attachRefusal({ mimeType: "image/png", size: 1000, kind: "image" }, images, 2)).toEqual({ why: "count", maxCount: 2 });
    expect(attachRefusal({ mimeType: "application/pdf", size: 1000, kind: "file" }, images, 0)).toEqual({ why: "type" });
    expect(attachRefusal({ mimeType: "image/png", size: 2 * 1024 * 1024, kind: "image" }, images, 0)).toEqual({ why: "size", maxBytes: 1024 * 1024 });
    expect(attachRefusal({ mimeType: "image/png", size: 0, kind: "image" }, images, 0)).toEqual({ why: "empty" });
    const files = attachmentLimits({ accept: "file" });
    expect(attachRefusal({ mimeType: "application/pdf", size: 1000, kind: "file" }, files, 0)).toBeNull();
    expect(attachRefusal({ mimeType: "image/png", size: 1000, kind: "image" }, files, 0)).toBeNull();
    expect(voiceRefusal({ mimeType: "audio/mp4", size: 1000 })).toBeNull();
    expect(voiceRefusal({ mimeType: "video/mp4", size: 1000 })).toEqual({ why: "type" });
  });

  it("tells the kind and the type of a picked file", () => {
    expect(kindOfMime("image/heic")).toBe("image");
    expect(kindOfMime("audio/webm")).toBe("audio");
    expect(kindOfMime("application/pdf")).toBe("file");
    expect(mimeOfName("a.PDF")).toBe("application/pdf");
    expect(mimeOfName("a.bin")).toBe("application/octet-stream");
    expect(mimeOfName("a.bin", "Audio/Webm;codecs=opus")).toBe("audio/webm");
    expect(mimeOfName("a.jpg", "")).toBe("image/jpeg");
  });
});

describe("stored file names", () => {
  it("keeps a plain name and its extension", () => {
    expect(storedFileName("photo.jpg", "image/jpeg")).toBe("photo.jpg");
    expect(storedFileName("Report 2026 (final).pdf", "application/pdf")).toBe("Report_2026_final.pdf");
    expect(storedFileName("notes", "text/plain")).toBe("notes.txt");
  });

  it("never yields a directory, a hidden file, a device name or an empty name", () => {
    expect(storedFileName("../../etc/passwd", "text/plain")).toBe("passwd.txt");
    expect(storedFileName("C:\\Users\\me\\a.png", "image/png")).toBe("a.png");
    expect(storedFileName(".bashrc", "text/plain")).toBe("file.bashrc");
    expect(storedFileName("CON.txt", "text/plain")).toBe("_CON.txt");
    expect(storedFileName("사진.jpg", "image/jpeg")).toBe("file.jpg");
    expect(storedFileName("", "image/png")).toBe("file.png");
    expect(storedFileName("...", "application/x-unknown")).toBe("file");
  });

  it("cuts a long name to 80 characters and keeps the extension", () => {
    const name = storedFileName(`${"a".repeat(200)}.jpeg`, "image/jpeg");
    expect(name.length).toBe(80);
    expect(name.endsWith(".jpeg")).toBe(true);
  });
});

describe("sizes, lengths and scaling", () => {
  it("words byte counts the same on every device", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(8700)).toBe("8.5 KB");
    expect(formatBytes(340 * 1024)).toBe("340 KB");
    expect(formatBytes(1.24 * 1024 * 1024)).toBe("1.2 MB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
  });

  it("words a recording's length", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(42_400)).toBe("0:42");
    expect(formatDuration(725_000)).toBe("12:05");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
  });

  it("downscales the long side to 2000 and never enlarges", () => {
    expect(scaledSize(4032, 3024)).toEqual({ width: 2000, height: 1500, scaled: true });
    expect(scaledSize(3024, 4032)).toEqual({ width: 1500, height: 2000, scaled: true });
    expect(scaledSize(1920, 1080)).toEqual({ width: 1920, height: 1080, scaled: false });
    expect(scaledSize(10000, 3)).toEqual({ width: 2000, height: 1, scaled: true });
    expect(scaledSize(0, 0).scaled).toBe(false);
  });
});

describe("upload framing", () => {
  it("splits a file into chunks of 256 KiB", () => {
    expect(chunkCount(0)).toBe(0);
    expect(chunkCount(1)).toBe(1);
    expect(chunkCount(CHUNK_BYTES)).toBe(1);
    expect(chunkCount(CHUNK_BYTES + 1)).toBe(2);
    expect(chunkRange(1, CHUNK_BYTES + 10)).toEqual({ start: CHUNK_BYTES, end: CHUNK_BYTES + 10 });
    // Far below the relay's 32 MiB frame and Android's 16 MiB send limit.
    expect(CHUNK_BYTES).toBeLessThan(1024 * 1024);
  });

  it("names the upload and the index inside the bytes, and reads them back", () => {
    const payload = new Uint8Array([0, 1, 2, 255]);
    const frame = encodeChunk(ID, 17, payload);
    const decoded = decodeChunk(frame)!;
    expect(decoded.id).toBe(ID);
    expect(decoded.index).toBe(17);
    expect([...decoded.payload]).toEqual([0, 1, 2, 255]);
    expect(decodeChunk(encodeChunk(ID, 0, new Uint8Array()))!.payload.length).toBe(0);
  });

  it("refuses bytes that are not a chunk", () => {
    expect(decodeChunk(new Uint8Array([1, 2, 3]))).toBeNull();
    const frame = encodeChunk(ID, 1, new Uint8Array([9]));
    frame[0] = 0;
    expect(decodeChunk(frame)).toBeNull();
    expect(decodeChunk(encodeChunk("../x", 1, new Uint8Array([9])))).toBeNull();
    expect(decodeChunk(encodeChunk(ID, -1, new Uint8Array([9])))).toBeNull();
  });

  it("decodes base64 without atob, as Hermes needs", () => {
    const bytes = new Uint8Array(300).map((_, i) => (i * 7) % 256);
    const text = encodeBase64(bytes);
    expect([...base64ToBytes(text)!]).toEqual([...bytes]);
    expect([...base64ToBytes("aGk=")!]).toEqual([104, 105]);
    expect([...base64ToBytes("aGk")!]).toEqual([104, 105]);
    expect(base64ToBytes("a$b")).toBeNull();
  });
});

function encodeBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? alphabet[(n >> 6) & 63]! : "=";
    out += i + 2 < bytes.length ? alphabet[n & 63]! : "=";
  }
  return out;
}
