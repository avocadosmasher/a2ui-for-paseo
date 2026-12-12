/**
 * A readable list of what the user entered, in display order. Used in the prompt sent to
 * the agent on submit, next to the spec action JSON.
 */
import { inputProperties, isAttachmentInput, isDateRangeInput, isOpenChoicePicker, isQuestion, isVoiceInput } from "../a2ui/catalogs";
import { formatBytes, formatDuration, readAttachmentList, readAttachmentRef, type AttachmentRef } from "../attachments";
import { parseDay, spanDays } from "../date-range";
import { getPathOf, isDataBinding } from "../a2ui/dynamic";
import { pathsOverlap, readPaths } from "../eval/reads";
import { deleteAt, resolvePath } from "../model/pointer";
import { normalizeText } from "../changes/display";
import { isJsonObject, type JsonValue } from "../model/json";
import { evaluateBoolean, evaluateSafe, evaluateString, evaluateStringList } from "../eval/evaluate";
import type { FunctionRegistry } from "../functions/types";
import type { SurfaceState } from "../surface/state";
import { MAX_RENDERED_NODES } from "../surface/limits";
import { walkRendered, type VisitedNode } from "../surface/walk";
import { stripMarkdown } from "../text/markdown";
import { questionTitle } from "../text/question";

const INPUT_TYPES = new Set(["CheckBox", "ChoicePicker", "TextField", "Slider", "DateTimeInput"]);

/** Follows the label of the free-text row of an `OpenChoicePicker` when its text is the answer. */
export const TYPED_MARK = "(typed by the user)";
/** The free-text row's label in the summary when the agent gave none (the client words its own). */
export const DEFAULT_OTHER_LABEL = "Other";

/** Line breaks a user can type or paste (CR LF, CR, LF, U+2028, U+2029). */
// Built from character codes so that no line or paragraph separator sits in this file.
const LINE_BREAK = new RegExp(`\\r\\n|[\\r\\n${String.fromCharCode(0x2028, 0x2029)}]`);

/** Prefix of each line of a multi-line answer; see `textAnswer`. */
export const BLOCK_PREFIX = "| ";

/**
 * A text answer. One line stays on the label's line. A multi-line text is written under
 * the label, line by line, each behind `BLOCK_PREFIX`: the line structure the user typed
 * is kept, a slash or any other character in the text cannot be mistaken for a line break,
 * and a line of the user's text can never read as another entry of the list (every one of
 * its lines carries the prefix, also one that itself starts with "| " or "- [x]").
 */
function textAnswer(name: string, text: string): string[] {
  if (!text.trim()) return [`${name}: (empty)`];
  const lines = text.split(LINE_BREAK);
  while (lines.length > 1 && lines[lines.length - 1]!.trim() === "") lines.pop();
  if (lines.length === 1) return [`${name}: ${lines[0]}`];
  return [`${name}:`, ...lines.map((line) => (line === "" ? BLOCK_PREFIX.trimEnd() : `${BLOCK_PREFIX}${line}`))];
}

const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, "g");

/** Typed text as a JSON string on one line: quotes and line breaks escaped, the two Unicode line separators too. */
function quoteTyped(text: string): string {
  return JSON.stringify(text).replace(LINE_SEPARATORS, (separator) => `\\u${separator.charCodeAt(0).toString(16)}`);
}

/**
 * The answer of an `OpenChoicePicker`. An element of its array that is an option value reads
 * as that option's label, like a ChoicePicker's. Any other element is text the user typed
 * into the free-text row: it is marked as typed and quoted (as a JSON string, so that a
 * comma, a quote or a line break in it cannot be mistaken for another answer).
 */
