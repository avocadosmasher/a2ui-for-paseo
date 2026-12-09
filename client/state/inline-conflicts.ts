/**
 * Which conflicts have their two choices drawn next to their field right now, per surface
 * (one registry per `SurfaceView`, handed down in the render context and to `ReviewPanel`).
 *
 * A conflict's "Keep mine" / "Use agent's" are drawn once: next to the field when it is on
 * screen, else in the panel under the form. The frame of a field (`ReviewFrame`) registers the
 * data path while it shows the choices and unregisters when it stops or unmounts; the panel
 * lists a registered conflict as guidance only. A field in a closed Modal or in a tab that is
 * not selected is not mounted at all (`Modal` draws its content only while open, `Tabs` only
 * the selected tab's child), so it never registers and the panel keeps the choices: a
 * conflict can always be resolved.
 *
 * Plain data outside React, no DOM: frames register from a layout effect, the panel reads
 * `snapshot()` (the same object until the set of paths changes) and is told through
 * `subscribe` only when it does, so nothing re-renders in a loop.
 */
import type { ConflictItem } from "./review";

/** The data path of a conflict (a JSON Pointer, as `ConflictItem.path` and `resolveConflict` take it). */
export type ConflictPath = string;

export interface InlineConflictRegistry {
  /** Counts one frame showing the choices for `path`; returns the call that uncounts it (safe to call twice). */
  register(path: ConflictPath): () => void;
  /** Paths with at least one frame showing their choices; a new object only when the set changes. */
  snapshot(): ReadonlySet<ConflictPath>;
  /** `listener` runs after every change of the set; returns the call that stops it. */
  subscribe(listener: () => void): () => void;
}

export function createInlineConflictRegistry(): InlineConflictRegistry {
  const counts = new Map<ConflictPath, number>();
  const listeners = new Set<() => void>();
  let current: ReadonlySet<ConflictPath> = new Set();

  const changed = () => {
    current = new Set(counts.keys());
    for (const listener of [...listeners]) listener();
  };

  return {
    register(path) {
      const before = counts.get(path) ?? 0;
      counts.set(path, before + 1);
      if (before === 0) changed();
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const now = (counts.get(path) ?? 0) - 1;
        if (now > 0) {
          counts.set(path, now);
          return;
        }
        counts.delete(path);
        changed();
      };
    },
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * How the panel under the form lists one conflict: `guidance` (its name and where to choose)
 * while its field shows the choices, else `choices` (both values and the two buttons). An
 * orphan has no input to show them, so it always gets the choices.
 */
export function conflictPanelMode(item: Pick<ConflictItem, "path" | "orphan">, drawn: ReadonlySet<ConflictPath>): "choices" | "guidance" {
  return !item.orphan && drawn.has(item.path) ? "guidance" : "choices";
}
