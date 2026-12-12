/**
 * Thumbnails that do not depend on the memory of the device that picked the image: the daemon
 * hands a stored image back (`attachment.preview`, `server/attachments/rpc.ts`) when it is small
 * enough to draw, and the device keeps what it fetched for the app session
 * (`client/state/previews.ts`). A thumbnail then shows after the field is drawn again, after the
 * app restarted, and on every other device.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attachmentRows } from "../client/components/attachment-logic";
import { PreviewCache, previewsWanted, type AskPreview } from "../client/state/previews";
import { PREVIEW_MAX_BYTES, previewAttachment } from "../server/attachments/rpc";
import { AttachmentStore } from "../server/attachments/store";
import { CHUNK_BYTES, MAX_SURFACE_BYTES, base64ToBytes, encodeChunk, type AttachmentRef } from "../shared/attachments";
import { attachmentPreviewRpc } from "../shared/protocol/rpc";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-previews-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const JPEG = (size: number) => {
  const bytes = new Uint8Array(size).fill(7);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
};

async function stored(store: AttachmentStore, bytes: Uint8Array, input: { name?: string; mimeType?: string; kind?: "image" | "file" | "audio"; surfaceId?: string } = {}) {
  const surfaceId = input.surfaceId ?? "s";
  const id = await store.begin({ agentId: "agent", surfaceId, name: input.name ?? "photo.jpg", mimeType: input.mimeType ?? "image/jpeg", size: bytes.length, kind: input.kind ?? "image" }, MAX_SURFACE_BYTES);
  for (let index = 0, start = 0; start < bytes.length; index += 1, start += CHUNK_BYTES) {
    await store.chunk(encodeChunk(id, index, bytes.subarray(start, start + CHUNK_BYTES)));
  }
  return store.finish("agent", surfaceId, id);
}

describe("the daemon hands a stored image back for its thumbnail", () => {
  it("an image of this form, as base64 with the type its bytes show", async () => {
    const store = new AttachmentStore(root);
    const bytes = JPEG(5000);
    const ref = await stored(store, bytes, { mimeType: "image/png" });
    const answer = await previewAttachment(store, { agentId: "agent", surfaceId: "s", id: ref.id });
    expect(answer).toMatchObject({ ok: true, mimeType: "image/jpeg" });
    expect(base64ToBytes(answer.data!)).toEqual(bytes);
    expect(attachmentPreviewRpc.output.parse(answer)).toEqual(answer);
  });

  it("nothing for another form's id, a file that is not an image, or an image too large to draw small", async () => {
    const store = new AttachmentStore(root);
    const ref = await stored(store, JPEG(100));
    expect(await previewAttachment(store, { agentId: "agent", surfaceId: "other", id: ref.id })).toEqual({ ok: false, reason: "missing" });
    expect(await previewAttachment(store, { agentId: "agent", surfaceId: "s", id: "0".repeat(24) })).toEqual({ ok: false, reason: "missing" });
    const pdf = await stored(store, new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2]), { name: "a.pdf", mimeType: "application/pdf", kind: "file" });
    expect(await previewAttachment(store, { agentId: "agent", surfaceId: "s", id: pdf.id })).toEqual({ ok: false, reason: "not_image" });
    // Named an image, but the bytes are not one.
    const fake = await stored(store, new Uint8Array([1, 2, 3, 4]), { name: "x.jpg" });
    expect(await previewAttachment(store, { agentId: "agent", surfaceId: "s", id: fake.id })).toEqual({ ok: false, reason: "not_image" });
    const big = await stored(store, JPEG(PREVIEW_MAX_BYTES + 1));
    expect(await previewAttachment(store, { agentId: "agent", surfaceId: "s", id: big.id })).toEqual({ ok: false, reason: "too_large" });
  });
});

const flush = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
const IMAGE = (id: string): AttachmentRef => ({ id, name: `${id.slice(0, 4)}.jpg`, mimeType: "image/jpeg", size: 10, kind: "image" });
const A = "a".repeat(24);
const B = "b".repeat(24);

describe("the device keeps the fetched thumbnails for the app session", () => {
  it("asks once per image, keeps a data URI, and tells its listeners", async () => {
    let asked = 0;
    const cache = new PreviewCache();
    const ask: AskPreview = async ({ id }) => {
      asked += 1;
      return id === A ? { ok: true, mimeType: "image/jpeg", data: "AAAA" } : { ok: false, reason: "too_large" };
    };
    let told = 0;
    cache.subscribe(() => (told += 1));
    const target = { agentId: "agent", surfaceId: "s" };
    cache.request(ask, { ...target, id: A });
    cache.request(ask, { ...target, id: A });
    cache.request(ask, { ...target, id: B });
    await flush();
    expect(asked).toBe(2);
    expect(cache.get(A)).toBe("data:image/jpeg;base64,AAAA");
    // An image the daemon cannot hand back is not asked for again (the icon stays).
    expect(cache.get(B)).toBeUndefined();
    cache.request(ask, { ...target, id: B });
    await flush();
    expect(asked).toBe(2);
    expect(told).toBeGreaterThan(0);
  });

  it("a request that failed on the way (no connection) may be asked again later", async () => {
    let fail = true;
    let asked = 0;
    const cache = new PreviewCache();
    const ask: AskPreview = async () => {
      asked += 1;
      if (fail) throw new Error("offline");
      return { ok: true, mimeType: "image/png", data: "BBBB" };
    };
    const target = { agentId: "agent", surfaceId: "s", id: A };
    cache.request(ask, target);
    await flush();
    expect(cache.get(A)).toBeUndefined();
    fail = false;
    cache.request(ask, target);
    await flush();
    expect(asked).toBe(2);
    expect(cache.get(A)).toBe("data:image/png;base64,BBBB");
  });

  it("wants the images of the value that have no thumbnail here yet; never files or recordings", () => {
    const value = [IMAGE(A), IMAGE(B), { ...IMAGE("c".repeat(24)), kind: "file", mimeType: "application/pdf" }, "not a ref"];
    expect(previewsWanted(value, (id) => (id === B ? "file:///b.jpg" : undefined))).toEqual([A]);
    expect(previewsWanted(null, () => undefined)).toEqual([]);
  });

  it("a row shows the thumbnail this device made, else the one fetched from the daemon", () => {
    const rows = attachmentRows([IMAGE(A), IMAGE(B)], [], { get: (id: string) => (id === A ? "file:///a.jpg" : id === B ? "data:image/jpeg;base64,BBBB" : undefined) });
    expect(rows.map((row) => row.previewUri)).toEqual(["file:///a.jpg", "data:image/jpeg;base64,BBBB"]);
  });
});
