/**
 * The daemon's side of attachments: the store (`server/attachments/store.ts`: chunks, limits,
 * removal, retention), the upload requests (`server/attachments/rpc.ts`), and a submit that
 * checks every reference against the store and sends the paths and images to the agent.
 */
import { mkdtemp, readFile, readdir, rm, utimes, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { beginAttachment, chunkAttachment, finishAttachment, removeAttachment } from "../server/attachments/rpc";
import { AttachmentStore, STALE_UPLOAD_MS, SUBMITTED_RETENTION_MS, UNSUBMITTED_RETENTION_MS, dataRoot, folderName } from "../server/attachments/store";
import { ATTACHMENT_LEGEND, IMAGES_NOT_ATTACHED } from "../server/prompt/submit-prompt";
import { saveDraft } from "../server/surfaces/drafts";
import { submitSurface } from "../server/surfaces/submit";
import { ATTACHMENT_INPUT, PASEO_CATALOG_ID, VOICE_INPUT } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { CHUNK_BYTES, MAX_SURFACE_BYTES, encodeChunk, type AttachmentRef } from "../shared/attachments";
import type { DraftOp } from "../shared/protocol/rpc";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

let root = "";
let clock = Date.parse("2026-12-11T09:00:00Z");
const now = () => clock;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "a2ui-attachments-"));
  clock = Date.parse("2026-12-11T09:00:00Z");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

async function upload(store: AttachmentStore, bytes: Uint8Array, input: { name?: string; mimeType?: string; agentId?: string; surfaceId?: string; kind?: "image" | "file" | "audio"; durationMs?: number } = {}) {
  const agentId = input.agentId ?? "agent";
  const surfaceId = input.surfaceId ?? "s";
  const id = await store.begin(
      {
        agentId,
        surfaceId,
        name: input.name ?? "photo.png",
        mimeType: input.mimeType ?? "image/png",
        size: bytes.length,
        kind: input.kind ?? "image",
        ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      },
      MAX_SURFACE_BYTES,
  );
  for (let index = 0, start = 0; start < bytes.length; index += 1, start += CHUNK_BYTES) {
    await store.chunk(encodeChunk(id, index, bytes.subarray(start, start + CHUNK_BYTES)));
  }
  return { id, ref: await store.finish(agentId, surfaceId, id) };
}

describe("the plugin's data folder", () => {
  it("is plugin-data/a2ui-for-paseo under PASEO_HOME, ~/.paseo without it", () => {
    expect(dataRoot({}, "/home/me")).toBe(resolve("/home/me/.paseo/plugin-data/a2ui-for-paseo"));
    expect(dataRoot({ PASEO_HOME: "/srv/paseo" }, "/home/me")).toBe(resolve("/srv/paseo/plugin-data/a2ui-for-paseo"));
    expect(dataRoot({ PASEO_HOME: "~/other" }, "/home/me")).toBe(resolve("/home/me/other/plugin-data/a2ui-for-paseo"));
    expect(dataRoot({ PASEO_HOME: "relative" }, "/home/me")).toBe(resolve("/home/me/.paseo/plugin-data/a2ui-for-paseo"));
  });

  it("names folders by plain ids and never lets an id name another folder", () => {
    expect(folderName("agent-1")).toBe("agent-1");
    expect(folderName("../../etc")).toMatch(/^_etc-[0-9a-f]{12}$/);
    expect(folderName("a/b")).not.toBe(folderName("a_b"));
    expect(folderName("x".repeat(100))).toMatch(/^x{40}-[0-9a-f]{12}$/);
  });
});

