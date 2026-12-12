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
import { appendFile, mkdir, open, readFile, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ATTACHMENT_ID, decodeChunk, readAttachmentRef, sniffImageType, storedFileName, uniqueName, type AttachmentKind, type AttachmentRef } from "../../shared/attachments";
import { wavDurationMs } from "../../shared/pcm";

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

/**
 * `path` when it lies strictly inside `base`; throws otherwise. Every folder and file the store
 * reads, writes or deletes is built through this, so no id, name or `meta.json` can make it touch
 * anything outside the uploads folder of its own agent and form (defence in depth: the request
 * schemas already refuse such ids).
 */
export function inside(base: string, path: string): string {
  const rel = relative(resolve(base), resolve(path));
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`Refused a path outside ${base}: ${path}`);
  return resolve(path);
}

/** A plain file name: no folder, not `.` or `..`. */
function plainName(name: string): boolean {
  return name !== "" && name !== "." && name !== ".." && !/[\\/\0]/.test(name);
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
  /**
   * Where `durationMs` comes from: `daemon` when the daemon measured it (a WAV file's bytes, the
   * audio voice typing streamed), else the device's word (an `.m4a` or `.webm` file, which the
   * daemon cannot read), and the answer says so.
   */
  durationFrom?: "daemon" | "device";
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

/** Removes `dir` only if it is empty now; a folder that is not empty (or gone) is left as it is. */
async function removeIfEmpty(dir: string): Promise<void> {
  try {
    await rmdir(dir);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code !== "ENOTEMPTY" && code !== "EEXIST" && code !== "ENOENT" && code !== "EBUSY" && code !== "EPERM") throw error;
  }
}

/**
 * Creates `dir` and its parents. The sweep may remove an empty parent between the steps of a
 * recursive `mkdir` (it removes only empty folders, so never one this has finished); then try again.
 */
async function makeDir(dir: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await mkdir(dir, { recursive: true });
      return;
    } catch (error) {
      if ((error as { code?: unknown }).code !== "ENOENT" || attempt >= 3) throw error;
    }
  }
}

export class AttachmentStore {
  private readonly uploads = new Map<string, Upload>();
  /** Naming a new file and writing its `meta.json`, one at a time, so two files never take the same name. */
  private naming: Promise<unknown> = Promise.resolve();

  constructor(
    readonly root: string,
    private readonly now: () => number = Date.now,
  ) {}

  get uploadsRoot(): string {
    return join(this.root, "uploads");
  }

  private agentDir(agentId: string): string {
    return inside(this.uploadsRoot, join(this.uploadsRoot, folderName(agentId)));
  }

  surfaceDir(agentId: string, surfaceId: string): string {
    const agentDir = this.agentDir(agentId);
    return inside(agentDir, join(agentDir, folderName(surfaceId)));
  }

  /** The folder of one attachment, or null when `id` is not an id this store gives (`ATTACHMENT_ID`). */
  private itemDir(agentId: string, surfaceId: string, id: string): string | null {
    if (!ATTACHMENT_ID.test(id)) return null;
    const surfaceDir = this.surfaceDir(agentId, surfaceId);
    return inside(surfaceDir, join(surfaceDir, id));
  }

