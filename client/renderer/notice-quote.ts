/**
 * Decisions of `NoticeQuote` (the user's removed text under a notice), as pure functions so
 * they are tested without a renderer. The component only draws them.
 */

/** Lines of a quote shown before "Show all". */
export const QUOTE_COLLAPSED_LINES = 4;

/**
 * Width of a line of the quote in "units": a Latin letter is one, a character of an East Asian
 * script two (it is drawn about twice as wide). A narrow phone shows about 36 units per line
 * of the notice (320 pt less the panel's and the quote's padding at 13 pt), a wider window
 * about 70. Only an estimate: no text is measured, and a wrong guess shows or hides one
 * "Show all" control, never text.
 */
export const QUOTE_UNITS_COMPACT = 36;
export const QUOTE_UNITS_WIDE = 70;

function unitsOf(code: number): number {
  // Hangul, kana, CJK ideographs, fullwidth forms and the emoji planes.
  return (code >= 0x1100 && code <= 0x11ff) || (code >= 0x2e80 && code <= 0xd7ff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xff60) || code >= 0xd800 ? 2 : 1;
}

/** About how many lines `text` takes at `unitsPerLine`, line breaks kept. Never less than 1. */
export function estimateQuoteLines(text: string, unitsPerLine: number): number {
  const width = Math.max(1, unitsPerLine);
  let lines = 1;
  let used = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 10) {
      lines += 1;
      used = 0;
      continue;
    }
    if (code === 13) continue;
    // The second half of a surrogate pair is part of the character before it.
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    const units = unitsOf(code);
    if (used + units > width) {
      lines += 1;
      used = 0;
    }
    used += units;
  }
  return lines;
}

/** Whether the quote needs a "Show all" / "Show less" control. */
export function isLongQuote(text: string, compact: boolean): boolean {
  return estimateQuoteLines(text, compact ? QUOTE_UNITS_COMPACT : QUOTE_UNITS_WIDE) > QUOTE_COLLAPSED_LINES;
}
