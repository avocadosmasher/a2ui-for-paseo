/**
 * Every decision of `DateRangeInput`, pure and tested (`test/date-range-logic.test.ts`): the
 * two-tap selection, which days can be tapped, whether "Done" can finish, and what the field,
 * the picker and a screen reader say. The component only draws these.
 *
 * The selection follows the pattern NN/g recommends for a period on one calendar: the first
 * tap sets the first day (and clears the last), the second tap the last day; a tap before the
 * first day starts again from there; the days between are a band; once the first day is set,
 * the days that would make an impossible period are disabled. The month shown is the user's
 * business: nothing here moves it after the first tap (`initialMonth` is read once, when the
 * picker opens).
 *
 * A period counts both ends (`spanDays`), the same on the server (`shared/date-range.ts`).
 * Words come from the locale files (`date.*`, `range.*`), never `Intl`.
 */
import { dayNumber, dayText, parseDay, sameDay, spanDays, type Ymd } from "../../shared/date-range";
import type { Translate } from "../message";
import { fullDateText, mediumDateText, monthDayText, outOfRangeText } from "./datetime-text";

/** The limits of a period: inclusive first and last day that may be picked, and its length in days. */
export interface RangeLimits {
  min: Ymd | null;
  max: Ymd | null;
  /** At least 1. */
  minDays: number;
  maxDays: number | null;
}

/** The picker's state: nothing, the first day only, or both. */
export interface RangeSelection {
  start: Ymd | null;
  end: Ymd | null;
}

export const EMPTY_SELECTION: RangeSelection = { start: null, end: null };

/** How a day of the month grid is drawn: the ends of the band, a day inside it, or a one-day period. */
export type DayRole = "start" | "end" | "single" | "inside" | null;

/** Why "Done" cannot finish: a day is missing, or the period breaks a limit. */
export type RangeProblem = "incomplete" | "outOfRange" | "tooShort" | "tooLong";

/** A whole number of days of at least 1, else null (the catalog says `integer`, `minimum` 1). */
function dayCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

/**
 * The limits as the component's resolved properties give them. Of `min` and `max` only the
 * date counts, as in DateTimeInput (a bound value may carry a time; a literal may not, the
 * catalog says `format: date`), and one that is not a date is no limit; a length that is not a
 * whole number of at least 1 is none.
 */
export function rangeLimits(min: unknown, max: unknown, minDays: unknown, maxDays: unknown): RangeLimits {
  const dayOf = (value: unknown) => (typeof value === "string" ? parseDay(value.trim().slice(0, 10)) : null);
  return { min: dayOf(min), max: dayOf(max), minDays: dayCount(minDays) ?? 1, maxDays: dayCount(maxDays) };
}

/** What the stored values say: both days when they form a period, the first alone when the last is missing, not a day, or earlier. */
export function readSelection(start: string, end: string): RangeSelection {
  const first = parseDay(start);
  if (!first) return EMPTY_SELECTION;
  const last = parseDay(end);
  return last && spanDays(first, last) >= 1 ? { start: first, end: last } : { start: first, end: null };
}

function insideMinMax(day: Ymd, limits: RangeLimits): boolean {
  const n = dayNumber(day);
  if (limits.min && n < dayNumber(limits.min)) return false;
  if (limits.max && n > dayNumber(limits.max)) return false;
  return true;
}

function lengthAllowed(days: number, limits: RangeLimits): boolean {
  return days >= limits.minDays && (limits.maxDays === null || days <= limits.maxDays);
}

/** The first day is set and the last is not: the next tap ends the period (or starts it again). */
function waitingForEnd(selection: RangeSelection): selection is { start: Ymd; end: null } {
  return selection.start !== null && selection.end === null;
}

/**
 * Whether a tap on `day` can do anything. Outside min/max: never. While the last day is
 * awaited, a day from the first on must make a period of minDays..maxDays (the first day
 * itself stays tappable: a one-day period, or nothing when minDays is more). Any other day
 * would become the first: it must leave room for minDays before max.
 */
export function dayEnabled(day: Ymd, selection: RangeSelection, limits: RangeLimits): boolean {
  if (!insideMinMax(day, limits)) return false;
  if (waitingForEnd(selection)) {
    const days = spanDays(selection.start, day);
    if (days === 1) return true;
    if (days > 1) return lengthAllowed(days, limits);
  }
  return limits.max === null || spanDays(day, limits.max) >= limits.minDays;
}

/** The selection after a tap on `day`. */
export function pickDay(selection: RangeSelection, day: Ymd, limits: RangeLimits): RangeSelection {
  if (!dayEnabled(day, selection, limits)) return selection;
  if (waitingForEnd(selection)) {
    const days = spanDays(selection.start, day);
    if (days >= 1) return lengthAllowed(days, limits) ? { start: selection.start, end: day } : selection;
  }
  return { start: day, end: null };
}

export function dayRole(day: Ymd, selection: RangeSelection): DayRole {
  const { start, end } = selection;
  if (!start) return null;
  if (!end) return sameDay(day, start) ? "start" : null;
  const isStart = sameDay(day, start);
  const isEnd = sameDay(day, end);
  if (isStart && isEnd) return "single";
  if (isStart) return "start";
  if (isEnd) return "end";
  const n = dayNumber(day);
  return n > dayNumber(start) && n < dayNumber(end) ? "inside" : null;
}

