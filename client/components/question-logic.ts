/**
 * The decisions of `Question` (the plugin's mix-in catalog), as pure functions so they can be
 * tested without React Native: what is folded, what the "More" / "Less" control says, and
 * whether an input's own label is drawn under the question's title.
 */
import { stripMarkdown } from "../../shared/text/markdown";
import { labelRepeatsTitle } from "../../shared/text/question";

/** A summary up to this many lines is shown whole; a longer one is cut to it until "More". */
export const SUMMARY_LINES = 3;

/** Line height of the summary and details when drawn as plain text, in points. */
export const EXPLANATION_LINE_HEIGHT = 20;

/**
 * Whether a summary is longer than `SUMMARY_LINES`: the height of an invisible copy laid out
 * in full against that of one cut to `SUMMARY_LINES`, both at the same width and style. Two
 * measurements of the same text, so the font scale, the platform's font padding and the
 * script (Hangul lines are taller on Android) cancel out; a fixed line height would not.
 * Null until both are measured. Half a point is rounding, not a line.
 */
export function summaryOverflows(fullHeight: number | null, clampedHeight: number | null): boolean | null {
  if (fullHeight === null || clampedHeight === null || !(fullHeight >= 0) || !(clampedHeight >= 0)) return null;
  return fullHeight > clampedHeight + 0.5;
}

export interface QuestionFoldInput {
  hasSummary: boolean;
  /** The whole summary is longer than `SUMMARY_LINES` (`summaryOverflows`); null until measured. */
  summaryOverflows: boolean | null;
  hasDetails: boolean;
  /** The user opened the question with "More". */
  expanded: boolean;
}

export interface QuestionFold {
  /** Draw the summary cut to `SUMMARY_LINES` (plain text, ellipsis at the end). */
  clampSummary: boolean;
  /** Draw the details below the summary. */
  showDetails: boolean;
  /** The control under the explanation, or none when there is nothing to fold. */
  toggle: "more" | "less" | null;
}

/**
 * What a question shows. There is something to fold when it has details or a summary longer
 * than `SUMMARY_LINES`; one control opens both. Until the summary is measured it is drawn cut
 * (at most three lines, so the row never shrinks from a longer draw), and the control appears
 * only once it is known to be long, unless details call for it anyway.
 */
export function questionFold({ hasSummary, summaryOverflows: overflows, hasDetails, expanded }: QuestionFoldInput): QuestionFold {
  const longSummary = !hasSummary ? false : overflows;
  const foldable = hasDetails || longSummary === true;
  const open = expanded && foldable;
  return {
    clampSummary: hasSummary && !open && longSummary !== false,
    showDetails: hasDetails && open,
    toggle: foldable ? (open ? "less" : "more") : null,
  };
}

/**
 * The label an input draws above itself: its own, or nothing when it only repeats the title
 * of the `Question` it is drawn in (`questionTitle` null outside one). The label still names
 * the input for screen readers; only the second visible copy of the title goes.
 */
export function shownLabel(label: string, questionTitle: string | null): string {
  return questionTitle !== null && labelRepeatsTitle(label, questionTitle) ? "" : label;
}

/**
 * The title a Question hands to what it draws (`QuestionTitleContext`): its own, or the one of
 * the Question around it when its own is empty (as the answer summary and the change-tracking
 * names use the nearest non-empty title).
 */
export function innerQuestionTitle(title: string, outer: string | null): string {
  return stripMarkdown(title).trim() !== "" ? title : (outer ?? "");
}

/**
 * The name of an input for screen readers and for what it opens (the date picker's sheet):
 * its own label, else the title of the `Question` it is drawn in (plain text), else "".
 */
export function inputName(label: string, questionTitle: string | null): string {
  if (label.trim() !== "") return label;
  return questionTitle === null ? "" : stripMarkdown(questionTitle).replace(/\s+/g, " ").trim();
}

/**
 * The accessibility label of a group of options: its label when that is not drawn (it only
 * repeats the question's title), the question's title when it has no label, else none, since
 * a drawn label is read where it stands.
 */
export function groupName(label: string, shown: string, questionTitle: string | null = null): string | undefined {
  if (shown) return undefined;
  return inputName(label, questionTitle) || undefined;
}
