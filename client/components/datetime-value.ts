/**
 * Value handling of `DateTimeInput`, pure and tested. The component value is an ISO 8601
 * string (catalog: "If not yet set, initialize with an empty string"):
 *
 *   date only        2026-05-01
 *   time only        14:30:00          (or 14:30 when the previous value had no seconds)
 *   date and time    2026-05-01T14:30:00   (a zone designator already in the value is kept)
 *
 * The picker edits the wall-clock fields written in the value; it never converts between time zones.
 */
import { daysInMonth, pad, parseIso, weekday } from "../../shared/functions/datetime";

export type PickerMode = "date" | "time" | "datetime";

export interface Ymd {
  year: number;
  month: number;
  day: number;
}
export interface Hms {
  hour: number;
  minute: number;
  second: number;
}
export interface Bound {
  date: Ymd | null;
  time: Hms | null;
}
export interface ParsedValue extends Bound {
  /** `Z` or `±HH:mm` written after the time, else "". */
  zone: string;
  /** Whether the written time had seconds. */
  seconds: boolean;
}

/** Catalog: both flags default to false; with neither set the picker offers a date. */
export function modeOf(enableDate: unknown, enableTime: unknown): PickerMode {
  const date = enableDate === true;
  const time = enableTime === true;
  if (date && time) return "datetime";
  return time ? "time" : "date";
}

export function parseValue(text: string): ParsedValue | null {
  const fields = parseIso(text);
  if (!fields) return null;
  const timePart = /(?:[Tt ]|^)(\d{2}:\d{2}(?::\d{2})?(?:[.,]\d+)?)(Z|z|[+-]\d{2}(?::?\d{2})?)?$/.exec(text.trim());
  return {
    date: fields.hasDate ? { year: fields.year, month: fields.month, day: fields.day } : null,
    time: fields.hasTime ? { hour: fields.hour, minute: fields.minute, second: fields.second } : null,
    zone: fields.hasTime ? (timePart?.[2] ?? "") : "",
    seconds: fields.hasTime ? /^\d{2}:\d{2}:\d{2}/.test(timePart?.[1] ?? "") : true,
  };
}

export const ymdText = ({ year, month, day }: Ymd): string => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
export const hmText = ({ hour, minute }: Hms): string => `${pad(hour)}:${pad(minute)}`;

/** The string to store for the picked fields. `previous` supplies the zone and the seconds style. */
export function writeValue(mode: PickerMode, date: Ymd | null, time: Hms | null, previous: ParsedValue | null): string {
  const clock = time ?? { hour: 0, minute: 0, second: 0 };
  const withSeconds = previous?.time && !previous.seconds ? hmText(clock) : `${hmText(clock)}:${pad(clock.second)}`;
  if (mode === "date") return date ? ymdText(date) : "";
  if (mode === "time") return `${withSeconds}${previous?.zone ?? ""}`;
  return date ? `${ymdText(date)}T${withSeconds}${previous?.zone ?? ""}` : "";
}

export function parseBound(text: unknown): Bound | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const parsed = parseValue(text);
  return parsed ? { date: parsed.date, time: parsed.time } : null;
}

const ymdKey = ({ year, month, day }: Ymd): number => year * 10000 + month * 100 + day;
const hmsKey = ({ hour, minute, second }: Hms): number => hour * 3600 + minute * 60 + second;

/** Does a bound limit the clock on this day? A date-time bound limits only its own day; a time bound every day. */
function timeBoundApplies(bound: Bound, mode: PickerMode, date: Ymd | null): boolean {
  if (!bound.time) return false;
  if (mode === "time" || !bound.date) return true;
  return date !== null && ymdKey(date) === ymdKey(bound.date);
}

/** Is the day inside min/max? Only the date part of a bound counts. */
export function dateAllowed(date: Ymd, min: Bound | null, max: Bound | null): boolean {
  if (min?.date && ymdKey(date) < ymdKey(min.date)) return false;
  if (max?.date && ymdKey(date) > ymdKey(max.date)) return false;
  return true;
}

/** Is the picked date and time inside min/max (seconds are ignored when comparing minutes)? */
export function valueAllowed(mode: PickerMode, date: Ymd | null, time: Hms | null, min: Bound | null, max: Bound | null): boolean {
  if (mode !== "time" && date && !dateAllowed(date, min, max)) return false;
  if (mode !== "date" && time) {
    const minute = hmsKey({ ...time, second: 0 });
    if (min && timeBoundApplies(min, mode, date) && minute < hmsKey({ ...min.time!, second: 0 })) return false;
    if (max && timeBoundApplies(max, mode, date) && minute > hmsKey({ ...max.time!, second: 0 })) return false;
  }
  return true;
}

/** Weeks of a month, Sunday first; `null` pads days outside the month. */
export function monthGrid(year: number, month: number): (number | null)[][] {
  const lead = weekday(year, month, 1);
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth(year, month) }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Month `delta` months away, as { year, month }. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

/** Keeps a day valid when the month changes (31 Jan -> 28 Feb). */
export function clampDay(year: number, month: number, day: number): number {
  return Math.min(day, daysInMonth(year, month));
}
