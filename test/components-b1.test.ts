import { describe, expect, it } from "vitest";
import registrySource from "../client/components/registry.ts?raw";
import { RENDERED_COMPONENTS } from "../shared/protocol/capabilities";
import { BASIC_COMPONENTS } from "../shared/a2ui/spec";
import { dateAllowed, modeOf, monthGrid, parseBound, parseValue, shiftMonth, valueAllowed, writeValue } from "../client/components/datetime-value";
import catalog from "../shared/a2ui/schemas/basic_catalog.json";
import { FALLBACK_ICON, ICON_NAMES, lucideNameFor, svgFromPath } from "../client/components/icon-map";
import { checkMediaUrl } from "../client/components/media-url";
import { buttonStep, displayValue, nudge, ratioOf, snap, stepSize, valueAt } from "../client/components/slider-math";

// The registry imports React Native, which Node cannot load; read its table from the source.
const RENDERED_TYPES = [...registrySource.matchAll(/^\s{2}([A-Z][A-Za-z]+): [A-Za-z]+Component,$/gm)].map((match) => match[1]!);

describe("component registry", () => {
  it("draws every basic catalog component and the server list matches", () => {
    expect([...RENDERED_TYPES].sort()).toEqual([...BASIC_COMPONENTS].sort());
    expect([...RENDERED_COMPONENTS].sort()).toEqual([...BASIC_COMPONENTS].sort());
  });
});

describe("icon map", () => {
  it("covers the whole catalog enum and never throws on unknown names", () => {
    const enumNames = catalog.components.Icon.properties.name.oneOf[0]!.enum as string[];
    expect(Object.keys(ICON_NAMES).sort()).toEqual([...enumNames].sort());
    expect(lucideNameFor("nope")).toBe(FALLBACK_ICON);
    expect(lucideNameFor(undefined)).toBe(FALLBACK_ICON);
    expect(lucideNameFor("constructor")).toBe(FALLBACK_ICON);
    expect(lucideNameFor("accountCircle")).toBe("CircleUser");
  });
  it("builds SVG only from plain path data", () => {
    expect(svgFromPath("M12 2L2 22h20Z", "#ff0000")).toContain('d="M12 2L2 22h20Z"');
    expect(svgFromPath('M0 0"/><script>', "#fff")).toBeNull();
    expect(svgFromPath("M0 0 <x>", "#fff")).toBeNull();
    expect(svgFromPath("", "#fff")).toBeNull();
    expect(svgFromPath("M0 0", 'red" onload="x')).toContain('fill="currentColor"');
  });
});

describe("media urls", () => {
  it("allows http(s) and, for images, data images", () => {
    expect(checkMediaUrl(" https://example.com/a.png ")).toEqual({ ok: true, url: "https://example.com/a.png" });
    expect(checkMediaUrl("data:image/png;base64,AAAA", { allowData: true }).ok).toBe(true);
    expect(checkMediaUrl("data:image/png;base64,AAAA").ok).toBe(false);
    expect(checkMediaUrl("data:text/html;base64,AAAA", { allowData: true }).ok).toBe(false);
  });
  it("rejects other schemes, hidden schemes and relative URLs", () => {
    for (const url of ["javascript:alert(1)", "file:///x", "content://x", "blob:x", "ftp://x", "ht\ttps://x", "//host/x", "/x.png", "https:host", "", null]) {
      expect(checkMediaUrl(url).ok, String(url)).toBe(false);
    }
  });
});

describe("slider math", () => {
  const free = { min: 0, max: 10 };
  it("snaps to the catalog steps and to a round grid without steps", () => {
    expect(snap(3.3, { min: 0, max: 10, steps: 5 })).toBe(4);
    expect(snap(7.318, free)).toBe(7.3);
    expect(snap(-4, free)).toBe(0);
    expect(snap(99, free)).toBe(10);
    expect(snap(0.37, { min: 0, max: 1 })).toBe(0.37);
    expect(snap(5, { min: 5, max: 5 })).toBe(5);
  });
  it("maps finger positions to values", () => {
    expect(valueAt(16, 216, 16, { min: 0, max: 100 })).toBe(0);
    expect(valueAt(200, 216, 16, { min: 0, max: 100 })).toBe(100);
    expect(valueAt(108, 216, 16, { min: 0, max: 100 })).toBe(50);
    expect(valueAt(-50, 216, 16, { min: 0, max: 100 })).toBe(0);
    expect(valueAt(50, 0, 16, { min: 0, max: 100 })).toBe(0);
  });
  it("nudges without floating-point noise and never sticks", () => {
    expect(nudge(0.1, 1, { min: 0, max: 1 })).toBe(0.15);
    expect(nudge(0, -1, free)).toBe(0);
    expect(nudge(10, 1, free)).toBe(10);
    expect(nudge(50, 1, { min: 0, max: 100 })).toBe(55);
    expect(nudge(0, 1, { min: 0, max: 3, steps: 3 })).toBe(1);
    expect(buttonStep({ min: 0, max: 10 })).toBe(0.5);
    expect(stepSize({ min: 0, max: 100 })).toBe(1);
    expect(ratioOf(25, { min: 0, max: 100 })).toBe(0.25);
    expect(displayValue(0.1 + 0.2)).toBe("0.3");
  });
});

