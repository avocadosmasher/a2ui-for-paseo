/** Removes common Markdown markers for places that show plain text (implementation guide:
 * "strip common Markdown markers" when Markdown cannot be rendered). */
export function stripMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/^\s*>\s?/gm, "");
}

/** Nesting of brackets that is still rewritten; deeper text is shown literally. */
const MAX_LABEL_DEPTH = 6;
/** A link destination longer than this is not treated as one. */
const MAX_DESTINATION = 4096;

/** Marks the characters inside code spans (and fenced code, which is a long code span). */
function codeMask(text: string): Uint8Array {
  const mask = new Uint8Array(text.length);
  // Closing positions by run length, found in one pass from the right.
  const nextRun = new Map<number, number[]>();
  for (let i = text.length - 1; i >= 0; i -= 1) {
    if (text[i] !== "`") continue;
    let start = i;
    while (start > 0 && text[start - 1] === "`") start -= 1;
    const length = i - start + 1;
    const list = nextRun.get(length) ?? [];
    list.push(start);
    nextRun.set(length, list);
    i = start;
  }
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\") {
      i += 1;
      continue;
    }
    if (text[i] !== "`") continue;
    let end = i;
    while (end + 1 < text.length && text[end + 1] === "`") end += 1;
    const length = end - i + 1;
    // Runs of this length, nearest last; drop the ones at or before this opener.
    const candidates = nextRun.get(length) ?? [];
    while (candidates.length > 0 && candidates[candidates.length - 1]! <= i) candidates.pop();
    const close = candidates.pop();
    if (close === undefined) {
      i = end;
      continue;
    }
    for (let j = i; j < close + length; j += 1) mask[j] = 1;
    i = close + length - 1;
  }
  return mask;
}

/** For every `open` character outside code and escapes: the index of its partner, else -1. */
function matchPairs(text: string, mask: Uint8Array, open: string, close: string): Int32Array {
  const partner = new Int32Array(text.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (mask[i] === 1) continue;
    const char = text[i];
    if (char === "\\") i += 1;
    else if (char === open) stack.push(i);
    else if (char === close && stack.length > 0) partner[stack.pop()!] = i;
  }
  return partner;
}

/** `(...)` after a link text: a URL without spaces, `<...>`, optionally followed by a title. */
function isDestination(text: string, start: number, end: number): boolean {
  if (end - start > MAX_DESTINATION) return false;
  const inside = text.slice(start, end).trim();
  if (inside === "") return true;
  if (inside[0] === "<") return inside.includes(">");
  const space = inside.search(/\s/);
  if (space < 0) return true;
  const rest = inside.slice(space).trim();
  return rest === "" || rest[0] === '"' || rest[0] === "'" || rest[0] === "(";
}

function escapeAll(text: string): string {
  return text.replace(/[[\]<]/g, "\\$&");
}

function subset(text: string, depth: number): string {
  if (depth > MAX_LABEL_DEPTH) return escapeAll(text);
  const mask = codeMask(text);
  const brackets = matchPairs(text, mask, "[", "]");
  const parens = matchPairs(text, mask, "(", ")");
  /** End (exclusive) of the link or image whose text opens at `at`, or -1. */
  const linkEnd = (at: number): number => {
    const close = brackets[at]!;
    if (close < 0) return -1;
    const after = text[close + 1];
    if (after === "(") {
      const end = parens[close + 1]!;
      if (end >= 0 && isDestination(text, close + 2, end)) return end + 1;
    } else if (after === "[") {
      const end = brackets[close + 1]!;
      if (end >= 0) return end + 1;
    }
    return -1;
  };
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (mask[i] === 1) {
      out += char;
    } else if (char === "\\" && i + 1 < text.length) {
      out += char + text[i + 1]!;
      i += 1;
    } else if (char === "<") {
      // Raw HTML and <autolinks> are shown as the text that was written.
      out += /[A-Za-z/!?]/.test(text[i + 1] ?? "") ? "\\<" : "<";
    } else if (char === "!" && text[i + 1] === "[" && linkEnd(i + 1) >= 0) {
      // Image: only its alternative text is shown (handled at the bracket).
    } else if (char === "[") {
      const close = brackets[i]!;
      if (close < 0) {
        out += "\\[";
        continue;
      }
      const label = subset(text.slice(i + 1, close), depth + 1);
      const end = linkEnd(i);
      if (end >= 0) {
        out += label;
        i = end - 1;
      } else {
        out += `\\[${label}\\]`;
        i = close;
      }
    } else if (char === "]") {
      out += "\\]";
    } else out += char;
  }
  return out;
}

/**
 * Rewrites Markdown so that only the subset the basic catalog allows for `Text` reaches the
 * Markdown renderer: "simple Markdown formatting ... (i.e. without HTML, images, or links)".
 *
 * An image would make the device fetch a URL as soon as the text is drawn, and the text may
 * be built from what the user types, so images and links are reduced to their visible text
 * (official cases `conformance/adapter/markdown_subset.yaml`): `![photo](url)` shows
 * "photo", `[Docs](url)` shows "Docs", `[text][ref]` shows "text". Every other bracket is
 * escaped, so no reference definition can turn it into a link, and `<` before a tag or an
 * autolink is escaped, so HTML is shown as written. Code spans are left alone.
 */
export function toMarkdownSubset(text: string): string {
  return subset(text, 0);
}

/**
 * A code span (kept as it is: an escape inside one is literal), or a backslash escape of an
 * ASCII punctuation character (CommonMark: drawn as the character, and never a delimiter).
 */
const CODE_OR_ESCAPE = /(`+)[\s\S]*?\1|\\([!-/:-@[-`{-~])/g;
/** Private-use stand-ins for escaped characters while the markers are removed (U+E021..U+E07E). */
const SHIELD = 0xe000;
const SHIELDED = /[-]/g;

/**
 * The text a reader sees of Markdown, as plain text: what `toMarkdownSubset` keeps (links and
 * images reduced to their text, so no URL shows), with the markers removed and backslash
 * escapes resolved. For places that draw Markdown without the renderer, e.g. a summary cut to
 * a few lines, which then reads like the same summary drawn whole.
 */
export function markdownAsPlainText(text: string): string {
  // An escaped character is set aside before the markers are removed, so `\*` is a star and
  // not half of an emphasis; escapes inside code spans are left as written.
  const shielded = toMarkdownSubset(text).replace(CODE_OR_ESCAPE, (match: string, ticks: string | undefined, escaped: string | undefined) =>
    ticks !== undefined || escaped === undefined ? match : String.fromCharCode(SHIELD + escaped.charCodeAt(0)),
  );
  return stripMarkdown(shielded).replace(SHIELDED, (char) => String.fromCharCode(char.charCodeAt(0) - SHIELD));
}
