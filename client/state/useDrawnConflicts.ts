/**
 * The paths whose conflict choices are drawn next to their field (`inline-conflicts.ts`), for
 * `ReviewPanel`.
 *
 * Read in a layout effect, not a passive one: frames register from their own layout effects,
 * which run before the panel's (the panel is drawn after the form), so the panel corrects its
 * first render before anything is painted, and a frame that mounts or unmounts later (a Modal
 * opens or closes, a tab is selected) updates the panel in the same commit. The state is the
 * registry's snapshot, which keeps its identity while nothing changes, so setting it again does
 * not render again.
 */
import { useLayoutEffect, useState } from "react";
import type { ConflictPath, InlineConflictRegistry } from "./inline-conflicts";

export function useDrawnConflicts(registry: InlineConflictRegistry): ReadonlySet<ConflictPath> {
  const [drawn, setDrawn] = useState(registry.snapshot);
  useLayoutEffect(() => {
    setDrawn(registry.snapshot());
    return registry.subscribe(() => setDrawn(registry.snapshot()));
  }, [registry]);
  return drawn;
}
