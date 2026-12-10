/**
 * The pure logic of the trial time pickers (`client/components/time-picker/time-logic.ts`):
 * reading typed times, wrap-around, the 15-minute list, the digit fields, min/max, and the
 * maths of the scroll wheels (index from offset, snap target, fling, mouse wheel steps).
 */
import { describe, expect, it } from "vitest";
import { parseBound } from "../client/components/datetime-value";
import {
  addMinutes,
  fieldInput,
  fitMinute,
  hourHasAllowed,
  LIST_STEP,
  listIndexOf,
  listStep,
  listTimes,
  nearestIndexFor,
  parseTimeText,
  projectedDistance,
  settleDuration,
  snapIndex,
  timeAllowedOn,
  typeDigit,
  wheelIndexAt,
  wheelKey,
  wheelSteps,
  wrap,
} from "../client/components/time-picker/time-logic";

const hm = (hour: number, minute: number) => ({ hour, minute, second: 0 });

describe("wrap", () => {
  it("keeps values inside 0..size-1 in both directions", () => {
    expect(wrap(0, 24)).toBe(0);
    expect(wrap(24, 24)).toBe(0);
    expect(wrap(-1, 24)).toBe(23);
    expect(wrap(-25, 24)).toBe(23);
    expect(wrap(119, 60)).toBe(59);
    expect(wrap(-60, 60)).toBe(0);
  });
});

describe("parseTimeText", () => {
  const cases: [string, [number, number]][] = [
    ["9", [9, 0]],
    ["09", [9, 0]],
    ["0", [0, 0]],
    ["23", [23, 0]],
    ["930", [9, 30]],
    ["0930", [9, 30]],
    ["2130", [21, 30]],
    ["9:30", [9, 30]],
    ["09:30", [9, 30]],
    [" 9:30 ", [9, 30]],
    ["21.30", [21, 30]],
    ["21h30", [21, 30]],
    ["9pm", [21, 0]],
    ["9 PM", [21, 0]],
    ["9:30pm", [21, 30]],
    ["9.30 p.m.", [21, 30]],
    ["12am", [0, 0]],
    ["12:15 am", [0, 15]],
    ["12pm", [12, 0]],
    ["1am", [1, 0]],
    ["오후 9시", [21, 0]],
    ["오후 9시 30분", [21, 30]],
    ["오전 9시", [9, 0]],
    ["오전 12시", [0, 0]],
    ["오후 12시", [12, 0]],
    ["9시 30분", [9, 30]],
    ["9시반", [9, 30]],
    ["오후 9:30", [21, 30]],
    ["21시", [21, 0]],
    ["9：30", [9, 30]],
  ];
  for (const [text, [hour, minute]] of cases) {
    it(`reads ${JSON.stringify(text)} as ${hour}:${minute}`, () => {
      expect(parseTimeText(text)).toEqual(hm(hour, minute));
    });
  }

  const bad = ["", "   ", "abc", "24", "25:00", "24:00", "9:60", "9:3", "12345", "13pm", "0pm", "0am", "오후 13시", "9:30:15:00", "-1", "9 30 40", "pm", "9::30", "1e3", "２５"];
  for (const text of bad) {
    it(`refuses ${JSON.stringify(text)}`, () => {
      expect(parseTimeText(text)).toBeNull();
    });
  }
});

describe("addMinutes", () => {
  it("adds within the day and refuses crossing midnight", () => {
    expect(addMinutes(hm(9, 45), 30)).toEqual(hm(10, 15));
    expect(addMinutes(hm(23, 29), 30)).toEqual(hm(23, 59));
    expect(addMinutes(hm(23, 30), 30)).toBeNull();
    expect(addMinutes(hm(0, 10), -30)).toBeNull();
  });
});

