/**
 * Reference behaviour of the basic catalog functions, copied (logic unchanged, caches and the
 * reactive wrapper removed) from the official TypeScript reference implementation:
 * https://github.com/a2ui-project/a2ui/blob/aaf3b14ece0688a1818bd968cf2991ed85899d8e/typescript/core/web_core/src/common/basic_functions.ts
 * Copyright 2024 Google LLC, Apache License 2.0. Used only as a test oracle.
 *
 * (`@a2ui/web_core` in node_modules is an older build of 0.17.0 and differs from this commit,
 * e.g. it still uses `Number(val)` in `validateNumeric`, so it cannot serve as the oracle.)
 */
export const DEFAULT_LOCALE = "en-US";

export interface ValidationResult {
  valid: boolean;
  message?: string;
  code?: string;
  severity?: "error" | "warning" | "info";
}

export function validateRequired(val: unknown): ValidationResult {
  let isValid = true;
  if (val === null || val === undefined) isValid = false;
  else if (typeof val === "string" && val === "") isValid = false;
  else if (Array.isArray(val) && val.length === 0) isValid = false;
  return { valid: isValid, ...(isValid ? {} : { message: "This field is required." }) };
}

export function validateLength(val: unknown, min?: number, max?: number): ValidationResult {
  let len = 0;
  if (typeof val === "string" || Array.isArray(val)) len = val.length;
  let isValid = true;
  let message: string | undefined;
  if (min !== undefined && !isNaN(min) && len < min) {
    isValid = false;
    message = `Minimum length is ${min}.`;
  } else if (max !== undefined && !isNaN(max) && len > max) {
    isValid = false;
    message = `Maximum length is ${max}.`;
  }
  return { valid: isValid, ...(message ? { message } : {}) };
}

const DECIMAL_NUMBER_REGEX = /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

export function parseNumericValue(val: unknown): number {
  if (typeof val === "number") return val;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return DECIMAL_NUMBER_REGEX.test(trimmed) ? Number(trimmed) : Number.NaN;
  }
  return Number.NaN;
}

export function validateNumeric(val: unknown, min?: number, max?: number): ValidationResult {
  const num = parseNumericValue(val);
  if (!Number.isFinite(num)) return { valid: false, message: "Value must be a valid number." };
  let isValid = true;
  let message: string | undefined;
  if (min !== undefined && !isNaN(min) && num < min) {
    isValid = false;
    message = `Minimum value is ${min}.`;
  } else if (max !== undefined && !isNaN(max) && num > max) {
    isValid = false;
    message = `Maximum value is ${max}.`;
  }
  return { valid: isValid, ...(message ? { message } : {}) };
}

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function validateEmail(val: unknown): ValidationResult {
  const isValid = typeof val === "string" && EMAIL_REGEX.test(val);
  return {
    valid: isValid,
    ...(isValid ? {} : { code: "INVALID_EMAIL", severity: "error" as const, message: "Please enter a valid email address (e.g. user@example.com)." }),
  };
}

export function executeFormatNumber(value: unknown, decimals?: number, grouping?: boolean, locale: string = DEFAULT_LOCALE): string {
  const num = parseNumericValue(value);
  if (!Number.isFinite(num)) return "";
  return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping }).format(num);
}

export function executeFormatCurrency(value: unknown, currencyInput: string, decimals: number = 2, grouping?: boolean, locale: string = DEFAULT_LOCALE): string {
  const num = parseNumericValue(value);
  if (!Number.isFinite(num)) return "";
  const currency = String(currencyInput).toUpperCase();
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping }).format(num);
  } catch {
    return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "code", minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping })
      .formatToParts(num)
      .map((part) => (part.type === "currency" ? currency : part.value))
      .join("");
  }
}

const DATE_TOKENS = /yyyy|yy|MMMM|MMM|MM|M|EEEE|E|dd|d|HH|H|hh|h|mm|ss|a/g;
const ISO_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/;
const WRITTEN_FIELDS = /^([+-]?\d{4,6})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2}))?)?)?/;

