/** Pure helpers for the Slider (no React), so they are unit-tested. */

export interface SliderRange {
  min: number;
  max: number;
  /** Number of discrete divisions of the range, when the catalog `steps` is given. */
  steps?: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Smallest meaningful step: `(max-min)/steps`, else a round step of about 1/20 of the range. */
export function stepSize({ min, max, steps }: SliderRange): number {
  const range = max - min;
  if (!(range > 0)) return 1;
  if (steps !== undefined && steps >= 1) return range / Math.floor(steps);
  return 10 ** Math.floor(Math.log10(range / 20));
}

function decimalsOf(step: number): number {
  const text = String(step);
  if (text.includes("e-")) return Number(text.split("e-")[1]) + (text.split("e-")[0]!.split(".")[1]?.length ?? 0);
  return text.split(".")[1]?.length ?? 0;
}

/** Removes binary floating-point noise (0.1 + 0.2) by rounding to the step's decimals. */
export function tidy(value: number, step: number): number {
  const places = Math.min(12, decimalsOf(step) + 2);
  return Number(value.toFixed(places));
}

/** Snaps to the grid when `steps` is given, then clamps to the range. */
export function snap(value: number, range: SliderRange): number {
  const { min, max } = range;
  if (!(max > min)) return min;
  const clamped = clamp(value, min, max);
  // Without `steps` the value still lands on a round grid (about 1/20..1/200 of the range),
  // so a drag gives 7 rather than 7.318.
  const step = stepSize(range);
  return tidy(clamp(min + Math.round((clamped - min) / step) * step, min, max), step);
}

/**
 * Horizontal pointer position relative to the rail: `pageX` minus the rail's measured page
 * offset (`railLeft`). `locationX` is only a fallback before the rail is measured: on the web a
 * press event has none, and a responder event's is relative to the element under the pointer
 * (the thumb), not the rail. Null when neither gives a number.
 */
export function pointerX(event: { pageX?: unknown; locationX?: unknown }, railLeft: number | null): number | null {
  const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
  if (railLeft !== null && Number.isFinite(railLeft) && finite(event.pageX)) return event.pageX - railLeft;
  return finite(event.locationX) ? event.locationX : null;
}

/**
 * Value at horizontal position `x` inside a track whose usable span is `[inset, width - inset]`;
 * null when `x` is not a number, so a NaN can never be written.
 */
export function valueAt(x: number, width: number, inset: number, range: SliderRange): number | null {
  if (!Number.isFinite(x)) return null;
  const span = width - inset * 2;
  if (!(span > 0)) return range.min;
  return snap(range.min + clamp((x - inset) / span, 0, 1) * (range.max - range.min), range);
}

/** 0..1 position of a value. */
export function ratioOf(value: number, { min, max }: SliderRange): number {
  return max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
}

/** Step of the - / + buttons: the grid step with `steps`, else 1, 2 or 5 times a power of ten near 1/20 of the range. */
export function buttonStep(range: SliderRange): number {
  if (range.steps !== undefined && range.steps >= 1) return stepSize(range);
  const target = (range.max - range.min) / 20;
  if (!(target > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 5, 10].map((m) => m * base).find((candidate) => candidate >= target * 0.999) ?? base * 10;
}

/** One button step up (+1) or down (-1), snapped. */
export function nudge(value: number, direction: 1 | -1, range: SliderRange): number {
  const next = snap(value + direction * buttonStep(range), range);
  // Never get stuck when the grid is coarser than the button step.
  return next === value ? snap(value + direction * stepSize(range), range) : next;
}

/** Number for the min / max captions: at most 3 decimals, no trailing zeros. */
export function displayValue(value: number): string {
  return String(Number(value.toFixed(3)));
}

export interface SliderReadout {
  /** The value in the data model as a number, or null when there is none. */
  value: number | null;
  /** Text next to the slider: the model's value, digit for digit. */
  text: string;
  /** 0..1 position of the thumb. */
  position: number;
}

/**
 * What the slider shows for the value the data model holds. The text is exactly that value:
 * it is what a submit sends, so it is not snapped to the grid or rounded for display (an
 * agent-provided 7.318 on a 0..10 slider reads "7.318", not "7.3"). Only the thumb is
 * clamped into the track. A missing or non-numeric value reads "–" with the thumb at the
 * start; the first user action writes a snapped number.
 */
export function sliderReadout(raw: unknown, range: SliderRange): SliderReadout {
  const value =
    typeof raw === "number" ? raw : typeof raw === "string" && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isFinite(value)) return { value: null, text: "–", position: 0 };
  return { value, text: typeof raw === "string" ? raw.trim() : String(value), position: ratioOf(value, range) };
}

/** What one drag has written so far. */
export interface SliderDrag {
  /** The value the data model holds at the bound path as far as the drag knows; null when none. */
  written: number | null;
  /** The drag has written at least one value, so its release has to commit. */
  dirty: boolean;
}

/** A drag starts from the value the data model holds (`current`; null when it holds no number). */
export function startDrag(current: number | null): SliderDrag {
  return { written: current !== null && Number.isFinite(current) ? current : null, dirty: false };
}

/**
 * The finger is now over the snapped value `next`. Returns the value to write to the data
 * model, or null when there is nothing to write: the snapped value did not change (most
 * moves, which are pixels inside one step), or the position gave no finite number.
 */
export function dragTo(drag: SliderDrag, next: number | null): number | null {
  if (next === null || !Number.isFinite(next) || next === drag.written) return null;
  drag.written = next;
  drag.dirty = true;
  return next;
}

/**
 * The finger lifted over the snapped value `last` (null when unknown). Returns the value to
 * commit as the drag's one edit, or null when the drag changed nothing. A drag that wrote
 * anything is always committed, also when it ended where it started: the commit is what
 * saves the values written on the way.
 */
export function endDrag(drag: SliderDrag, last: number | null): number | null {
  const value = last !== null && Number.isFinite(last) ? last : drag.written;
  if (value === null || !Number.isFinite(value)) return null;
  return drag.dirty || value !== drag.written ? value : null;
}
