import { describe, expect, it } from "vitest";
import { validateBatch } from "../server/validation/validate";
import reviewForm from "./fixtures/decision-review.json";

const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

function create(components: unknown[], extra: Record<string, unknown> = {}) {
  return [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG, components, ...extra } }];
}

function messagesOf(messages: unknown[]) {
  return validateBatch(messages, {}).issues.map((issue) => `${issue.path}: ${issue.message}`);
}

describe("validateBatch", () => {
  it("accepts the decision review fixture", () => {
    const { issues, result } = validateBatch(reviewForm, {});
    expect(issues).toEqual([]);
    expect(result?.touched).toEqual(["feature_review"]);
  });

  it("reports a wrong literal type once, at its path", () => {
    const issues = messagesOf(create([{ id: "root", component: "Text", text: 5 }]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("/messages/0/createSurface/components/0/text: expected a string");
  });

  it("reports unknown functions and bad arguments precisely", () => {
    const unknown = messagesOf(create([{ id: "root", component: "Text", text: { "@call": "upper", args: {} } }]));
    expect(unknown).toEqual([expect.stringContaining('/components/0/text/@call: unknown function "upper"')]);
    const badArg = messagesOf(
      create([{ id: "root", component: "Text", text: { "@call": "formatString", args: { value: "x", extra: 1 } } }]),
    );
    expect(badArg[0]).toContain('unknown argument "extra" for formatString');
  });

  it("reports unknown properties and enum mistakes", () => {
    const issues = messagesOf(
      create([
        {
          id: "root",
          component: "ChoicePicker",
          options: [{ label: "A" }],
          value: { "@path": "/x" },
          variant: "single",
          color: "red",
        },
      ]),
    );
    expect(issues.join("\n")).toContain('unknown property "color"');
    expect(issues.join("\n")).toContain('variant: must be one of "multipleSelection", "mutuallyExclusive"');
    expect(issues.join("\n")).toContain('options/0: missing required property "value"');
  });

  it("rejects invalid ids, unknown components and template paths written as bindings", () => {
    const issues = messagesOf(
      create([
        { id: "root", component: "List", children: { componentId: "row", path: { "@path": "/items" } } },
        { id: "row-1", component: "Txt", text: "x" },
      ]),
    ).join("\n");
    expect(issues).toContain("plain JSON Pointer string");
    expect(issues).toContain('"row-1" is not a valid id');
    expect(issues).toContain('unknown component "Txt"');
  });

  it("checks structure: root, dangling references, cycles", () => {
    expect(messagesOf(create([{ id: "main", component: "Text", text: "x" }])).join("\n")).toContain('no component with id "root"');
    expect(messagesOf(create([{ id: "root", component: "Column", children: ["missing"] }])).join("\n")).toContain(
      'references missing component "missing"',
    );
    expect(
      messagesOf(
        create([
          { id: "root", component: "Column", children: ["a"] },
          { id: "a", component: "Card", child: "root" },
        ]),
      ).join("\n"),
    ).toContain("circular");
  });

  it("resolves catalogs as the official cases do, and requires the version", () => {
    // catalogId is optional in the spec; a surface without it has no default catalog, and a
    // component that names none cannot be resolved (no fallback, even with a single catalog).
    const missingCatalog = messagesOf([{ version: "1.0", createSurface: { surfaceId: "s", components: [{ id: "root", component: "Divider" }] } }]);
    expect(missingCatalog.join("\n")).toContain("has no default catalogId");
    expect(missingCatalog.join("\n")).toContain(`give createSurface "catalogId": "${CATALOG}"`);
    const named = [{ version: "1.0", createSurface: { surfaceId: "s", components: [{ id: "root", component: "Divider", "@catalogId": CATALOG }] } }];
    expect(messagesOf(named)).toEqual([]);
    const other = messagesOf([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: "https://example.com/other.json", components: [{ id: "root", component: "Divider" }] } }]);
    expect(other.join("\n")).toContain("Catalog not found");
    // createSurface alone is allowed (components may follow); the agent is told nothing is shown yet.
    const alone = validateBatch([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG } }], {});
    expect(alone.issues).toEqual([]);
    expect(alone.warnings[0]?.message).toContain("has no components yet");
    const noVersion = messagesOf([{ createSurface: { surfaceId: "s", catalogId: CATALOG } }]);
    expect(noVersion.join("\n")).toContain('missing required property "version"');
  });

  it("rejects integrity errors against existing surfaces", () => {
    const first = validateBatch(reviewForm, {});
    const again = validateBatch(reviewForm, first.result!.surfaces);
    expect(again.issues[0]?.message).toContain("already exists");
    const update = validateBatch([{ version: "1.0", updateDataModel: { surfaceId: "nope", value: {} } }], {});
    expect(update.issues[0]?.message).toContain("does not exist");
  });

  it("rejects formatString templates that do not parse", () => {
    const issues = messagesOf(
      create([{ id: "root", component: "Text", text: { "@call": "formatString", args: { value: "Hi ${name" } } }]),
    );
    expect(issues.join("\n")).toContain("Unclosed interpolation");
  });

  it("explains bad actions and checks", () => {
    const issues = messagesOf(
      create([
        { id: "root", component: "Button", child: "l", action: { event: { name: "go", context: { a: { "@path": 1 } } } } },
        { id: "l", component: "Text", text: "Go" },
        { id: "f", component: "TextField", label: "L", value: { "@path": "/x" }, "@checks": [{ condition: { "@call": "required" } }] },
      ]),
    ).join("\n");
    expect(issues).toContain("/components/0/action/event/context/a/@path: must be a JSON Pointer string");
    expect(issues).toContain('/components/2/@checks/0/condition: required needs "args"');
  });
});
