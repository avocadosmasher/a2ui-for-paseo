/**
 * Two things the form no longer shows twice:
 * 1. A conflict on a field that is drawn has its two choices next to the field only; the panel
 *    under the form lists it as guidance. The panel keeps the choices for every conflict whose
 *    field is not drawn (an orphan, a closed Modal, a tab that is not selected), so a conflict
 *    can always be resolved. What is drawn is told by the frames themselves, through a
 *    per-surface registry (`client/state/inline-conflicts.ts`).
 * 2. A display-only component (a `Text`, a Question title) whose value changed shows only
 *    what it was ("was $2,950.00"): the new value is the component itself. An input keeps
 *    "old → new".
 */
import { describe, expect, it } from "vitest";
import { changeMarkKind, INPUT_COMPONENTS } from "../client/renderer/change-mark";
import modalSource from "../client/components/Modal.tsx?raw";
import tabsSource from "../client/components/Tabs.tsx?raw";
import nodeSource from "../client/renderer/Node.tsx?raw";
import reviewFrameSource from "../client/renderer/ReviewFrame.tsx?raw";
import reviewPanelSource from "../client/renderer/ReviewPanel.tsx?raw";
import surfaceViewSource from "../client/renderer/SurfaceView.tsx?raw";
import { conflictPanelMode, createInlineConflictRegistry } from "../client/state/inline-conflicts";
import { BASIC_COMPONENTS } from "../shared/a2ui/spec";
import { PASEO_COMPONENTS, inputProperties } from "../shared/a2ui/catalogs";
import { slotPatterns } from "../shared/changes/slots";
import { en, ko } from "./helpers/translate";

describe("the registry of conflicts whose choices are drawn next to their field", () => {
  it("holds a path from register to unregister", () => {
    const registry = createInlineConflictRegistry();
    expect(registry.snapshot().size).toBe(0);
    const unregister = registry.register("/price");
    expect([...registry.snapshot()]).toEqual(["/price"]);
    unregister();
    expect(registry.snapshot().size).toBe(0);
  });

  it("counts frames: a path stays while any frame that shows it is mounted", () => {
    const registry = createInlineConflictRegistry();
    const first = registry.register("/name");
    const second = registry.register("/name");
    first();
    expect(registry.snapshot().has("/name")).toBe(true);
    // Unregistering twice is harmless (an effect cleanup that runs again).
    first();
    expect(registry.snapshot().has("/name")).toBe(true);
    second();
    expect(registry.snapshot().has("/name")).toBe(false);
  });

  it("keeps the same snapshot until the set of paths changes, and tells listeners only then", () => {
    const registry = createInlineConflictRegistry();
    let calls = 0;
    const stop = registry.subscribe(() => {
      calls += 1;
    });
    const empty = registry.snapshot();
    expect(registry.snapshot()).toBe(empty);
    const a = registry.register("/a");
    expect(calls).toBe(1);
    const withA = registry.snapshot();
    expect(withA).not.toBe(empty);
    const again = registry.register("/a");
    // Same paths: no new snapshot, nobody told (no render loop, no flicker).
    expect(calls).toBe(1);
    expect(registry.snapshot()).toBe(withA);
    again();
    expect(calls).toBe(1);
    a();
    expect(calls).toBe(2);
    stop();
    registry.register("/b");
    expect(calls).toBe(2);
  });
});

describe("how the panel under the form lists a conflict", () => {
  const drawn = new Set(["/drawn"]);

  it("as guidance when its field is drawn with the choices next to it", () => {
    expect(conflictPanelMode({ path: "/drawn", orphan: false }, drawn)).toBe("guidance");
  });

  it("with the two choices when its field is not drawn (closed Modal, other tab, not mounted)", () => {
    expect(conflictPanelMode({ path: "/elsewhere", orphan: false }, drawn)).toBe("choices");
    expect(conflictPanelMode({ path: "/drawn", orphan: false }, new Set())).toBe("choices");
  });

  it("with the two choices for an orphan, always", () => {
    expect(conflictPanelMode({ path: "/drawn", orphan: true }, drawn)).toBe("choices");
  });
});