describe("DateTimeInput values", () => {
  it("picks the mode from the enable flags", () => {
    expect(modeOf(true, true)).toBe("datetime");
    expect(modeOf(true, false)).toBe("date");
    expect(modeOf(false, true)).toBe("time");
    expect(modeOf(undefined, undefined)).toBe("date");
  });
  it("writes ISO strings and keeps the shape of the previous value", () => {
    const date = { year: 2026, month: 5, day: 1 };
    const time = { hour: 9, minute: 5, second: 0 };
    expect(writeValue("date", date, null, null)).toBe("2026-05-01");
    expect(writeValue("time", null, time, null)).toBe("09:05:00");
    expect(writeValue("datetime", date, time, null)).toBe("2026-05-01T09:05:00");
    expect(writeValue("datetime", date, time, parseValue("2026-01-01T10:00:00Z"))).toBe("2026-05-01T09:05:00Z");
    expect(writeValue("datetime", date, time, parseValue("2026-01-01T10:00+02:00"))).toBe("2026-05-01T09:05+02:00");
    expect(writeValue("time", null, time, parseValue("10:00"))).toBe("09:05");
    expect(writeValue("datetime", null, time, null)).toBe("");
  });
  it("parses values and bounds leniently", () => {
    expect(parseValue("2026-05-01")?.date).toEqual({ year: 2026, month: 5, day: 1 });
    expect(parseValue("14:30")?.time).toEqual({ hour: 14, minute: 30, second: 0 });
    expect(parseValue("2026-05-01T14:30:15+09:00")).toMatchObject({ zone: "+09:00", seconds: true });
    expect(parseValue("2026-02-30")).toBeNull();
    expect(parseValue("")).toBeNull();
    expect(parseBound("nonsense")).toBeNull();
  });
  it("honours min and max", () => {
    const min = parseBound("2026-05-10");
    const max = parseBound("2026-05-20T17:30:00");
    expect(dateAllowed({ year: 2026, month: 5, day: 9 }, min, max)).toBe(false);
    expect(dateAllowed({ year: 2026, month: 5, day: 10 }, min, max)).toBe(true);
    expect(dateAllowed({ year: 2026, month: 5, day: 21 }, min, max)).toBe(false);
    const day = { year: 2026, month: 5, day: 20 };
    expect(valueAllowed("datetime", day, { hour: 17, minute: 30, second: 0 }, min, max)).toBe(true);
    expect(valueAllowed("datetime", day, { hour: 17, minute: 31, second: 0 }, min, max)).toBe(false);
    expect(valueAllowed("datetime", { year: 2026, month: 5, day: 15 }, { hour: 23, minute: 0, second: 0 }, min, max)).toBe(true);
    const businessHours = [parseBound("09:00:00"), parseBound("17:00:00")] as const;
    expect(valueAllowed("time", null, { hour: 8, minute: 59, second: 0 }, ...businessHours)).toBe(false);
    expect(valueAllowed("datetime", day, { hour: 8, minute: 0, second: 0 }, ...businessHours)).toBe(false);
    expect(valueAllowed("time", null, { hour: 12, minute: 0, second: 0 }, ...businessHours)).toBe(true);
  });
  it("lays out a month, Sunday first", () => {
    const weeks = monthGrid(2026, 5);
    expect(weeks[0]).toEqual([null, null, null, null, null, 1, 2]);
    expect(weeks.flat().filter((cell) => cell !== null)).toHaveLength(31);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 3, -12)).toEqual({ year: 2025, month: 3 });
  });
});
