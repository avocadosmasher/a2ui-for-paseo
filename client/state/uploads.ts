/**
 * Uploads of attachment fields, outside React (the one registry of an app session:
 * `./uploads-instance.ts`) (rows are virtualised and a form moves to a new
 * row when a turn ends; an upload must survive both, like the outbox's edits).
 *
 * One upload: `attachment.begin` (the daemon checks the field's limits and gives the id), the
 * bytes in chunks of `CHUNK_BYTES` (each chunk retried a few times; the daemon accepts a chunk
 * sent twice), then `attachment.finish`, which answers with the reference. The reference then
 * waits here until the field takes it (`take`) and writes it into its value with the form's
 * `setValue`: from there it is an edit of that one path like any other (outbox, draft,
 * conflict, change tracking). A field that is not drawn when the upload ends takes it when it
 * is drawn again.
 *
 * A failed upload stays in the list with its message and can be retried or removed; removing
 * a running one stops it and tells the daemon to delete what arrived.
 *
 * The thumbnail of an image this device picked is kept here by the attachment's id, in memory
 * (`previewOf`); other devices, and this one after a restart, fetch it from the daemon
 * (`./previews.ts`). A preview
 * is let go of (`releasePreview`: a browser's object URL is revoked) when its upload is removed
 * or its file is.
 *
 * Every await of an upload is followed by a check that the user did not remove it meanwhile; a
 * removal before the daemon gave the id still tells the daemon to delete what began, so its
 * bytes stop counting against the form's limit at once.
 */
import { CHUNK_BYTES, chunkCount, chunkRange, encodeChunk, type AttachmentKind, type AttachmentRef } from "../../shared/attachments";
import type { AudioRpcResult, PreviewRpcResult, UploadRpcResult } from "../../shared/protocol/rpc";
import type { PendingUpload } from "../components/attachment-logic";
import type { PickedFile } from "../media/types";
import { msg, type Message } from "../message";
import { refusalMessage as rpcRefusal } from "./rpc-message";

/** The upload requests, as the form's surface view binds them (`useRpc`). */
export interface UploadTransport {
  begin(input: { agentId: string; surfaceId: string; componentId: string; name: string; mimeType: string; size: number; kind: AttachmentKind; durationMs?: number }): Promise<UploadRpcResult>;
  chunk(bytes: Uint8Array): Promise<UploadRpcResult>;
  finish(input: { agentId: string; surfaceId: string; id: string }): Promise<UploadRpcResult>;
  remove(input: { agentId: string; surfaceId: string; id: string }): Promise<UploadRpcResult>;
  /** A stored image handed back for its thumbnail (`attachment.preview`). */
  preview(input: { agentId: string; surfaceId: string; id: string }): Promise<PreviewRpcResult>;
  /** A part of a stored recording, to play it here (`attachment.audio`). */
  audio?(input: { agentId: string; surfaceId: string; id: string; offset: number; length: number }): Promise<AudioRpcResult>;
}

/** Where an upload goes: the form, the field (component) and the field's key on this device. */
export interface UploadTarget {
  transport: UploadTransport;
  agentId: string;
  surfaceId: string;
  componentId: string;
  /** `<surfaceKey>\n<data path>`: one list per field. */
  fieldKey: string;
}

interface Entry extends PendingUpload {
  target: UploadTarget;
  file: PickedFile;
  durationMs?: number;
  kindOf: AttachmentKind;
  /** The daemon's id once `begin` answered. */
  id: string | null;
  cancelled: boolean;
  /** An interrupted recording: once stored it waits as held (`heldOf`), not for the field. */
  hold: boolean;
}

const CHUNK_TRIES = 3;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function failureOf(result: UploadRpcResult): Message {
  return rpcRefusal(result, "attach.failed");
}

function thrown(error: unknown): Message {
  return msg("attach.failedDetail", { detail: error instanceof Error ? error.message : String(error) });
}

export class UploadRegistry {
  private readonly releasePreview: (uri: string) => void;
  private readonly entries = new Map<string, Entry[]>();
  private readonly finished = new Map<string, AttachmentRef[]>();
  private readonly previews = new Map<string, string>();
  /** Interrupted file recordings, stored on the daemon, waiting for the user's choice (one per field). */
  private readonly held = new Map<string, { ref: AttachmentRef; target: UploadTarget }>();
  /** Files recovered for a field after the app started again (a photo the camera took), waiting for it to be drawn. */
  private readonly offered = new Map<string, { file: PickedFile; taken?: () => void }[]>();
  private readonly listeners = new Set<() => void>();
  private readonly snapshots = new Map<string, readonly PendingUpload[]>();
  private version = 0;
  private counter = 0;

