/**
 * Dates and times as the plugin's own UI words them: the date picker's month and weekday
 * names, the date shown in a `DateTimeInput`, and the time stamps under a form.
 *
 * Everything comes from the locale files (`date.*`, `time.*`), not from `Intl`: Hermes ships
 * a partial `Intl`, and the app's language may differ from the device's. A language sets the
 * names, the order of the parts (`date.medium`: "May 1, 2026" / "2026년 5월 1일") and whether
 * a clock time reads "3:05 PM" or "15:05" (`time.hourCycle`: "12" or "24").
 *
 * This is display of the plugin's UI only. The A2UI functions `formatDate`, `formatNumber`
 * and `formatCurrency` keep their fixed output (`shared/functions/`): the server compares
 * what they produce, so it must not depend on one device's language.
 *
 * Pure functions of a translator; no React.
 */
import { weekday } from "../../shared/functions/datetime";
import type { MessageKey, Translate } from "../message";
import { hmText, ymdText, type Bound, type Ymd } from "./datetime-value";

const MONTHS: readonly MessageKey[] = [
  "date.month.1",
  "date.month.2",
  "date.month.3",
  "date.month.4",
  "date.month.5",
  "date.month.6",
  "date.month.7",
  "date.month.8",
  "date.month.9",
  "date.month.10",
  "date.month.11",
  "date.month.12",
];
const MONTHS_SHORT: readonly MessageKey[] = [
  "date.monthShort.1",
  "date.monthShort.2",
  "date.monthShort.3",
  "date.monthShort.4",
  "date.monthShort.5",
  "date.monthShort.6",
  "date.monthShort.7",
  "date.monthShort.8",
  "date.monthShort.9",
  "date.monthShort.10",
  "date.monthShort.11",
  "date.monthShort.12",
];
const WEEKDAYS: readonly MessageKey[] = [
  "date.weekday.0",
  "date.weekday.1",
  "date.weekday.2",
  "date.weekday.3",
  "date.weekday.4",
  "date.weekday.5",
  "date.weekday.6",
];
const WEEKDAYS_SHORT: readonly MessageKey[] = [
  "date.weekdayShort.0",
  "date.weekdayShort.1",
  "date.weekdayShort.2",
  "date.weekdayShort.3",
  "date.weekdayShort.4",
  "date.weekdayShort.5",
  "date.weekdayShort.6",
];

function at(keys: readonly MessageKey[], index: number): MessageKey {
  return keys[((index % keys.length) + keys.length) % keys.length]!;
}

/** `January`; `month` is 1 to 12. */
export function monthName(t: Translate, month: number): string {
  return t(at(MONTHS, month - 1));
}

/** The seven column headings of a month grid, Sunday first. */
export function weekdayInitials(t: Translate): string[] {
  return WEEKDAYS_SHORT.map((key) => t(key));
}

/** `May 2026`: the heading of a month grid. */
export function monthYearText(t: Translate, year: number, month: number): string {
  return t("date.monthYear", { month: monthName(t, month), year });
}

/** `May 1, 2026`: a picked date in its field. */
export function mediumDateText(t: Translate, { year, month, day }: Ymd): string {
  return t("date.medium", { month: t(at(MONTHS_SHORT, month - 1)), day, year });
}

/** `Dec 17` / `12월 17일`: a day without its year, inside a period of one year. */
export function monthDayText(t: Translate, { month, day }: Ymd): string {
  return t("date.monthDay", { month: t(at(MONTHS_SHORT, month - 1)), day });
}

/** `Friday, May 1, 2026`: a day of the month grid, for screen readers. */
export function fullDateText(t: Translate, { year, month, day }: Ymd): string {
  return t("date.full", { weekday: t(at(WEEKDAYS, weekday(year, month, day))), month: monthName(t, month), day, year });
}

/** A limit as the out-of-range line writes it: `2026-05-01`, `14:30` or both. */
export function boundText(bound: Bound): string {
  return [bound.date ? ymdText(bound.date) : "", bound.time ? hmText(bound.time) : ""].filter(Boolean).join(" ");
}

/** The line under a date picker whose value is outside `min`/`max`: the same in `DateTimeInput` and `DateRangeInput`. */
export function outOfRangeText(t: Translate, min: Bound | null, max: Bound | null): string {
  if (min && max) return t("picker.outOfRangeBetween", { min: boundText(min), max: boundText(max) });
  if (min) return t("picker.outOfRangeFrom", { min: boundText(min) });
  if (max) return t("picker.outOfRangeUntil", { max: boundText(max) });
  return t("picker.outOfRange");
}

const two = (value: number): string => String(value).padStart(2, "0");

/** A clock time as the app's language writes it: `3:05 PM`, `오후 3:05` or `15:05`. */
export function clockText(t: Translate, hour: number, minute: number): string {
  if (t("time.hourCycle") === "24") return `${two(hour)}:${two(minute)}`;
  const time = `${hour % 12 === 0 ? 12 : hour % 12}:${two(minute)}`;
  return t(hour < 12 ? "time.am" : "time.pm", { time });
}

/** The local clock time of an ISO timestamp (when a form was submitted); "" when there is none. */
export function formatTime(t: Translate, iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : clockText(t, date.getHours(), date.getMinutes());
}
