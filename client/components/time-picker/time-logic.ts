/**
 * TRIAL (time picker candidates; remove the candidates that lose once the owner picks one).
 *
 * Pure logic of the time part of `DateTimeInput`, shared by the trial candidates in this
 * folder and tested in Node (`test/time-picker-logic.test.ts`): reading a typed time,
 * wrap-around, the 15-minute list, typed digit fields, min/max, and the maths of the scroll
 * wheels. Values are 24-hour wall-clock times; the stored value is written by
 * `datetime-value.ts` exactly as before.
 */
import { dateAllowed, valueAllowed, type Bound, type Hms, type PickerMode, type Ymd } from "../datetime-value";

export type HourMinute = Pick<Hms, "hour" | "minute">;

/** `value` moved into 0..size-1, in both directions (-1 -> size-1). */
export function wrap(value: number, size: number): number {
  const rest = value % size;
  return rest < 0 ? rest + size : rest === 0 ? 0 : rest;
}

const hms = (hour: number, minute: number): Hms => ({ hour, minute, second: 0 });
const minutesOf = ({ hour, minute }: HourMinute): number => hour * 60 + minute;
const DAY = 24 * 60;

/** Day halves written after or before the number: `pm`, `p.m.`, `오후`. */
function dayHalf(text: string): { rest: string; half: "am" | "pm" | null } {
  const korean = /^(오전|오후)\s*(.*)$/.exec(text) ?? /^(.*?)\s*(오전|오후)$/.exec(text)?.reverse();
  if (korean) {
    // Prefix form: [whole, half, rest]; the suffix form reversed: [half, rest, whole].
    const half = korean[1] === "오전" || korean[0] === "오전" ? "am" : "pm";
    const rest = text.replace(/^(오전|오후)\s*/, "").replace(/\s*(오전|오후)$/, "");
    return { rest: rest.trim(), half };
  }
  const latin = /^(.*?)\s*([ap])\.?\s*m\.?$/.exec(text);
  if (latin) return { rest: latin[1]!.trim(), half: latin[2] === "a" ? "am" : "pm" };
  return { rest: text, half: null };
}

/** Hour and minute from the digits of a time, before the day half is applied. */
function clockParts(text: string): { hour: number; minute: number } | null {
  let match = /^(\d{1,2})$/.exec(text);
  if (match) return { hour: Number(match[1]), minute: 0 };
  match = /^(\d{1,2})(\d{2})$/.exec(text);
  if (match) return { hour: Number(match[1]), minute: Number(match[2]) };
  match = /^(\d{1,2})\s*[:.h ]\s*(\d{2})$/.exec(text);
  if (match) return { hour: Number(match[1]), minute: Number(match[2]) };
  // Korean: 9시, 9시 30분, 9시반.
  match = /^(\d{1,2})\s*시(?:\s*(?:(\d{1,2})\s*분|(반)))?$/.exec(text);
  if (match) return { hour: Number(match[1]), minute: match[3] ? 30 : match[2] ? Number(match[2]) : 0 };
  return null;
}

/**
 * A time the user typed, or null. Accepts `9`, `930`, `0930`, `9:30`, `21.30`, `21h30`,
 * `9pm`, `9:30 p.m.`, `12am` (00:00), `오후 9시`, `9시 30분`, `9시반`. A minute needs two
 * digits after a separator (`9:3` is refused, not read as 9:03 or 9:30).
 */
export function parseTimeText(input: string): Hms | null {
  const text = input.trim().toLowerCase().replace(/：/g, ":");
  if (!text) return null;
  const { rest, half } = dayHalf(text);
  if (!rest) return null;
  const parts = clockParts(rest);
  if (!parts) return null;
  let { hour } = parts;
  const { minute } = parts;
  if (minute > 59) return null;
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = half === "am" ? hour % 12 : (hour % 12) + 12;
  } else if (hour > 23) return null;
  return hms(hour, minute);
}

/** `time` plus `delta` minutes, or null when that crosses midnight (the date would change). */
export function addMinutes(time: HourMinute, delta: number): Hms | null {
  const total = minutesOf(time) + delta;
  return total < 0 || total >= DAY ? null : hms(Math.floor(total / 60), total % 60);
}

/** Rows of the time list. */
export const LIST_STEP = 15;

export function listTimes(step: number): Hms[] {
  return Array.from({ length: DAY / step }, (_, index) => hms(Math.floor((index * step) / 60), (index * step) % 60));
}

/** The list row at or before `time`. */
export function listIndexOf(time: HourMinute, step: number): number {
  return Math.floor(minutesOf(time) / step);
}

