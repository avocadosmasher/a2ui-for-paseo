/**
 * Review: basic catalog functions compared with the official reference implementation
 * (`./reference/web-core-functions.ts`, copied from web_core at the vendored commit) on
 * inputs the conformance cases do not pin. A sweep over about 20,000 input combinations found
 * agreement on rounding, grouping, negative zero, 12-hour clock, leap days and plural
 * categories; the groups below are where the two differ.
 */
import { describe, expect, it } from "vitest";
import { callFunction, createScope } from "../../shared/eval/evaluate";
import { FUNCTIONS } from "../../shared/functions/registry";
import * as reference from "./reference/web-core-functions";

const plugin = (name: string, args: Record<string, unknown>) => callFunction({ "@call": name, args } as never, createScope({}, FUNCTIONS));
const valid = (value: unknown) => (value as { valid: boolean }).valid;

describe("agreement with the reference (checked, no finding)", () => {
  it("formatNumber: rounding, grouping and default precision", () => {
    for (const n of [0, -0, 0.5, -0.5, 1.005, 2.5, -2.5, 0.125, 1234.5678, 1e21, 1e-7, 999.9995, 0.1 + 0.2, 9007199254740993]) {
      for (const decimals of [undefined, 0, 1, 2, 3, 5, 20]) {
        expect(plugin("formatNumber", { value: n, decimals }), `${n}/${decimals}`).toBe(reference.executeFormatNumber(n, decimals));
      }
    }
  });
  it("formatCurrency with two-decimal currencies, formatDate catalog tokens, pluralize", () => {
    for (const code of ["USD", "EUR", "GBP", "CAD", "CNY", "INR", "CHF", "TWD"]) {
      for (const n of [0, 1234.5, -5, 0.005, 1e9]) expect(plugin("formatCurrency", { value: n, currency: code }), code).toBe(reference.executeFormatCurrency(n, code));
    }
    for (const value of ["2026-01-16T14:05:09Z", "2026-01-16", "2026-01-16T00:30:00+09:00", "2024-02-29T23:59:59Z", "2026-02-30"]) {
      for (const format of ["yyyy-MM-dd", "yy", "M/d/yyyy", "MMM dd, yyyy", "MMMM", "EEEE, d MMMM", "E", "HH:mm:ss", "h:mm a", "hh a", "H", "ISO"]) {
        expect(plugin("formatDate", { value, format }), `${value} ${format}`).toBe(reference.executeFormatDate(value, format));
      }
    }
    for (const n of [0, 1, 2, 1.5, 5, "1", "x", null]) {
      const forms = { zero: "Z", one: "O", two: "T", few: "F", many: "M", other: "X" };
      expect(plugin("pluralize", { value: n, ...forms }), String(n)).toBe(reference.executePluralize(n, forms));
    }
  });
});

/**
 * Documented, intentional deviations from the reference implementation (decided after the
 * review; see ARCHITECTURE.md, "Deliberate differences from the reference"). The spec and
 * the catalog text come first, the official conformance cases second, the reference third;
 * in each case below the first two do not require the reference's behaviour. Each test pins
 * both sides, so it fails if either the plugin or the oracle changes.
 * The verifier's original assertion was `expect(plugin).toBe(reference)` in all three.
 */
describe("A-9 documented deviations from the reference implementation", () => {
  it("[deviation] formatCurrency default precision for KRW and JPY follows ISO 4217", () => {
    // Catalog (`formatCurrency.args.decimals`): "Defaults to 0 or 2 depending on locale."
    // Guide: currency-style formatting of the platform, which gives won and yen no decimals.
    // Reference: `decimals = 2` for every currency ("₩1,234.50"), which contradicts both.
    expect(plugin("formatCurrency", { value: 1234.5, currency: "KRW" })).toBe("₩1,235");
    expect(plugin("formatCurrency", { value: 1234.5, currency: "JPY" })).toBe("¥1,235");
    expect(reference.executeFormatCurrency(1234.5, "KRW")).toBe("₩1,234.50");
    // An explicit `decimals` is honoured on both sides.
    expect(plugin("formatCurrency", { value: 1234.5, currency: "KRW", decimals: 2 })).toBe(reference.executeFormatCurrency(1234.5, "KRW", 2));
  });
  it("[deviation] length counts what the user sees: digits of a number, one per emoji", () => {
    // Catalog: "Checks string length constraints"; the spec names no unit and no conversion
    // for a number here. The spec's own length limits (`regex`) are in code points, and its
    // "Type conversion" turns a number into its standard string form.
    // Reference: `.length` of strings and arrays only (UTF-16 units), 0 for a number, so
    // 12345 in a number field fails "at least 5" and two emoji fail "at most 2".
    expect(valid(plugin("length", { value: 12345, min: 5 }))).toBe(true);
    expect(reference.validateLength(12345, 5).valid).toBe(false);
    expect(valid(plugin("length", { value: "😀😀", max: 2 }))).toBe(true);
    expect(reference.validateLength("😀😀", undefined, 2).valid).toBe(false);
    // Plain text and arrays agree.
    expect(valid(plugin("length", { value: "hello", min: 3, max: 10 }))).toBe(reference.validateLength("hello", 3, 10).valid);
    expect(valid(plugin("length", { value: ["a"], min: 2 }))).toBe(reference.validateLength(["a"], 2).valid);
  });
  it("[deviation] email follows the guide's pattern, so internationalised addresses pass", () => {
    // Guide: "a standard email regex pattern (e.g., /^[^\s@]+@[^\s@]+\.[^\s@]+$/)"; the
    // official cases add only that a one-character top-level domain is invalid.
    // Reference: ASCII letters, digits and ._%+- only, letters-only TLD; it rejects
    // "사용자@도메인.한국" and the two addresses below.
    expect(valid(plugin("email", { value: "a@b.c0m" }))).toBe(true);
    expect(reference.validateEmail("a@b.c0m").valid).toBe(false);
    expect(valid(plugin("email", { value: "é@b.co" }))).toBe(true);
    expect(reference.validateEmail("é@b.co").valid).toBe(false);
    expect(valid(plugin("email", { value: "사용자@도메인.한국" }))).toBe(true);
    // Everything the official cases pin agrees.
    for (const address of ["user@example.com", "invalid-email", "test@test.c", "a@b", "a b@c.de", ""]) {
      expect(valid(plugin("email", { value: address })), address).toBe(reference.validateEmail(address).valid);
    }
  });
  it("validators return the reference's default message and code (conformance: validation_result.yaml)", () => {
    expect(plugin("email", { value: "bad" })).toMatchObject({ code: "INVALID_EMAIL", message: reference.validateEmail("bad").message });
    expect(plugin("required", { value: "" })).toMatchObject({ message: reference.validateRequired("").message });
  });
  it("numeric and formatNumber on a boolean", () => {
    expect(valid(plugin("numeric", { value: true }))).toBe(reference.validateNumeric(true).valid);
    expect(plugin("formatNumber", { value: true })).toBe(reference.executeFormatNumber(true));
  });
});
