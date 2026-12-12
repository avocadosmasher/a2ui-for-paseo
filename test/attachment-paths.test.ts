/**
 * Every id a device sends that becomes part of a path on the daemon's disk is checked where the
 * request is read (the RPC schema) and again where the path is built (`AttachmentStore`): an
 * attachment id is 24 hex digits, and every path the store reads, writes or deletes stays inside
 * the uploads folder of its own agent and form. And the sweep removes only folders that are
 * empty at the moment it removes them, so it never races an upload that just began.
 */
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeAttachment, finishAttachment } from "../server/attachments/rpc";
import { AttachmentStore } from "../server/attachments/store";
import { CHUNK_BYTES, MAX_SURFACE_BYTES, encodeChunk } from "../shared/attachments";
import { dictationCancelRpc, dictationEvents, dictationFinishRpc, dictationStartRpc } from "../shared/protocol/dictation";
import { attachmentBeginRpc, attachmentFinishRpc, attachmentRemoveRpc } from "../shared/protocol/rpc";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-paths-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

async function upload(store: AttachmentStore, agentId: string, surfaceId: string) {
  const id = await store.begin({ agentId, surfaceId, name: "photo.png", mimeType: "image/png", size: PNG.length, kind: "image" }, MAX_SURFACE_BYTES);
  for (let index = 0, start = 0; start < PNG.length; index += 1, start += CHUNK_BYTES) await store.chunk(encodeChunk(id, index, PNG.subarray(start, start + CHUNK_BYTES)));
  await store.finish(agentId, surfaceId, id);
  return id;
}

const exists = (path: string) => stat(path).then(() => true, () => false);

describe("ids in the requests", () => {
  it("an attachment id is 24 hex digits in every request that names one", () => {
    for (const contract of [attachmentFinishRpc, attachmentRemoveRpc]) {
      expect(contract.input.safeParse({ agentId: "a", surfaceId: "s", id: "0123456789abcdef01234567" }).success).toBe(true);
      for (const id of ["../../victim/s/0123456789abcdef01234567", "..", "0123456789ABCDEF01234567", "0123456789abcdef0123456", "x/y"]) {
        expect(contract.input.safeParse({ agentId: "a", surfaceId: "s", id }).success, `${contract.name} ${id}`).toBe(false);
      }
    }
  });

  it("agent, form and component ids are bounded strings; dictation ids are 24 hex digits", () => {
    const long = "x".repeat(1000);
    expect(attachmentRemoveRpc.input.safeParse({ agentId: long, surfaceId: "s", id: "0123456789abcdef01234567" }).success).toBe(false);
    expect(attachmentRemoveRpc.input.safeParse({ agentId: "a", surfaceId: long, id: "0123456789abcdef01234567" }).success).toBe(false);
    expect(attachmentBeginRpc.input.safeParse({ agentId: "a", surfaceId: "s", componentId: long, name: "a.png", mimeType: "image/png", size: 1, kind: "image" }).success).toBe(false);
    const target = { kind: "voice", agentId: "a", surfaceId: "s", componentId: "memo", maxSeconds: 60 };
    expect(dictationStartRpc.input.safeParse({ sessionId: "0123456789abcdef01234567", target }).success).toBe(true);
    expect(dictationStartRpc.input.safeParse({ sessionId: "0123456789abcdef01234567", target: { ...target, agentId: long } }).success).toBe(false);
    for (const contract of [dictationCancelRpc, dictationEvents]) expect(contract.input.safeParse({ sessionId: "../x" }).success).toBe(false);
    expect(dictationFinishRpc.input.safeParse({ sessionId: "../x", finalSeq: 0 }).success).toBe(false);
  });
});

describe("paths on the daemon's disk", () => {
  it("a crafted id cannot remove another agent's file, even past the request schema", async () => {
    const store = new AttachmentStore(root);
    const victim = await upload(store, "victim", "s");
    const victimDir = join(root, "uploads", "victim", "s", victim);
    for (const id of [`../../victim/s/${victim}`, `..\\..\\victim\\s\\${victim}`, `../s/${victim}`]) {
      await expect(store.remove("attacker", "s", id)).resolves.toBe("missing");
      expect(await removeAttachment(store, { agentId: "attacker", surfaceId: "s", id })).toMatchObject({ ok: true, reason: "missing" });
    }
    expect(await exists(victimDir)).toBe(true);
    // Nor through the form's own folder.
    await expect(store.remove("victim", "s", "..")).resolves.toBe("missing");
    expect(await exists(join(root, "uploads", "victim", "s"))).toBe(true);
  });

  it("finish, lookup and markSubmitted ignore an id that is not one the store gives", async () => {
    const store = new AttachmentStore(root);
    const victim = await upload(store, "victim", "s");
    const crafted = `../../victim/s/${victim}`;
    expect(await store.lookup("attacker", "s", crafted)).toBeNull();
    expect(await finishAttachment(store, { agentId: "attacker", surfaceId: "s", id: crafted })).toMatchObject({ ok: false, code: "not_found" });
    await store.markSubmitted("attacker", "s", [crafted]);
    // The victim's file was not marked as sent (it would then be kept for 30 days).
    expect((await store.lookup("victim", "s", victim))!.meta.submittedAt).toBeUndefined();
  });

  it("every folder the store builds stays inside the uploads folder of its agent and form", () => {
    const store = new AttachmentStore(root);
    for (const [agentId, surfaceId] of [["..", ".."], ["../..", "s"], ["a", "../../.."], [".", "."], ["a/b", "c\\d"]] as const) {
      const dir = store.surfaceDir(agentId, surfaceId);
      expect(dir.startsWith(join(root, "uploads") + (dir.includes("\\") ? "\\" : "/"))).toBe(true);
      expect(dir.split(/[\\/]/).slice(-2).every((part) => part !== ".." && part !== ".")).toBe(true);
    }
  });
});

describe("the sweep and an upload that just began", () => {
  it("removes a folder only when it is empty at that moment, so a new upload in it survives", async () => {
    const store = new AttachmentStore(root);
    const id = await store.begin({ agentId: "agent", surfaceId: "s", name: "photo.png", mimeType: "image/png", size: PNG.length, kind: "image" }, MAX_SURFACE_BYTES);
    // The sweep listed the form's folder just before the upload began (empty then), and the
    // agent's folder too: it removes them now.
    const list = (store as unknown as { list(dir: string): Promise<string[]> }).list.bind(store);
    (store as unknown as { list(dir: string): Promise<string[]> }).list = async (dir: string) => (dir.endsWith(join("uploads")) ? list(dir) : []);
    await store.sweep();
    (store as unknown as { list(dir: string): Promise<string[]> }).list = list;
    expect(await readdir(join(root, "uploads", "agent", "s"))).toEqual([id]);
    await store.chunk(encodeChunk(id, 0, PNG));
    expect(await store.finish("agent", "s", id)).toMatchObject({ id, size: PNG.length });
  });
});