describe("the 15-minute list", () => {
  it("has 96 rows from 00:00 to 23:45", () => {
    const times = listTimes(LIST_STEP);
    expect(times).toHaveLength(96);
    expect(times[0]).toEqual(hm(0, 0));
    expect(times[95]).toEqual(hm(23, 45));
  });

  it("finds the row at or before a time", () => {
    expect(listIndexOf(hm(9, 45), 15)).toBe(39);
    expect(listIndexOf(hm(9, 44), 15)).toBe(38);
    expect(listIndexOf(hm(0, 0), 15)).toBe(0);
  });

  it("steps one row, from between rows to the nearer row in that direction, wrapping at both ends", () => {
    expect(listStep(hm(9, 45), 1, 15)).toEqual(hm(10, 0));
    expect(listStep(hm(9, 45), -1, 15)).toEqual(hm(9, 30));
    expect(listStep(hm(9, 37), 1, 15)).toEqual(hm(9, 45));
    expect(listStep(hm(9, 37), -1, 15)).toEqual(hm(9, 30));
    expect(listStep(hm(23, 45), 1, 15)).toEqual(hm(0, 0));
    expect(listStep(hm(0, 0), -1, 15)).toEqual(hm(23, 45));
  });

  it("skips rows outside min/max and gives null when none is allowed", () => {
    const allowed = (time: { hour: number; minute: number }) => time.hour >= 9 && time.hour < 17;
    expect(listStep(hm(16, 45), 1, 15, allowed)).toEqual(hm(9, 0));
    expect(listStep(hm(9, 0), -1, 15, allowed)).toEqual(hm(16, 45));
    expect(listStep(hm(9, 0), 1, 15, () => false)).toBeNull();
  });
});

describe("digit fields", () => {
  it("typeDigit builds an hour and advances once no other digit can follow", () => {
    expect(typeDigit("", "2", 24)).toEqual({ buffer: "2", value: 2, advance: false });
    expect(typeDigit("2", "3", 24)).toEqual({ buffer: "", value: 23, advance: true });
    expect(typeDigit("", "5", 24)).toEqual({ buffer: "", value: 5, advance: true });
    expect(typeDigit("", "0", 24)).toEqual({ buffer: "0", value: 0, advance: false });
  });

  it("typeDigit starts over when the two digits would be out of range", () => {
    // "2" then "7" is not an hour: the 7 starts a new entry.
    expect(typeDigit("2", "7", 24)).toEqual({ buffer: "", value: 7, advance: true });
    expect(typeDigit("", "6", 60)).toEqual({ buffer: "", value: 6, advance: true });
    expect(typeDigit("4", "5", 60)).toEqual({ buffer: "", value: 45, advance: true });
  });

  it("typeDigit ignores what is not a digit", () => {
    expect(typeDigit("2", "x", 24)).toEqual({ buffer: "2", value: null, advance: false });
  });

  it("fieldInput reads a typed field, marks it complete, and refuses out of range", () => {
    expect(fieldInput("", 24)).toEqual({ digits: "", value: null, complete: false });
    expect(fieldInput("1", 24)).toEqual({ digits: "1", value: 1, complete: false });
    expect(fieldInput("3", 24)).toEqual({ digits: "3", value: 3, complete: true });
    expect(fieldInput("21", 24)).toEqual({ digits: "21", value: 21, complete: true });
    expect(fieldInput("27", 24)).toEqual({ digits: "27", value: null, complete: true });
    expect(fieldInput("5a9", 60)).toEqual({ digits: "59", value: 59, complete: true });
    expect(fieldInput("123", 60)).toEqual({ digits: "12", value: 12, complete: true });
  });
});

describe("min/max", () => {
  const min = parseBound("09:00");
  const max = parseBound("17:30");

  it("timeAllowedOn follows valueAllowed for times", () => {
    expect(timeAllowedOn("time", null, hm(9, 0), min, max)).toBe(true);
    expect(timeAllowedOn("time", null, hm(8, 59), min, max)).toBe(false);
    expect(timeAllowedOn("time", null, hm(17, 31), min, max)).toBe(false);
  });

  it("a date-time bound limits only its own day", () => {
    const from = parseBound("2026-05-01T10:00:00");
    expect(timeAllowedOn("datetime", { year: 2026, month: 5, day: 1 }, hm(9, 0), from, null)).toBe(false);
    expect(timeAllowedOn("datetime", { year: 2026, month: 5, day: 2 }, hm(9, 0), from, null)).toBe(true);
  });

  it("does not grey every time when the date itself is out of range (the date is what is wrong)", () => {
    const from = parseBound("2026-05-01");
    expect(timeAllowedOn("datetime", { year: 2026, month: 4, day: 30 }, hm(9, 0), from, null)).toBe(true);
  });

  it("hourHasAllowed is true when any minute of the hour is allowed", () => {
    const allowed = (time: { hour: number; minute: number }) => timeAllowedOn("time", null, { ...time, second: 0 }, min, max);
    expect(hourHasAllowed(8, allowed)).toBe(false);
    expect(hourHasAllowed(9, allowed)).toBe(true);
    expect(hourHasAllowed(17, allowed)).toBe(true);
    expect(hourHasAllowed(18, allowed)).toBe(false);
  });
});

