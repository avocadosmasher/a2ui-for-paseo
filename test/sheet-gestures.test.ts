/**
 * Content gestures inside the host's phone sheet (a gorhom bottom sheet whose content drag
 * moves the sheet): the large editor's text is scrolled by the SDK's `ScrollView`, which the
 * sheet knows, and a time picker wheel takes a touch as soon as the finger lands, so its
 * responder cancels the sheet's drag before a fast swipe starts it.
 */
import { describe, expect, it } from "vitest";
import editorSource from "../client/renderer/FieldEditor.tsx?raw";
import wheelSource from "../client/components/time-picker/WheelTime.tsx?raw";
import { editorScrollOwner, typedAtEnd } from "../client/components/text-field-logic";
import { isWheelTap, WHEEL_TAP_SLOP, wheelClaimsOnTouch, wheelTapAction } from "../client/components/time-picker/time-logic";

describe("large editor: what scrolls the text", () => {
  it("is the SDK's scroller on iOS and Android, the input itself on the web", () => {
    expect(editorScrollOwner("ios")).toBe("scroller");
    expect(editorScrollOwner("android")).toBe("scroller");
    expect(editorScrollOwner("web")).toBe("input");
  });

  it("follows the caret only for text typed at the end", () => {
    expect(typedAtEnd(10, 10)).toBe(true);
    expect(typedAtEnd(4, 10)).toBe(false);
    // Selection not reported yet: do not move the scroller.
    expect(typedAtEnd(null, 0)).toBe(false);
  });

  it("puts a non-scrolling input inside the SDK's ScrollView on phones", () => {
    expect(editorSource).toMatch(/import \{[^}]*\bScrollView\b[^}]*\} from "@getpaseo\/plugin\/client\/ui"/);
    expect(editorSource).toMatch(/import \{[^}]*\bTextInput\b[^}]*\} from "@getpaseo\/plugin\/client\/ui"/);
    expect(editorSource).toContain("editorScrollOwner(Platform.OS)");
    const branch = editorSource.slice(editorSource.indexOf('scrollOwner === "scroller"'), editorSource.indexOf("// Read-only"));
    expect(branch).toMatch(/<ScrollView[\s\S]*keyboardShouldPersistTaps="handled"[\s\S]*<TextInput[^>]*scrollEnabled=\{false\}[\s\S]*<\/ScrollView>/);
    // The web input keeps scrolling itself (no scrollEnabled there).
    const web = branch.slice(branch.indexOf(") : ("));
    expect(web).toMatch(/<TextInput key=\{mounted\.key\} \{\.\.\.inputProps\} style=/);
    expect(web).not.toContain("scrollEnabled");
    // The body stays bounded so the text area fills it between the context line and "Done".
    expect(editorSource).toContain("<Modal.Content scrollable={false}");
  });
});

describe("time picker wheels in a sheet", () => {
  it("take the touch on landing on phones, on the move on the web", () => {
    expect(wheelClaimsOnTouch("ios")).toBe(true);
    expect(wheelClaimsOnTouch("android")).toBe(true);
    expect(wheelClaimsOnTouch("web")).toBe(false);
  });

  it("tell a tap from a drag", () => {
    expect(isWheelTap(0, 0)).toBe(true);
    expect(isWheelTap(WHEEL_TAP_SLOP - 1, -(WHEEL_TAP_SLOP - 1))).toBe(true);
    expect(isWheelTap(0, WHEEL_TAP_SLOP)).toBe(false);
    expect(isWheelTap(-WHEEL_TAP_SLOP, 0)).toBe(false);
  });

  it("type on the centre row, bring another row to the centre", () => {
    expect(wheelTapAction(7, 7, 7)).toEqual({ type: "type" });
    expect(wheelTapAction(9, 7, 7)).toEqual({ type: "move", rows: 2 });
    expect(wheelTapAction(5, 7, 7)).toEqual({ type: "move", rows: -2 });
    // While gliding to row 10, a tap on row 8 goes back two rows from there.
    expect(wheelTapAction(8, 9, 10)).toEqual({ type: "move", rows: -2 });
  });

  it("claim at touch start, block native gestures, and tap rows themselves", () => {
    expect(wheelSource).toContain("const CLAIM_ON_TOUCH = wheelClaimsOnTouch(Platform.OS);");
    expect(wheelSource).toContain("onStartShouldSetPanResponder: () => CLAIM_ON_TOUCH,");
    expect(wheelSource).toContain("onStartShouldSetPanResponderCapture: () => CLAIM_ON_TOUCH,");
    expect(wheelSource).toContain("onShouldBlockNativeResponder: () => true,");
    expect(wheelSource).toContain("onPanResponderTerminationRequest: () => false,");
    expect(wheelSource).toMatch(/CLAIM_ON_TOUCH && row !== null && isWheelTap\(gesture\.dx, gesture\.dy\)/);
    expect(wheelSource).toMatch(/onTouchStart=\{\(\) => \{\s*touchedRow\.current = index;/);
  });
});
