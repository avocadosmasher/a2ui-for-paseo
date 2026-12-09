/**
 * UAX #31 identifiers (spec: "Canonical identifier rule"): `^[\p{XID_Start}_][\p{XID_Continue}]*$`.
 *
 * This module is in the client bundle. A regex literal with `\p{...}` is compiled when the
 * module loads, and a Hermes build without Unicode property escapes then fails to load the
 * whole module (no form would render on that phone). So the engine's property support is
 * probed once, lazily, inside try/catch; without it an explicit table is used: exact for
 * ASCII, and for other scripts every letter-like code point (anything that is not a
 * space, a control character or punctuation) counts as an identifier character.
 */

type Test = (codePoint: number) => boolean;

let native: { start: Test; continue: Test } | null | undefined;

function probe(): { start: Test; continue: Test } | null {
  if (native !== undefined) return native;
  try {
    const start = new RegExp("^[\\p{XID_Start}_]$", "u");
    const part = new RegExp("^\\p{XID_Continue}$", "u");
    // A wrong answer here means the escape was parsed as something else.
    if (!start.test("a") || start.test("1") || !part.test("1") || part.test("-") || !part.test("한")) throw new Error("unsupported");
    native = {
      start: (codePoint) => start.test(String.fromCodePoint(codePoint)),
      continue: (codePoint) => part.test(String.fromCodePoint(codePoint)),
    };
  } catch {
    native = null;
  }
  return native;
}

const isAsciiLetter = (cp: number) => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
const isAsciiDigit = (cp: number) => cp >= 0x30 && cp <= 0x39;

/** Non-ASCII code points that are never part of an identifier (spaces, controls, punctuation, symbols). */
function isNonAsciiSeparator(cp: number): boolean {
  return (
    cp < 0xaa ||
    (cp >= 0xab && cp <= 0xb4) ||
    (cp >= 0xb6 && cp <= 0xb9) ||
    (cp >= 0xbb && cp <= 0xbf) ||
    cp === 0xd7 ||
    cp === 0xf7 ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x206f) ||
    (cp >= 0x2190 && cp <= 0x2bff) ||
    (cp >= 0x3000 && cp <= 0x3004) ||
    (cp >= 0x3008 && cp <= 0x3020) ||
    (cp >= 0xd800 && cp <= 0xf8ff) ||
    (cp >= 0xfe00 && cp <= 0xfe6f) ||
    cp === 0xfeff ||
    (cp >= 0xff00 && cp <= 0xff0f) ||
    (cp >= 0xff1a && cp <= 0xff20) ||
    (cp >= 0xfff0 && cp <= 0xffff) ||
    (cp >= 0x1f000 && cp <= 0x1faff)
  );
}

/** Fallback table, exported for tests. */
export function isIdentifierStartFallback(cp: number): boolean {
  if (cp < 0x80) return isAsciiLetter(cp) || cp === 0x5f;
  return !isNonAsciiSeparator(cp);
}

/** Fallback table, exported for tests. */
export function isIdentifierPartFallback(cp: number): boolean {
  if (cp < 0x80) return isAsciiLetter(cp) || isAsciiDigit(cp) || cp === 0x5f;
  return !isNonAsciiSeparator(cp);
}

/** `XID_Start` or `_`. */
export function isIdentifierStart(cp: number): boolean {
  if (cp < 0x80) return isAsciiLetter(cp) || cp === 0x5f;
  const engine = probe();
  return engine ? engine.start(cp) : isIdentifierStartFallback(cp);
}

/** `XID_Continue`. */
export function isIdentifierPart(cp: number): boolean {
  if (cp < 0x80) return isAsciiLetter(cp) || isAsciiDigit(cp) || cp === 0x5f;
  const engine = probe();
  return engine ? engine.continue(cp) : isIdentifierPartFallback(cp);
}

/** Whether `text` is a valid component id / catalog entity name. */
export function isIdentifier(text: string): boolean {
  if (text.length === 0) return false;
  let first = true;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    if (first ? !isIdentifierStart(cp) : !isIdentifierPart(cp)) return false;
    first = false;
    i += cp > 0xffff ? 2 : 1;
  }
  return true;
}
