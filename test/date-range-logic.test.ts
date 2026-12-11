/**
 * The decisions of `DateRangeInput`, pure and run in Node: the two-tap selection, which days
 * can be tapped, how the period's length is counted (both ends included), what the field,
 * the picker and a screen reader say, in English and in Korean, without `Intl`.
 */
import { describe, expect, it } from "vitest";
import {
  EMPTY_SELECTION,
  dayEnabled,
  dayRole,
  daySpoken,
  initialMonth,
  lengthHint,
  pickDay,
  pickerPrompt,
  problemText,
  rangeLimits,
  rangeProblem,
  rangeSpoken,
  rangeText,
  readSelection,
  writtenValues,
  type RangeLimits,
  type RangeSelection,
} from "../client/components/date-range-logic";
import { dayNumber, parseDay, spanDays } from "../shared/date-range";
import { en, ko } from "./helpers/translate";

const d = (text: string) => parseDay(text)!;
const none: RangeLimits = rangeLimits(undefined, undefined, undefined, undefined);
const sel = (start: string | null, end: string | null = null): RangeSelection => ({ start: start ? d(start) : null, end: end ? d(end) : null });

describe("days as the component reads and counts them", () => {
  it("reads only a real YYYY-MM-DD day, never a time or a day that does not exist", () => {
    expect(parseDay("2026-12-17")).toEqual({ year: 2026, month: 12, day: 17 });
    expect(parseDay(" 2026-12-17 ")).toEqual({ year: 2026, month: 12, day: 17 });
    for (const text of ["", "2026-02-30", "2026-13-01", "2026-12-17T10:00:00", "17.12.2026", "tomorrow", 20261217, null, undefined]) {
      expect(parseDay(text), String(text)).toBeNull();
    }
    expect(parseDay("2028-02-29")).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it("counts a period with both ends included, across months, years and leap days", () => {
    expect(spanDays(d("2026-12-17"), d("2026-12-20"))).toBe(4);
    expect(spanDays(d("2026-12-17"), d("2026-12-17"))).toBe(1);
    expect(spanDays(d("2026-12-30"), d("2027-01-02"))).toBe(4);
    expect(spanDays(d("2028-02-28"), d("2028-03-01"))).toBe(3);
    expect(spanDays(d("2027-02-28"), d("2027-03-01"))).toBe(2);
    expect(dayNumber(d("1970-01-01"))).toBe(0);
  });
});

describe("the two-tap selection", () => {
  it("first tap sets the start, second tap the end", () => {
    const first = pickDay(EMPTY_SELECTION, d("2026-12-17"), none);
    expect(first).toEqual(sel("2026-12-17"));
    expect(pickDay(first, d("2026-12-20"), none)).toEqual(sel("2026-12-17", "2026-12-20"));
  });

  it("a tap before the start restarts with that day as the start", () => {
    expect(pickDay(sel("2026-12-17"), d("2026-12-10"), none)).toEqual(sel("2026-12-10"));
  });

  it("the start tapped again is a one-day period", () => {
    expect(pickDay(sel("2026-12-17"), d("2026-12-17"), none)).toEqual(sel("2026-12-17", "2026-12-17"));
  });

  it("a tap after a complete period starts a new one and clears the end", () => {
    expect(pickDay(sel("2026-12-17", "2026-12-20"), d("2026-12-25"), none)).toEqual(sel("2026-12-25"));
    expect(pickDay(sel("2026-12-17", "2026-12-20"), d("2026-12-18"), none)).toEqual(sel("2026-12-18"));
  });

  it("a day that cannot be tapped changes nothing", () => {
    const limits = rangeLimits("2026-12-10", "2026-12-31", 1, 3);
    expect(pickDay(EMPTY_SELECTION, d("2026-12-01"), limits)).toEqual(EMPTY_SELECTION);
    expect(pickDay(sel("2026-12-17"), d("2026-12-25"), limits)).toEqual(sel("2026-12-17"));
  });

  it("with minDays above 1 the start tapped again keeps waiting for the end", () => {
    const limits = rangeLimits(undefined, undefined, 3, undefined);
    expect(pickDay(sel("2026-12-17"), d("2026-12-17"), limits)).toEqual(sel("2026-12-17"));
    expect(dayEnabled(d("2026-12-17"), sel("2026-12-17"), limits)).toBe(true);
  });

  it("writes the two days as YYYY-MM-DD", () => {
    expect(writtenValues(sel("2026-02-03", "2026-02-09"))).toEqual({ start: "2026-02-03", end: "2026-02-09" });
    expect(writtenValues(EMPTY_SELECTION)).toEqual({ start: "", end: "" });
  });
});

describe("which days can be tapped", () => {
  const limits = rangeLimits("2026-12-10", "2026-12-31", 2, 5);

  it("min and max limit every day, inclusive", () => {
    expect(dayEnabled(d("2026-12-09"), EMPTY_SELECTION, limits)).toBe(false);
    expect(dayEnabled(d("2026-12-10"), EMPTY_SELECTION, limits)).toBe(true);
    expect(dayEnabled(d("2027-01-01"), EMPTY_SELECTION, limits)).toBe(false);
  });

  it("before the first tap a start too late for minDays is disabled", () => {
    // 2026-12-30..31 is 2 days: fits; 2026-12-31 alone is 1 day: does not.
    expect(dayEnabled(d("2026-12-30"), EMPTY_SELECTION, limits)).toBe(true);
    expect(dayEnabled(d("2026-12-31"), EMPTY_SELECTION, limits)).toBe(false);
  });

  it("after the first tap only ends within minDays..maxDays are enabled; earlier days restart", () => {
    const started = sel("2026-12-17");
    expect(dayEnabled(d("2026-12-18"), started, limits)).toBe(true); // 2 days
    expect(dayEnabled(d("2026-12-21"), started, limits)).toBe(true); // 5 days
    expect(dayEnabled(d("2026-12-22"), started, limits)).toBe(false); // 6 days
    expect(dayEnabled(d("2026-12-12"), started, limits)).toBe(true); // a new start
    expect(dayEnabled(d("2026-12-09"), started, limits)).toBe(false); // before min
  });

  it("without limits every day can be tapped", () => {
    expect(dayEnabled(d("1999-01-01"), sel("2026-12-17"), none)).toBe(true);
    expect(dayEnabled(d("2099-01-01"), sel("2026-12-17"), none)).toBe(true);
  });

  it("reads the limits as the catalog states them, ignoring what cannot be used", () => {
    expect(rangeLimits("2026-12-10", "2026-12-31", 2, 5)).toEqual({ min: d("2026-12-10"), max: d("2026-12-31"), minDays: 2, maxDays: 5 });
    expect(rangeLimits("", "soon", 0, -1)).toEqual({ min: null, max: null, minDays: 1, maxDays: null });
    expect(rangeLimits("2026-12-10T08:00:00", undefined, 2.5, "3")).toEqual({ min: d("2026-12-10"), max: null, minDays: 1, maxDays: null });
  });
});

describe("the band and the roles of days", () => {
  it("marks start, end and the days between", () => {
    const period = sel("2026-12-17", "2026-12-20");
    expect(dayRole(d("2026-12-17"), period)).toBe("start");
    expect(dayRole(d("2026-12-18"), period)).toBe("inside");
    expect(dayRole(d("2026-12-20"), period)).toBe("end");
    expect(dayRole(d("2026-12-21"), period)).toBeNull();
    expect(dayRole(d("2026-12-17"), sel("2026-12-17", "2026-12-17"))).toBe("single");
    expect(dayRole(d("2026-12-17"), sel("2026-12-17"))).toBe("start");
    expect(dayRole(d("2026-12-18"), sel("2026-12-17"))).toBeNull();
  });
});

describe("whether Done can finish", () => {
  const limits = rangeLimits("2026-12-10", "2026-12-31", 2, 5);
  it("needs both days, inside min/max and the length limits", () => {
    expect(rangeProblem(EMPTY_SELECTION, limits)).toBe("incomplete");
    expect(rangeProblem(sel("2026-12-17"), limits)).toBe("incomplete");
    expect(rangeProblem(sel("2026-12-17", "2026-12-18"), limits)).toBeNull();
    expect(rangeProblem(sel("2026-12-17", "2026-12-17"), limits)).toBe("tooShort");
    expect(rangeProblem(sel("2026-12-17", "2026-12-22"), limits)).toBe("tooLong");
    expect(rangeProblem(sel("2026-12-01", "2026-12-03"), limits)).toBe("outOfRange");
    expect(rangeProblem(sel("2026-12-30", "2027-01-02"), limits)).toBe("outOfRange");
  });

  it("words what is wrong like DateTimeInput's out-of-range line", () => {
    expect(problemText(en, "outOfRange", limits)).toBe("This is outside the allowed range (from 2026-12-10 until 2026-12-31).");
    expect(problemText(en, "tooShort", limits)).toBe("The period must be at least 2 days.");
    expect(problemText(en, "tooLong", limits)).toBe("The period can be at most 5 days.");
    expect(problemText(ko, "tooLong", limits)).toBe("기간은 최대 5일까지 고를 수 있습니다.");
    expect(problemText(en, "incomplete", limits)).toBe("");
    expect(problemText(en, null, limits)).toBe("");
  });
});

describe("reading the stored values", () => {
  it("keeps both days of a well-formed period, only the start when the end is missing, wrong or earlier", () => {
    expect(readSelection("2026-12-17", "2026-12-20")).toEqual(sel("2026-12-17", "2026-12-20"));
    expect(readSelection("2026-12-17", "")).toEqual(sel("2026-12-17"));
    expect(readSelection("2026-12-17", "2026-12-01")).toEqual(sel("2026-12-17"));
    expect(readSelection("2026-12-17", "later")).toEqual(sel("2026-12-17"));
    expect(readSelection("", "2026-12-20")).toEqual(EMPTY_SELECTION);
    expect(readSelection("soon", "2026-12-20")).toEqual(EMPTY_SELECTION);
  });
});

describe("the month the picker opens on", () => {
  const today = d("2026-12-11");
  it("is the start's month, else today's, else the nearest limit", () => {
    expect(initialMonth(sel("2027-03-05"), none, today)).toEqual({ year: 2027, month: 3 });
    expect(initialMonth(EMPTY_SELECTION, none, today)).toEqual({ year: 2026, month: 12 });
    expect(initialMonth(EMPTY_SELECTION, rangeLimits("2027-02-01", undefined, 1, undefined), today)).toEqual({ year: 2027, month: 2 });
    expect(initialMonth(EMPTY_SELECTION, rangeLimits(undefined, "2026-05-31", 1, undefined), today)).toEqual({ year: 2026, month: 5 });
  });
});

describe("what the field says", () => {
  it("a period in one year, with its length", () => {
    expect(rangeText(en, "2026-12-17", "2026-12-20")).toBe("Dec 17 – Dec 20, 2026 (4 days)");
    expect(rangeText(ko, "2026-12-17", "2026-12-20")).toBe("2026년 12월 17일 – 12월 20일 (4일)");
  });

  it("a period across years names both years", () => {
    expect(rangeText(en, "2026-12-30", "2027-01-02")).toBe("Dec 30, 2026 – Jan 2, 2027 (4 days)");
    expect(rangeText(ko, "2026-12-30", "2027-01-02")).toBe("2026년 12월 30일 – 2027년 1월 2일 (4일)");
  });

  it("one day is one date", () => {
    expect(rangeText(en, "2026-12-17", "2026-12-17")).toBe("Dec 17, 2026 (1 day)");
    expect(rangeText(ko, "2026-12-17", "2026-12-17")).toBe("2026년 12월 17일 (1일)");
  });

  it("half a period, nothing, or values that are not days", () => {
    expect(rangeText(en, "2026-12-17", "")).toBe("From Dec 17, 2026");
    expect(rangeText(ko, "2026-12-17", "")).toBe("2026년 12월 17일부터");
    expect(rangeText(en, "", "2026-12-20")).toBe("Until Dec 20, 2026");
    expect(rangeText(ko, "", "2026-12-20")).toBe("2026년 12월 20일까지");
    expect(rangeText(en, "", "")).toBe("");
    expect(rangeText(en, "next week", "2026-12-20")).toBe("next week – 2026-12-20");
    expect(rangeText(en, "2026-12-20", "2026-12-17")).toBe("2026-12-20 – 2026-12-17");
  });

  it("for a screen reader: whole dates and the length", () => {
    expect(rangeSpoken(en, "2026-12-17", "2026-12-20")).toBe("Thursday, December 17, 2026 to Sunday, December 20, 2026, 4 days");
    expect(rangeSpoken(ko, "2026-12-17", "2026-12-20")).toBe("2026년 12월 17일 목요일부터 2026년 12월 20일 일요일까지, 4일");
    expect(rangeSpoken(en, "2026-12-17", "")).toBe("From Dec 17, 2026");
    expect(rangeSpoken(en, "", "")).toBe("");
  });
});

describe("what the picker and each day say", () => {
  it("tells the user which tap comes next", () => {
    expect(pickerPrompt(en, EMPTY_SELECTION)).toBe("Tap the first day.");
    expect(pickerPrompt(en, sel("2026-12-17"))).toBe("From Dec 17, 2026: tap the last day.");
    expect(pickerPrompt(en, sel("2026-12-17", "2026-12-20"))).toBe("Dec 17 – Dec 20, 2026 (4 days)");
    expect(pickerPrompt(ko, EMPTY_SELECTION)).toBe("첫날을 누르세요.");
    expect(pickerPrompt(ko, sel("2026-12-17"))).toBe("2026년 12월 17일부터: 마지막 날을 누르세요.");
  });

  it("names the length limits", () => {
    expect(lengthHint(en, rangeLimits(undefined, undefined, 2, 14))).toBe("2 to 14 days");
    expect(lengthHint(en, rangeLimits(undefined, undefined, 1, 14))).toBe("Up to 14 days");
    expect(lengthHint(en, rangeLimits(undefined, undefined, 3, undefined))).toBe("At least 3 days");
    expect(lengthHint(en, none)).toBe("");
    expect(lengthHint(ko, rangeLimits(undefined, undefined, 2, 14))).toBe("2~14일");
    expect(lengthHint(ko, rangeLimits(undefined, undefined, 1, 14))).toBe("최대 14일");
    expect(lengthHint(ko, rangeLimits(undefined, undefined, 3, undefined))).toBe("최소 3일");
  });

  it("a day is announced with its date and its place in the period", () => {
    const day = d("2026-12-17");
    expect(daySpoken(en, day, null)).toBe("Thursday, December 17, 2026");
    expect(daySpoken(en, day, "start")).toBe("Thursday, December 17, 2026, first day");
    expect(daySpoken(en, day, "end")).toBe("Thursday, December 17, 2026, last day");
    expect(daySpoken(en, day, "single")).toBe("Thursday, December 17, 2026, first and last day");
    expect(daySpoken(en, day, "inside")).toBe("Thursday, December 17, 2026, in the period");
    expect(daySpoken(ko, day, "inside")).toBe("2026년 12월 17일 목요일, 기간 안");
  });
});
