/**
 * The device side of attachment fields, without React Native: the decisions of
 * `client/components/attachment-logic.ts` and the upload registry (`client/state/uploads.ts`)
 * against an in-memory transport.
 */
import { describe, expect, it } from "vitest";
import {
  attachmentRows,
  fieldButtons,
  mediaErrorMessage,
  recordingClock,
  refusalMessage,
  removedRefs,
  roomLeft,
  voicePhase,
  withAppended,
  withoutRef,
  type PendingUpload,
} from "../client/components/attachment-logic";
import { MediaError, type PickedFile } from "../client/media/types";
import { UploadRegistry, type UploadTransport } from "../client/state/uploads";
import { refusalMessage as rpcRefusal } from "../client/state/rpc-message";
import { CHUNK_BYTES, decodeChunk, type AttachmentRef } from "../shared/attachments";
import type { UploadRpcResult } from "../shared/protocol/rpc";
import { en, ko } from "./helpers/translate";

const caps = { gallery: true, camera: true, files: true, record: true, play: true };
const none = { gallery: false, camera: false, files: false, record: false, play: false };
const PHOTO: AttachmentRef = { id: "0123456789abcdef01234567", name: "photo.jpg", mimeType: "image/jpeg", size: 1258291, kind: "image" };
const PDF: AttachmentRef = { id: "abcdef0123456789abcdef01", name: "notes.pdf", mimeType: "application/pdf", size: 348160, kind: "file" };
const uploading = (extra: Partial<PendingUpload> = {}): PendingUpload => ({
  localId: "upload-1",
  name: "big.png",
  size: 2048,
  kind: "image",
  previewUri: "file:///cache/big.png",
  progress: 0.456,
  state: "uploading",
  error: null,
  ...extra,
});

describe("the buttons of an attachment field", () => {
  it("an image field offers the library and the camera; a file field any file too", () => {
    expect(fieldButtons("image", caps)).toEqual({ gallery: true, camera: true, files: false, noneHint: false });
    expect(fieldButtons("file", caps)).toEqual({ gallery: true, camera: true, files: true, noneHint: false });
  });

  it("only what the device has; with nothing, the hint to use Paseo's message box", () => {
    expect(fieldButtons("image", { ...caps, camera: false })).toEqual({ gallery: true, camera: false, files: false, noneHint: false });
    expect(fieldButtons("image", { ...none, files: true })).toEqual({ gallery: false, camera: false, files: false, noneHint: true });
    expect(fieldButtons("file", none).noneHint).toBe(true);
    expect(en("attach.noneHere")).toContain("Paseo's message box");
    expect(ko("attach.noneHere")).toContain("Paseo 메시지 입력창");
  });
});