  constructor(options: { releasePreview?: (uri: string) => void } = {}) {
    this.releasePreview = options.releasePreview ?? (() => undefined);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Changes on every change of any field; `useSyncExternalStore` compares it. */
  getVersion(): number {
    return this.version;
  }

  private changed(fieldKey: string): void {
    this.version += 1;
    this.snapshots.delete(fieldKey);
    for (const listener of [...this.listeners]) listener();
  }

  /** The uploads of a field, the same array until one of them changes. */
  uploadsOf(fieldKey: string): readonly PendingUpload[] {
    let snapshot = this.snapshots.get(fieldKey);
    if (!snapshot) {
      snapshot = (this.entries.get(fieldKey) ?? []).map(({ localId, name, size, kind, previewUri, progress, state, error }) => ({ localId, name, size, kind, previewUri, progress, state, error }));
      this.snapshots.set(fieldKey, snapshot);
    }
    return snapshot;
  }

  /** References whose upload ended and that the field has not written yet. */
  hasFinished(fieldKey: string): boolean {
    return (this.finished.get(fieldKey)?.length ?? 0) > 0;
  }

  /** Hands the field its finished references, once. */
  take(fieldKey: string): AttachmentRef[] {
    const refs = this.finished.get(fieldKey) ?? [];
    this.finished.delete(fieldKey);
    return refs;
  }

  /**
   * A file picked for the field `fieldKey` that the field did not get (the app was ended while the
   * camera was in front, `../media/pending-pick.ts`): it waits here until the field is drawn and
   * uploads it (`takeOffered`), with the same checks as a file picked there.
   */
  offer(fieldKey: string, file: PickedFile, taken?: () => void): void {
    this.offered.set(fieldKey, [...(this.offered.get(fieldKey) ?? []), { file, ...(taken ? { taken } : {}) }]);
    this.changed(fieldKey);
  }

  hasOffered(fieldKey: string): boolean {
    return (this.offered.get(fieldKey)?.length ?? 0) > 0;
  }

  /** Hands the field the files recovered for it, once (each one's `taken` is told). */
  takeOffered(fieldKey: string): PickedFile[] {
    const offered = this.offered.get(fieldKey) ?? [];
    this.offered.delete(fieldKey);
    for (const { taken } of offered) taken?.();
    return offered.map(({ file }) => file);
  }

  previewOf(id: string): string | undefined {
    return this.previews.get(id);
  }

  /**
   * A reference stored on the daemon by other means (a `VoiceInput` recording that voice typing
   * saved from the audio it streamed): it waits in `take` like a finished upload, with the
   * recording this device made for playback here.
   */
  adopt(fieldKey: string, ref: AttachmentRef, previewUri: string | null): void {
    if (previewUri) this.previews.set(ref.id, previewUri);
    this.finished.set(fieldKey, [...(this.finished.get(fieldKey) ?? []), ref]);
    this.changed(fieldKey);
  }

  /**
   * A file recording interrupted (its `VoiceInput` no longer drawn, the app in the background),
   * stored on the daemon and held for the user's choice; null when there is none.
   */
  heldOf(fieldKey: string): AttachmentRef | null {
    return this.held.get(fieldKey)?.ref ?? null;
  }

  /** Use it: the held recording waits for the field like a finished upload. */
  useHeld(fieldKey: string): void {
    const entry = this.held.get(fieldKey);
    if (!entry) return;
    this.held.delete(fieldKey);
    this.finished.set(fieldKey, [...(this.finished.get(fieldKey) ?? []), entry.ref]);
    this.changed(fieldKey);
  }

  /** Discard: the held recording is deleted from the daemon. */
  discardHeld(target: Pick<UploadTarget, "transport" | "agentId" | "surfaceId" | "fieldKey">): void {
    const entry = this.held.get(target.fieldKey);
    if (!entry) return;
    this.held.delete(target.fieldKey);
    this.forget(entry.target, entry.ref.id);
    this.changed(target.fieldKey);
  }

  /**
   * Uploads `file` for the field; resolves when it ended (the reference is then waiting in `take`,
   * or with `hold` as the field's held recording, `heldOf`).
   */
  start(target: UploadTarget, file: PickedFile, kind: AttachmentKind, durationMs?: number, options: { hold?: boolean } = {}): Promise<void> {
    this.counter += 1;
    const entry: Entry = {
      localId: `upload-${this.counter}`,
      name: file.name,
      size: file.size,
      kind,
      kindOf: kind,
      previewUri: file.previewUri,
      progress: 0,
      state: "uploading",
      error: null,
      target,
      file,
      ...(durationMs !== undefined ? { durationMs } : {}),
      id: null,
      cancelled: false,
      hold: options.hold === true,
    };
    this.entries.set(target.fieldKey, [...(this.entries.get(target.fieldKey) ?? []), entry]);
    this.changed(target.fieldKey);
    return this.run(entry);
  }

  /** Starts a failed upload again. */
  retry(fieldKey: string, localId: string): Promise<void> {
    const entry = (this.entries.get(fieldKey) ?? []).find((candidate) => candidate.localId === localId);
    if (!entry || entry.state !== "failed") return Promise.resolve();
    entry.state = "uploading";
    entry.progress = 0;
    entry.error = null;
    entry.cancelled = false;
    this.changed(fieldKey);
    return this.run(entry);
  }

  /** Removes an upload from the list; a running one stops and the daemon deletes what arrived. */
  cancel(fieldKey: string, localId: string): void {
    const list = this.entries.get(fieldKey) ?? [];
    const entry = list.find((candidate) => candidate.localId === localId);
    if (!entry) return;
    entry.cancelled = true;
    this.entries.set(fieldKey, list.filter((candidate) => candidate !== entry));
    this.changed(fieldKey);
    if (entry.previewUri) this.releasePreview(entry.previewUri);
    // Before `begin` answered there is no id yet: `run` tells the daemon when it comes.
    if (entry.id) this.forget(entry.target, entry.id);
  }

  /** Tells the daemon that the user removed an attachment (it deletes a file it never sent to the agent). */
  forget(target: Pick<UploadTarget, "transport" | "agentId" | "surfaceId">, id: string): void {
    const preview = this.previews.get(id);
    this.previews.delete(id);
    if (preview) this.releasePreview(preview);
    void target.transport.remove({ agentId: target.agentId, surfaceId: target.surfaceId, id }).catch(() => undefined);
  }

  private async run(entry: Entry): Promise<void> {
    const { target, file } = entry;
    const fail = (error: Message) => {
      if (entry.cancelled) return;
      entry.state = "failed";
      entry.error = error;
      this.changed(target.fieldKey);
    };
    try {
      if (entry.id) {
        // A retry starts over; the daemon drops what the first attempt sent.
        this.forget(target, entry.id);
        entry.id = null;
      }
      const begun = await target.transport.begin({
        agentId: target.agentId,
        surfaceId: target.surfaceId,
        componentId: target.componentId,
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
        kind: entry.kindOf,
        ...(entry.durationMs !== undefined ? { durationMs: Math.round(entry.durationMs) } : {}),
      });
      if (!begun.ok || !begun.id) return fail(failureOf(begun));
      entry.id = begun.id;
      // Removed while `begin` was under way: the daemon deletes what began.
      if (entry.cancelled) return this.forget(target, begun.id);
      const total = chunkCount(file.size, CHUNK_BYTES);
      for (let index = 0; index < total; index += 1) {
        // `cancel` told the daemon already (the id was known).
        if (entry.cancelled) return;
        const { start, end } = chunkRange(index, file.size, CHUNK_BYTES);
        const frame = encodeChunk(begun.id, index, await file.read(start, end));
        let result: UploadRpcResult | null = null;
        for (let attempt = 1; attempt <= CHUNK_TRIES && result === null; attempt += 1) {
          try {
            result = await target.transport.chunk(frame);
          } catch (error) {
            if (attempt === CHUNK_TRIES) throw error;
            await wait(500 * attempt);
          }
        }
        if (!result!.ok) return fail(failureOf(result!));
        entry.progress = (index + 1) / total;
        this.changed(target.fieldKey);
      }
      if (entry.cancelled) return;
      const finished = await target.transport.finish({ agentId: target.agentId, surfaceId: target.surfaceId, id: begun.id });
      if (!finished.ok || !finished.ref) return fail(failureOf(finished));
      if (entry.cancelled) {
        this.forget(target, begun.id);
        return;
      }
      const ref = finished.ref as AttachmentRef;
      if (file.previewUri) this.previews.set(ref.id, file.previewUri);
      this.entries.set(target.fieldKey, (this.entries.get(target.fieldKey) ?? []).filter((candidate) => candidate !== entry));
      if (entry.hold) {
        // One held recording per field: an older one is replaced and deleted.
        const older = this.held.get(target.fieldKey);
        if (older) this.forget(older.target, older.ref.id);
        this.held.set(target.fieldKey, { ref, target });
      } else {
        this.finished.set(target.fieldKey, [...(this.finished.get(target.fieldKey) ?? []), ref]);
      }
      this.changed(target.fieldKey);
    } catch (error) {
      fail(thrown(error));
    }
  }
}