/**
 * One list row up (-1) or down (+1) from `time`; from a time between rows, the nearer row in
 * that direction. Wraps at both ends and skips rows `allowed` refuses; null when none is allowed.
 */
export function listStep(time: HourMinute, direction: 1 | -1, step: number, allowed: (time: Hms) => boolean = () => true): Hms | null {
  const rows = DAY / step;
  const minutes = minutesOf(time);
  const onRow = minutes % step === 0;
  let index = direction === 1 ? (onRow ? minutes / step + 1 : Math.ceil(minutes / step)) : onRow ? minutes / step - 1 : Math.floor(minutes / step);
  for (let tried = 0; tried < rows; tried += 1, index += direction) {
    const total = wrap(index, rows) * step;
    const candidate = hms(Math.floor(total / 60), total % 60);
    if (allowed(candidate)) return candidate;
  }
  return null;
}

/**
 * A digit typed into a focused hour or minute field (`size` 24 or 60). `buffer` holds a first
 * digit waiting for a second one. `advance` is true when no further digit can follow, so the
 * focus may move on (hour -> minute). A second digit that would leave the range starts over.
 */
export function typeDigit(buffer: string, digit: string, size: number): { buffer: string; value: number | null; advance: boolean } {
  if (!/^\d$/.test(digit)) return { buffer, value: null, advance: false };
  if (buffer) {
    const both = Number(buffer + digit);
    if (both < size) return { buffer: "", value: both, advance: true };
  }
  const single = Number(digit);
  if (single * 10 >= size) return { buffer: "", value: single, advance: true };
  return { buffer: digit, value: single, advance: false };
}

/** The text of a typed hour or minute field: its digits (at most two), its value (null when empty or out of range), and whether it is complete. */
export function fieldInput(text: string, size: number): { digits: string; value: number | null; complete: boolean } {
  const digits = text.replace(/\D/g, "").slice(0, 2);
  if (!digits) return { digits, value: null, complete: false };
  const number = Number(digits);
  const complete = digits.length === 2 || number * 10 >= size;
  return { digits, value: number < size ? number : null, complete };
}

/**
 * Is a time inside min/max on the picked day? As `valueAllowed`, except that a day outside
 * the range does not grey every time: the date is what is wrong, and the picker says so.
 */
export function timeAllowedOn(mode: PickerMode, date: Ymd | null, time: Hms, min: Bound | null, max: Bound | null): boolean {
  if (mode !== "time" && date && !dateAllowed(date, min, max)) return true;
  return valueAllowed(mode, date, time, min, max);
}

/** Does the hour have at least one allowed minute? */
export function hourHasAllowed(hour: number, allowed: (time: Hms) => boolean): boolean {
  for (let minute = 0; minute < 60; minute += 1) if (allowed(hms(hour, minute))) return true;
  return false;
}

/** The minute to keep when an hour is picked: the same one if allowed, else the nearest allowed minute of that hour (unchanged when there is none). */
export function fitMinute(hour: number, minute: number, allowed: (time: Hms) => boolean): number {
  if (allowed(hms(hour, minute))) return minute;
  for (let distance = 1; distance < 60; distance += 1) {
    for (const candidate of [minute - distance, minute + distance]) {
      if (candidate >= 0 && candidate < 60 && allowed(hms(hour, candidate))) return candidate;
    }
  }
  return minute;
}

// ---- Scroll wheels -------------------------------------------------------------------------
//
// A wheel is an endless strip of rows: row `index` shows `wrap(index, size)`. `offset` is how
// far the strip has scrolled, in pixels: the row in the centre is the one nearest to
// `offset / row`. Dragging up increases the offset (larger values come up from below).

/** The row index at the centre for a scroll offset. */
export function wheelIndexAt(offset: number, row: number): number {
  return Math.round(offset / row) || 0;
}

/** Per-millisecond decay of a fling's speed (iOS uses 0.998 "normal", 0.99 "fast"). */
export const FLING_DECAY = 0.995;

/** How far a fling released at `velocity` (px/ms) travels until it stops, with exponential decay. */
export function projectedDistance(velocity: number, decay = FLING_DECAY): number {
  if (velocity === 0) return 0;
  return (velocity * decay) / (1 - decay);
}

/** Where a released wheel comes to rest: the row nearest to where the fling would stop, at most `maxRows` rows away. */
export function snapIndex(offset: number, velocity: number, row: number, maxRows = 30): number {
  const here = wheelIndexAt(offset, row);
  const target = wheelIndexAt(offset + projectedDistance(velocity), row);
  return Math.max(here - maxRows, Math.min(here + maxRows, target));
}

