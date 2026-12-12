/**
 * Where the files of `AttachmentInput` and `VoiceInput` live: on the daemon's disk, never in a
 * row or the data model (A2UI data is plain JSON). The data model holds references
 * (`shared/attachments.ts`); this store holds the bytes and the facts the daemon trusts.
 *
 * Layout under the plugin's data folder (`dataRoot`):
 *
 *   uploads/<agent>/<surface>/<id>/<stored name>   the file
 *   uploads/<agent>/<surface>/<id>/meta.json       name, type, size, kind, length, times
 *   uploads/<agent>/<surface>/<id>/upload.part     while an upload is running (no meta.json yet)
 *
 * `<agent>` and `<surface>` are the ids when they are plain (`A-Z a-z 0-9 _ -`), else a
 * cleaned form with a digest, so an agent's surface id never names another folder. `<id>` is
 * random (96 bits), chosen here when an upload begins.
 *
 * Kept for: an attachment the user removed before submitting, not at all; one never
 * submitted, `UNSUBMITTED_RETENTION_MS` after its upload; one sent to the agent,
 * `SUBMITTED_RETENTION_MS` after the last submit that named it (the agent was given its
 * path). Every file of an agent goes when the agent is archived. An upload that stopped
 * halfway is removed `STALE_UPLOAD_MS` after its last chunk. `sweep` applies the times; the
 * server runs it at start and every `SWEEP_INTERVAL_MS`.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { decodeChunk, readAttachmentRef, sniffImageType, storedFileName, type AttachmentKind, type AttachmentRef } from "../../shared/attachments";

export const UNSUBMITTED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const SUBMITTED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const STALE_UPLOAD_MS = 60 * 60 * 1000;
export const SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

const META = "meta.json";
const PART = "upload.part";

/**
 * The plugin's own data folder: `$PASEO_HOME/plugin-data/a2ui-for-paseo` (the folder other
 * Paseo plugins use for their data; Paseo never touches `plugin-data/`), `~/.paseo` when
 * `PASEO_HOME` is not set. `PASEO_HOME` may start with `~`.
 */
export function dataRoot(env: Readonly<Record<string, string | undefined>> = processEnv(), home: string = homedir()): string {
  const configured = env.PASEO_HOME?.trim().replace(/^~(?=$|[\\/])/, home);
  const paseoHome = configured && isAbsolute(configured) ? configured : join(home, ".paseo");
  return resolve(paseoHome, "plugin-data", "a2ui-for-paseo");
}

function processEnv(): Record<string, string | undefined> {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
}

/** A folder name for an id: the id itself when it is plain, else a cleaned form with a digest of the id. */
export function folderName(id: string): string {
  if (/^[A-Za-z0-9_-]{1,64}$/.test(id)) return id;
  const cleaned = id.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 40);
  return `${cleaned}-${createHash("sha256").update(id).digest("hex").slice(0, 12)}`;
}

