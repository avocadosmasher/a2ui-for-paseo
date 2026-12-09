/**
 * How `ReviewFrame` marks a value the agent changed, next to the component that shows it (kept
 * apart from `ReviewFrame.tsx` so it can be tested without React Native). Presentation only:
 * the row, the change log and what the agent is told are not affected.
 *
 * - An input (a component with a `value` property: TextField, CheckBox, ChoicePicker, ...)
 *   shows "old → new": the field may hold the user's own text, so both values are written out.
 * - A display-only component (a `Text`, a Question's title, a tab title) already shows the new
 *   value itself; above it the frame says only what it was ("was $2,950.00"), so the new value
 *   is not drawn twice.
 * - A long value on an input reads "Changed. Was: …" (the field below shows the new one).
 *
 * The history list under the form ("Show all N changes") keeps "old → new": nothing is drawn
 * next to it.
 */

/** Above this length an input's new text is not repeated next to the old one (the field shows it). */
export const INLINE_LIMIT = 80;

/**
 * The inputs of both catalogs: every component with a `value` property, bound to the data the
 * user edits. A test derives this list from the catalog schemas.
 */
export const INPUT_COMPONENTS: readonly string[] = ["CheckBox", "ChoicePicker", "DateTimeInput", "OpenChoicePicker", "Slider", "TextField"];

export type ChangeMarkKind = "fromTo" | "wasLong" | "was";

/** The mark of one changed value of a component of type `type`, from `from` to `to` (as shown). */
export function changeMarkKind(type: string, from: string, to: string): ChangeMarkKind {
  if (!INPUT_COMPONENTS.includes(type)) return "was";
  return from.length > INLINE_LIMIT || to.length > INLINE_LIMIT ? "wasLong" : "fromTo";
}
