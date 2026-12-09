/**
 * ISO 8601 parsing and civil-calendar arithmetic shared by `formatDate` and the
 * `DateTimeInput` component. Everything here works on the fields as written (no host time
 * zone, no `Date` parsing), so the daemon and the phone give identical results.
 */

export interface IsoFields {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** Fraction of a second in milliseconds. */
  millisecond: number;
  /** Offset written after the time in minutes (`Z` is 0), or null when none was written. */
  offsetMinutes: number | null;
  hasDate: boolean;
  hasTime: boolean;
}

const DATE_TIME =
  /^([+-]?\d{4,6})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?(Z|z|[+-]\d{2}(?::?\d{2})?)?)?$/;
const TIME_ONLY = /^(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?(Z|z|[+-]\d{2}(?::?\d{2})?)?$/;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function offsetOf(text: string | undefined): number | null | "invalid" {
  if (text === undefined || text === "") return null;
  if (text === "Z" || text === "z") return 0;
  const match = /^([+-])(\d{2}):?(\d{2})?$/.exec(text);
  if (!match) return "invalid";
  const hours = Number(match[2]);
  const minutes = Number(match[3] ?? "0");
  if (hours > 23 || minutes > 59) return "invalid";
  return (match[1] === "-" ? -1 : 1) * (hours * 60 + minutes);
}

function fraction(text: string | undefined): number {
  return text ? Math.floor(Number(`0.${text}`) * 1000 + 1e-7) : 0;
}

/**
 * Parses `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm[:ss[.fff]][Z|±HH[:mm]]` (a space may replace `T`) or
 * a time of day `HH:mm[:ss[.fff]]`. Returns null for anything else, including days that do not
 * exist (`2026-02-30`), which are never rolled into the next month.
 */
export function parseIso(input: string): IsoFields | null {
  const text = input.trim();
  const dated = DATE_TIME.exec(text);
  if (dated) {
    const [, y, mo, d, h, mi, s, f, zone] = dated;
    const fields: IsoFields = {
      year: Number(y),
      month: Number(mo),
      day: Number(d),
      hour: Number(h ?? 0),
      minute: Number(mi ?? 0),
      second: Number(s ?? 0),
      millisecond: fraction(f),
      offsetMinutes: null,
      hasDate: true,
      hasTime: h !== undefined,
    };
    const offset = offsetOf(zone);
    if (offset === "invalid") return null;
    fields.offsetMinutes = offset;
    if (fields.month < 1 || fields.month > 12) return null;
    if (fields.day < 1 || fields.day > daysInMonth(fields.year, fields.month)) return null;
    if (fields.hour > 23 || fields.minute > 59 || fields.second > 59) return null;
    return fields;
  }
  const timed = TIME_ONLY.exec(text);
  if (timed) {
    const [, h, mi, s, f, zone] = timed;
    const offset = offsetOf(zone);
    if (offset === "invalid") return null;
    const fields: IsoFields = {
      year: 1970,
      month: 1,
      day: 1,
      hour: Number(h),
      minute: Number(mi),
      second: Number(s ?? 0),
      millisecond: fraction(f),
      offsetMinutes: offset,
      hasDate: false,
      hasTime: true,
    };
    if (fields.hour > 23 || fields.minute > 59 || fields.second > 59) return null;
    return fields;
  }
  return null;
}

/** Days since 1970-01-01 of a proleptic Gregorian date (month 1-12). */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Day of the week, 0 = Sunday. */
export function weekday(year: number, month: number, day: number): number {
  return (((daysFromCivil(year, month, day) + 4) % 7) + 7) % 7;
}

/** The instant in epoch milliseconds; a value written without an offset counts as UTC. */
export function toEpochMs(fields: IsoFields): number {
  const days = daysFromCivil(fields.year, fields.month, fields.day);
  const wall = days * 86_400_000 + fields.hour * 3_600_000 + fields.minute * 60_000 + fields.second * 1000 + fields.millisecond;
  return wall - (fields.offsetMinutes ?? 0) * 60_000;
}

export const pad = (value: number, width = 2): string => String(value).padStart(width, "0");
