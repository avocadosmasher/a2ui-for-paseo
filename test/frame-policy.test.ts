/**
 * Finding 4: a container that owns tracked text (a Question's title, summary and details,
 * Tabs' tab titles) is always drawn inside its review frame. If the frame appeared only with
 * a change, React would remount the container and everything in it when the agent changes
 * that text and again on acknowledge: the focused input loses the keyboard, an IME
 * composition breaks, a Question folds up again.
 */
import { describe, expect, it } from "vitest";
import { ALWAYS_FRAMED, isFramed } from "../client/renderer/frame-policy";
import nodeSource from "../client/renderer/Node.tsx?raw";
import { PASEO_CHILD_REFERENCE_PROPERTIES } from "../shared/a2ui/catalogs";
import { BASIC_COMPONENTS, CHILD_REFERENCE_PROPERTIES, type BasicComponentName } from "../shared/a2ui/spec";
import { PASEO_COMPONENTS } from "../shared/a2ui/catalogs";
import { slotPatterns } from "../shared/changes/slots";

describe("the review frame of a component", () => {
  it("is there for a Question and for Tabs with or without a change, so the element tree does not change", () => {
    for (const type of ["Question", "Tabs"]) {
      expect(isFramed(type, null, false, false), type).toBe(true);
      expect(isFramed(type, null, true, false), type).toBe(true);
    }
  });

  it("is still drawn only when needed for other components", () => {
    expect(isFramed("Text", null, false, false)).toBe(false);
    expect(isFramed("Text", null, true, false)).toBe(true);
    expect(isFramed("TextField", "/x", false, false)).toBe(true);
    expect(isFramed("Button", null, false, true)).toBe(true);
    expect(isFramed("Column", null, false, false)).toBe(false);
  });

  it("covers every component of both catalogs that holds children and shows tracked text of its own", () => {
    const holders = [...BASIC_COMPONENTS, ...PASEO_COMPONENTS].filter((name) => {
      const refs = (CHILD_REFERENCE_PROPERTIES as Record<string, { single?: readonly string[]; list?: readonly string[]; tabs?: true }>)[name as BasicComponentName] ?? PASEO_CHILD_REFERENCE_PROPERTIES[name] ?? {};
      const holdsChildren = (refs.single?.length ?? 0) > 0 || (refs.list?.length ?? 0) > 0 || refs.tabs === true;
      const slots = slotPatterns(name) ?? [];
      // An input is framed by its value path anyway.
      return holdsChildren && slots.length > 0 && !slots.includes("value");
    });
    expect(holders.sort()).toEqual([...ALWAYS_FRAMED].sort());
  });

  it("is what Node uses", () => {
    expect(nodeSource).toContain("isFramed(def.component, valuePath, changes !== undefined, paused)");
  });
});
