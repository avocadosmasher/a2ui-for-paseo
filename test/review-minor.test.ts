/**
 * Smaller review findings on the plugin's own components:
 * 8. adding or removing an OpenChoicePicker's `otherLabel` is a tracked text change;
 * 9a. an input inside a Question with an empty title is named by the nearest non-empty title,
 *     in the answer summary as in the change-tracking names;
 * 9b. a whitespace-only `otherLabel` falls back to the default wording on the device too;
 * 9c. an unlabelled input inside a Question is named by its title for screen readers and in
 *     the date picker's sheet;
 * 9d. the JSON description says before both mix-in rules that they need the catalog id.
 */
import { describe, expect, it } from "vitest";
import { otherRowLabel } from "../client/components/open-choice-logic";
import { groupName, inputName } from "../client/components/question-logic";
import dateTimeSource from "../client/components/DateTimeInput.tsx?raw";
import sliderSource from "../client/components/Slider.tsx?raw";
import openChoiceSource from "../client/components/OpenChoicePicker.tsx?raw";
import { MIX_IN_CATALOG_RULE, OPEN_CHOICE_RULE, QUESTION_RULE, renderToolDescription } from "../server/prompt/tool-description";
import { validateBatch } from "../server/validation/validate";
import { PASEO_CATALOG_ID } from "../shared/a2ui/catalogs";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import { summarizeInputs } from "../shared/action/summary";
import { inputLabel } from "../shared/changes/labels";
import { slotPaths } from "../shared/changes/slots";
import { FUNCTIONS } from "../shared/functions/registry";
import { AGENT_ID, fakePaseo } from "./helpers/fake-paseo";

const tag = { "@catalogId": PASEO_CATALOG_ID };
const picker = (extra: Record<string, unknown> = {}) => ({ id: "pick", component: "OpenChoicePicker", ...tag, label: "Pick", options: [{ label: "A", value: "a" }], value: { "@path": "/x" }, ...extra });

describe("finding 8: otherLabel added or removed", () => {
  const form = (extra: Record<string, unknown> = {}) => [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Column", children: ["pick"] }, picker(extra)], dataModel: { x: [] } } }];
  const update = (extra: Record<string, unknown> = {}) => [{ version: "1.0", updateComponents: { surfaceId: "s", components: [picker(extra)] } }];

  it("is a change of that text to acknowledge, both ways", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    await app.render(form());
    await app.endTurn();
    await app.render(update({ otherLabel: "Another date" }));
    expect(Object.keys(fake.surface("s").pending)).toEqual(["pick@/#otherLabel"]);
    const fake2 = fakePaseo();
    const app2 = fake2.connect();
    await app2.render(form({ otherLabel: "Another date" }));
    await app2.endTurn();
    await app2.render(update());
    expect(Object.keys(fake2.surface("s").pending)).toEqual(["pick@/#otherLabel"]);
    expect(AGENT_ID).toBeTruthy();
  });

  it("is a slot also while absent", () => {
    expect(slotPaths(picker() as never)).toContain("otherLabel");
  });
});

describe("finding 9a: the nearest non-empty title", () => {
  const nested = (innerTitle: string) => [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "s",
        catalogId: BASIC_CATALOG_ID,
        components: [
          { id: "root", component: "Column", children: ["outer"] },
          { id: "outer", component: "Question", ...tag, title: "Release timing", child: "inner" },
          { id: "inner", component: "Question", ...tag, title: innerTitle, child: "when" },
          { id: "when", component: "ChoicePicker", options: [{ label: "Later", value: "later" }], value: { "@path": "/x" } },
        ],
        dataModel: { x: ["later"] },
      },
    },
  ];

  it("names the input in the summary and in the change-tracking names alike", () => {
    for (const inner of ["", "   ", "**  **"]) {
      const state = validateBatch(nested(inner), {}).result!.surfaces.s!;
      expect(summarizeInputs(state, FUNCTIONS), JSON.stringify(inner)).toEqual(["- Release timing: Later"]);
      expect(inputLabel(state.components, state.dataModel, FUNCTIONS, "when", "/")!.label, JSON.stringify(inner)).toBe("Release timing");
    }
    const state = validateBatch(nested("Which sprint?"), {}).result!.surfaces.s!;
    expect(summarizeInputs(state, FUNCTIONS)).toEqual(["- Which sprint?: Later"]);
  });
});

describe("finding 9b: a blank otherLabel on the device", () => {
  it("falls back to the default wording", () => {
    expect(otherRowLabel("   ", "Other")).toBe("Other");
    expect(otherRowLabel("", "Other")).toBe("Other");
    expect(otherRowLabel("Another date", "Other")).toBe("Another date");
    expect(openChoiceSource).toContain('otherRowLabel(def.otherLabel !== undefined ? evaluateString(def.otherLabel, scope).value : "", t("choice.other"))');
  });
});

describe("finding 9c: an unlabelled input inside a Question", () => {
  it("is named by the title, else by its own label, else by nothing", () => {
    expect(inputName("", "Release timing")).toBe("Release timing");
    expect(inputName("  ", "**Release** timing")).toBe("Release timing");
    expect(inputName("When", "Release timing")).toBe("When");
    expect(inputName("", null)).toBe("");
    // A group of options gets the title as its name when it has no label.
    expect(groupName("", "", "Release timing")).toBe("Release timing");
    expect(groupName("Release timing", "", "Release timing")).toBe("Release timing");
    expect(groupName("Pick", "Pick", "Release timing")).toBeUndefined();
    expect(groupName("", "", null)).toBeUndefined();
  });

  it("the slider and the date picker use it", () => {
    expect(sliderSource).toContain('accessibilityLabel={a11y.label ?? (name || t("slider.name"))}');
    expect(dateTimeSource).toContain("const title = name ||");
  });
});

describe("finding 9d: the catalog id in the JSON description", () => {
  it("is said once, before both rules that need it, and not in Express", () => {
    const json = renderToolDescription("json");
    expect(json).toContain(`\n${MIX_IN_CATALOG_RULE}\n${OPEN_CHOICE_RULE.json}\n${QUESTION_RULE.json}\n`);
    expect(MIX_IN_CATALOG_RULE).toContain(`"@catalogId":"${PASEO_CATALOG_ID}"`);
    expect(QUESTION_RULE.json).not.toContain("@catalogId");
    expect(OPEN_CHOICE_RULE.json).not.toContain("@catalogId");
    expect(renderToolDescription("express")).not.toContain("@catalogId");
  });
});
