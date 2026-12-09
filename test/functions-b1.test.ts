import { describe, expect, it } from "vitest";
import { ExpressionError } from "../shared/eval/errors";
import { callFunction, createScope } from "../shared/eval/evaluate";
import { BASIC_FUNCTIONS } from "../shared/a2ui/spec";
import { formatDateText } from "../shared/functions/format-date";
import { analyzeRegex } from "../shared/functions/regex-dialect";
import { checkExternalUrl, setUrlOpener } from "../shared/functions/open-url";
import { FUNCTIONS, missingBasicFunctions } from "../shared/functions/registry";
import type { JsonValue } from "../shared/model/json";

function run(name: string, args: Record<string, unknown>, options: { userActivated?: boolean; data?: JsonValue } = {}) {
  const scope = createScope(options.data ?? {}, FUNCTIONS, { userActivated: options.userActivated });
  return callFunction({ "@call": name, args } as never, scope);
}

describe("registry", () => {
  it("implements every basic catalog function", () => {
    expect(missingBasicFunctions()).toEqual([]);
    expect(BASIC_FUNCTIONS.every((name) => FUNCTIONS.has(name))).toBe(true);
  });
});

describe("regex", () => {
  const regex = (pattern: string, value: unknown) => run("regex", { pattern, value });
  it("searches, is case sensitive and ASCII-only for \\d \\w", () => {
    expect(regex("b+", "abbc")).toEqual({ valid: true });
    // A failing validator also carries the reference's default message (a rule message replaces it).
    expect(regex("^abc$", "ABC")).toEqual({ valid: false, message: "Value does not match required pattern." });
    expect(regex("^\\d+$", "١٢٣")).toMatchObject({ valid: false });
    expect(regex("^\\w+$", "café")).toMatchObject({ valid: false });
    expect(regex("^abc$", "abc\n")).toMatchObject({ valid: false });
  });
  it("treats null as an empty string and numbers as text", () => {
    expect(regex("^$", null)).toEqual({ valid: true });
    expect(regex("^\\d+$", 42)).toEqual({ valid: true });
  });
  it("rejects unsupported syntax with an actionable message", () => {
    for (const pattern of ["(a)\\1", "(?<=a)b", "(?<n>a)", "(?i)a", "\\p{L}", "[a-", "a{2,1}", "\\k<n>", "(?:a", "a)"]) {
      expect(() => regex(pattern, "a"), pattern).toThrow(/UNSUPPORTED_SYNTAX/);
    }
  });
  it("rejects catastrophic patterns", () => {
    expect(() => regex("(a+)+$", "aaa")).toThrow(/NESTED_QUANTIFIER/);
    expect(() => regex("(a|aa)+$", "aaa")).toThrow(/OVERLAPPING_ALTERNATION/);
    expect(() => regex("(.*a){5}", "a")).toThrow(/NESTED_QUANTIFIER/);
    expect(() => regex("a*a*b", "a")).toThrow(/ADJACENT_OVERLAP/);
    expect(() => regex("(a{1,500}){1,500}b", "a")).toThrow(/EXCESSIVE_REPETITION/);
  });
  it("accepts typical form patterns", () => {
    for (const pattern of ["^[A-Z]{2}\\d{4}$", "^\\+?\\d[\\d ]{6,14}$", "^(?:\\d{3}-)?\\d{4}$", "^[^@\\s]+@[^@\\s]+$", "^#[0-9a-fA-F]{6}$"]) {
      expect(analyzeRegex(pattern).ok, pattern).toBe(true);
    }
    expect(regex("^#[0-9a-fA-F]{6}$", "#00ffAA")).toEqual({ valid: true });
  });
  it("does not hang on a hostile value for an accepted pattern", () => {
    const started = Date.now();
    expect(regex("^(?:[a-z]\\d)+!$", "a1".repeat(2000) + "?")).toMatchObject({ valid: false });
    expect(Date.now() - started).toBeLessThan(1000);
  });
  it("tells the agent which pattern failed when the surface is validated", () => {
    expect(FUNCTIONS.get("regex")!.checkArgs!({ value: "x", pattern: "(a+)+$" })).toMatch(/NESTED_QUANTIFIER/);
    expect(FUNCTIONS.get("regex")!.checkArgs!({ value: "x", pattern: "^a$" })).toBeNull();
  });
});