/** Why the selection cannot be written yet, or null when "Done" can finish. */
export function rangeProblem(selection: RangeSelection, limits: RangeLimits): RangeProblem | null {
  const { start, end } = selection;
  if (!start || !end) return "incomplete";
  if (!insideMinMax(start, limits) || !insideMinMax(end, limits)) return "outOfRange";
  const days = spanDays(start, end);
  if (days < limits.minDays) return "tooShort";
  if (limits.maxDays !== null && days > limits.maxDays) return "tooLong";
  return null;
}

/** The month the picker opens on: the first day's, else today's, else the limit nearest to today. */
export function initialMonth(selection: RangeSelection, limits: RangeLimits, today: Ymd): { year: number; month: number } {
  let anchor = selection.start ?? today;
  if (!selection.start) {
    if (limits.min && dayNumber(today) < dayNumber(limits.min)) anchor = limits.min;
    else if (limits.max && dayNumber(today) > dayNumber(limits.max)) anchor = limits.max;
  }
  return { year: anchor.year, month: anchor.month };
}

/** The two strings "Done" writes: `YYYY-MM-DD` each ("" for a missing day). */
export function writtenValues(selection: RangeSelection): { start: string; end: string } {
  return { start: selection.start ? dayText(selection.start) : "", end: selection.end ? dayText(selection.end) : "" };
}

/** `Dec 17 – Dec 20, 2026`, `Dec 30, 2026 – Jan 2, 2027`, or one date for a one-day period. */
function periodText(t: Translate, start: Ymd, end: Ymd): string {
  if (sameDay(start, end)) return mediumDateText(t, start);
  if (start.year === end.year) return t("date.rangeSameYear", { from: monthDayText(t, start), to: monthDayText(t, end), year: start.year });
  return t("date.range", { from: mediumDateText(t, start), to: mediumDateText(t, end) });
}

/**
 * The field's text for the stored values: `Dec 17 – Dec 20, 2026 (4 days)`; `From Dec 17, 2026`
 * or `Until Dec 20, 2026` for half a period; the values as written when they are not a period;
 * "" for nothing (the field then shows its placeholder).
 */
export function rangeText(t: Translate, start: string, end: string): string {
  const startText = start.trim();
  const endText = end.trim();
  if (!startText && !endText) return "";
  const first = parseDay(startText);
  const last = parseDay(endText);
  if (first && last && spanDays(first, last) >= 1) return t("range.withDays", { range: periodText(t, first, last), count: spanDays(first, last) });
  if (first && !endText) return t("range.from", { from: mediumDateText(t, first) });
  if (last && !startText) return t("range.until", { to: mediumDateText(t, last) });
  return t("date.range", { from: startText, to: endText });
}

/** The field for a screen reader: both whole dates with their weekdays and the length; else what the field shows. */
export function rangeSpoken(t: Translate, start: string, end: string): string {
  const first = parseDay(start);
  const last = parseDay(end);
  if (first && last && spanDays(first, last) >= 1) return t("range.spoken", { from: fullDateText(t, first), to: fullDateText(t, last), count: spanDays(first, last) });
  return rangeText(t, start, end);
}

/** A day of the grid for a screen reader: its whole date and its place in the period (disabled is its accessibility state). */
export function daySpoken(t: Translate, day: Ymd, role: DayRole): string {
  const date = fullDateText(t, day);
  switch (role) {
    case "start":
      return t("range.dayStart", { date });
    case "end":
      return t("range.dayEnd", { date });
    case "single":
      return t("range.daySingle", { date });
    case "inside":
      return t("range.dayInside", { date });
    default:
      return date;
  }
}

/** The line above the calendar: which tap comes next, or the period picked. */
export function pickerPrompt(t: Translate, selection: RangeSelection): string {
  if (!selection.start) return t("range.pickStart");
  if (!selection.end) return t("range.pickEnd", { from: mediumDateText(t, selection.start) });
  const { start, end } = writtenValues(selection);
  return rangeText(t, start, end);
}

/** The length limits in a few words (`2 to 14 days`, `Up to 14 days`, `At least 3 days`), "" without any. */
export function lengthHint(t: Translate, limits: RangeLimits): string {
  const atLeast = limits.minDays > 1;
  if (atLeast && limits.maxDays !== null) return t("range.lengthBetween", { min: limits.minDays, max: limits.maxDays });
  if (limits.maxDays !== null) return t("range.lengthAtMost", { count: limits.maxDays });
  if (atLeast) return t("range.lengthAtLeast", { count: limits.minDays });
  return "";
}

/** The line under the calendar when the period breaks a limit ("" when there is nothing to say). */
export function problemText(t: Translate, problem: RangeProblem | null, limits: RangeLimits): string {
  switch (problem) {
    case "outOfRange":
      return outOfRangeText(t, limits.min ? { date: limits.min, time: null } : null, limits.max ? { date: limits.max, time: null } : null);
    case "tooShort":
      return t("range.tooShort", { count: limits.minDays });
    case "tooLong":
      return t("range.tooLong", { count: limits.maxDays ?? 0 });
    default:
      return "";
  }
}
