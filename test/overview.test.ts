/**
 * The listing page of the plugin: `OVERVIEW.md` and its translations (`OVERVIEW.<tag>.md`,
 * shipped by `package.json`'s `files`). A translation is a complete copy, so it must follow
 * the English page, and the registry's publication validator rejects install commands in any
 * of them.
 */
import { describe, expect, it } from "vitest";
import { ko } from "./helpers/translate";

const overviews = import.meta.glob(["../OVERVIEW.md", "../OVERVIEW.*.md"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const english = overviews["../OVERVIEW.md"]!;
const korean = overviews["../OVERVIEW.ko.md"]!;

const shape = (text: string) => ({
  sections: (text.match(/^## /gm) ?? []).length,
  points: (text.match(/^- /gm) ?? []).length,
  paragraphs: text.split(/\n\s*\n/).filter((block) => block.trim() !== "").length,
});

describe("the listing page", () => {
  it("is published in English and Korean", () => {
    expect(Object.keys(overviews).sort()).toEqual(["../OVERVIEW.ko.md", "../OVERVIEW.md"]);
    expect(english).toMatch(/English and Korean/);
    expect(korean).toMatch(/영어와 한국어/);
  });

  it("the Korean page has the sections, points and paragraphs of the English one", () => {
    expect(shape(korean)).toEqual(shape(english));
    // Names that are the same in every language appear on both pages.
    for (const name of ["a2ui_render", "a2ui-for-paseo/enabled=false", "@a2ui/agent", "callRendererFunction", "60 KiB", "0.19.1"]) {
      expect(english, name).toContain(name);
      expect(korean, name).toContain(name);
    }
  });

  it("names no install command (the publication validator rejects them)", () => {
    for (const [file, text] of Object.entries(overviews)) {
      for (const forbidden of ["paseo plugin add", "npm install", "npm i"]) expect(text.includes(forbidden), `${file}: ${forbidden}`).toBe(false);
    }
  });

  it("quotes the Korean UI with the words the Korean UI uses", () => {
    for (const key of ["form.editAgain", "review.acknowledge", "conflict.keepMine", "settings.format"] as const) {
      expect(korean, key).toContain(`“${ko(key)}”`);
    }
  });
});
