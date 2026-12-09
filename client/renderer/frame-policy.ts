/**
 * Whether `Node` draws a component inside a `ReviewFrame` (kept apart from `Node.tsx` so it
 * can be tested without React Native).
 *
 * A frame that appeared only with a change would make React remount the component and
 * everything in it when the agent changes something and again on acknowledge: a focused
 * input loses the keyboard, an IME composition breaks, view state (a Question's fold, a
 * tab) resets. So the element tree must not depend on whether a change is shown for:
 * - an input (it has a value path), as before;
 * - a container that shows tracked text of its own (`ALWAYS_FRAMED`): a Question's title,
 *   summary and details, Tabs' tab titles, a StylePreview's label and style values (a
 *   remount would also reset an input or a fold inside the sample). A test derives this list from the catalogs.
 * Other components (a Text, a Button that is paused) hold no state worth keeping.
 */
export const ALWAYS_FRAMED: readonly string[] = ["Question", "StylePreview", "Tabs"];

export function isFramed(type: string, valuePath: string | null, hasChanges: boolean, paused: boolean): boolean {
  return valuePath !== null || hasChanges || paused || ALWAYS_FRAMED.includes(type);
}
