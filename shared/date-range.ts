/**
 * Whole days and periods of whole days, as `DateRangeInput` stores them (ISO 8601
 * `YYYY-MM-DD`). Shared by the server (validation of its limits, the answer summary) and the
 * client (the picker), so both count a period the same way: both ends included.
 *
 * Integer arithmetic on the fields as written (`daysFromCivil`); no `Date`, no time zone, no
 * `Intl`, so the daemon and every phone agree.
 */
import { daysFromCivil, pad, parseIso } from "./functions/datetime";

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A real day written as `YYYY-MM-DD` (spaces around allowed), else null: no time, no day that does not exist. */
export function parseDay(text: unknown): Ymd | null {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!DAY_ONLY.test(trimmed)) return null;
  const fields = parseIso(trimmed);
  return fields && fields.hasDate && !fields.hasTime ? { year: fields.year, month: fields.month, day: fields.day } : null;
}

/** `2026-12-17`. */
export function dayText({ year, month, day }: Ymd): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Days since 1970-01-01: comparable, and the difference of two is a number of days. */
export function dayNumber({ year, month, day }: Ymd): number {
  return daysFromCivil(year, month, day);
}

export function sameDay(a: Ymd, b: Ymd): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** How many days a period from `start` to `end` spans, both included (1 for one day; 0 or less when `end` is earlier). */
export function spanDays(start: Ymd, end: Ymd): number {
  return dayNumber(end) - dayNumber(start) + 1;
}
