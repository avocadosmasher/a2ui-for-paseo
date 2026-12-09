/**
 * Basic catalog `formatNumber` and `formatCurrency`.
 *
 * The output is always en-US, computed without `Intl`. Hermes (the engine of the phone app)
 * ships a partial `Intl`, and the daemon runs Node, so a call to `Intl.NumberFormat` could
 * give different text on the two. Pinning the locale and doing the arithmetic on decimal
 * digits gives the same text everywhere. Rounding is half away from zero on the shortest
 * decimal representation of the number, which is what ICU (and so `Intl.NumberFormat`) does:
 * 1.005 with 2 decimals gives "1.01".
 */
import { toBoolean, toNumericValue } from "../eval/coerce";
import { ExpressionError } from "../eval/errors";
import type { A2uiFunction } from "./types";

const MAX_DECIMALS = 20;
const NBSP = " ";

interface DecimalText {
  negative: boolean;
  integer: string;
  fraction: string;
}

/** Splits |n| into decimal digit strings using the shortest round-trip representation. */
function decimalText(n: number): DecimalText {
  const negative = n < 0 || Object.is(n, -0);
  const [mantissa = "0", exponentText = "0"] = Math.abs(n).toExponential().split("e");
  const digits = mantissa.replace(".", "");
  const integerLength = Number(exponentText) + 1;
  if (integerLength <= 0) return { negative, integer: "0", fraction: "0".repeat(-integerLength) + digits };
  if (integerLength >= digits.length) return { negative, integer: digits + "0".repeat(integerLength - digits.length), fraction: "" };
  return { negative, integer: digits.slice(0, integerLength), fraction: digits.slice(integerLength) };
}

/** Adds one to a string of decimal digits. */
function increment(digits: string): string {
  const out = digits.split("");
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (out[i] === "9") out[i] = "0";
    else {
      out[i] = String(Number(out[i]) + 1);
      return out.join("");
    }
  }
  return `1${out.join("")}`;
}

function group(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+$)/g, ",");
}

interface NumberStyle {
  minFraction: number;
  maxFraction: number;
  grouping: boolean;
}

/** The number as en-US text without sign, and whether it is negative. */
function layout(n: number, style: NumberStyle): { negative: boolean; body: string } {
  const { negative, integer, fraction } = decimalText(n);
  let whole = integer;
  let part = fraction;
  if (part.length > style.maxFraction) {
    const roundUp = part.charCodeAt(style.maxFraction) >= 0x35;
    part = part.slice(0, style.maxFraction);
    if (roundUp) {
      const total = increment(whole + part);
      whole = total.slice(0, total.length - part.length);
      part = total.slice(total.length - part.length);
    }
  }
  while (part.length > style.minFraction && part.endsWith("0")) part = part.slice(0, -1);
  while (part.length < style.minFraction) part += "0";
  const text = style.grouping ? group(whole) : whole;
  return { negative, body: part ? `${text}.${part}` : text };
}

/** `decimals` argument: a whole number of fraction digits, or undefined when not given. */
function decimalsArg(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  // Only `value` accepts numeric strings (text fields); the other arguments stay strictly typed.
  if (typeof value !== "number") throw new ExpressionError("decimals must be a number");
  const number = value;
  if (!Number.isFinite(number)) return undefined;
  return Math.min(MAX_DECIMALS, Math.max(0, Math.floor(number)));
}

function groupingArg(value: unknown): boolean {
  return value === undefined || value === null ? true : toBoolean(value);
}

export function formatNumberText(value: unknown, decimals: unknown, grouping: unknown): string {
  const n = toNumericValue(value);
  if (Number.isNaN(n)) return "";
  const places = decimalsArg(decimals);
  const { negative, body } = layout(n, {
    minFraction: places ?? 0,
    maxFraction: places ?? 3,
    grouping: groupingArg(grouping),
  });
  return `${negative ? "-" : ""}${body}`;
}

export const formatNumber: A2uiFunction = {
  name: "formatNumber",
  returnType: "string",
  execute({ value, decimals, grouping }) {
    return formatNumberText(value, decimals, grouping);
  },
};

// en-US currency symbols (CLDR). Currencies not listed are shown as their ISO code.
const SYMBOLS: Record<string, string> = {
  AUD: "A$",
  BRL: "R$",
  CAD: "CA$",
  CNY: "CN¥",
  EUR: "€",
  GBP: "£",
  HKD: "HK$",
  ILS: "₪",
  INR: "₹",
  JPY: "¥",
  KRW: "₩",
  MXN: "MX$",
  NZD: "NZ$",
  PHP: "₱",
  TWD: "NT$",
  USD: "$",
  VND: "₫",
  XAF: "FCFA",
  XCD: "EC$",
  XOF: "F CFA",
  XPF: "CFPF",
};
// ISO 4217 minor units other than 2.
const ZERO_DIGIT = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE_DIGIT = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

export function formatCurrencyText(value: unknown, currency: unknown, decimals: unknown, grouping: unknown): string {
  const code = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  if (!code) throw new ExpressionError("formatCurrency needs args.currency, an ISO 4217 code such as \"USD\"");
  const n = toNumericValue(value);
  if (Number.isNaN(n)) return "";
  // Catalog: decimals "Defaults to 0 or 2 depending on locale"; guide: currency-style
  // formatting of the platform, which uses the currency's ISO 4217 minor unit (KRW, JPY: 0).
  // The reference always uses 2; see ARCHITECTURE.md, "Deliberate differences".
  const defaultDigits = ZERO_DIGIT.has(code) ? 0 : THREE_DIGIT.has(code) ? 3 : 2;
  const places = decimalsArg(decimals) ?? defaultDigits;
  const { negative, body } = layout(n, { minFraction: places, maxFraction: places, grouping: groupingArg(grouping) });
  const symbol = SYMBOLS[code];
  return `${negative ? "-" : ""}${symbol ?? `${code}${NBSP}`}${body}`;
}

export const formatCurrency: A2uiFunction = {
  name: "formatCurrency",
  returnType: "string",
  execute({ value, currency, decimals, grouping }) {
    return formatCurrencyText(value, currency, decimals, grouping);
  },
};