describe("formatNumber", () => {
  const fmt = (value: unknown, decimals?: unknown, grouping?: unknown) => run("formatNumber", { value, decimals, grouping });
  it("groups and rounds like en-US ICU", () => {
    expect(fmt(1234567.891)).toBe("1,234,567.891");
    expect(fmt(1234.5678)).toBe("1,234.568");
    expect(fmt(1234.567, 2)).toBe("1,234.57");
    expect(fmt(1.005, 2)).toBe("1.01");
    expect(fmt(2.5, 0)).toBe("3");
    expect(fmt(-2.5, 0)).toBe("-3");
    expect(fmt(999.999, 2)).toBe("1,000.00");
    expect(fmt(0.000001234, 8)).toBe("0.00000123");
    expect(fmt(5, 2)).toBe("5.00");
    expect(fmt(1e21, 0)).toBe("1,000,000,000,000,000,000,000");
    expect(fmt(1234, 0, false)).toBe("1234");
  });
  it("reads numeric strings and returns empty for non-numbers", () => {
    expect(fmt("1234.5", 1)).toBe("1,234.5");
    expect(fmt("abc")).toBe("");
    expect(fmt(null)).toBe("");
    expect(fmt(Number.POSITIVE_INFINITY)).toBe("");
  });
  it("coerces a validation result in grouping", () => {
    expect(fmt(1234, 0, { valid: false })).toBe("1234");
  });
});

describe("formatCurrency", () => {
  const fmt = (value: unknown, currency: unknown, decimals?: unknown) => run("formatCurrency", { value, currency, decimals });
  it("uses en-US symbols and currency minor units", () => {
    expect(fmt(1234.5, "USD")).toBe("$1,234.50");
    expect(fmt(-5, "usd")).toBe("-$5.00");
    expect(fmt(1234.5, "EUR")).toBe("€1,234.50");
    expect(fmt(1234.5, "JPY")).toBe("¥1,235");
    expect(fmt(1234.5, "KRW")).toBe("₩1,235");
    expect(fmt(1.5, "KWD")).toBe("KWD 1.500");
    expect(fmt(10, "CHF", 0)).toBe("CHF 10");
  });
  it("needs a currency", () => {
    expect(() => fmt(1, "")).toThrow(ExpressionError);
    expect(fmt("x", "USD")).toBe("");
  });
});

describe("formatDate", () => {
  const fmt = (value: unknown, format: string) => formatDateText(value, format);
  it("expands the catalog tokens", () => {
    const v = "2026-01-16T14:05:09Z";
    expect(fmt(v, "yyyy-MM-dd")).toBe("2026-01-16");
    expect(fmt(v, "yy")).toBe("26");
    expect(fmt(v, "MMM dd, yyyy")).toBe("Jan 16, 2026");
    expect(fmt(v, "EEEE, d MMMM")).toBe("Friday, 16 January");
    expect(fmt(v, "E")).toBe("Fri");
    expect(fmt(v, "HH:mm:ss")).toBe("14:05:09");
    expect(fmt(v, "h:mm a")).toBe("2:05 PM");
    expect(fmt("2026-01-16T00:30:00Z", "hh:mm a")).toBe("12:30 AM");
    expect(fmt("2026-01-16T12:00:00Z", "h a")).toBe("12 PM");
  });
  it("supports TR35 quoting and treats Y like y", () => {
    expect(fmt("2026-01-16T14:05:00Z", "'Date:' yyyy 'at' HH''mm")).toBe("Date: 2026 at 14'05");
    expect(fmt("2026-01-16T14:05:00Z", "E MMM d, YYYY h:mm a")).toBe("Fri Jan 16, 2026 2:05 PM");
  });
  it("keeps the written wall clock and rejects impossible dates", () => {
    expect(fmt("2026-09-04T23:30:00-05:00", "yyyy-MM-dd HH:mm")).toBe("2026-09-04 23:30");
    expect(fmt("2026-09-04T23:30:00", "HH:mm")).toBe("23:30");
    expect(fmt("2026-02-30", "yyyy-MM-dd")).toBe("");
    expect(fmt("2026-13-01", "yyyy-MM-dd")).toBe("");
    expect(fmt("2024-02-29", "d MMM")).toBe("29 Feb");
    expect(fmt("2025-02-29", "d MMM")).toBe("");
    expect(fmt("not a date", "yyyy")).toBe("");
    expect(fmt(null, "yyyy")).toBe("");
  });
  it("ISO normalises to UTC", () => {
    expect(fmt("2026-08-26T12:00:00+02:00", "ISO")).toBe("2026-08-26T10:00:00.000Z");
    expect(fmt("2026-08-26", "ISO")).toBe("2026-08-26T00:00:00.000Z");
  });
  it("formats a time of day", () => {
    expect(fmt("14:30:00", "h:mm a")).toBe("2:30 PM");
  });
  it("weekday is right across leap years and centuries", () => {
    expect(fmt("2000-02-29", "EEEE")).toBe("Tuesday");
    expect(fmt("1999-12-31", "EEEE")).toBe("Friday");
    expect(fmt("2100-03-01", "EEEE")).toBe("Monday");
  });
});