function openChoiceAnswer(node: VisitedNode, name: string): string {
  const { component, scope } = node;
  const selected = evaluateStringList(component.value, scope).value;
  const options = Array.isArray(component.options) ? component.options : [];
  // The row's label like the component's own: Markdown marks removed. It stands inside the
  // answer line, before the mark and the quoted text, so it is also brought onto one line.
  const other = (component.otherLabel !== undefined ? normalizeText(stripMarkdown(evaluateString(component.otherLabel, scope).value)) : "") || DEFAULT_OTHER_LABEL;
  const answers = selected.map((value) => {
    const option = options.find((entry) => isJsonObject(entry) && entry.value === value);
    if (isJsonObject(option)) return evaluateString(option.label, scope).value || value;
    return `${other} ${TYPED_MARK}: ${quoteTyped(value)}`;
  });
  return `${name}: ${answers.length ? answers.join(", ") : "(none selected)"}`;
}

/**
 * The answer of a `DateRangeInput`: both days as stored, joined by an en dash, and the length
 * when both are days (`2026-12-17 – 2026-12-20 (4 days)`; both ends count). A missing day is
 * "(empty)"; text that is not a day is quoted as it is, without a length.
 */
function dateRangeAnswer(node: VisitedNode, name: string): string {
  const { component, scope } = node;
  const start = evaluateString(component.start, scope).value.trim();
  const end = evaluateString(component.end, scope).value.trim();
  if (!start && !end) return `${name}: (empty)`;
  const first = parseDay(start);
  const last = parseDay(end);
  const days = first && last ? spanDays(first, last) : 0;
  const length = days > 0 ? ` (${days} ${days === 1 ? "day" : "days"})` : "";
  return `${name}: ${start || "(empty)"} – ${end || "(empty)"}${length}`;
}

/**
 * What the daemon knows about a stored attachment when it words the answer: the absolute path
 * of the saved file, and the number of the image when the file also goes with the answer as
 * an image (1 for the first image of the message). Null: the daemon has no such file.
 */
export interface AttachmentFacts {
  path: string;
  image?: number;
  /** The daemon's own facts of the file (name, type, size, length); the answer is worded from them. */
  stored?: AttachmentRef;
  /** The length is the device's word (a recording the daemon cannot measure); the answer says so. */
  lengthFromDevice?: boolean;
}
export type AttachmentResolver = (ref: AttachmentRef) => AttachmentFacts | null;

/**
 * One attached file: its name quoted as a JSON string (a name is the device's text and could
 * hold anything), type, size, the image number, then where the daemon saved it.
 */
function fileLine(given: AttachmentRef, facts: AttachmentFacts | null | undefined): string {
  const ref = facts?.stored ?? given;
  const length = ref.durationMs !== undefined ? `${formatDuration(ref.durationMs)}${facts?.lengthFromDevice ? " (length as the device reported it)" : ""} ` : "";
  const image = facts?.image !== undefined ? `; image ${facts.image}` : "";
  const where = facts === undefined ? "" : facts === null ? ": (not stored on the daemon)" : `: ${facts.path}`;
  return `${length}${quoteTyped(ref.name)} (${ref.mimeType}, ${formatBytes(ref.size)}${image})${where}`;
}

/**
 * The answer of an `AttachmentInput`: how many files, then one line per file under it. Entries
 * of the array that are not references are not files and are left out (a submit with such an
 * entry is refused before the answer is worded).
 */
function attachmentAnswer(node: VisitedNode, name: string, resolve: AttachmentResolver | undefined): string[] {
  const refs = readAttachmentList(evaluateSafe(node.component.value, node.scope).value);
  if (refs.length === 0) return [`${name}: (none attached)`];
  return [`${name}: ${refs.length} ${refs.length === 1 ? "file" : "files"}`, ...refs.map((ref) => `- ${fileLine(ref, resolve?.(ref))}`)];
}

/** What the agent reads for a recording whose speech recognition heard no words. */
export const NO_SPEECH = "(no speech recognised: speech recognition heard no words in this recording)";

