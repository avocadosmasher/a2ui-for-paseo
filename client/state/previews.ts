/**
 * Thumbnails fetched from the daemon (`attachment.preview`), outside React, for the app session.
 *
 * The device that picked an image keeps a preview of it in memory (`uploads.previewOf`), but only
 * until the app's JavaScript starts again: on Android the system may end the app while the camera
 * runs, and other devices never had one. The daemon has the bytes, so an image field asks it for
 * every image of its value that has no preview here (`previewsWanted`), once per image; the answer
 * is kept as a data URI. An image the daemon cannot hand back (too large, not an image, gone)
 * keeps its icon and is not asked for again; a request that failed on the way may be asked again.
 */
import { readAttachmentList } from "../../shared/attachments";
import type { PreviewRpcResult } from "../../shared/protocol/rpc";

export type AskPreview = (input: { agentId: string; surfaceId: string; id: string }) => Promise<PreviewRpcResult>;

export class PreviewCache {
  private readonly uris = new Map<string, string>();
  /** Asked and under way, or answered without an image (not asked again). */
  private readonly settled = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getVersion(): number {
    return this.version;
  }

  get(id: string): string | undefined {
    return this.uris.get(id);
  }

  /** Asks the daemon for the image `id` unless it was asked already. */
  request(ask: AskPreview, input: { agentId: string; surfaceId: string; id: string }): void {
    if (this.uris.has(input.id) || this.settled.has(input.id)) return;
    this.settled.add(input.id);
    void ask(input).then(
      (answer) => {
        if (!answer.ok || !answer.data || !answer.mimeType) return;
        this.uris.set(input.id, `data:${answer.mimeType};base64,${answer.data}`);
        this.changed();
      },
      // No answer (no connection): it may be asked again when the field is drawn again.
      () => this.settled.delete(input.id),
    );
  }

  private changed(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

/** The images of an attachment field's value that have no thumbnail here (`local`), in order. */
export function previewsWanted(value: unknown, local: (id: string) => string | undefined): string[] {
  return readAttachmentList(value)
    .filter((ref) => ref.kind === "image" && local(ref.id) === undefined)
    .map((ref) => ref.id);
}

/** The one cache of this app session. */
export const previews = new PreviewCache();
export const subscribePreviews = (listener: () => void): (() => void) => previews.subscribe(listener);
export const previewsVersion = (): number => previews.getVersion();