function fieldsRoundTrip(value: string, shifted: Date): boolean {
  const written = WRITTEN_FIELDS.exec(value);
  if (!written) return false;
  const field = (group: number): number | undefined => (written[group] === undefined ? undefined : Number(written[group]));
  return (
    field(1) === shifted.getUTCFullYear() &&
    field(2) === shifted.getUTCMonth() + 1 &&
    field(3) === shifted.getUTCDate() &&
    (field(4) ?? shifted.getUTCHours()) === shifted.getUTCHours() &&
    (field(5) ?? shifted.getUTCMinutes()) === shifted.getUTCMinutes() &&
    (field(6) ?? shifted.getUTCSeconds()) === shifted.getUTCSeconds()
  );
}

export function parseTimestamp(value: string): { shifted: Date; instant: Date } | null {
  const hasOffset = ISO_OFFSET.test(value);
  const instant = new Date(hasOffset ? value : `${value}Z`);
  if (isNaN(instant.getTime())) return null;
  let offsetMinutes = 0;
  const match = /([+-])(\d{2}):?(\d{2})$/.exec(value);
  if (match) {
    const sign = match[1] === "-" ? -1 : 1;
    offsetMinutes = sign * (Number(match[2]) * 60 + Number(match[3]));
  }
  const shifted = new Date(instant.getTime() + offsetMinutes * 60_000);
  if (!fieldsRoundTrip(value, shifted)) return null;
  return { shifted, instant };
}

function dateNames(locale: string) {
  const render = (options: Intl.DateTimeFormatOptions, dates: Date[]) => {
    const formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    return dates.map((d) => formatter.format(d));
  };
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2021, i, 15)));
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2021, 2, 1 + i)));
  return {
    monthsLong: render({ month: "long" }, months),
    monthsShort: render({ month: "short" }, months),
    weekdaysLong: render({ weekday: "long" }, weekdays),
    weekdaysShort: render({ weekday: "short" }, weekdays),
  };
}

export function executeFormatDate(value: unknown, formatPattern: string = "yyyy-MM-dd", locale: string = DEFAULT_LOCALE): string {
  if (!value) return "";
  const parsed = parseTimestamp(String(value));
  if (!parsed) return "";
  const { shifted, instant } = parsed;
  const pattern = formatPattern || "yyyy-MM-dd";
  if (pattern === "ISO") return instant.toISOString();
  const names = dateNames(locale);
  const weekdayIndex = (shifted.getUTCDay() + 6) % 7;
  const hours = shifted.getUTCHours();
  const hours12 = hours % 12 || 12;
  return pattern.replace(DATE_TOKENS, (token: string) => {
    switch (token) {
      case "yyyy":
        return String(shifted.getUTCFullYear());
      case "yy":
        return String(shifted.getUTCFullYear()).slice(-2);
      case "MMMM":
        return names.monthsLong[shifted.getUTCMonth()]!;
      case "MMM":
        return names.monthsShort[shifted.getUTCMonth()]!;
      case "MM":
        return String(shifted.getUTCMonth() + 1).padStart(2, "0");
      case "M":
        return String(shifted.getUTCMonth() + 1);
      case "EEEE":
        return names.weekdaysLong[weekdayIndex]!;
      case "E":
        return names.weekdaysShort[weekdayIndex]!;
      case "dd":
        return String(shifted.getUTCDate()).padStart(2, "0");
      case "d":
        return String(shifted.getUTCDate());
      case "HH":
        return String(hours).padStart(2, "0");
      case "H":
        return String(hours);
      case "hh":
        return String(hours12).padStart(2, "0");
      case "h":
        return String(hours12);
      case "mm":
        return String(shifted.getUTCMinutes()).padStart(2, "0");
      case "ss":
        return String(shifted.getUTCSeconds()).padStart(2, "0");
      case "a":
        return hours < 12 ? "AM" : "PM";
      default:
        return token;
    }
  });
}

export function executePluralize(value: unknown, forms: Record<string, unknown>, locale: string = DEFAULT_LOCALE): string {
  const num = parseNumericValue(value);
  let category: string;
  if (num === 0 && forms["zero"] !== undefined) category = "zero";
  else if (num === 1 && forms["one"] !== undefined) category = "one";
  else if (num === 2 && forms["two"] !== undefined) category = "two";
  else if (!Number.isFinite(num)) category = "other";
  else category = new Intl.PluralRules(locale).select(num);
  return String(forms[category] ?? forms["other"] ?? "");
}