/** The answer of a `VoiceInput`: the recording's length and file, or that there is none; a transcript, when there is one, under it. */
function voiceAnswer(node: VisitedNode, name: string, resolve: AttachmentResolver | undefined): string[] {
  const ref = readAttachmentRef(evaluateSafe(node.component.value, node.scope).value);
  if (!ref) return [`${name}: (no recording)`];
  const facts = resolve?.(ref);
  const line = `${name}: voice recording ${fileLine(ref, facts)}`;
  // On a submit the daemon's facts word it: the transcript its speech recognition stored with
  // the file (voice typing), never one a device wrote into the reference.
  const transcript = facts ? facts.stored?.transcript : ref.transcript;
  if (transcript === undefined) return [line];
  // Empty words are said in so many words: an empty quote reads like a lost transcript.
  return [line, `transcript: ${transcript.trim() === "" ? NO_SPEECH : quoteTyped(transcript)}`];
}

/**
 * The lines of one input: its entry, then the lines of a multi-line answer if any. `question`
 * is the title of the `Question` the input sits in (empty outside one): it names an input that
 * has no label of its own.
 */
function inputLines(node: VisitedNode, openChoice: boolean, question: string, hidden = false, dateRange = false, attachment?: { voice: boolean; resolve?: AttachmentResolver }): string[] {
  const { component, scope } = node;
  const label = component.label !== undefined ? stripMarkdown(evaluateString(component.label, scope).value) : "";
  const name = label || question || component.id;
  // It reads what the user typed into a password-style field.
  if (hidden) return [`${name}: (hidden)`];
  if (openChoice) return [openChoiceAnswer(node, name)];
  if (dateRange) return [dateRangeAnswer(node, name)];
  if (attachment) return attachment.voice ? voiceAnswer(node, name, attachment.resolve) : attachmentAnswer(node, name, attachment.resolve);
  switch (component.component) {
    case "CheckBox":
      return [`${evaluateBoolean(component.value, scope).value ? "[x]" : "[ ]"} ${name}`];
    case "ChoicePicker": {
      const selected = evaluateStringList(component.value, scope).value;
      const options = Array.isArray(component.options) ? component.options : [];
      const labels = selected.map((value) => {
        const option = options.find((entry) => isJsonObject(entry) && entry.value === value);
        return isJsonObject(option) ? evaluateString(option.label, scope).value || value : value;
      });
      return [`${name}: ${labels.length ? labels.join(", ") : "(none selected)"}`];
    }
    case "TextField": {
      if (component.variant === "obscured") return [`${name}: (hidden)`];
      return textAnswer(name, evaluateString(component.value, scope).value);
    }
    default: {
      const text = evaluateString(component.value, scope).value;
      return [`${name}: ${text || "(empty)"}`];
    }
  }
}

/** First Text (or `Question` title) in a template instance, used as the instance heading. */
function headingOf(nodes: VisitedNode[], start: number, catalogId: string | null): string | null {
  const depth = nodes[start]!.depth;
  for (let i = start; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (i > start && node.depth <= depth) break;
    if (node.component.component === "Text") {
      const text = stripMarkdown(evaluateString(node.component.text, node.scope).value).trim();
      if (text) return text.split("\n")[0]!;
    }
    if (isQuestion(node.component, catalogId)) {
      const title = questionTitle(node.component, node.scope);
      if (title) return title;
    }
  }
  return null;
}

export interface AnswerSummary {
  lines: string[];
  /** The form draws an `OpenChoicePicker`: its lines may carry `TYPED_MARK`, which the submit prompt then explains. */
  openChoice: boolean;
  /** The form draws an `AttachmentInput` or a `VoiceInput`: the submit prompt explains its lines. */
  attachments: boolean;
}

export function summarizeInputs(state: SurfaceState, functions: FunctionRegistry): string[] {
  return summarizeAnswers(state, functions).lines;
}

/** `model` without these paths (deepest first). */
function withoutPaths(model: JsonValue, paths: readonly string[]): JsonValue {
  let out = model;
  for (const path of [...paths].sort((a, b) => b.length - a.length)) {
    try {
      out = deleteAt(out, path);
    } catch {
      // The path does not fit the data.
    }
  }
  return out;
}

/** The absolute path an input writes to, or null. */
function boundPathOf(node: VisitedNode): string | null {
  if (!isDataBinding(node.component.value)) return null;
  try {
    return resolvePath(getPathOf(node.component.value), node.scope.scopePath);
  } catch {
    return null;
  }
}