describe("the attachment store", () => {
  it("stores a file in chunks and gives the daemon's reference; only this form finds it", async () => {
    const store = new AttachmentStore(root, now);
    const bytes = new Uint8Array(CHUNK_BYTES * 2 + 5).map((_, i) => i % 251);
    const { id, ref } = await upload(store, bytes, { name: "../evil name.png" });
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect(ref).toEqual({ id, name: "../evil name.png", mimeType: "image/png", size: bytes.length, kind: "image" });
    const stored = await store.lookup("agent", "s", id);
    expect(stored!.path).toBe(resolve(root, "uploads", "agent", "s", id, "evil_name.png"));
    expect([...(await readFile(stored!.path))]).toEqual([...bytes]);
    expect(await store.lookup("agent", "other", id)).toBeNull();
    expect(await store.lookup("other", "s", id)).toBeNull();
    expect(await store.lookup("agent", "s", "../../x")).toBeNull();
  });

  it("accepts a chunk sent twice, refuses one out of order, one too many bytes, and a finish before every byte", async () => {
    const store = new AttachmentStore(root, now);
    const id = await store.begin({ agentId: "a", surfaceId: "s", name: "f.bin", mimeType: "application/octet-stream", size: 6, kind: "file" }, MAX_SURFACE_BYTES);
    expect(await store.chunk(encodeChunk(id, 0, new Uint8Array([1, 2, 3])))).toBe(3);
    expect(await store.chunk(encodeChunk(id, 0, new Uint8Array([1, 2, 3])))).toBe(3);
    await expect(store.chunk(encodeChunk(id, 2, new Uint8Array([4])))).rejects.toMatchObject({ reason: "chunk_order" });
    await expect(store.finish("a", "s", id)).rejects.toMatchObject({ reason: "upload_incomplete" });
    await expect(store.chunk(encodeChunk(id, 1, new Uint8Array([4, 5, 6, 7])))).rejects.toMatchObject({ code: "too_large", reason: "upload_size" });
    // The upload is gone with its bytes.
    await expect(store.chunk(encodeChunk(id, 1, new Uint8Array([4])))).rejects.toMatchObject({ code: "not_found", reason: "no_upload" });
    expect(await readdir(join(root, "uploads", "a", "s"))).toEqual([]);
    await expect(store.chunk(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ reason: "bad_chunk" });
  });

  it("caps what one form holds", async () => {
    const store = new AttachmentStore(root, now);
    await upload(store, PNG);
    await expect(store.begin({ agentId: "agent", surfaceId: "s", name: "x.png", mimeType: "image/png", size: 20, kind: "image" }, PNG.length + 10)).rejects.toMatchObject({
      code: "too_large",
      reason: "surface_full",
    });
  });

  it("removes a file never sent to the agent, keeps one that was, and stops an upload that is running", async () => {
    const store = new AttachmentStore(root, now);
    const first = await upload(store, PNG);
    const second = await upload(store, PNG);
    await store.markSubmitted("agent", "s", [second.id]);
    expect(await store.remove("agent", "s", first.id)).toBe("removed");
    expect(await store.lookup("agent", "s", first.id)).toBeNull();
    expect(await store.remove("agent", "s", second.id)).toBe("kept");
    expect(await store.lookup("agent", "s", second.id)).not.toBeNull();
    const running = await store.begin({ agentId: "agent", surfaceId: "s", name: "x.png", mimeType: "image/png", size: 5, kind: "image" }, MAX_SURFACE_BYTES);
    expect(await store.remove("agent", "s", running)).toBe("removed");
    expect(await store.remove("agent", "s", running)).toBe("missing");
  });

  it("sweeps by age: never submitted after 7 days, submitted 30 days after the last submit, a stopped upload after an hour", async () => {
    const store = new AttachmentStore(root, now);
    const draft = await upload(store, PNG);
    const sent = await upload(store, PNG, { surfaceId: "t" });
    await store.markSubmitted("agent", "t", [sent.id]);
    const stopped = await store.begin({ agentId: "agent", surfaceId: "u", name: "x.png", mimeType: "image/png", size: 5, kind: "image" }, MAX_SURFACE_BYTES);
    // A folder of an upload a former daemon process ran.
    const orphan = join(root, "uploads", "agent", "s", "0123456789abcdef01234567");
    await mkdir(orphan, { recursive: true });
    await writeFile(join(orphan, "upload.part"), new Uint8Array([1]));
    const old = new Date(clock - 2 * STALE_UPLOAD_MS);
    await utimes(orphan, old, old);

    expect(await store.sweep()).toBe(1);
    expect(await store.lookup("agent", "s", draft.id)).not.toBeNull();

    clock += STALE_UPLOAD_MS + 1;
    expect(await store.sweep()).toBe(1);
    await expect(store.chunk(encodeChunk(stopped, 0, new Uint8Array([1])))).rejects.toMatchObject({ reason: "no_upload" });

    clock += UNSUBMITTED_RETENTION_MS;
    expect(await store.sweep()).toBe(1);
    expect(await store.lookup("agent", "s", draft.id)).toBeNull();
    expect(await store.lookup("agent", "t", sent.id)).not.toBeNull();

    clock += SUBMITTED_RETENTION_MS;
    expect(await store.sweep()).toBe(1);
    expect(await readdir(join(root, "uploads"))).toEqual([]);
  });

  it("removes every file of an archived agent", async () => {
    const store = new AttachmentStore(root, now);
    const mine = await upload(store, PNG);
    const theirs = await upload(store, PNG, { agentId: "other" });
    await store.removeAgent("agent");
    expect(await store.lookup("agent", "s", mine.id)).toBeNull();
    expect(await store.lookup("other", "s", theirs.id)).not.toBeNull();
  });

  it("hands an image to the agent only when its bytes are one", async () => {
    const store = new AttachmentStore(root, now);
    const real = await upload(store, PNG, { mimeType: "image/jpeg", name: "real.jpg" });
    const fake = await upload(store, new Uint8Array([1, 2, 3, 4]), { mimeType: "image/png", name: "fake.png" });
    expect(await store.imageData((await store.lookup("agent", "s", real.id))!)).toEqual({ data: "iVBORw0KGgoBAgME", mimeType: "image/png" });
    expect(await store.imageData((await store.lookup("agent", "s", fake.id))!)).toBeNull();
  });
});

