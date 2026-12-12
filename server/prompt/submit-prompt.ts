/** The message sent to the agent when the user submits a form. */
import type { ActionMessage } from "../../shared/a2ui/types";
import type { JsonValue } from "../../shared/model/json";

/**
 * Repeated on every submit. Two things it has to say, learned from a model that kept
 * "correcting" a form: the answers are already in the form (an agent that types a user's
 * text back in gets it slightly wrong, which the form then shows as a change to confirm),
 * and "differ" is about what the agent itself presented, not about the user's input.
 */
export const STALE_VALUES_INSTRUCTION =
  "The user submitted the answers below. The form already holds them: do not write the user's answers back into the form and do not re-render it to confirm them. Only if something you presented in the form (a price, an option, a fact) is no longer true, do not proceed; update that value in the form, explain why, and ask again.";

/**
 * How to read the answer list. Sent with the answer (not in the tool description), so it
 * costs tokens only when a form is actually submitted.
 */
export const ANSWER_LEGEND =
  'How to read the answers: [x] = included / yes, [ ] = excluded / no (a decision, not "undecided"). Text after a field label is the user\'s comment or change request for that item; (empty) = no comment. Lines starting with "| " under a label are the user\'s multi-line text, line by line, exactly as typed. Choices show the option labels; the JSON below holds the same answers with option ids.';

/**
 * Added to the legend only for a form that draws an `OpenChoicePicker` (a choice with a
 * free-text row), so the prompt of every other form stays exactly as it was.
 */
export const TYPED_CHOICE_LEGEND =
  'A choice marked "(typed by the user)" is the user\'s own answer, quoted exactly as typed, given in place of an option (or next to the options of a multiple choice); the JSON holds that text where an option id would be.';

/**
 * Added to the legend only for a form that draws an `AttachmentInput` or a `VoiceInput`, so
 * the prompt of every other form stays exactly as it was.
 */
export const ATTACHMENT_LEGEND =
  'An attached file is listed with its name as given (quoted), type, size and the absolute path where it is saved on this machine; open it from there. "image N" marks a file that is also attached to this message as its N-th image. A voice recording gives its length and the path of the audio file; a transcript under it is what speech recognition heard and may contain mistakes.';

/** Appended when the host refused the image blocks and the answer went without them. */
export const IMAGES_NOT_ATTACHED = "(The images could not be attached to this message; open them from the paths above.)";

export function buildSubmitPrompt(input: {
  action: ActionMessage;
  summaryLines: string[];
  /** Present when the surface was created with sendDataModel: true. */
  dataModel: JsonValue | null;
  /** The form draws an `OpenChoicePicker`: explain how its typed answers are marked. */
  typedChoices?: boolean;
  /** The form draws an `AttachmentInput` or a `VoiceInput`: explain how its files are listed. */
  attachments?: boolean;
}): string {
  const { action } = input;
  const headline =
    action.action.userMessage ?? `Submitted form "${action.action.surfaceId}" (${action.action.name}).`;
  const parts = [
    `[A2UI form submitted] ${headline}`,
    "",
    STALE_VALUES_INSTRUCTION,
    "",
    [ANSWER_LEGEND, ...(input.typedChoices ? [TYPED_CHOICE_LEGEND] : []), ...(input.attachments ? [ATTACHMENT_LEGEND] : [])].join(" "),
    "",
    "Answers:",
    ...(input.summaryLines.length ? input.summaryLines : ["(no input fields)"]),
    "",
    "A2UI action message:",
    "```json",
    // One line: the agent parses it either way, and indentation only adds length.
    JSON.stringify(action),
    "```",
  ];
  if (input.dataModel !== null) {
    parts.push(
      "",
      "a2uiRendererDataModel (sendDataModel is on for this surface):",
      "```json",
      JSON.stringify({ version: "1.0", surfaces: { [action.action.surfaceId]: input.dataModel } }),
      "```",
    );
  }
  return parts.join("\n");
}