describe("pluralize", () => {
  const plural = (value: unknown, forms: Record<string, unknown>) => run("pluralize", { value, ...forms });
  it("uses explicit zero/one/two and en-US categories", () => {
    expect(plural(0, { zero: "none", one: "1 item", other: "items" })).toBe("none");
    expect(plural(0, { one: "1 item", other: "items" })).toBe("items");
    expect(plural(1, { one: "1 item", other: "items" })).toBe("1 item");
    expect(plural(2, { two: "a pair", other: "items" })).toBe("a pair");
    expect(plural(2, { one: "1 item", other: "items" })).toBe("items");
    expect(plural(1.5, { one: "1 item", other: "items" })).toBe("items");
    expect(plural(0, { zero: "", other: "x" })).toBe("");
  });
  it("falls back to other for missing or unreadable counts", () => {
    expect(plural(1, { other: "items" })).toBe("items");
    expect(plural("abc", { one: "1", other: "many" })).toBe("many");
    expect(plural(null, { one: "1", other: "many" })).toBe("many");
  });
});

describe("openUrl", () => {
  it("checks the scheme allow-list", () => {
    for (const url of ["https://example.com/a?b=1", "http://example.com"]) {
      expect(checkExternalUrl(url).ok, url).toBe(true);
    }
    for (const url of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,x",
      "file:///etc/passwd",
      "ftp://x",
      "//evil.com",
      "/relative",
      "https:evil.com",
      "https://user:pw@host/",
      "https://ho st/",
      "",
      "mailto:",
      // The basic catalog guide allows http and https only (the reference also opens these two).
      "mailto:a@b.co",
      "tel:+8210123",
    ]) {
      expect(checkExternalUrl(url).ok, url).toBe(false);
    }
  });
  it("refuses to run without a user gesture, even with a valid URL", () => {
    expect(() => run("openUrl", { url: "https://example.com" })).toThrow(/user action/);
  });
  it("opens through the installed opener only when activated", () => {
    const opened: string[] = [];
    setUrlOpener((url) => opened.push(url));
    try {
      expect(run("openUrl", { url: " https://example.com/x " }, { userActivated: true })).toBeNull();
      expect(opened).toEqual(["https://example.com/x"]);
      expect(() => run("openUrl", { url: "javascript:alert(1)" }, { userActivated: true })).toThrow(ExpressionError);
      expect(opened).toHaveLength(1);
    } finally {
      setUrlOpener(null);
    }
  });
  it("is blocked inside formatString templates while a form is drawn", () => {
    expect(() => run("formatString", { value: "${openUrl(url: 'https://example.com')}" })).toThrow(/user action/);
  });
});
