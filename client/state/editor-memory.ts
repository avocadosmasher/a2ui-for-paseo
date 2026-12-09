/**
 * Which field of a surface has its large editor open on this device, kept outside React.
 *
 * The editor is drawn by the row of its form, and that row can go away while the editor is
 * open: when the agent's turn ends the form moves to a new row (the new row mounts, then
 * the old one unmounts). The text is safe either way (edits live in the surface's outbox);
 * this only lets the new row open the editor again on the same field, so the user is not
 * dropped out of it. A row that appears later than a moment after the old one went
 * (`REOPEN_WINDOW_MS`) does not: a form must not pop an editor open by itself.
 *
 * No React, no platform APIs; the clock is passed in.
 */
import { shouldReopenEditor, type EditorSession, type EditorTarget } from "../components/text-field-logic";

export interface HeldEditor {
  target: EditorTarget;
  /** Null until the first draw after opening has looked the field up. */
  session: EditorSession | null;
}

interface Entry {
  held: HeldEditor;
  /** When the row that showed the editor unmounted; null while a row shows it. */
  releasedAt: number | null;
}

export class EditorMemory {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Map<string, Set<() => void>>();

  /** A row shows the editor of `key` (called again whenever its state changes). */
  hold(key: string, held: HeldEditor): void {
    this.entries.set(key, { held, releasedAt: null });
  }

  /** The user closed the editor. */
  drop(key: string): void {
    this.entries.delete(key);
  }

  /** The row that showed the editor unmounted with it open; other rows of the form are told. */
  release(key: string, now: number): void {
    // Editors released earlier that no row took over (the form was deleted) are forgotten.
    for (const [other, stale] of this.entries) {
      if (stale.releasedAt !== null && !shouldReopenEditor(stale.releasedAt, now)) this.entries.delete(other);
    }
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.releasedAt = now;
    for (const listener of [...(this.listeners.get(key) ?? [])]) listener();
  }

  /**
   * The editor a row of `key` should open: one that another row released a moment ago.
   * The first row to ask gets it. Null while a row still shows it, and once `REOPEN_WINDOW_MS` passed.
   */
  claim(key: string, now: number): HeldEditor | null {
    const entry = this.entries.get(key);
    if (!entry || entry.releasedAt === null) return null;
    if (!shouldReopenEditor(entry.releasedAt, now)) {
      this.entries.delete(key);
      return null;
    }
    entry.releasedAt = null;
    return entry.held;
  }

  /** Calls `listener` when an editor of `key` is released. Returns the unsubscribe function. */
  subscribe(key: string, listener: () => void): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(key);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.listeners.delete(key);
    };
  }

  get size(): number {
    return this.entries.size;
  }
}

export const editorMemory = new EditorMemory();