describe("the list of an attachment field", () => {
  it("the references in order, then this device's uploads; a thumbnail only where this device has the image", () => {
    const rows = attachmentRows([PHOTO, "junk", PDF], [uploading(), uploading({ localId: "upload-2", state: "failed", error: { key: "attach.failed" } })], new Map([[PHOTO.id, "file:///cache/photo.jpg"]]));
    expect(rows.map((row) => [row.key, row.state, row.previewUri])).toEqual([
      [PHOTO.id, "stored", "file:///cache/photo.jpg"],
      [PDF.id, "stored", null],
      ["upload-1", "uploading", "file:///cache/big.png"],
      ["upload-2", "failed", "file:///cache/big.png"],
    ]);
    expect(en(rows[0]!.detail.key, rows[0]!.detail.values)).toBe("image/jpeg · 1.2 MB");
    expect(en(rows[2]!.detail.key, rows[2]!.detail.values)).toBe("Uploading 45 % of 2.0 KB");
    expect(en(rows[3]!.detail.key)).toBe("Upload failed");
    // Another device: name and size, no thumbnail.
    expect(attachmentRows([PHOTO], [], new Map())[0]!.previewUri).toBeNull();
  });

  it("room left counts the references and the running uploads, not the failed ones", () => {
    expect(roomLeft([PHOTO], [uploading()], 3)).toBe(1);
    expect(roomLeft([PHOTO], [uploading({ state: "failed" })], 3)).toBe(2);
    expect(roomLeft([PHOTO, PDF], [uploading()], 2)).toBe(0);
    expect(roomLeft("not an array", [], 2)).toBe(2);
  });

  it("appends references once and never past maxCount, keeping what it cannot read", () => {
    expect(withAppended([], [PHOTO], 3)).toEqual([PHOTO]);
    expect(withAppended([PHOTO], [PHOTO, PDF], 3)).toEqual([PHOTO, PDF]);
    expect(withAppended([PHOTO], [PDF], 1)).toEqual([PHOTO]);
    expect(withAppended(["x"], [PDF], 2)).toEqual(["x", PDF]);
    expect(withAppended(null, [PDF], 2)).toEqual([PDF]);
  });

  it("removes one reference and tells which ones a new value dropped", () => {
    expect(withoutRef([PHOTO, PDF], PHOTO.id)).toEqual([PDF]);
    expect(withoutRef(null, PHOTO.id)).toEqual([]);
    expect(removedRefs([PHOTO, PDF], [PDF])).toEqual([PHOTO]);
    expect(removedRefs({ ...PDF, kind: "audio" }, null).map((ref) => ref.id)).toEqual([PDF.id]);
  });

  it("words a refusal and a device failure in the app's language", () => {
    expect(en(refusalMessage({ why: "size", maxBytes: 1048576 }, "big.png").key, refusalMessage({ why: "size", maxBytes: 1048576 }, "big.png").values)).toBe("“big.png” is larger than 1.0 MB.");
    expect(en("attach.full", { count: 3 })).toBe("This field holds at most 3 files.");
    expect(ko("attach.full", { count: 3 })).toBe("이 항목에는 파일을 최대 3개까지 넣을 수 있습니다.");
    expect(mediaErrorMessage(new MediaError("permission", "no")).key).toBe("attach.permission");
    expect(mediaErrorMessage(new Error("boom"))).toEqual({ key: "attach.deviceFailed", values: { detail: "boom" } });
  });

  it("words the daemon's attachment refusals", () => {
    const missing = rpcRefusal({ ok: false, code: "invalid", reason: "attachment_missing", detail: '"x.png" (Screenshots)' }, "error.notSent");
    expect(en(missing.key, missing.values)).toBe('These attachments are no longer stored on the daemon: "x.png" (Screenshots). Remove them and attach them again.');
    expect(rpcRefusal({ ok: false, code: "not_found", reason: "no_upload" }, "attach.failed").key).toBe("error.noUpload");
  });
});

describe("the recorder's states", () => {
  it("asking, recording, uploading, failed, recorded, idle", () => {
    expect(voicePhase({ recording: false, asking: true, upload: null, value: null })).toBe("asking");
    expect(voicePhase({ recording: true, asking: false, upload: null, value: PHOTO })).toBe("recording");
    expect(voicePhase({ recording: false, asking: false, upload: uploading(), value: null })).toBe("uploading");
    expect(voicePhase({ recording: false, asking: false, upload: uploading({ state: "failed" }), value: null })).toBe("failed");
    expect(voicePhase({ recording: false, asking: false, upload: null, value: { ...PHOTO, kind: "audio", durationMs: 3000 } })).toBe("recorded");
    expect(voicePhase({ recording: false, asking: false, upload: null, value: null })).toBe("idle");
  });

  // The stop at maxSeconds is the controller's now (one recorder for every recording; the clock
  // counts a recording continued as a whole): `test/continue-recording.test.ts`.
  it("a clock up to maxSeconds", () => {
    expect(recordingClock(42_400, 120)).toBe("0:42 / 2:00");
    expect(recordingClock(500_000, 120)).toBe("2:00 / 2:00");
  });
});

// --- The upload registry

function file(size: number, name = "a.bin"): PickedFile {
  const bytes = new Uint8Array(size).map((_, i) => i % 256);
  return { name, mimeType: "application/octet-stream", size, previewUri: `file:///${name}`, read: async (start, end) => bytes.slice(start, end) };
}

function fakeTransport(options: { failChunkOnce?: number; refuseBegin?: UploadRpcResult; beginGate?: Promise<void> } = {}) {
  const received: number[] = [];
  const removed: string[] = [];
  let failed = false;
  let size = 0;
  const transport: UploadTransport = {
    async begin(input) {
      if (options.beginGate) await options.beginGate;
      if (options.refuseBegin) return options.refuseBegin;
      size = input.size;
      return { ok: true, id: "0123456789abcdef01234567" };
    },
    async chunk(bytes) {
      const frame = decodeChunk(bytes)!;
      if (options.failChunkOnce === frame.index && !failed) {
        failed = true;
        throw new Error("connection lost");
      }
      received.push(frame.payload.length);
      return { ok: true, received: received.reduce((a, b) => a + b, 0) };
    },
    async finish(input) {
      return { ok: true, ref: { id: input.id, name: "a.bin", mimeType: "application/octet-stream", size, kind: "file" } };
    },
    async remove(input) {
      removed.push(input.id);
      return { ok: true };
    },
    async preview() {
      return { ok: false, reason: "missing" as const };
    },
  };
  return { transport, received, removed };
}