const MIN_SETTLE_MS = 120;
const MAX_SETTLE_MS = 900;

/**
 * How long the wheel takes to glide `distance` px to its row. The glide eases out with a cubic
 * curve, whose starting speed is 3 x distance / duration; matching it to the release speed keeps
 * the motion continuous. Without speed, a short settle that grows with the distance.
 */
export function settleDuration(distance: number, velocity: number): number {
  const far = Math.abs(distance);
  const speed = Math.abs(velocity);
  const ms = speed < 0.05 ? MIN_SETTLE_MS + far * 1.5 : (3 * far) / speed;
  return Math.round(Math.max(MIN_SETTLE_MS, Math.min(MAX_SETTLE_MS, ms)));
}

/**
 * Whether a wheel takes a touch as soon as the finger lands (iOS, Android) rather than once it
 * has moved. On a phone the picker is a bottom sheet whose own drag starts on any finger
 * movement; a wheel stops it only by becoming the touch's responder first (its responder
 * blocks native gestures, which cancels the sheet's drag while that has not started). Claimed
 * on the first move, a fast swipe reached the sheet's threshold before the claim arrived and
 * moved the sheet. On the web (mouse, trackpad) the wheel keeps claiming on the move.
 */
export function wheelClaimsOnTouch(platform: string): boolean {
  return platform !== "web";
}

/** Finger travel (px) under which a touch a wheel took on landing is a tap on a row, not a drag. */
export const WHEEL_TAP_SLOP = 8;

/** Whether a released touch that moved by `dx`, `dy` is a tap. */
export function isWheelTap(dx: number, dy: number): boolean {
  return Math.abs(dx) < WHEEL_TAP_SLOP && Math.abs(dy) < WHEEL_TAP_SLOP;
}

/** What a tap on row `row` does: the centre row opens typing, another row is brought to the centre (`rows` from `target`, the row the wheel is going to). */
export function wheelTapAction(row: number, centre: number, target: number): { type: "type" } | { type: "move"; rows: number } {
  return row === centre ? { type: "type" } : { type: "move", rows: row - target };
}

/** The row showing `value` nearest to row `from` (the wheel never spins the long way round). */
export function nearestIndexFor(value: number, from: number, size: number): number {
  const base = from - wrap(from, size) + value;
  const candidates = [base - size, base, base + size];
  return candidates.reduce((best, candidate) => (Math.abs(candidate - from) < Math.abs(best - from) ? candidate : best));
}

/** Pixels per row step of a mouse wheel or trackpad. */
export const WHEEL_THRESHOLD = 50;
/** `deltaMode` 1 counts lines (Firefox), 2 pages. */
const LINE_PX = 33;
const PAGE_PX = 400;

/**
 * Rows to move for one browser wheel event. A mouse notch (a large delta) moves exactly one
 * row; the small deltas of a trackpad, including the long tail of macOS inertia that carries
 * no momentum flag, accumulate and move one row per `WHEEL_THRESHOLD` px. `rest` is what is
 * carried to the next event; a change of direction drops it.
 */
export function wheelSteps(rest: number, deltaY: number, deltaMode: number): { steps: number; rest: number } {
  const delta = deltaMode === 1 ? deltaY * LINE_PX : deltaMode === 2 ? deltaY * PAGE_PX : deltaY;
  if (delta === 0) return { steps: 0, rest };
  if (Math.abs(delta) >= WHEEL_THRESHOLD) return { steps: Math.sign(delta), rest: 0 };
  const sum = (Math.sign(rest) === Math.sign(delta) ? rest : 0) + delta;
  const steps = Math.trunc(sum / WHEEL_THRESHOLD) || 0;
  return { steps, rest: sum - steps * WHEEL_THRESHOLD };
}

/** The value a key moves a focused wheel to, or null for a key the wheel does not use. */
export function wheelKey(key: string, value: number, size: number): number | null {
  switch (key) {
    case "ArrowDown":
      return wrap(value + 1, size);
    case "ArrowUp":
      return wrap(value - 1, size);
    case "PageDown":
      return wrap(value + 5, size);
    case "PageUp":
      return wrap(value - 5, size);
    case "Home":
      return 0;
    case "End":
      return size - 1;
    default:
      return null;
  }
}

/** Two digits, as the picker shows hours and minutes. */
export const two = (value: number): string => String(value).padStart(2, "0");
