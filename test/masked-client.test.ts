/**
 * The device never shows an edit typed into an obscured field as text in the review UI:
 * neither in the conflict list under the form when the row carries no prepared conflict
 * texts (an old row, or trimmed by `fitRowToBudget`), nor in the inline conflict of the field
 * when the agent made it a plain field in the same update.
 */
import { describe, expect, it } from "vitest";
import reviewFrameSource from "../client/renderer/ReviewFrame.tsx?raw";
import { inlineConflictTexts, maskedBasesOf, reviewInfoOf, withMaskedBases } from "../client/state/review";
import { displayValue } from "../shared/changes/display";
import { digestText, matchesHash } from "../shared/changes/hash";
import { createScope } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { HIDDEN } from "../shared/i18n/text";

const SECRET = "Hunter2Secret!";

describe("finding 3a: the conflict list without prepared texts", () => {
  const row = (masked: boolean) => ({
    pending: {},
    notices: [],
    drafts: { "/secret": { base: "agent proposal", conflict: true, ...(masked ? { masked: true } : {}) } },
    dataModel: { secret: SECRET },
  });

  it("hides both sides of a masked conflict", () => {
    const [item] = reviewInfoOf(row(true)).conflictItems;
    expect(item).toMatchObject({ path: "/secret", mine: HIDDEN, theirs: HIDDEN });
    expect(JSON.stringify(item)).not.toContain("Hunter2");
    expect(JSON.stringify(item)).not.toContain("agent proposal");
  });

  it("an ordinary conflict reads the data as before", () => {
    const [item] = reviewInfoOf(row(false)).conflictItems;
    expect(item).toMatchObject({ mine: SECRET, theirs: "agent proposal" });
  });
});

describe("B: the inline change line of a component that reads a typed password", () => {
  const echo = (prefix: string) => ({ id: "echo", component: "Text", text: { "@call": "formatString", args: { value: `${prefix}: \${/secret}` } } });
  const drafts = { "/secret": { base: "", masked: true } };
  const model = { secret: SECRET };

  it("reads the agent's value under a masked edit, not the password", () => {
    const bases = maskedBasesOf(drafts, model, []);
    expect([...bases.entries()]).toEqual([["/secret", ""]]);
    const scope = withMaskedBases(createScope(model as never, FUNCTIONS), bases);
    expect(displayValue(echo("B"), "text", scope).text).toBe("B:");
    // The defect: the raw data quotes it.
    expect(displayValue(echo("B"), "text", createScope(model as never, FUNCTIONS)).text).toContain("Hunter2");
  });

  it("a revert reads like the acknowledged text again, so the line goes", () => {
    const scope = withMaskedBases(createScope(model as never, FUNCTIONS), maskedBasesOf(drafts, model, []));
    expect(matchesHash(displayValue(echo("A"), "text", scope).text, digestText("A:"))).toBe(true);
  });

  it("an unsaved masked edit on this device reads the row's value under it", () => {
    const bases = maskedBasesOf({}, { secret: "agent" }, [{ seq: 1, path: "/secret", value: SECRET, base: { value: "agent" }, masked: true }]);
    expect([...bases.entries()]).toEqual([["/secret", "agent"]]);
    expect(maskedBasesOf({}, model, [{ seq: 1, path: "/note", value: "plain", base: {} }]).size).toBe(0);
    // A draft with no agent value under it reads as nothing.
    const none = withMaskedBases(createScope(model as never, FUNCTIONS), new Map([["/secret", undefined]]));
    expect(displayValue(echo("B"), "text", none).text).toBe("B:");
  });

  it("ReviewFrame compares and words change lines in that scope", () => {
    expect(reviewFrameSource).toContain("const compared = withMaskedBases(scope, maskedBases);");
    expect(reviewFrameSource).toContain("const now = displayValue(def, propPath, compared);");
  });
});

describe("finding 3b: the inline conflict of a field", () => {
  const scope = createScope({ secret: SECRET } as never, FUNCTIONS);
  const field = { id: "pw", component: "TextField", label: "Password", variant: "shortText", value: { "@path": "/secret" } };

  it("hides both sides of a masked edit, also on a field that is no longer obscured", () => {
    expect(inlineConflictTexts(field, scope, "/secret", { base: "visible", conflict: true, masked: true })).toEqual({ mine: HIDDEN, theirs: HIDDEN });
  });

  it("an ordinary edit shows both values as the field reads them", () => {
    expect(inlineConflictTexts(field, scope, "/secret", { base: "visible", conflict: true })).toEqual({ mine: SECRET, theirs: "visible" });
  });
});