// --- The requests and a submit, through the server code with an in-memory Paseo.

const tag = { "@catalogId": PASEO_CATALOG_ID };
const components = [
  { id: "root", component: "Column", children: ["pics", "docs", "memo", "send"] },
  { id: "pics", component: ATTACHMENT_INPUT, ...tag, label: "Screenshots", value: { "@path": "/pics" }, accept: "image", maxCount: 2, maxSizeMB: 1 },
  { id: "docs", component: ATTACHMENT_INPUT, ...tag, label: "Documents", value: { "@path": "/docs" } },
  { id: "memo", component: VOICE_INPUT, ...tag, label: "Voice note", value: { "@path": "/memo" } },
  { id: "send", component: "Button", child: "send_text", action: { event: { name: "submit", userMessage: "Sent the material", context: { pics: { "@path": "/pics" }, memo: { "@path": "/memo" } } } } },
  { id: "send_text", component: "Text", text: "Submit" },
];

async function setup() {
  const fake = fakePaseo();
  const app = fake.connect();
  const created = await app.render([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: { pics: [], docs: [], memo: null } } }]);
  expect(created.isError, created.text).toBeFalsy();
  await app.endTurn();
  const files = new AttachmentStore(root, now);
  const ref = { agentId: AGENT_ID, surfaceId: "s" };
  let seq = 0;
  const send = async (componentId: string, bytes: Uint8Array, name: string, mimeType: string, durationMs?: number) => {
    const begun = await beginAttachment(app.store, files, fake.paseo, { ...ref, componentId, name, mimeType, size: bytes.length, kind: "file", ...(durationMs !== undefined ? { durationMs } : {}) });
    if (!begun.ok) return begun;
    for (let index = 0, start = 0; start < bytes.length; index += 1, start += CHUNK_BYTES) {
      const chunk = await chunkAttachment(files, encodeChunk(begun.id!, index, bytes.subarray(start, start + CHUNK_BYTES)));
      expect(chunk.ok, chunk.error).toBe(true);
    }
    return finishAttachment(files, { ...ref, id: begun.id! });
  };
  return {
    fake,
    app,
    files,
    send,
    draft: (ops: DraftOp[]) => saveDraft(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops }),
    submit: (ops: DraftOp[] = [], store: AttachmentStore | null = files) =>
      submitSurface(app.store, fake.paseo, { ...ref, clientId: "phone", seq: (seq += 1), ops, sourceComponentId: "send", scopePath: "/", indexStack: [], seenRevision: 1 }, store ?? undefined),
  };
}

