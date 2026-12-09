/**
 * Where a vertical container draws a faint line between its children, as pure functions so
 * they can be tested without React Native: between two `Question`s that sit next to each
 * other, so that where one question ends and the next begins can be seen. A `Divider` the agent
 * put between them, or any other component, means the two are not adjacent questions and no
 * line is added (never two). Only decoration: the A2UI data does not change.
 */
import { isQuestion } from "../../shared/a2ui/catalogs";
import type { ComponentDef } from "../../shared/a2ui/types";

/** Vertical space above and below the line, in points; less on a phone (`layout.compact`). */
export const QUESTION_GAP_MARGIN = 10;
export const QUESTION_GAP_MARGIN_COMPACT = 6;
/**
 * The line is one point thick in the muted text colour at this opacity: a hairline in the
 * border colour could hardly be seen on the form's background.
 */
export const QUESTION_GAP_THICKNESS = 1;
export const QUESTION_GAP_OPACITY = 0.2;

/** Whether each child of a static id list is a `Question` (a missing component is not). */
export function staticQuestionFlags(
  ids: readonly string[],
  components: Readonly<Record<string, ComponentDef>>,
  surfaceCatalogId: string | null,
): boolean[] {
  return ids.map((id) => {
    const def = components[id];
    return def !== undefined && isQuestion(def, surfaceCatalogId);
  });
}

/** The same for a template: every instance is the template's component, so all or none. */
export function templateQuestionFlags(
  componentId: string,
  instances: number,
  components: Readonly<Record<string, ComponentDef>>,
  surfaceCatalogId: string | null,
): boolean[] {
  const def = components[componentId];
  const question = def !== undefined && isQuestion(def, surfaceCatalogId);
  return Array.from({ length: Math.max(0, instances) }, () => question);
}

/**
 * Which children get a line before them: `result[i]` is true when child `i` and the one before
 * it are both questions, so never `result[0]` and never after the last. Nothing in a container
 * that is not vertical (Row, horizontal List).
 */
export function gapsBetween(isQuestionFlags: readonly boolean[], vertical: boolean): boolean[] {
  return isQuestionFlags.map((question, index) => vertical && question && index > 0 && isQuestionFlags[index - 1] === true);
}

/**
 * The key of the line drawn before the child with `childKey`. Its own key, derived from that
 * child's and never equal to one of a child's, so the child elements keep exactly the keys they
 * have without lines and a form update does not remount an input (it would lose keyboard focus
 * and break an IME composition; see `./frame-policy.ts`).
 */
export function questionGapKey(childKey: string): string {
  return `a2ui-question-gap:${childKey}`;
}
