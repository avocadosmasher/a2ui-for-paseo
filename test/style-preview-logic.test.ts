/**
 * The pure decisions of `StylePreview` (`client/components/style-preview-logic.ts`): which
 * colours are drawn, how numbers are clamped, what a missing or invalid value falls back to,
 * and what reaches the text inside.
 */
import { describe, expect, it } from "vitest";
import {
  STYLE_PREVIEW_RANGES,
  clampStyleNumber,
  mergeTextStyle,
  parseStyleColor,
  parseStyleWeight,
  resolvePreviewStyle,
} from "../client/components/style-preview-logic";

describe("a StylePreview colour", () => {
  it("is #RGB or #RRGGBB, read in either letter case and given back as six lower-case digits", () => {
    expect(parseStyleColor("#abc")).toBe("#aabbcc");
    expect(parseStyleColor("#ABC")).toBe("#aabbcc");
    expect(parseStyleColor("#3366CC")).toBe("#3366cc");
    expect(parseStyleColor("#000000")).toBe("#000000");
  });

  it("is nothing else: no names, no functions, no alpha, no CSS text, no other type", () => {
    for (const value of ["red", "rgb(1,2,3)", "#abcd", "#aabbccdd", "#12", "#ggg", "3366cc", " #abc", "#abc ", "#abc;background:url(x)", "", "transparent", "var(--x)", 0x336699, null, undefined, true, ["#abc"], { color: "#abc" }]) {
      expect(parseStyleColor(value), JSON.stringify(value)).toBeNull();
    }
  });
});

describe("a StylePreview number", () => {
  it("has the documented ranges", () => {
    expect(STYLE_PREVIEW_RANGES).toEqual({
      fontSize: { min: 8, max: 48 },
      opacity: { min: 0, max: 1 },
      padding: { min: 0, max: 32 },
      cornerRadius: { min: 0, max: 32 },
      borderWidth: { min: 0, max: 8 },
    });
  });

  it("is clamped into its range", () => {
    expect(clampStyleNumber(20, STYLE_PREVIEW_RANGES.fontSize)).toBe(20);
    expect(clampStyleNumber(2, STYLE_PREVIEW_RANGES.fontSize)).toBe(8);
    expect(clampStyleNumber(1000, STYLE_PREVIEW_RANGES.fontSize)).toBe(48);
    expect(clampStyleNumber(-1, STYLE_PREVIEW_RANGES.opacity)).toBe(0);
    expect(clampStyleNumber(1.5, STYLE_PREVIEW_RANGES.opacity)).toBe(1);
    expect(clampStyleNumber(0.35, STYLE_PREVIEW_RANGES.opacity)).toBe(0.35);
    expect(clampStyleNumber(Number.MAX_VALUE, STYLE_PREVIEW_RANGES.padding)).toBe(32);
  });

  it("is read from a decimal string too (a ChoicePicker writes strings), and from nothing else", () => {
    expect(clampStyleNumber("20", STYLE_PREVIEW_RANGES.fontSize)).toBe(20);
    expect(clampStyleNumber(" 0.5 ", STYLE_PREVIEW_RANGES.opacity)).toBe(0.5);
    expect(clampStyleNumber("-3", STYLE_PREVIEW_RANGES.padding)).toBe(0);
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "", "  ", "12px", "1e3", "0x10", "Infinity", "NaN", null, undefined, true, [12], { value: 12 }]) {
      expect(clampStyleNumber(value, STYLE_PREVIEW_RANGES.fontSize), JSON.stringify(value) ?? String(value)).toBeNull();
    }
  });
});