describe("the upload requests", () => {
  it("store a file for a field and answer with the daemon's reference, the kind and type read by the daemon", async () => {
    const t = await setup();
    const result = await t.send("pics", PNG, "shot.png", "");
    expect(result).toMatchObject({ ok: true, ref: { name: "shot.png", mimeType: "image/png", size: PNG.length, kind: "image" } });
  });

  it("refuse what the field does not take: another type, a file too large, a field that is not one", async () => {
    const t = await setup();
    expect(await t.send("pics", PNG, "notes.pdf", "application/pdf")).toMatchObject({ ok: false, code: "invalid", reason: "attachment_type" });
    expect(await t.send("pics", new Uint8Array(1024 * 1024 + 1), "big.png", "image/png")).toMatchObject({ ok: false, reason: "attachment_size", detail: "1.0 MB" });
    expect(await t.send("memo", PNG, "shot.png", "image/png")).toMatchObject({ ok: false, reason: "attachment_type" });
    expect(await t.send("send", PNG, "shot.png", "image/png")).toMatchObject({ ok: false, reason: "no_field" });
    expect(await t.send("docs", PNG, "anything.png", "image/png")).toMatchObject({ ok: true });
    expect(await chunkAttachment(t.files, encodeChunk("0123456789abcdef01234567", 0, PNG))).toMatchObject({ ok: false, code: "not_found", reason: "no_upload" });
  });

  it("refuse an upload to a submitted form, and remove a file the user took out", async () => {
    const t = await setup();
    const stored = await t.send("docs", PNG, "a.png", "image/png");
    expect(await removeAttachment(t.files, { agentId: AGENT_ID, surfaceId: "s", id: stored.ref!.id })).toMatchObject({ ok: true, reason: "removed" });
    expect(await t.submit()).toMatchObject({ ok: true });
    expect(await t.send("docs", PNG, "b.png", "image/png")).toMatchObject({ ok: false, code: "locked" });
  });
});

