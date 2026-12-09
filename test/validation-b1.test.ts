import { describe, expect, it } from "vitest";
import { validateBatch } from "../server/validation/validate";

const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

function create(components: unknown[], dataModel: unknown = {}) {
  return [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG, components, dataModel } }];
}
const issuesOf = (components: unknown[], dataModel?: unknown) =>
  validateBatch(create(components, dataModel), {}).issues.map((issue) => `${issue.path}: ${issue.message}`);

describe("validation of the B-1 components and functions", () => {
  it("accepts every remaining component", () => {
    const components = [
      { id: "root", component: "Column", children: ["img", "icon", "video", "audio", "tabs", "modal", "slider", "when"] },
      { id: "img", component: "Image", url: "https://example.com/a.png", fit: "cover", variant: "header", description: "A" },
      { id: "icon", component: "Icon", name: "accountCircle" },
      { id: "video", component: "Video", url: "https://example.com/a.mp4", posterUrl: "https://example.com/p.png" },
      { id: "audio", component: "AudioPlayer", url: "https://example.com/a.mp3", description: "Episode" },
      { id: "tabs", component: "Tabs", tabs: [{ title: "One", child: "t1" }, { title: "Two", child: "t2" }] },
      { id: "t1", component: "Text", text: "one" },
      { id: "t2", component: "Text", text: "two" },
      { id: "modal", component: "Modal", trigger: "open", content: "body" },
      { id: "open", component: "Button", child: "openText", action: { event: { name: "x" } } },
      { id: "openText", component: "Text", text: "Details" },
      { id: "body", component: "Text", text: "Hello" },
      { id: "slider", component: "Slider", label: "Rating", min: 0, max: 10, steps: 10, value: { "@path": "/rating" } },
      { id: "when", component: "DateTimeInput", label: "When", enableDate: true, enableTime: true, min: "2026-01-01T00:00:00Z", value: { "@path": "/when" } },
    ];
    expect(issuesOf(components, { rating: 3, when: "" })).toEqual([]);
  });

  it("accepts all basic functions", () => {
    const text = (id: string, call: unknown) => ({ id, component: "Text", text: call });
    const components = [
      { id: "root", component: "Column", children: ["a", "b", "c", "d", "e", "f"] },
      text("a", { "@call": "formatNumber", args: { value: 1234.5, decimals: 1 } }),
      text("b", { "@call": "formatCurrency", args: { value: 5, currency: "USD" } }),
      text("c", { "@call": "formatDate", args: { value: "2026-01-02", format: "MMM d" } }),
      text("d", { "@call": "pluralize", args: { value: { "@path": "/n" }, one: "1 item", other: "items" } }),
      text("e", { "@call": "formatString", args: { value: "${formatNumber(value: ${/n}, decimals: 2)} ${pluralize(value: 2, other: 'x')}" } }),
      { id: "f", component: "TextField", label: "Code", value: { "@path": "/code" }, "@checks": [{ condition: { "@call": "regex", args: { value: { "@path": "/code" }, pattern: "^[A-Z]{3}$" } }, message: "Three capitals" }] },
    ];
    expect(issuesOf(components, { n: 3, code: "" })).toEqual([]);
  });

  it("rejects unsafe or unsupported regex patterns with a message the agent can act on", () => {
    const field = (pattern: string) => ({ id: "root", component: "TextField", label: "x", value: { "@path": "/x" }, "@checks": [{ condition: { "@call": "regex", args: { value: { "@path": "/x" }, pattern } }, message: "m" }] });
    const nested = issuesOf([field("(a+)+$")], { x: "" });
    expect(nested).toHaveLength(1);
    expect(nested[0]).toContain("NESTED_QUANTIFIER");
    expect(nested[0]).toContain("/args");
    expect(issuesOf([field("(a)\\1")], { x: "" })[0]).toContain("UNSUPPORTED_SYNTAX");
    expect(issuesOf([field("a".repeat(257))], { x: "" })[0]).toContain("PATTERN_TOO_LONG");
  });

  it("rejects unsafe regex patterns inside formatString templates too", () => {
    const issues = issuesOf([{ id: "root", component: "Text", text: { "@call": "formatString", args: { value: "${regex(value: 'aaa', pattern: '(a+)+$')}" } } }]);
    expect(issues.join("\n")).toContain("NESTED_QUANTIFIER");
  });

  it("allows openUrl only as a Button action, with an allowed URL", () => {
    const button = (action: unknown) => [
      { id: "root", component: "Button", child: "label", action },
      { id: "label", component: "Text", text: "Open" },
    ];
    expect(issuesOf(button({ functionCall: { "@call": "openUrl", args: { url: "https://example.com" } } }))).toEqual([]);
    expect(issuesOf(button({ functionCall: { "@call": "openUrl", args: { url: "javascript:alert(1)" } } })).join("\n")).toMatch(/openUrl.*scheme/);
    const passive = issuesOf([{ id: "root", component: "Text", text: { "@call": "openUrl", args: { url: "https://example.com" } } }]);
    expect(passive.join("\n")).toContain("runs only from a user gesture");
    const templated = issuesOf([{ id: "root", component: "Text", text: { "@call": "formatString", args: { value: "${openUrl(url: 'https://example.com')}" } } }]);
    expect(templated.join("\n")).toContain("runs only from a user gesture");
  });
});