describe("fitMinute", () => {
  const allowed = (time: { hour: number; minute: number }) => time.hour * 60 + time.minute >= 9 * 60 + 30 && time.hour * 60 + time.minute <= 17 * 60 + 10;
  it("keeps an allowed minute and otherwise takes the nearest allowed one of that hour", () => {
    expect(fitMinute(10, 45, allowed)).toBe(45);
    expect(fitMinute(9, 0, allowed)).toBe(30);
    expect(fitMinute(17, 45, allowed)).toBe(10);
  });
  it("keeps the minute when no minute of the hour is allowed", () => {
    expect(fitMinute(20, 15, allowed)).toBe(15);
  });
});

describe("wheel maths", () => {
  const ROW = 44;

  it("the centre index is the nearest row to the offset", () => {
    expect(wheelIndexAt(0, ROW)).toBe(0);
    expect(wheelIndexAt(21, ROW)).toBe(0);
    expect(wheelIndexAt(23, ROW)).toBe(1);
    expect(wheelIndexAt(-23, ROW)).toBe(-1);
    expect(wheelIndexAt(44 * 30, ROW)).toBe(30);
  });

  it("a fling travels further the faster it is, and not at all without speed", () => {
    expect(projectedDistance(0)).toBe(0);
    expect(projectedDistance(1)).toBeGreaterThan(projectedDistance(0.5));
    expect(projectedDistance(-1)).toBe(-projectedDistance(1));
  });

  it("snaps a slow release to the nearest row", () => {
    expect(snapIndex(44 * 5 + 10, 0, ROW)).toBe(5);
    expect(snapIndex(44 * 5 + 30, 0, ROW)).toBe(6);
    expect(snapIndex(-44 * 2 - 30, 0, ROW)).toBe(-3);
  });

  it("carries a fling on in its direction, limited to a number of rows", () => {
    const flung = snapIndex(44 * 5, 1.5, ROW);
    expect(flung).toBeGreaterThan(5);
    expect(snapIndex(44 * 5, -1.5, ROW)).toBeLessThan(5);
    expect(snapIndex(0, 100, ROW, 20)).toBe(20);
    expect(snapIndex(0, -100, ROW, 20)).toBe(-20);
  });

  it("settles in a bounded time that follows the release speed", () => {
    const slow = settleDuration(44, 0);
    expect(slow).toBeGreaterThanOrEqual(120);
    expect(slow).toBeLessThanOrEqual(900);
    // A fast fling over the same distance ends sooner than a slow one.
    expect(settleDuration(440, 2)).toBeLessThan(settleDuration(440, 0.5));
    expect(settleDuration(44 * 200, 0.01)).toBe(900);
    expect(settleDuration(0, 0)).toBe(120);
  });

  it("goes to the copy of a value nearest to where the wheel is (wrap-around)", () => {
    expect(nearestIndexFor(5, 0, 60)).toBe(5);
    expect(nearestIndexFor(59, 0, 60)).toBe(-1);
    expect(nearestIndexFor(0, 59, 60)).toBe(60);
    expect(nearestIndexFor(23, 24 * 3 + 1, 24)).toBe(24 * 3 - 1);
    expect(nearestIndexFor(10, -49, 24)).toBe(-38);
  });

  it("mouse wheel: one row per notch, small trackpad deltas accumulate", () => {
    expect(wheelSteps(0, 100, 0)).toEqual({ steps: 1, rest: 0 });
    expect(wheelSteps(0, -120, 0)).toEqual({ steps: -1, rest: 0 });
    // Line mode (Firefox): three lines per notch is one row.
    expect(wheelSteps(0, 3, 1)).toEqual({ steps: 1, rest: 0 });
    let state = { steps: 0, rest: 0 };
    let total = 0;
    for (let i = 0; i < 10; i += 1) {
      state = wheelSteps(state.rest, 12, 0);
      total += state.steps;
    }
    expect(total).toBe(2);
    expect(state.rest).toBeCloseTo(20);
    // A change of direction drops what was accumulated the other way.
    expect(wheelSteps(30, -12, 0)).toEqual({ steps: 0, rest: -12 });
  });

  it("keys move the wheel: arrows by one, pages by five, Home and End to the ends", () => {
    expect(wheelKey("ArrowDown", 59, 60)).toBe(0);
    expect(wheelKey("ArrowUp", 0, 60)).toBe(59);
    expect(wheelKey("PageDown", 10, 60)).toBe(15);
    expect(wheelKey("PageUp", 2, 24)).toBe(21);
    expect(wheelKey("Home", 30, 60)).toBe(0);
    expect(wheelKey("End", 3, 24)).toBe(23);
    expect(wheelKey("a", 3, 24)).toBeNull();
  });
});