  /** The folder for a new attachment (a random id). */
  private newItem(agentId: string, surfaceId: string): { id: string; dir: string } {
    const id = randomBytes(12).toString("hex");
    return { id, dir: this.itemDir(agentId, surfaceId, id)! };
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
      if (this.uploads.has(id) || !ATTACHMENT_ID.test(id)) continue;
      const meta = await this.readMeta(inside(dir, join(dir, id)));
      if (meta) total += meta.size;
    }
    return total;
  }

  /** The names of the form's stored files (`meta.json`), but `except`'s. */
  private async namesOf(agentId: string, surfaceId: string, except: string): Promise<Set<string>> {
    const names = new Set<string>();
    const dir = this.surfaceDir(agentId, surfaceId);
    let ids: string[] = [];
    try {
      ids = await readdir(dir);
    } catch {
      return names;
    }
    for (const id of ids) {
      if (id === except || !ATTACHMENT_ID.test(id)) continue;
      const meta = await this.readMeta(inside(dir, join(dir, id)));
      if (meta) names.add(meta.name);
    }
    return names;
  }

  /**
   * Writes the `meta.json` of a new file under a name no other file of the form has
   * (`uniqueName`: a second `photo.jpg` is `photo-2.jpg`), one file at a time.
   */
  private named(agentId: string, surfaceId: string, dir: string, meta: StoredMeta): Promise<StoredMeta> {
    const task = this.naming.then(async () => {
      const named = { ...meta, name: uniqueName(meta.name, await this.namesOf(agentId, surfaceId, meta.id)) };
      await this.writeMeta(dir, named);
      return named;
    });
    this.naming = task.catch(() => undefined);
    return task;
  }

  /** Starts an upload; the caller has checked the field's limits. Returns the attachment's id. */
  async begin(input: BeginInput, surfaceLimit: number): Promise<string> {
    if ((await this.surfaceBytes(input.agentId, input.surfaceId)) + input.size > surfaceLimit) {
      throw new AttachmentError("too_large", "surface_full", "This form holds as many attached bytes as it may; remove a file first.");
    }
    const { id, dir } = this.newItem(input.agentId, input.surfaceId);
    await makeDir(dir);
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
      ...(await this.lengthOf(input, join(upload.dir, file))),
      file,
      createdAt: new Date(this.now()).toISOString(),
    };
    const named = await this.named(agentId, surfaceId, upload.dir, meta);
    this.uploads.delete(id);
    return refOf(named);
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
    const { id, dir } = this.newItem(input.agentId, input.surfaceId);
    await makeDir(dir);
    const file = storedFileName(input.name, input.mimeType);
    await writeFile(join(dir, file), bytes);
    const meta: StoredMeta = {
      version: 1,
      id,
      name: input.name,
      mimeType: input.mimeType,
      size: bytes.length,
      kind: input.kind,
      // The daemon side made this file from the audio it received, and measured it.
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs, durationFrom: "daemon" as const } : {}),
      ...(typeof transcript === "string" ? { transcript } : {}),
      file,
      createdAt: new Date(this.now()).toISOString(),
    };
    return refOf(await this.named(input.agentId, input.surfaceId, dir, meta));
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
    const meta = dir ? await this.readMeta(dir) : null;
    if (!dir || !meta) return "missing";
    if (meta.submittedAt) return "kept";
    await rm(dir, { recursive: true, force: true });
    return "removed";
  }

  /** A stored attachment of this form, or null. Only ids this store gave for this agent and form are found. */
  async lookup(agentId: string, surfaceId: string, id: string): Promise<StoredAttachment | null> {
    const dir = this.itemDir(agentId, surfaceId, id);
    const meta = dir ? await this.readMeta(dir) : null;
    if (!dir || !meta) return null;
    const path = inside(dir, join(dir, meta.file));
    if (!(await exists(path))) return null;
    return { ref: refOf(meta), path, meta };
  }

  /** Bytes `[offset, offset + length)` of a stored attachment, fewer at its end. */
  async readPart(stored: StoredAttachment, offset: number, length: number): Promise<Uint8Array> {
    const handle = await open(stored.path, "r");
    try {
      const buffer = new Uint8Array(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /** The bytes of a stored attachment (`lookup` found it for its agent and form). */
  async bytesOf(stored: StoredAttachment): Promise<Uint8Array> {
    return new Uint8Array(await readFile(stored.path));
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
      const meta = dir ? await this.readMeta(dir) : null;
      if (dir && meta) await this.writeMeta(dir, { ...meta, submittedAt: at });
    }
  }

  /** The agent was archived: every file of it goes. */
  async removeAgent(agentId: string): Promise<void> {
    for (const upload of [...this.uploads.values()]) if (upload.input.agentId === agentId) this.uploads.delete(upload.id);
    await rm(this.agentDir(agentId), { recursive: true, force: true });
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
      const agentDir = inside(this.uploadsRoot, join(this.uploadsRoot, agent));
      for (const surface of await this.list(agentDir)) {
        const surfaceDir = inside(agentDir, join(agentDir, surface));
        for (const id of await this.list(surfaceDir)) {
          if (this.uploads.has(id)) continue;
          const dir = inside(surfaceDir, join(surfaceDir, id));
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
        // Only a folder that is empty at this moment: an upload may have begun in it since it
        // was listed (`rmdir` refuses a folder that is not empty; a recursive removal would take
        // the new upload with it).
        await removeIfEmpty(surfaceDir);
      }
      await removeIfEmpty(agentDir);
    }
    return removed;
  }

  /**
   * A recording's length: read from a WAV file's own bytes (the device's number is ignored; a WAV
   * it cannot read has none), else the device's word, marked as such.
   */
  private async lengthOf(input: BeginInput, path: string): Promise<Pick<StoredMeta, "durationMs" | "durationFrom">> {
    if (input.kind !== "audio") return {};
    if (/^audio\/(x-)?wave?$/.test(input.mimeType)) {
      const bytes = await readFile(path).catch(() => null);
      const durationMs = bytes ? wavDurationMs(bytes.subarray(0, 4096), bytes.length) : null;
      return durationMs === null ? {} : { durationMs, durationFrom: "daemon" };
    }
    return input.durationMs !== undefined ? { durationMs: input.durationMs, durationFrom: "device" } : {};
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
      if (parsed.version !== 1 || typeof parsed.file !== "string" || !plainName(parsed.file) || typeof parsed.createdAt !== "string") return null;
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