describe("a StylePreview font weight", () => {
  it("is one of three names", () => {
    expect(parseStyleWeight("regular")).toBe("400");
    expect(parseStyleWeight("medium")).toBe("500");
    expect(parseStyleWeight("bold")).toBe("700");
    for (const value of ["Bold", "heavy", "", " bold", null, undefined, true, ["bold"], { weight: 700 }]) expect(parseStyleWeight(value), String(value)).toBeNull();
  });

  it("is a CSS weight from 100 to 900, drawn as the nearest of the three: up to 450 regular, up to 650 medium, above that bold", () => {
    const cases: [number, string][] = [
      [100, "400"], [300, "400"], [400, "400"], [450, "400"],
      [451, "500"], [500, "500"], [600, "500"], [650, "500"],
      [651, "700"], [700, "700"], [800, "700"], [900, "700"],
    ];
    for (const [weight, drawn] of cases) expect(parseStyleWeight(weight), String(weight)).toBe(drawn);
  });

  it("takes a bound number written as a string (a ChoicePicker writes strings) and draws one outside 100 to 900 at the nearest limit", () => {
    expect(parseStyleWeight("600")).toBe("500");
    expect(parseStyleWeight(" 800 ")).toBe("700");
    expect(parseStyleWeight("400")).toBe("400");
    expect(parseStyleWeight(50)).toBe("400");
    expect(parseStyleWeight(-1)).toBe("400");
    expect(parseStyleWeight(1000)).toBe("700");
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, "700px", "1e3", "0x2bc", "bold 700"]) expect(parseStyleWeight(value), String(value)).toBeNull();
  });

  it("reaches the text inside as the drawn weight", () => {
    expect(resolvePreviewStyle({ fontWeight: 800 }, null).text).toEqual({ fontSize: null, fontWeight: "700", color: null });
    expect(resolvePreviewStyle({ fontWeight: "600" }, null).text).toEqual({ fontSize: null, fontWeight: "500", color: null });
  });
});

describe("the resolved style of a StylePreview", () => {
  it("is the Paseo theme everywhere when nothing is set: no box style and no text style", () => {
    expect(resolvePreviewStyle({}, null)).toEqual({
      box: { backgroundColor: null, borderColor: null, borderWidth: 0, cornerRadius: 0, padding: 0, opacity: 1 },
      text: null,
    });
  });

  it("takes valid values, clamped", () => {
    const resolved = resolvePreviewStyle(
      { fontSize: 60, fontWeight: "bold", color: "#FFF", backgroundColor: "#102030", borderColor: "#abc", borderWidth: 20, cornerRadius: 99, padding: 40, opacity: 2 },
      null,
    );
    expect(resolved).toEqual({
      box: { backgroundColor: "#102030", borderColor: "#aabbcc", borderWidth: 8, cornerRadius: 32, padding: 32, opacity: 1 },
      text: { fontSize: 48, fontWeight: "700", color: "#ffffff" },
    });
  });

  it("falls back to the theme for each invalid or missing value on its own", () => {
    const resolved = resolvePreviewStyle(
      { fontSize: "big", fontWeight: "heavy", color: "red", backgroundColor: null, borderColor: "blue", borderWidth: Number.NaN, cornerRadius: "x", padding: undefined, opacity: "half" },
      null,
    );
    expect(resolved).toEqual({
      box: { backgroundColor: null, borderColor: null, borderWidth: 0, cornerRadius: 0, padding: 0, opacity: 1 },
      text: null,
    });
    // One valid text value is enough for a text style; the others stay the theme's.
    expect(resolvePreviewStyle({ fontSize: 20, color: "nope" }, null).text).toEqual({ fontSize: 20, fontWeight: null, color: null });
  });

  it("draws a border colour without a width one point wide, and a width without a colour in the theme's colour", () => {
    expect(resolvePreviewStyle({ borderColor: "#f00" }, null).box).toMatchObject({ borderColor: "#ff0000", borderWidth: 1 });
    expect(resolvePreviewStyle({ borderWidth: 3 }, null).box).toMatchObject({ borderColor: null, borderWidth: 3 });
    // A width of 0 is a choice, not a missing value.
    expect(resolvePreviewStyle({ borderColor: "#f00", borderWidth: 0 }, null).box).toMatchObject({ borderColor: "#ff0000", borderWidth: 0 });
  });

  it("hands the text style of a preview around it on, value by value", () => {
    const outer = { fontSize: 20, fontWeight: "700" as const, color: "#112233" };
    expect(resolvePreviewStyle({}, outer).text).toEqual(outer);
    expect(resolvePreviewStyle({ color: "#fff" }, outer).text).toEqual({ fontSize: 20, fontWeight: "700", color: "#ffffff" });
    expect(mergeTextStyle(outer, { fontSize: 12, fontWeight: null, color: null })).toEqual({ fontSize: 12, fontWeight: "700", color: "#112233" });
    expect(mergeTextStyle(null, null)).toBeNull();
  });
});
