/**
 * Where on the Slider's rail the pointer is. On the web (desktop app, browser) a Pressable's
 * press event is a DOM mouse event without `locationX`, and a responder event's `locationX` is
 * relative to the element under the pointer (the thumb, when the drag starts on it), so the
 * slider read NaN or a position near the start: the value was saved as null and the thumb
 * jumped to the start. The position is taken from `pageX` minus the rail's own page offset.
 */
import { describe, expect, it } from "vitest";
import { pointerX, valueAt } from "../client/components/slider-math";
import sliderSource from "../client/components/Slider.tsx?raw";

describe("pointerX", () => {
  it("is the page position minus the rail's left edge", () => {
    expect(pointerX({ pageX: 340, locationX: 12 }, 300)).toBe(40);
  });

  it("works on a DOM mouse event that has no locationX", () => {
    expect(pointerX({ pageX: 410 }, 300)).toBe(110);
  });

  it("falls back to locationX while the rail has not been measured", () => {
    expect(pointerX({ pageX: 410, locationX: 25 }, null)).toBe(25);
  });

  it("is null when nothing usable is known, never NaN", () => {
    expect(pointerX({}, 300)).toBeNull();
    expect(pointerX({ pageX: Number.NaN, locationX: undefined }, null)).toBeNull();
    expect(pointerX({ pageX: "12" as unknown as number }, 0)).toBeNull();
  });
});

describe("valueAt", () => {
  it("gives no value for a position that is not a number", () => {
    expect(valueAt(Number.NaN, 216, 16, { min: 10, max: 50, steps: 40 })).toBeNull();
  });
});

describe("the Slider component", () => {
  it("takes the pointer position only through pointerX", () => {
    // Every locationX read is handed to pointerX next to the event's pageX, never used as the position.
    const reads = sliderSource.match(/nativeEvent\.locationX/g) ?? [];
    const paired = sliderSource.match(/\{ pageX: event\.nativeEvent\.pageX, locationX: event\.nativeEvent\.locationX \}/g) ?? [];
    expect(reads.length).toBe(paired.length);
    expect(sliderSource).not.toMatch(/valueAt\([^)]*nativeEvent/);
    expect(sliderSource).toContain("pointerX(point, live.current.left)");
  });

  it("writes only finite numbers", () => {
    expect(sliderSource).toMatch(/Number\.isFinite\(value\)/);
  });
});