describe("what is drawn, and so what the frames register", () => {
  it("a frame registers the path while it shows the inline choices, before paint, and unregisters on unmount", () => {
    expect(reviewFrameSource).toContain("useLayoutEffect(");
    expect(reviewFrameSource).toContain("return inlineConflicts.register(choicesPath);");
    // One box per conflicting path (a DateRangeInput writes two), each registering its own path.
    expect(reviewFrameSource).toMatch(/const choicesPath = reachable \? conflictPath : null;/);
    expect(reviewFrameSource).toContain("{conflicts.map((conflict) => (");
  });

  it("choices that cannot be pressed or are hidden from screen readers do not count as drawn", () => {
    expect(reviewFrameSource).toContain("const outsidePressable = useSelectableText();");
    expect(reviewFrameSource).toContain("const hiddenFromScreenReaders = useContext(ScreenReaderHiddenContext);");
    expect(reviewFrameSource).toContain("const reachable = outsidePressable && !hiddenFromScreenReaders;");
    expect(nodeSource).toContain("<ScreenReaderHiddenContext.Provider value={hidden || hiddenAbove}>");
  });

  it("a closed Modal mounts no content, so its fields are not drawn", () => {
    expect(modalSource).toContain('typeof def.content === "string" && open ? <Node id={def.content}');
  });

  it("Tabs mount only the selected tab's child, so a hidden tab's fields are not drawn", () => {
    expect(tabsSource.match(/<Node /g)).toHaveLength(1);
    expect(tabsSource).toContain("<Node id={active.child}");
  });

  it("the surface owns one registry, given to its frames and to the panel", () => {
    expect(surfaceViewSource).toContain("const inlineConflicts = useMemo(createInlineConflictRegistry, []);");
    expect(surfaceViewSource).toMatch(/inlineConflicts,\n/);
    expect(surfaceViewSource).toContain("inlineConflicts={inlineConflicts}");
  });

  it("the panel reads it and draws choices only where the mode says so", () => {
    expect(reviewPanelSource).toContain("const drawn = useDrawnConflicts(inlineConflicts);");
    expect(reviewPanelSource).toContain('conflictPanelMode(item, drawn) === "guidance"');
    expect(reviewPanelSource).toContain('t("conflict.chooseInline")');
  });
});

describe("the in-place mark of a changed value", () => {
  it("names the inputs of both catalogs: every component with a `value` property, and DateRangeInput with `start` and `end`", () => {
    const withValue = [...BASIC_COMPONENTS, ...PASEO_COMPONENTS].filter((name) => (slotPatterns(name) ?? []).includes("value"));
    const writing = [...BASIC_COMPONENTS, ...PASEO_COMPONENTS].filter((name) => inputProperties(name).every((property) => (slotPatterns(name) ?? []).includes(property)));
    expect(withValue).not.toContain("DateRangeInput");
    expect([...INPUT_COMPONENTS].sort()).toEqual(writing.sort());
    expect([...INPUT_COMPONENTS].sort()).toEqual([...withValue, "DateRangeInput"].sort());
  });

  it("is only what a display-only component was", () => {
    for (const type of ["Text", "Question", "Tabs", "Button", "Image", "Card"]) {
      expect(changeMarkKind(type, "$2,950.00", "$3,150.00"), type).toBe("was");
    }
    expect(changeMarkKind("Text", "a".repeat(200), "b".repeat(200))).toBe("was");
    // A component no catalog knows is not an input.
    expect(changeMarkKind("Gauge", "1", "2")).toBe("was");
  });

  it("stays old → new on an input, and long values there still read 'Changed. Was:'", () => {
    for (const type of INPUT_COMPONENTS) expect(changeMarkKind(type, "320,000", "345,000"), type).toBe("fromTo");
    expect(changeMarkKind("TextField", "a".repeat(81), "b")).toBe("wasLong");
    expect(changeMarkKind("TextField", "a", "b".repeat(81))).toBe("wasLong");
  });

  it("is worded from the locale files", () => {
    expect(en("change.wasValue", { from: "$2,950.00" })).toBe("was $2,950.00");
    expect(ko("change.wasValue", { from: "$2,950.00" })).toBe("이전: $2,950.00");
    expect(en("conflict.chooseInline")).toBe("Choose next to the field above.");
    expect(ko("conflict.chooseInline")).toBe("위 입력란 옆에서 선택하세요.");
  });

  it("is drawn by ReviewFrame by the component's kind; the history list keeps its own wording", () => {
    expect(reviewFrameSource).toContain("changeMarkKind(def.component, from, to)");
    expect(reviewFrameSource).toContain('t("change.wasValue", { from: line.from })');
    expect(reviewPanelSource).toContain("renderLogEntry(entry, stored)");
  });
});
