/**
 * How the large editor reaches the free-text row of an `OpenChoicePicker` that is drawn.
 *
 * The row owns what only it knows: whether it is selected, the text kept for a deselected row,
 * and whether the text lends its option's selection (`OtherView` in
 * `../components/open-choice-logic.ts`). The editor is drawn once per form, away from the row,
 * so it hands each text the user types to the row, which handles it exactly as if it had been
 * typed into its own box. A picker registers for as long as it is drawn, under its form and the
 * data path it writes to; with none registered (the row is scrolled out of a virtualised chat)
 * the editor writes the array itself (`writeOtherText`).
 *
 * No React, no platform APIs.
 */

export interface OtherEditorHandler {
  /** The user typed `text` in the editor. */
  write(text: string): void;
}

export class OtherEditorBridge {
  private readonly handlers = new Map<string, OtherEditorHandler>();

  private key(surfaceKey: string, path: string): string {
    return `${surfaceKey}\n${path}`;
  }

  /** The picker that writes `path` of the form `surfaceKey` is drawn. Returns what to call when it is not. */
  register(surfaceKey: string, path: string, handler: OtherEditorHandler): () => void {
    const key = this.key(surfaceKey, path);
    this.handlers.set(key, handler);
    // An older picker's cleanup, after a newer one registered, must not remove the newer one.
    return () => {
      if (this.handlers.get(key) === handler) this.handlers.delete(key);
    };
  }

  /** Hands `text` to the drawn picker; false when there is none (the editor writes the array itself). */
  write(surfaceKey: string, path: string, text: string): boolean {
    const handler = this.handlers.get(this.key(surfaceKey, path));
    if (!handler) return false;
    handler.write(text);
    return true;
  }
}

export const otherEditorBridge = new OtherEditorBridge();