describe("a submit with attachments", () => {
  it("lists every file with its absolute path, sends the images as image blocks, and keeps the files as submitted", async () => {
    const t = await setup();
    const shot = (await t.send("pics", PNG, "shot.png", "image/png")).ref!;
    const pdf = (await t.send("docs", new Uint8Array([37, 80, 68, 70]), "spec, v2.pdf", "application/pdf")).ref!;
    const voice = (await t.send("memo", new Uint8Array([0, 0, 0, 24]), "voice.m4a", "audio/mp4", 42_000)).ref!;
    expect(voice).toMatchObject({ kind: "audio", durationMs: 42_000 });
    expect(await t.submit([{ path: "/pics", value: [shot] }, { path: "/docs", value: [pdf] }, { path: "/memo", value: voice }])).toMatchObject({ ok: true });
    const sent = t.fake.sent[0]!;
    const path = (ref: AttachmentRef) => resolve(root, "uploads", AGENT_ID, "s", ref.id, ref.name);
    expect(sent.text).toContain(ATTACHMENT_LEGEND);
    expect(sent.text).toContain(`- Screenshots: 1 file\n    - "shot.png" (image/png, 12 B; image 1): ${resolve(root, "uploads", AGENT_ID, "s", shot.id, "shot.png")}`);
    expect(sent.text).toContain(`- Documents: 1 file\n    - "spec, v2.pdf" (application/pdf, 4 B): ${resolve(root, "uploads", AGENT_ID, "s", pdf.id, "spec_v2.pdf")}`);
    expect(sent.text).toContain(`- Voice note: voice recording 0:42 (length as the device reported it) "voice.m4a" (audio/mp4, 4 B): ${path(voice)}`);
    // The action names the references, never bytes.
    expect(sent.text).toContain(`"pics":[{"id":"${shot.id}","name":"shot.png","mimeType":"image/png","size":12,"kind":"image"}]`);
    expect(sent.options).toEqual({ activeTurnBehavior: "queue", images: [{ data: "iVBORw0KGgoBAgME", mimeType: "image/png" }] });
    expect(await t.files.remove(AGENT_ID, "s", shot.id)).toBe("kept");
  });

  it("refuses a reference the daemon did not store for this form, and sends nothing", async () => {
    const t = await setup();
    const forged = { id: "0123456789abcdef01234567", name: "x.png", mimeType: "image/png", size: 12, kind: "image" };
    const refused = await t.submit([{ path: "/pics", value: [forged] }]);
    expect(refused).toMatchObject({ ok: false, code: "invalid", reason: "attachment_missing", detail: '"x.png" (Screenshots)' });
    expect(refused.error).toContain("not stored on the daemon");
    expect(t.fake.sent).toEqual([]);
    // The edit itself was saved, as with every refused submit.
    expect(t.fake.surface("s").dataModel).toMatchObject({ pics: [forged] });
    expect(await t.submit([{ path: "/pics", value: ["photo.jpg"] }])).toMatchObject({ ok: false, reason: "attachment_missing" });
  });

  it("refuses more files than maxCount, and a form with attachments when there is no store", async () => {
    const t = await setup();
    const refs = [];
    for (const name of ["a.png", "b.png", "c.png"]) refs.push((await t.send("pics", PNG, name, "image/png")).ref!);
    expect(await t.submit([{ path: "/pics", value: refs }])).toMatchObject({ ok: false, reason: "attachment_count", detail: "Screenshots" });
    expect(await t.submit([{ path: "/pics", value: refs.slice(0, 1) }], null)).toMatchObject({ ok: false, reason: "attachment_missing" });
    expect(await t.submit([{ path: "/pics", value: [] }], null)).toMatchObject({ ok: true });
  });

  it("sends the answer without image blocks when the host refuses them", async () => {
    const t = await setup();
    const shot = (await t.send("pics", PNG, "shot.png", "image/png")).ref!;
    const agents = t.fake.paseo.agents;
    const original = agents.ref.bind(agents);
    (agents as { ref: unknown }).ref = (id: string) => {
      const handle = original(id);
      return {
        ...handle,
        send: async (text: string, options: { images?: { data: string; mimeType: string }[] }) => {
          if (options.images) throw new Error("images are not supported");
          return handle.send(text, options);
        },
      };
    };
    expect(await t.submit([{ path: "/pics", value: [shot] }])).toMatchObject({ ok: true });
    expect(t.fake.sent).toHaveLength(1);
    expect(t.fake.sent[0]!.text.endsWith(IMAGES_NOT_ATTACHED)).toBe(true);
    expect(t.fake.sent[0]!.options).toEqual({ activeTurnBehavior: "queue" });
  });

  it("a form without attachment fields sends exactly what it sent before", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render([{ version: "1.0", createSurface: { surfaceId: "p", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Button", child: "t", action: { event: { name: "go" } } }, { id: "t", component: "Text", text: "Go" }] } }]);
    await submitSurface(app.store, fake.paseo, { agentId: AGENT_ID, surfaceId: "p", clientId: "c", seq: 1, ops: [], sourceComponentId: "root", scopePath: "/", indexStack: [], seenRevision: 1 });
    expect(fake.sent[0]!.options).toEqual({ activeTurnBehavior: "queue" });
    expect(fake.sent[0]!.text).not.toContain(ATTACHMENT_LEGEND);
  });
});
