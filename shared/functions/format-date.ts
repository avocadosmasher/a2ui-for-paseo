/**
 * Basic catalog `formatDate`: formats a timestamp with a Unicode TR35 date pattern.
 *
 * Output is English (en-US names, `AM`/`PM`) and independent of the host time zone and `Intl`,
 * so the daemon and the phone print the same text. The wall-clock fields are the ones written
 * in the value: `2026-09-04T23:30:00-05:00` prints 23:30, a value without an offset is read
 * as written, and a date that does not exist prints an empty string.
 */
import { toDisplayString } from "../eval/coerce";
import { type IsoFields, pad, parseIso, toEpochMs, weekday } from "./datetime";
import type { A2uiFunction } from "./types";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type DateFields = IsoFields & { weekday: number };

function numeric(value: number, width: number): string {
  return width >= 2 ? pad(value, width) : String(value);
}

/** One pattern field (a run of the same letter), or null when the letter is not a field. */
function field(letter: string, width: number, f: DateFields): string | null {
  const hour12 = f.hour % 12 || 12;
  switch (letter) {
    case "y":
    case "Y":
      return width === 2 ? pad(((f.year % 100) + 100) % 100) : String(f.year).padStart(width, "0");
    case "M":
    case "L":
      if (width <= 2) return numeric(f.month, width);
      if (width === 3) return MONTHS[f.month - 1]!.slice(0, 3);
      return width === 4 ? MONTHS[f.month - 1]! : MONTHS[f.month - 1]!.slice(0, 1);
    case "d":
      return numeric(f.day, Math.min(width, 2));
    case "E": {
      const name = WEEKDAYS[f.weekday]!;
      if (width <= 3) return name.slice(0, 3);
      if (width === 4) return name;
      return width === 5 ? name.slice(0, 1) : name.slice(0, 2);
    }
    case "a":
      return f.hour < 12 ? "AM" : "PM";
    case "H":
      return numeric(f.hour, Math.min(width, 2));
    case "h":
      return numeric(hour12, Math.min(width, 2));
    case "K":
      return numeric(f.hour % 12, Math.min(width, 2));
    case "k":
      return numeric(f.hour === 0 ? 24 : f.hour, Math.min(width, 2));
    case "m":
      return numeric(f.minute, Math.min(width, 2));
    case "s":
      return numeric(f.second, Math.min(width, 2));
    case "S":
      return pad(f.millisecond, 3).padEnd(width, "0").slice(0, width);
    default:
      return null;
  }
}

function parseFields(value: string): DateFields | null {
  const parsed = parseIso(value);
  return parsed ? { ...parsed, weekday: weekday(parsed.year, parsed.month, parsed.day) } : null;
}

/** Expands a TR35 pattern. Quoted text ('at') is literal; '' is a quote. Unknown letters stay. */
export function formatPattern(pattern: string, f: DateFields): string {
  let out = "";
  for (let i = 0; i < pattern.length; ) {
    const char = pattern[i]!;
    if (char === "'") {
      if (pattern[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      i += 1;
      while (i < pattern.length) {
        if (pattern[i] === "'") {
          if (pattern[i + 1] === "'") {
            out += "'";
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        out += pattern[i]!;
        i += 1;
      }
      continue;
    }
    if (/[A-Za-z]/.test(char)) {
      let end = i;
      while (pattern[end] === char) end += 1;
      out += field(char, end - i, f) ?? pattern.slice(i, end);
      i = end;
      continue;
    }
    out += char;
    i += 1;
  }
  return out;
}

export function formatDateText(value: unknown, format: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const fields = parseFields(toDisplayString(value));
  if (!fields) return "";
  const pattern = typeof format === "string" && format !== "" ? format : "yyyy-MM-dd";
  if (pattern === "ISO") {
    const ms = toEpochMs(fields);
    return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : "";
  }
  return formatPattern(pattern, fields);
}

export const formatDate: A2uiFunction = {
  name: "formatDate",
  returnType: "string",
  execute({ value, format }) {
    return formatDateText(value, format);
  },
};