/**
 * Passwords never reach the list. `hiddenPaths` are the data paths the user filled through an
 * obscured input (the server passes them at a submit); the binding of every obscured
 * TextField drawn is one too. Then:
 * - everything the list words (values, labels, option labels, `otherLabel`, Question titles,
 *   list headings) is evaluated on `maskedModel`, in which each such path reads the agent's
 *   own value (the server builds it; without one, such a path reads as absent);
 * - an input whose value expression reads such a path (a binding or any call) is "(hidden)".
 * A form without either reads exactly as it always did.
 */
export function summarizeAnswers(
  state: SurfaceState,
  functions: FunctionRegistry,
  hiddenPaths: readonly string[] = [],
  maskedModel?: JsonValue,
  resolveAttachment?: AttachmentResolver,
): AnswerSummary {
  const hidden = [...hiddenPaths];
  walkRendered(state, functions, (node) => {
    if (node.component.component !== "TextField" || node.component.variant !== "obscured") return;
    const path = boundPathOf(node);
    if (path !== null) hidden.push(path);
  });
  const worded = hidden.length === 0 ? state : { ...state, dataModel: maskedModel ?? withoutPaths(state.dataModel as JsonValue, hidden) };
  const nodes: VisitedNode[] = [];
  const outcome = walkRendered(worded, functions, (node) => nodes.push(node));
  const reads = (node: VisitedNode): boolean => {
    if (hidden.length === 0) return false;
    return inputProperties(node.component.component).some(
      (property) =>
        node.component[property] !== undefined &&
        readPaths(node.component[property], node.scope).some((path) => hidden.some((password) => pathsOverlap(password, path))),
    );
  };
  const lines: string[] = [];
  const itemDepths: number[] = [];
  // The `Question`s the walk is inside, innermost last: the title of the innermost one names
  // an input without a label.
  const questions: { depth: number; title: string }[] = [];
  let openChoice = false;
  let attachments = false;
  nodes.forEach((node, index) => {
    while (itemDepths.length && node.depth <= itemDepths[itemDepths.length - 1]!) itemDepths.pop();
    while (questions.length && node.depth <= questions[questions.length - 1]!.depth) questions.pop();
    if (node.templateItem) {
      const heading = headingOf(nodes, index, state.catalogId) ?? `item ${node.templateItem.index + 1}`;
      lines.push(`${"  ".repeat(itemDepths.length)}- ${heading}`);
      itemDepths.push(node.depth);
    }
    // A Question without a title of its own leaves the name of the one around it.
    if (isQuestion(node.component, state.catalogId)) {
      const outer = questions.length ? questions[questions.length - 1]!.title : "";
      questions.push({ depth: node.depth, title: questionTitle(node.component, node.scope) || outer });
    }
    // The mix-in component is told by the catalog it resolves to, not by its name alone.
    const open = isOpenChoicePicker(node.component, state.catalogId);
    const dateRange = isDateRangeInput(node.component, state.catalogId);
    const voice = isVoiceInput(node.component, state.catalogId);
    const attachment = voice || isAttachmentInput(node.component, state.catalogId) ? { voice, resolve: resolveAttachment } : undefined;
    if (open) openChoice = true;
    if (attachment) attachments = true;
    if (open || dateRange || attachment || INPUT_TYPES.has(node.component.component)) {
      const indent = `${"  ".repeat(itemDepths.length)}${itemDepths.length ? "  " : ""}`;
      const [entry, ...block] = inputLines(node, open, questions.length ? questions[questions.length - 1]!.title : "", reads(node), dateRange, attachment);
      lines.push(`${indent}- ${entry}`);
      // The lines of a multi-line answer sit under their entry.
      for (const line of block) lines.push(`${indent}    ${line}`);
    }
  });
  // Never drop answers silently: the walk stops where every device stops drawing.
  if (outcome.truncated) {
    lines.push(`- (not listed: the form expands to more than ${MAX_RENDERED_NODES} components; inputs beyond that are neither drawn nor summarised)`);
  }
  return { lines, openChoice, attachments };
}
