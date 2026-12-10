/**
 * Pure logic of the time part of `DateTimeInput`, shared by the steppers and the wheels in this
 * folder and tested in Node (`test/time-picker-logic.test.ts`): wrap-around, typed digit
 * fields, min/max, and the maths of the scroll wheels. Values are 24-hour wall-clock times;
 * the stored value is written by `datetime-value.ts` exactly as before.
 */
import { dateAllowed, valueAllowed, type Bound, type Hms, type PickerMode, type Ymd } from "../datetime-value";

/** `value` moved into 0..size-1, in both directions (-1 -> size-1). */
export function wrap(value: number, size: number): number {
  const rest = value % size;
  return rest < 0 ? rest + size : rest === 0 ? 0 : rest;
}

const hms = (hour: number, minute: number): Hms => ({ hour, minute, second: 0 });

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

/**
 * Where a wheel released at `offset` with `velocity` will come to rest: its row (unwrapped) and
 * the value that row shows. The picker takes the value at release, not when the glide ends, so
 * "Done" pressed while the wheel is still gliding writes the value the wheel settles on.
 */
export function settleTarget(offset: number, velocity: number, row: number, size: number, maxRows = 30): { index: number; value: number } {
  const index = snapIndex(offset, velocity, row, maxRows);
  return { index, value: wrap(index, size) };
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