const target = (transport: UploadTransport) => ({ transport, agentId: "agent", surfaceId: "s", componentId: "docs", fieldKey: "agent\ns\n/docs" });

describe("the upload registry", () => {
  it("sends a file in chunks with progress, then hands the field its reference once, with the thumbnail kept by id", async () => {
    const registry = new UploadRegistry();
    const { transport, received } = fakeTransport();
    const versions: number[] = [];
    registry.subscribe(() => versions.push(registry.getVersion()));
    const done = registry.start(target(transport), file(CHUNK_BYTES * 2 + 10), "file");
    expect(registry.uploadsOf("agent\ns\n/docs")).toHaveLength(1);
    await done;
    expect(received).toEqual([CHUNK_BYTES, CHUNK_BYTES, 10]);
    expect(registry.uploadsOf("agent\ns\n/docs")).toEqual([]);
    expect(registry.hasFinished("agent\ns\n/docs")).toBe(true);
    expect(registry.take("agent\ns\n/docs").map((ref) => ref.id)).toEqual(["0123456789abcdef01234567"]);
    expect(registry.take("agent\ns\n/docs")).toEqual([]);
    expect(registry.previewOf("0123456789abcdef01234567")).toBe("file:///a.bin");
    expect(versions.length).toBeGreaterThan(3);
  });

  it("retries a chunk whose request failed", async () => {
    const registry = new UploadRegistry();
    const { transport, received } = fakeTransport({ failChunkOnce: 1 });
    await registry.start(target(transport), file(CHUNK_BYTES * 2), "file");
    expect(received).toEqual([CHUNK_BYTES, CHUNK_BYTES]);
    expect(registry.hasFinished("agent\ns\n/docs")).toBe(true);
  });

  it("keeps a refused upload in the list with the daemon's reason, and can remove it", async () => {
    const registry = new UploadRegistry();
    const { transport } = fakeTransport({ refuseBegin: { ok: false, code: "too_large", reason: "surface_full" } });
    await registry.start(target(transport), file(10), "file");
    const [failed] = registry.uploadsOf("agent\ns\n/docs");
    expect(failed).toMatchObject({ state: "failed", error: { key: "error.surfaceFull" } });
    registry.cancel("agent\ns\n/docs", failed!.localId);
    expect(registry.uploadsOf("agent\ns\n/docs")).toEqual([]);
  });

  it("tells the daemon to delete a file the user removed", async () => {
    const registry = new UploadRegistry();
    const { transport, removed } = fakeTransport();
    registry.forget(target(transport), "0123456789abcdef01234567");
    await Promise.resolve();
    expect(removed).toEqual(["0123456789abcdef01234567"]);
  });
});

describe("an upload stopped early, and the previews", () => {
  it("stopped before the daemon gave it an id: the daemon still deletes what began, and no chunk is sent", async () => {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const registry = new UploadRegistry();
    const { transport, received, removed } = fakeTransport({ beginGate: gate });
    const done = registry.start(target(transport), file(CHUNK_BYTES + 1), "file");
    const [running] = registry.uploadsOf("agent\ns\n/docs");
    registry.cancel("agent\ns\n/docs", running!.localId);
    open();
    await done;
    await Promise.resolve();
    expect(received).toEqual([]);
    // Its quota on the daemon is freed at once, not an hour later by the sweep.
    expect(removed).toEqual(["0123456789abcdef01234567"]);
    expect(registry.hasFinished("agent\ns\n/docs")).toBe(false);
  });

  it("lets go of a preview when its upload is removed, or its file is", async () => {
    const released: string[] = [];
    const registry = new UploadRegistry({ releasePreview: (uri) => released.push(uri) });
    const refused = fakeTransport({ refuseBegin: { ok: false, code: "too_large", reason: "surface_full" } });
    await registry.start(target(refused.transport), file(10, "a.png"), "file");
    registry.cancel("agent\ns\n/docs", registry.uploadsOf("agent\ns\n/docs")[0]!.localId);
    expect(released).toEqual(["file:///a.png"]);

    const { transport } = fakeTransport();
    await registry.start(target(transport), file(10, "b.png"), "file");
    // A finished upload keeps its preview for the field (the thumbnail, playback).
    expect(released).toEqual(["file:///a.png"]);
    expect(registry.previewOf("0123456789abcdef01234567")).toBe("file:///b.png");
    registry.forget(target(transport), "0123456789abcdef01234567");
    expect(released).toEqual(["file:///a.png", "file:///b.png"]);
    expect(registry.previewOf("0123456789abcdef01234567")).toBeUndefined();
  });
});