/** A refusal the RPC turns into `{ ok: false, code, reason }`. */
export class AttachmentError extends Error {
  constructor(
    readonly code: "not_found" | "invalid" | "too_large",
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}

export interface StoredMeta {
  version: 1;
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  durationMs?: number;
  /** A `VoiceInput` recording's words, as Paseo's speech recognition heard them (voice typing). */
  transcript?: string;
  /** The file's name in its folder. */
  file: string;
  createdAt: string;
  /** The last submit that sent it to the agent. */
  submittedAt?: string;
}

export interface StoredAttachment {
  ref: AttachmentRef;
  /** Absolute path of the file. */
  path: string;
  meta: StoredMeta;
}

export interface BeginInput {
  agentId: string;
  surfaceId: string;
  name: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  durationMs?: number;
}

interface Upload {
  input: BeginInput;
  id: string;
  dir: string;
  received: number;
  nextIndex: number;
  lastLength: number;
  lastActivity: number;
  queue: Promise<unknown>;
}

function refOf(meta: StoredMeta): AttachmentRef {
  const ref: AttachmentRef = { id: meta.id, name: meta.name, mimeType: meta.mimeType, size: meta.size, kind: meta.kind };
  if (meta.durationMs !== undefined) ref.durationMs = meta.durationMs;
  if (typeof meta.transcript === "string") ref.transcript = meta.transcript;
  return ref;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export class AttachmentStore {
  private readonly uploads = new Map<string, Upload>();

  constructor(
    readonly root: string,
    private readonly now: () => number = Date.now,
  ) {}

  get uploadsRoot(): string {
    return join(this.root, "uploads");
  }

  surfaceDir(agentId: string, surfaceId: string): string {
    return join(this.uploadsRoot, folderName(agentId), folderName(surfaceId));
  }

  private itemDir(agentId: string, surfaceId: string, id: string): string {
    return join(this.surfaceDir(agentId, surfaceId), id);
  }

  /** Bytes stored and being uploaded for one form. */
  async surfaceBytes(agentId: string, surfaceId: string): Promise<number> {
    let total = 0;
    for (const upload of this.uploads.values()) {
      if (upload.input.agentId === agentId && upload.input.surfaceId === surfaceId) total += upload.input.size;
    }
    const dir = this.surfaceDir(agentId, surfaceId);
    let ids: string[] = [];
    try {
      ids = await readdir(dir);
    } catch {
      return total;
    }
    for (const id of ids) {
      if (this.uploads.has(id)) continue;
      const meta = await this.readMeta(join(dir, id));
      if (meta) total += meta.size;
    }
    return total;
  }

  /** Starts an upload; the caller has checked the field's limits. Returns the attachment's id. */
  async begin(input: BeginInput, surfaceLimit: number): Promise<string> {
    if ((await this.surfaceBytes(input.agentId, input.surfaceId)) + input.size > surfaceLimit) {
      throw new AttachmentError("too_large", "surface_full", "This form holds as many attached bytes as it may; remove a file first.");
    }
    const id = randomBytes(12).toString("hex");
    const dir = this.itemDir(input.agentId, input.surfaceId, id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, PART), new Uint8Array());
    this.uploads.set(id, { input, id, dir, received: 0, nextIndex: 0, lastLength: 0, lastActivity: this.now(), queue: Promise.resolve() });
    return id;
  }

  /**
   * Appends one chunk (`encodeChunk`). Chunks come in order; the same chunk again (a retry
   * after a lost answer) is accepted once more without writing. Returns the bytes received.
   */
  chunk(bytes: Uint8Array): Promise<number> {
    const frame = decodeChunk(bytes);
    if (!frame) return Promise.reject(new AttachmentError("invalid", "bad_chunk", "Not an upload chunk."));
    const upload = this.uploads.get(frame.id);
    if (!upload) return Promise.reject(new AttachmentError("not_found", "no_upload", "This upload is not running (it finished, was removed, or the daemon restarted)."));
    const task = upload.queue.then(async () => {
      if (frame.index === upload.nextIndex - 1 && frame.payload.length === upload.lastLength) return upload.received;
      if (frame.index !== upload.nextIndex) throw new AttachmentError("invalid", "chunk_order", `Expected chunk ${upload.nextIndex}, got ${frame.index}.`);
      if (upload.received + frame.payload.length > upload.input.size) {
        await this.abort(upload);
        throw new AttachmentError("too_large", "upload_size", "The file is larger than its upload said.");
      }
      await appendFile(join(upload.dir, PART), frame.payload);
      upload.received += frame.payload.length;
      upload.nextIndex += 1;
      upload.lastLength = frame.payload.length;
      upload.lastActivity = this.now();
      return upload.received;
    });
    upload.queue = task.catch(() => undefined);
    return task;
  }

  /** Completes an upload whose bytes all arrived and returns its reference (the daemon's facts). */
  async finish(agentId: string, surfaceId: string, id: string): Promise<AttachmentRef> {
    const upload = this.uploads.get(id);
    if (!upload || upload.input.agentId !== agentId || upload.input.surfaceId !== surfaceId) {
      throw new AttachmentError("not_found", "no_upload", "This upload is not running (it finished, was removed, or the daemon restarted).");
    }
    await upload.queue;
    if (upload.received !== upload.input.size) {
      throw new AttachmentError("invalid", "upload_incomplete", `Received ${upload.received} of ${upload.input.size} bytes.`);
    }
    const { input } = upload;
    const file = storedFileName(input.name, input.mimeType);
    await rename(join(upload.dir, PART), join(upload.dir, file));
    const meta: StoredMeta = {
      version: 1,
      id,
      name: input.name,
      mimeType: input.mimeType,
      size: input.size,
      kind: input.kind,
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      file,
      createdAt: new Date(this.now()).toISOString(),
    };
    await this.writeMeta(upload.dir, meta);
    this.uploads.delete(id);
    return refOf(meta);
  }

  /**
   * Stores a whole file at once (a `VoiceInput` recording the daemon side wrote from the PCM it
   * received for voice typing, with its transcript). The same limits as an upload: the caller
   * has checked the field's; the form's total is checked here.
   */
  async saveFile(input: BeginInput, bytes: Uint8Array, surfaceLimit: number, transcript?: string | null): Promise<AttachmentRef> {
    if ((await this.surfaceBytes(input.agentId, input.surfaceId)) + bytes.length > surfaceLimit) {
      throw new AttachmentError("too_large", "surface_full", "This form holds as many attached bytes as it may; remove a file first.");
    }
    const id = randomBytes(12).toString("hex");
    const dir = this.itemDir(input.agentId, input.surfaceId, id);
    await mkdir(dir, { recursive: true });
    const file = storedFileName(input.name, input.mimeType);
    await writeFile(join(dir, file), bytes);
    const meta: StoredMeta = {
      version: 1,
      id,
      name: input.name,
      mimeType: input.mimeType,
      size: bytes.length,
      kind: input.kind,
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      ...(typeof transcript === "string" ? { transcript } : {}),
      file,
      createdAt: new Date(this.now()).toISOString(),
    };
    await this.writeMeta(dir, meta);
    return refOf(meta);
  }

  /**
   * The user removed an attachment from the form. A file never sent to the agent is deleted
   * (an upload still running is stopped); one the agent was given stays until its time runs out.
   */
  async remove(agentId: string, surfaceId: string, id: string): Promise<"removed" | "kept" | "missing"> {
    const upload = this.uploads.get(id);
    if (upload && upload.input.agentId === agentId && upload.input.surfaceId === surfaceId) {
      await this.abort(upload);
      return "removed";
    }
    const dir = this.itemDir(agentId, surfaceId, id);
    const meta = await this.readMeta(dir);
    if (!meta) return "missing";
    if (meta.submittedAt) return "kept";
    await rm(dir, { recursive: true, force: true });
    return "removed";
  }

  /** A stored attachment of this form, or null. Only ids this store gave for this agent and form are found. */
  async lookup(agentId: string, surfaceId: string, id: string): Promise<StoredAttachment | null> {
    if (!/^[0-9a-f]{24}$/.test(id)) return null;
    const dir = this.itemDir(agentId, surfaceId, id);
    const meta = await this.readMeta(dir);
    if (!meta || !(await exists(join(dir, meta.file)))) return null;
    return { ref: refOf(meta), path: resolve(dir, meta.file), meta };
  }

  /**
   * The file as an image block for the agent, or null when its bytes are not JPEG, PNG, GIF or
   * WebP (the type is the one the bytes show, not the one the device named).
   */
  async imageData(stored: StoredAttachment): Promise<{ data: string; mimeType: string } | null> {
    const bytes = await readFile(stored.path);
    const mimeType = sniffImageType(bytes.subarray(0, 16));
    return mimeType ? { data: bytes.toString("base64"), mimeType } : null;
  }

  /** These attachments went to the agent: they are kept `SUBMITTED_RETENTION_MS` from now. */
  async markSubmitted(agentId: string, surfaceId: string, ids: readonly string[]): Promise<void> {
    const at = new Date(this.now()).toISOString();
    for (const id of new Set(ids)) {
      const dir = this.itemDir(agentId, surfaceId, id);
      const meta = await this.readMeta(dir);
      if (meta) await this.writeMeta(dir, { ...meta, submittedAt: at });
    }
  }

  /** The agent was archived: every file of it goes. */
  async removeAgent(agentId: string): Promise<void> {
    for (const upload of [...this.uploads.values()]) if (upload.input.agentId === agentId) this.uploads.delete(upload.id);
    await rm(join(this.uploadsRoot, folderName(agentId)), { recursive: true, force: true });
  }

  /** Removes what has outlived its time (see the module comment). Returns how many attachments went. */
  async sweep(): Promise<number> {
    const now = this.now();
    let removed = 0;
    for (const upload of [...this.uploads.values()]) {
      if (now - upload.lastActivity > STALE_UPLOAD_MS) {
        await this.abort(upload);
        removed += 1;
      }
    }
    for (const agent of await this.list(this.uploadsRoot)) {
      const agentDir = join(this.uploadsRoot, agent);
      for (const surface of await this.list(agentDir)) {
        const surfaceDir = join(agentDir, surface);
        for (const id of await this.list(surfaceDir)) {
          if (this.uploads.has(id)) continue;
          const dir = join(surfaceDir, id);
          const meta = await this.readMeta(dir);
          let expired: boolean;
          if (meta) {
            const since = Date.parse(meta.submittedAt ?? meta.createdAt);
            expired = !Number.isFinite(since) || now - since > (meta.submittedAt ? SUBMITTED_RETENTION_MS : UNSUBMITTED_RETENTION_MS);
          } else {
            // A folder without meta.json is an upload the daemon no longer runs.
            const info = await stat(dir).catch(() => null);
            expired = !info || now - info.mtimeMs > STALE_UPLOAD_MS;
          }
          if (expired) {
            await rm(dir, { recursive: true, force: true });
            removed += 1;
          }
        }
        if ((await this.list(surfaceDir)).length === 0) await rm(surfaceDir, { recursive: true, force: true });
      }
      if ((await this.list(agentDir)).length === 0) await rm(agentDir, { recursive: true, force: true });
    }
    return removed;
  }

  private async abort(upload: Upload): Promise<void> {
    this.uploads.delete(upload.id);
    await rm(upload.dir, { recursive: true, force: true });
  }

  private async list(dir: string): Promise<string[]> {
    try {
      return await readdir(dir);
    } catch {
      return [];
    }
  }

  private async readMeta(dir: string): Promise<StoredMeta | null> {
    try {
      const parsed = JSON.parse(await readFile(join(dir, META), "utf8")) as Partial<StoredMeta>;
      if (parsed.version !== 1 || typeof parsed.file !== "string" || typeof parsed.createdAt !== "string") return null;
      if (!readAttachmentRef(parsed)) return null;
      return parsed as StoredMeta;
    } catch {
      return null;
    }
  }

  private async writeMeta(dir: string, meta: StoredMeta): Promise<void> {
    const temporary = join(dir, `${META}.tmp`);
    await writeFile(temporary, JSON.stringify(meta));
    await rename(temporary, join(dir, META));
  }
}
