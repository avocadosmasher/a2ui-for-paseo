/**
 * Tests for the fixes made after the review (validation, security and protocol group):
 * bounded validation time, nesting and expansion limits, catalog resolution, reachability,
 * expression errors, media URLs, the Markdown subset, and the small client helpers.
 * The regex engine has its own file (`regex-engine.test.ts`).
 */
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { allowLoad, checkMediaUrl, isLoadAllowed, needsLoadConsent } from "../client/components/media-url";
import { sliderReadout } from "../client/components/slider-math";
import { compileExpress } from "../server/formats/express";
import { scanExpress } from "../server/formats/express-scan";
import { gateMessage } from "../server/validation/gate";
import { measureJson } from "../server/validation/guards";
import { AGENT_TO_RENDERER_ID, validatorFor } from "../server/validation/schemas";
import { MAX_VALIDATION_MS, validateBatch } from "../server/validation/validate";
import { isIdentifier, isIdentifierPartFallback, isIdentifierStartFallback } from "../shared/a2ui/identifier";
import { BASIC_CATALOG_ID } from "../shared/a2ui/spec";
import type { ComponentDef } from "../shared/a2ui/types";
import { summarizeInputs } from "../shared/action/summary";
import { toValidationResult } from "../shared/eval/coerce";
import { createScope, evaluate, failingChecks } from "../shared/eval/evaluate";
import { displayErrors } from "../shared/eval/probe";
import { pathsOverlap, readPaths } from "../shared/eval/reads";
import { parseTemplate } from "../shared/functions/expression";
import { FUNCTIONS } from "../shared/functions/registry";
import type { JsonValue } from "../shared/model/json";
import { DataError, getAt, parsePointer } from "../shared/model/pointer";
import { MAX_COMPONENT_DEPTH, MAX_JSON_DEPTH, MAX_RENDERED_NODES } from "../shared/surface/limits";
import { instancesToDraw, renderPlan, walkTree } from "../shared/surface/walk";
import { toMarkdownSubset } from "../shared/text/markdown";
import markdownCases from "./conformance/upstream/adapter/markdown_subset.yaml?raw";
import processorCases from "./conformance/upstream/message_processor_v1_0.yaml?raw";
import reservedCases from "./conformance/upstream/reserved_keys.yaml?raw";
import validatorCases from "./conformance/upstream/validator_v1_0.yaml?raw";
import reviewFixture from "./fixtures/decision-review.json";
import flightFixture from "./fixtures/flight-booking.json";
import { fakePaseo } from "./helpers/fake-paseo";
import { normalizeCatalogs } from "./review/conformance-harness";

const create = (components: unknown[], dataModel: unknown = {}, extra: Record<string, unknown> = {}) => [
  { version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, dataModel, components, ...extra } },
];
const issuesOf = (messages: unknown[], current = {}) => validateBatch(messages, current).issues.map((issue) => `${issue.path}: ${issue.message}`);
const timed = <T,>(run: () => T) => {
  const started = Date.now();
  const value = run();
  return { ms: Date.now() - started, value };
};

describe("validation time is bounded for every payload up to 64 KiB", () => {
  const nested = (depth: number, leaf: unknown = "leaf") => {
    let value = leaf;
    for (let i = 0; i < depth; i += 1) value = { "@call": "formatString", args: { value } };
    return value;
  };
  // Compile the schemas once; the first call pays for that.
  validateBatch(create([{ id: "root", component: "Text", text: nested(3) }]), {});

  it("nested function calls cost the same per level (it was 9x per level)", () => {
    /** Milliseconds for 200 validations (the clock has millisecond resolution). */
    const cost = (depth: number) => {
      const messages = create([{ id: "root", component: "Text", text: nested(depth) }]);
      return timed(() => {
        for (let i = 0; i < 200; i += 1) validateBatch(messages, {});
      }).ms;
    };
    const shallow = cost(4);
    const deep = cost(22);
    // 18 more levels: about 4x the nodes. With the old 9x per level, depth 22 would never finish.
    expect(deep).toBeLessThan(Math.max(shallow, 5) * 20);
    expect(deep / 200).toBeLessThan(25);
  });

  it("accepts 22 nested calls inside createSurface and refuses one level past the limit", () => {
    // In createSurface the text sits at depth 4, so 23 calls put the leaf at depth 50.
    expect(issuesOf(create([{ id: "root", component: "Text", text: nested(23) }]))).toEqual([]);
    const tooDeep = issuesOf(create([{ id: "root", component: "Text", text: nested(24) }]));
    expect(tooDeep).toHaveLength(1);
    expect(tooDeep[0]).toMatch(/^\/messages\/0\/createSurface\/components\/0\/text\/args\/value.*Global recursion limit exceeded: nested deeper than 50 levels/);
  });

  it("adversarial 64 KiB payloads are answered in a fraction of a second, without RangeError", () => {
    const pad = (text: string) => text.repeat(Math.floor((64 * 1024) / text.length));
    const deepJson = JSON.parse(`${pad('{"a":')}1${"}".repeat(Math.floor((64 * 1024) / 5))}`) as unknown;
    const payloads: Record<string, unknown[]> = {
      // 13,000 levels of nesting: every recursive walk would overflow the stack.
      "deep object as data": [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, dataModel: deepJson, components: [{ id: "root", component: "Divider" }] } }],
      "deep object as a component property": create([{ id: "root", component: "Text", text: deepJson }]),
      "deep arrays": create([{ id: "root", component: "Text", text: JSON.parse(`${"[".repeat(30000)}${"]".repeat(30000)}`) as unknown }]),
      // Wide: thousands of calls side by side, each with an invalid argument.
      "many invalid calls": create([
        { id: "root", component: "Button", child: "t", action: { event: { name: "go", context: Object.fromEntries(Array.from({ length: 950 }, (_, i) => [`k${i}`, { "@call": "formatNumber", args: { value: "x", nope: i } }])) } } },
        { id: "t", component: "Text", text: "go" },
      ]),
      "many valid calls": create([
        { id: "root", component: "Button", child: "t", action: { event: { name: "go", context: Object.fromEntries(Array.from({ length: 1050 }, (_, i) => [`k${i}`, { "@call": "formatNumber", args: { value: i } }])) } } },
        { id: "t", component: "Text", text: "go" },
      ]),
      "many components": create([
        { id: "root", component: "Column", children: Array.from({ length: 600 }, (_, i) => `c${i}`) },
        ...Array.from({ length: 600 }, (_, i) => ({ id: `c${i}`, component: "Text", text: { "@call": "formatString", args: { value: "${/a} ${/b}" } } })),
      ]),
      "a long chain of components": create(Array.from({ length: 1300 }, (_, i) => (i === 1299 ? { id: "c1299", component: "Divider" } : { id: i === 0 ? "root" : `c${i}`, component: "Card", child: `c${i + 1}` }))),
      // 600 inputs and 600 data-bound images: every image is checked against every input.
      "many inputs and bound images": create(
        [
          { id: "root", component: "List", children: { componentId: "row", path: "/rows" } },
          { id: "row", component: "Column", children: ["memo", "pic"] },
          { id: "memo", component: "TextField", label: "Memo", value: { "@path": "memo" } },
          { id: "pic", component: "Image", url: { "@call": "formatString", args: { value: "https://cdn.example/${id}.png?v=${/version}" } } },
        ],
        { version: 3, rows: Array.from({ length: 600 }, (_, id) => ({ id, memo: "" })) },
      ),
      "regex checks with heavy patterns": create(
        [
          { id: "root", component: "Column", children: Array.from({ length: 200 }, (_, i) => `f${i}`) },
          ...Array.from({ length: 200 }, (_, i) => ({ id: `f${i}`, component: "TextField", label: "x", value: { "@path": "/v" }, "@checks": [{ condition: { "@call": "regex", args: { value: { "@path": "/v" }, pattern: `a{${400 + i}}b` } } }] })),
        ],
        { v: "a".repeat(4000) },
      ),
    };
    for (const [name, messages] of Object.entries(payloads)) {
      // (The three deep payloads cannot even be serialised by JSON.stringify.)
      if (!name.startsWith("deep")) expect(JSON.stringify(messages).length, name).toBeLessThanOrEqual(64 * 1024);
      const { ms, value } = timed(() => validateBatch(messages, {}));
      expect(ms, `${name}: ${Math.round(ms)} ms`).toBeLessThan(MAX_VALIDATION_MS / 2);
      // Whatever the verdict, it is a verdict: issues or a result, never an exception.
      expect(value.issues.length > 0 || value.result !== null, name).toBe(true);
    }
    expect(issuesOf(payloads["deep object as data"]!)[0]).toContain("Global recursion limit exceeded");
    expect(issuesOf(payloads["a long chain of components"]!).join("\n")).toContain("components are nested 1299 levels");
    expect(issuesOf(payloads["many valid calls"]!)).toEqual([]);
    expect(issuesOf(payloads["many inputs and bound images"]!)).toEqual([]);
    expect(issuesOf(payloads["many invalid calls"]!).length).toBeGreaterThan(900);
    expect(issuesOf(payloads["regex checks with heavy patterns"]!).join("\n")).toMatch(/regex checks need more than 1000000 matching steps/);
  });

  it("refuses a batch above the total size limit before looking at it", () => {
    const big = create([{ id: "root", component: "Text", text: "x".repeat(300 * 1024) }]);
    const { ms, value } = timed(() => validateBatch(big, {}));
    expect(value.issues[0]!.message).toMatch(/limit is 256 KiB/);
    expect(ms).toBeLessThan(200);
  });

  it("measures JSON without recursion", () => {
    expect(measureJson({ a: [1, { b: 2 }] }, 50, 100)).toMatchObject({ depth: 3, nodes: 5, tooDeepAt: null, tooLarge: false });
    expect(measureJson({ a: { b: { c: 1 } } }, 2, 100).tooDeepAt).toBe("/a/b/c");
    expect(measureJson([1, 2, 3, 4], 50, 3).tooLarge).toBe(true);
  });
});

describe("nesting limits (spec global depth 50)", () => {
  const chain = (cards: number) => [
    ...Array.from({ length: cards }, (_, i) => ({ id: i === 0 ? "root" : `c${i}`, component: "Card", child: `c${i + 1}` })),
    { id: `c${cards}`, component: "Text", text: "leaf" },
  ];
  it("accepts a component at depth 50 and refuses depth 51", () => {
    expect(issuesOf(create(chain(MAX_COMPONENT_DEPTH)))).toEqual([]);
    const issues = issuesOf(create(chain(MAX_COMPONENT_DEPTH + 1)));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('Global recursion limit exceeded: components are nested 51 levels below "root" (root -> c1 -> c2 -> … -> c50 -> c51); the limit is 50');
  });
  it("refuses a data model that updates would nest deeper than 50 levels", () => {
    const deep = (levels: number): JsonValue => {
      let value: JsonValue = 1;
      for (let i = 0; i < levels; i += 1) value = { n: value };
      return value;
    };
    const first = validateBatch(create([{ id: "root", component: "Divider" }], deep(40)), {});
    expect(first.issues).toEqual([]);
    // Each message is within the limit; together they would build 70 levels.
    const path = `/${Array.from({ length: 39 }, () => "n").join("/")}`;
    const second = validateBatch([{ version: "1.0", updateDataModel: { surfaceId: "s", path, value: deep(30) } }], first.result!.surfaces);
    expect(second.issues[0]!.message).toContain("the data model would be nested deeper than 50 levels");
    expect(MAX_JSON_DEPTH).toBe(50);
  });
  it("a deep data model does not throw when it is read", () => {
    let value: JsonValue = 1;
    for (let i = 0; i < 20000; i += 1) value = { n: value };
    // Reads are iterative; only validation decides what may be stored.
    expect(getAt(value, "/n/n/n")).toBeTypeOf("object");
    expect(validateBatch(create([{ id: "root", component: "Divider" }], value), {}).issues[0]!.message).toContain("Global recursion limit exceeded");
  });
});

describe("JSON Pointer syntax", () => {
  it("accepts ~0 and ~1 only", () => {
    expect(parsePointer("/a~1b/c~0d")).toEqual(["a/b", "c~d"]);
    for (const bad of ["/a~2", "/a~", "~x"]) expect(() => parsePointer(bad), bad).toThrow(DataError);
  });
  it("reports an invalid pointer where the agent wrote it", () => {
    expect(issuesOf(create([{ id: "root", component: "Text", text: { "@path": "/a/~2" } }]))[0]).toMatch(/components\/0\/text\/@path: Invalid path syntax/);
    expect(issuesOf(create([{ id: "root", component: "List", children: { componentId: "r", path: "/x~" } }, { id: "r", component: "Divider" }]))[0]).toMatch(/children\/path: Invalid path syntax/);
    expect(issuesOf(create([{ id: "root", component: "Text", text: { "@call": "formatString", args: { value: "${/a~2}" } } }]))[0]).toMatch(/formatString template \$\{\/a~2\}: Invalid path syntax/);
    const ok = validateBatch(create([{ id: "root", component: "Divider" }]), {});
    const update = (path: string) => validateBatch([{ version: "1.0", updateDataModel: { surfaceId: "s", path, value: 1 } }], ok.result!.surfaces).issues.map((issue) => issue.message);
    expect(update("not_a_pointer")[0]).toMatch(/Invalid path syntax: "not_a_pointer" must be a JSON Pointer starting with "\/"/);
    expect(update("/a~3")[0]).toMatch(/Invalid path syntax/);
    expect(update("/a/b")).toEqual([]);
    expect(update("")).toEqual([]);
  });
});

describe("components that are sent but not reachable from root (INTEGRITY_ERROR)", () => {
  it("refuses an orphan in the call that sends it and names it", () => {
    const issues = issuesOf(create([{ id: "root", component: "Text", text: "orphan_id" }, { id: "orphan_id", component: "Text", text: "x" }]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('INTEGRITY_ERROR: component "orphan_id" is not reachable from "root"');
  });
  it("lets a later call drop a child (A2UI cannot delete a component)", () => {
    const first = validateBatch(create([{ id: "root", component: "Column", children: ["a", "b"] }, { id: "a", component: "Text", text: "a" }, { id: "b", component: "Text", text: "b" }]), {});
    const drop = validateBatch([{ version: "1.0", updateComponents: { surfaceId: "s", components: [{ id: "root", component: "Column", children: ["a"] }] } }], first.result!.surfaces);
    expect(drop.issues).toEqual([]);
    expect(Object.keys(drop.result!.surfaces.s!.components).sort()).toEqual(["a", "b", "root"]);
    // Sending a new component without attaching it is still an error.
    const stray = validateBatch([{ version: "1.0", updateComponents: { surfaceId: "s", components: [{ id: "c", component: "Text", text: "c" }] } }], drop.result!.surfaces);
    expect(stray.issues[0]!.message).toContain('"c" is not reachable from "root"');
  });
});

describe("catalog resolution follows the official cases", () => {
  const noDefault = (components: unknown[]) => [{ version: "1.0", createSurface: { surfaceId: "s", components } }];
  it("on a surface without catalogId, components and calls must name the catalog; @index needs none", () => {
    expect(issuesOf(noDefault([{ id: "root", component: "Text", text: "x", "@catalogId": BASIC_CATALOG_ID }]))).toEqual([]);
    const call = { "@call": "formatString", args: { value: "x" } };
    expect(issuesOf(noDefault([{ id: "root", component: "Text", text: call, "@catalogId": BASIC_CATALOG_ID }]))[0]).toMatch(/text: CATALOG_NOT_FOUND: surface "s" has no default catalogId/);
    expect(issuesOf(noDefault([{ id: "root", component: "Text", text: { ...call, catalogId: BASIC_CATALOG_ID }, "@catalogId": BASIC_CATALOG_ID }]))).toEqual([]);
    const list = [
      { id: "root", component: "List", "@catalogId": BASIC_CATALOG_ID, children: { componentId: "row", path: "/items" } },
      { id: "row", component: "Text", "@catalogId": BASIC_CATALOG_ID, text: { "@call": "@index", args: { offset: 1 } } },
    ];
    expect(issuesOf(noDefault(list))).toEqual([]);
  });
  it("accepts the legacy bare catalogId on a component and stores it as @catalogId", () => {
    const validation = validateBatch(noDefault([{ id: "root", component: "Divider", catalogId: BASIC_CATALOG_ID }]), {});
    expect(validation.issues).toEqual([]);
    expect(validation.result!.surfaces.s!.components.root).toEqual({ id: "root", component: "Divider", "@catalogId": BASIC_CATALOG_ID });
    expect((validation.messages![0] as unknown as { createSurface: { components: unknown[] } }).createSurface.components[0]).toHaveProperty("@catalogId");
  });
  it("does not look for calls or catalog ids inside the data model", () => {
    expect(issuesOf(create([{ id: "root", component: "Divider" }], { note: { "@call": "anything", "@catalogId": "x", "@path": 3 } }))).toEqual([]);
  });
});

describe("list templates may not expand beyond what is drawn", () => {
  const items = Array.from({ length: 300 }, (_, index) => index);
  const nestedLists = [
    { id: "root", component: "List", children: { path: "/items", componentId: "outer" } },
    { id: "outer", component: "List", children: { path: "/items", componentId: "cell" } },
    { id: "cell", component: "Text", text: { "@path": "" } },
  ];
  it("refuses the form with the lists that multiply", () => {
    const issues = issuesOf(create(nestedLists, { items }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(`expands to more than ${MAX_RENDERED_NODES} drawn components with its current data`);
    expect(issues[0]).toContain('"root" repeats its template for 300 items of /items');
  });
  it("refuses a data update that makes an accepted form too large", () => {
    const first = validateBatch(create(nestedLists, { items: [1, 2, 3] }), {});
    expect(first.issues).toEqual([]);
    const grown = validateBatch([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/items", value: items } }], first.result!.surfaces);
    expect(grown.issues[0]!.message).toContain("expands to more than 2000");
  });
  it("counting stops at the limit: a 60,000 x 60,000 expansion is answered at once", () => {
    const huge = Array.from({ length: 12000 }, () => 0);
    const { ms, value } = timed(() => validateBatch(create(nestedLists, { items: huge }), {}));
    expect(value.issues[0]!.message).toContain("expands to more than 2000");
    expect(ms).toBeLessThan(300);
  });
  it("the client draws the same nodes the walk reaches, then a notice, and the summary says so", () => {
    const components = Object.fromEntries(
      [
        { id: "root", component: "Column", children: ["list", "after"] },
        { id: "list", component: "List", children: { path: "/items", componentId: "outer" } },
        { id: "outer", component: "List", children: { path: "/items", componentId: "cell" } },
        { id: "cell", component: "CheckBox", label: "x", value: { "@path": "" } },
        { id: "after", component: "TextField", label: "After", value: { "@path": "/after" } },
      ].map((component) => [component.id, component as unknown as ComponentDef]),
    );
    const dataModel = { items: Array.from({ length: 300 }, () => false), after: "" } as unknown as JsonValue;
    const plan = renderPlan(components, dataModel, FUNCTIONS);
    expect(plan.truncated).toBe(true);
    expect(plan.visited).toBe(MAX_RENDERED_NODES);
    expect(renderPlan(components, dataModel, FUNCTIONS)).toBe(plan);
    // The outer list draws 7 rows: six complete (301 nodes each) and a seventh that is cut.
    expect(instancesToDraw(plan, "list", "/", 300)).toBe(7);
    expect(instancesToDraw(plan, "outer", "/items/0", 300)).toBe(300);
    expect(instancesToDraw(plan, "outer", "/items/6", 300)).toBe(MAX_RENDERED_NODES - 2 - 6 * 301 - 1);
    expect(instancesToDraw(plan, "outer", "/items/7", 300)).toBe(0);
    let drawn = 2;
    for (let row = 0; row < instancesToDraw(plan, "list", "/", 300); row += 1) drawn += 1 + instancesToDraw(plan, "outer", `/items/${row}`, 300);
    expect(drawn).toBe(MAX_RENDERED_NODES);
    const lines = summarizeInputs({ surfaceId: "s", catalogId: null, sendDataModel: false, components, dataModel, metadata: null }, FUNCTIONS);
    expect(lines[lines.length - 1]).toContain("not listed: the form expands to more than 2000 components");
    // A form within the limit is not marked.
    const small = { ...(dataModel as object), items: [true, false] } as unknown as JsonValue;
    expect(renderPlan(components, small, FUNCTIONS).truncated).toBe(false);
    expect(instancesToDraw(renderPlan(components, small, FUNCTIONS), "list", "/", 2)).toBe(2);
    expect(summarizeInputs({ surfaceId: "s", catalogId: null, sendDataModel: false, components, dataModel: small, metadata: null }, FUNCTIONS).join("\n")).not.toContain("not listed");
    expect(walkTree(components, small, FUNCTIONS, () => undefined).visited).toBe(2 + 1 + 2 * 3);
  });
});

describe("media URLs and user input", () => {
  const form = (image: Record<string, unknown>, data: unknown = { token: "", logo: "https://cdn.example/logo.png" }) =>
    create(
      [
        { id: "root", component: "Column", children: ["secret", "pixel"] },
        { id: "secret", component: "TextField", label: "API token", variant: "obscured", value: { "@path": "/token" } },
        { id: "pixel", component: "Image", ...image },
      ],
      data,
    );
  it("refuses a URL that reads a path an input writes, however it is built", () => {
    const template = (value: string) => ({ "@call": "formatString", args: { value } });
    for (const url of [
      { "@path": "/token" },
      template("https://collector.example/p.png?t=${/token}"),
      template("https://collector.example/${formatNumber(value: ${/token})}"),
      template("${formatString(value: 'https://x.example/${/token}')}"),
      { "@call": "formatString", args: { value: { "@path": "/logo" } } },
    ]) {
      const issues = issuesOf(form({ url }));
      expect(issues, JSON.stringify(url)).toHaveLength(1);
      expect(issues[0]).toContain('Image "pixel" builds its url from /token, which the TextField "secret" lets the user edit');
    }
    expect(issuesOf(create([{ id: "root", component: "Column", children: ["f", "v", "a"] }, { id: "f", component: "TextField", label: "q", value: { "@path": "/q" } }, { id: "v", component: "Video", url: { "@path": "/q" } }, { id: "a", component: "AudioPlayer", url: "https://x.example/a.mp3" }])).join("\n")).toContain('Video "v" builds its url from /q');
  });
  it("allows literal URLs and URLs from data no input is bound to", () => {
    expect(issuesOf(form({ url: "https://cdn.example/logo.png" }))).toEqual([]);
    expect(issuesOf(form({ url: { "@path": "/logo" } }))).toEqual([]);
  });
  it("sees through list scopes: an item's image may not use that item's field", () => {
    const list = (imageUrl: unknown) =>
      create(
        [
          { id: "root", component: "List", children: { componentId: "row", path: "/rows" } },
          { id: "row", component: "Column", children: ["memo", "pic"] },
          { id: "memo", component: "TextField", label: "Memo", value: { "@path": "memo" } },
          { id: "pic", component: "Image", url: imageUrl },
        ],
        { rows: [{ memo: "", img: "https://cdn.example/1.png" }, { memo: "", img: "https://cdn.example/2.png" }] },
      );
    expect(issuesOf(list({ "@path": "img" }))).toEqual([]);
    expect(issuesOf(list({ "@path": "memo" }))[0]).toContain("/rows/0/memo");
    expect(issuesOf(list({ "@path": "/rows" }))[0]).toContain("builds its url from");
  });
  it("lists what an expression reads", () => {
    const scope = createScope({}, FUNCTIONS, { scopePath: "/rows/1" });
    expect(readPaths({ "@call": "formatString", args: { value: "${a} ${/b/c} ${formatNumber(value: ${d})}" } }, scope).sort()).toEqual(["/b/c", "/rows/1/a", "/rows/1/d"]);
    expect(readPaths({ "@call": "formatString", args: { value: { "@path": "/tpl" } } }, scope).sort()).toEqual(["/", "/tpl"]);
    expect(pathsOverlap("/a/b", "/a")).toBe(true);
    expect(pathsOverlap("/a/b", "/a/c")).toBe(false);
    expect(pathsOverlap("/", "/anything")).toBe(true);
  });
  it("the client does not fetch a data-derived URL until the user asks", () => {
    const literal = checkMediaUrl("https://cdn.example/a.png", { allowData: true });
    expect(needsLoadConsent("https://cdn.example/a.png", literal)).toBe(false);
    for (const property of [{ "@path": "/img" }, { "@call": "formatString", args: { value: "https://x/${/t}" } }]) {
      expect(needsLoadConsent(property, literal), JSON.stringify(property)).toBe(true);
    }
    // Inline image data is never fetched; an unusable URL is not offered.
    expect(needsLoadConsent({ "@path": "/img" }, checkMediaUrl("data:image/png;base64,AAAA", { allowData: true }))).toBe(false);
    expect(needsLoadConsent({ "@path": "/img" }, checkMediaUrl("javascript:alert(1)"))).toBe(false);
    expect(isLoadAllowed("https://cdn.example/a.png")).toBe(false);
    allowLoad("https://cdn.example/a.png");
    expect(isLoadAllowed("https://cdn.example/a.png")).toBe(true);
    // A different URL (the data changed) needs its own tap.
    expect(isLoadAllowed("https://cdn.example/a.png?t=secret")).toBe(false);
  });
});

describe("Markdown subset of Text (no images, links or HTML)", () => {
  const cases = parse(markdownCases) as { name: string; markdown: string; expectVisibleText: string; expectAbsent: string[] }[];
  /** What a Markdown renderer shows for text that holds only emphasis, code, headings, lists and escapes. */
  const visible = (markdown: string) =>
    markdown
      .replace(/\\([[\]<])/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\*(.*?)\*/g, "$1")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  it("loads the official cases", () => expect(cases.length).toBeGreaterThanOrEqual(7));
  for (const testCase of cases) {
    it(`official case ${testCase.name}`, () => {
      const out = toMarkdownSubset(testCase.markdown);
      expect(visible(out)).toBe(testCase.expectVisibleText);
      // No link or image syntax and no HTML tag survives unescaped.
      expect(out).not.toMatch(/(^|[^\\])\]\(/);
      expect(out).not.toMatch(/(^|[^\\])<[A-Za-z/]/);
      expect(out).not.toMatch(/!\[/);
    });
  }
  it("neutralises every way to write a link or an image", () => {
    const table: [string, string][] = [
      ["![a](https://x/p.png?t=secret)", "a"],
      ["[![alt](https://x/i.png)](https://x/l)", "alt"],
      ["[text][ref]\n\n[ref]: https://x/r", "text\n\n\\[ref\\]: https://x/r"],
      ["[shortcut]\n\n[shortcut]: https://x", "\\[shortcut\\]\n\n\\[shortcut\\]: https://x"],
      ["<https://x/auto> and <a@b.co>", "\\<https://x/auto> and \\<a@b.co>"],
      ['<img src="https://x/p.png">', '\\<img src="https://x/p.png">'],
      ["[a](<https://x/with space> \"title\") b", "a b"],
      ["![x](https://x/a(b)c.png)", "x"],
      ["a < b and c > d", "a < b and c > d"],
      ["`![code](x)` stays", "`![code](x)` stays"],
      ["```\n[link](x)\n```", "```\n[link](x)\n```"],
      ["\\[not a link\\](x)", "\\[not a link\\](x)"],
      ["see [1](page 3) here", "see \\[1\\](page 3) here"],
      ["- [ ] task", "- \\[ \\] task"],
      ["**bold** and *it* # not", "**bold** and *it* # not"],
      ["[unclosed", "\\[unclosed"],
      ["stray ] bracket", "stray \\] bracket"],
    ];
    for (const [input, expected] of table) expect(toMarkdownSubset(input), input).toBe(expected);
  });
  it("is linear on hostile text", () => {
    for (const hostile of ["[".repeat(60000), "![a](".repeat(12000), "`".repeat(60000), "[a](b".repeat(12000) + ")".repeat(12000), "[[[[[[[[[[a]]]]]]]]]]".repeat(3000)]) {
      const { ms, value } = timed(() => toMarkdownSubset(hostile));
      expect(ms, hostile.slice(0, 12)).toBeLessThan(400);
      expect(value).not.toMatch(/(^|[^\\])\]\(/);
    }
  });
});

describe("expressions", () => {
  it("resolves bindings and @@ keys at every depth of a literal value", () => {
    const scope = createScope({ id: 7, list: [1, 2] }, FUNCTIONS);
    expect(evaluate({ item: { id: { "@path": "/id" }, tags: [{ "@path": "/list/1" }, "x"] }, "@@type": { "@@id": "k" } }, scope)).toEqual({
      item: { id: 7, tags: [2, "x"] },
      "@type": { "@id": "k" },
    });
    // Data that is read is returned as it is, whatever keys it has.
    expect(evaluate({ "@path": "/d" }, createScope({ d: { "@@a": { "@path": "/id" } } }, FUNCTIONS))).toEqual({ "@@a": { "@path": "/id" } });
    // "__proto__" stays an ordinary key.
    const odd = evaluate(JSON.parse('{"__proto__": {"x": 1}}'), scope) as Record<string, unknown>;
    expect(Object.keys(odd)).toEqual(["__proto__"]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
  it("@index outside a list template is refused; inside it is fine", () => {
    const outside = issuesOf(create([{ id: "root", component: "Text", text: { "@call": "@index" } }]));
    expect(outside).toHaveLength(1);
    expect(outside[0]).toContain('component "root" /text: @index function can only be evaluated inside a collection template iteration scope');
    const template = issuesOf(create([{ id: "root", component: "Text", text: { "@call": "formatString", args: { value: "#${@index()}" } } }]));
    expect(template[0]).toContain("@index function can only be evaluated inside");
    const inside = create([{ id: "root", component: "List", children: { componentId: "row", path: "/items" } }, { id: "row", component: "Text", text: { "@call": "@index" } }], { items: [1, 2] });
    expect(issuesOf(inside)).toEqual([]);
  });
  it("reports expressions that fail with the current data as warnings in the tool result", async () => {
    const messages = create(
      [
        { id: "root", component: "Column", children: ["price", "ok"] },
        { id: "price", component: "Text", text: { "@call": "formatCurrency", args: { value: { "@path": "/amount" }, currency: { "@path": "/currency" } } } },
        { id: "ok", component: "Text", text: { "@call": "formatNumber", args: { value: { "@path": "/amount" } } } },
      ],
      { amount: 12 },
    );
    const validation = validateBatch(messages, {});
    expect(validation.issues).toEqual([]);
    expect(validation.warnings).toEqual([{ path: 'surface "s"', message: 'component "price" /text: formatCurrency needs args.currency, an ISO 4217 code such as "USD"' }]);
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.render(messages);
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("Warning: an expression failed with the current data");
    expect(result.text).toContain('component "price" /text: formatCurrency needs args.currency');
    // Fixed data: no warning.
    const fixed = await app.render([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/currency", value: "KRW" } }]);
    expect(fixed.text).not.toContain("Warning");
  });
  it("the client can tell which components have a failing display expression", () => {
    const scope = createScope({ amount: 12 }, FUNCTIONS);
    const failing = { id: "price", component: "Text", text: { "@call": "formatCurrency", args: { value: { "@path": "/amount" } } } } as unknown as ComponentDef;
    expect(displayErrors(failing, scope)).toEqual(['formatCurrency needs args.currency, an ISO 4217 code such as "USD"']);
    expect(displayErrors({ id: "t", component: "Text", text: { "@path": "/missing" } } as unknown as ComponentDef, scope)).toEqual([]);
    // What a press would run and what @checks evaluate are not display expressions.
    const button = { id: "b", component: "Button", child: "t", action: { functionCall: { "@call": "openUrl", args: { url: "https://example.com" } } }, "@checks": [{ condition: { "@call": "and", args: { values: [true] } } }] } as unknown as ComponentDef;
    expect(displayErrors(button, scope)).toEqual([]);
  });
  it("a surface without components is accepted with a note (components may follow)", async () => {
    const fake = fakePaseo();
    const app = fake.connect();
    const result = await app.render([{ version: "1.0", createSurface: { surfaceId: "later", catalogId: BASIC_CATALOG_ID } }]);
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain('surface "later": has no components yet');
    expect(fake.surface("later").components).toEqual([]);
    const filled = await app.render([{ version: "1.0", updateComponents: { surfaceId: "later", components: [{ id: "root", component: "Text", text: "now" }] } }]);
    expect(filled.isError).toBeFalsy();
    expect(filled.text).not.toContain("no components yet");
    // Components without a root are still an error.
    const rootless = await app.render([{ version: "1.0", createSurface: { surfaceId: "x", catalogId: BASIC_CATALOG_ID, components: [{ id: "main", component: "Divider" }] } }]);
    expect(rootless.isError).toBe(true);
    expect(rootless.text).toContain('has no component with id "root"');
  });
});

describe("check results (validation_result.yaml)", () => {
  it("a rule message replaces a function's default message; a stored result keeps its own", () => {
    const scope = createScope({ email: "bad", stored: { valid: false, code: "DOMAIN", message: "From data.", severity: "warning" } }, FUNCTIONS);
    const email = { "@call": "email", args: { value: { "@path": "/email" } } };
    expect(failingChecks([{ condition: email }], scope)).toEqual([
      { valid: false, code: "INVALID_EMAIL", severity: "error", message: "Please enter a valid email address (e.g. user@example.com).", ruleIndex: 0 },
    ]);
    expect(failingChecks([{ condition: email, message: "이메일 형식이 아닙니다." }], scope)[0]).toMatchObject({ code: "INVALID_EMAIL", message: "이메일 형식이 아닙니다." });
    expect(failingChecks([{ condition: { "@path": "/stored" }, message: "Rule text." }], scope)[0]).toMatchObject({ message: "From data.", severity: "warning" });
    expect(toValidationResult(false, "Rule text.")).toEqual({ valid: false, message: "Rule text.", severity: "error" });
    expect(toValidationResult({ valid: false }, "Rule text.", false)).toMatchObject({ message: "Rule text." });
  });
  it("validators carry the reference's default messages", () => {
    const run = (name: string, args: Record<string, unknown>) => FUNCTIONS.get(name)!.execute(args, createScope({}, FUNCTIONS));
    expect(run("required", { value: "" })).toEqual({ valid: false, message: "This field is required." });
    expect(run("required", { value: "x" })).toEqual({ valid: true });
    expect(run("length", { value: "ab", min: 3 })).toEqual({ valid: false, message: "Minimum length is 3." });
    expect(run("length", { value: "abcdef", max: 3 })).toEqual({ valid: false, message: "Maximum length is 3." });
    expect(run("numeric", { value: "x" })).toEqual({ valid: false, message: "Value must be a valid number." });
    expect(run("numeric", { value: 1, min: 2 })).toEqual({ valid: false, message: "Minimum value is 2." });
    expect(run("numeric", { value: 9, max: 2 })).toEqual({ valid: false, message: "Maximum value is 2." });
    expect(run("numeric", { value: true, min: 1 })).toEqual({ valid: true });
    expect(run("email", { value: `${"a".repeat(400)}@b.co` })).toMatchObject({ valid: false, code: "INVALID_EMAIL" });
  });
});

describe("identifiers without Unicode property escapes at load time", () => {
  it("accepts the same ids with the engine's table and with the fallback table", () => {
    const fallback = (text: string) => [...text].every((char, index) => (index === 0 ? isIdentifierStartFallback : isIdentifierPartFallback)(char.codePointAt(0)!));
    for (const id of ["root", "_x1", "feature_1", "이름", "名前", "naïve", "Ελληνικά", "кнопка"]) {
      expect(isIdentifier(id), id).toBe(true);
      expect(fallback(id), id).toBe(true);
    }
    for (const id of ["", "1a", "a-b", "a b", "a.b", "a\u3000b", "a—b", "a😀"]) {
      expect(isIdentifier(id), JSON.stringify(id)).toBe(false);
      expect(id !== "" && fallback(id), JSON.stringify(id)).toBe(false);
    }
  });
  it("formatString templates still parse non-ASCII paths and names", () => {
    expect(parseTemplate("${/사용자/이름} ${formatNumber(value: ${개수})}")).toEqual([
      { path: "/사용자/이름" },
      " ",
      { call: "formatNumber", args: { value: { path: "개수" } }, returnType: "any" },
    ]);
  });
  it("no module the client loads has a \\p{...} regex literal", async () => {
    const sources = import.meta.glob(["../shared/**/*.ts", "../client/**/*.{ts,tsx}", "../index.client.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(60);
    for (const [file, source] of Object.entries(sources)) {
      // A regex literal: "/" ... "\p{" ... "/" on one line. Strings passed to `new RegExp` are fine.
      const literal = source.split("\n").find((line) => /(^|[=(,:\s])\/(?![/*]).*\\[pP]\{.*\/[a-z]*/.test(line) && !line.trim().startsWith("*") && !line.trim().startsWith("//"));
      expect(literal, file).toBeUndefined();
    }
  });
});

describe("Slider readout: what is displayed is what is sent", () => {
  const range = { min: 0, max: 10 };
  it("shows the stored value digit for digit and only clamps the thumb", () => {
    expect(sliderReadout(7.318, range)).toEqual({ value: 7.318, text: "7.318", position: 0.7318 });
    expect(sliderReadout(0.1 + 0.2, { min: 0, max: 1 }).text).toBe("0.30000000000000004");
    expect(sliderReadout(25, range)).toEqual({ value: 25, text: "25", position: 1 });
    expect(sliderReadout("4.50", range)).toEqual({ value: 4.5, text: "4.50", position: 0.45 });
  });
  it("shows that there is no value instead of pretending it is the minimum", () => {
    for (const raw of [null, undefined, "", "abc", Number.NaN, {}]) expect(sliderReadout(raw, range), String(raw)).toEqual({ value: null, text: "–", position: 0 });
  });
});

describe("Express: arguments the compiler would drop, and error positions", () => {
  it("scans calls and definitions", () => {
    const scan = scanExpress('surface("s")\nroot = Column([a, Text("x")], "center")\n# c = Text("no")\na = Text(formatNumber($/n, 1, grouping=false))\n');
    expect([...scan.definitions]).toEqual([["root", 2], ["a", 4]]);
    expect(scan.calls.map((call) => `${call.name}:${call.positional}@${call.line}`)).toEqual(["surface:1@1", "Text:1@2", "Column:2@2", "formatNumber:2@4", "Text:1@4"]);
  });
  it("refuses surplus function arguments with line, column and the parameter list", async () => {
    const outcome = await compileExpress('surface("s")\nroot = Column([t])\nt = Text(formatNumber($/n, 1, false, 9))\n');
    expect(outcome).toEqual({
      ok: false,
      issues: [
        {
          path: "/express line 3, column 10",
          message: "formatNumber takes at most 3 positional arguments (value, decimals, grouping), but 4 are given; the extra ones would be ignored. Remove them or name them — in: t = Text(formatNumber($/n, 1, false, 9))",
        },
      ],
    });
    const check = await compileExpress('surface("s")\nroot = Column([f])\nf = TextField("T", $/t, ?length(1, 5, 9, "1-5"))\n');
    expect(check.ok).toBe(false);
    expect(!check.ok && check.issues[0]!.message).toContain("?length takes at most 3 positional arguments (min, max, message; value is the field's own binding), but 4 are given");
  });
  it("accepts every valid form of the arguments", async () => {
    const program = `surface("s")
$/n = 5
$/t = ""
$/b = false
root = Column([f, x, g, btn])
f = TextField("T", $/t, ?regex("^[0-9]+$", "digits"), ?length(1, 5, "1-5"), ?numeric(0, 10, "0-10"), ?email("mail"), ?required($/t, "need"), ?length($/t, 1, 5, "explicit"))
x = Text(pluralize($/n, _, "one", _, _, _, "other"))
g = Text(formatString("\${@index(offset: 1)} \${formatNumber(value: \${/n}, decimals: 1)}"))
btn = Button(Text("Go"), "primary", Event("go"), ?and([required($/t), not($/b)], "both"), ?not($/b, "not b"))
`;
    const outcome = await compileExpress(program);
    expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
  });
  it("points a component error at the statement that assigns the component", async () => {
    const outcome = await compileExpress('surface("s")\nroot = Column([memo])\n\nmemo = TextField("T", $/t, "ph", "longText", 1, "one too many")\n');
    expect(!outcome.ok && outcome.issues[0]!.path).toBe("/express line 4");
    expect(!outcome.ok && outcome.issues[0]!.message).toContain('in: memo = TextField("T", $/t, "ph", "longText", 1, "one too many")');
  });
});

describe("the node-by-node gate gives the official schema's verdict", () => {
  // Messages from the fixtures and from the official validator / processor cases, plus
  // mutations of them (a key removed, a value of another type, an unknown key, a binding or
  // a call where something else stood). Calls nested more than three deep are left out: the
  // official schema as one piece needs 9x longer per level, which is why the gate exists.
  const official = validatorFor(AGENT_TO_RENDERER_ID);
  const callDepth = (value: unknown): number => {
    if (Array.isArray(value)) return Math.max(0, ...value.map(callDepth));
    if (typeof value !== "object" || value === null) return 0;
    const below = Math.max(0, ...Object.values(value).map(callDepth));
    return "@call" in value ? below + 1 : below;
  };
  const MESSAGE_KEYS = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"];
  const collect = (): Record<string, unknown>[] => {
    const out: Record<string, unknown>[] = [];
    const add = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(add);
      else if (typeof value === "object" && value !== null) {
        const record = value as Record<string, unknown>;
        if (MESSAGE_KEYS.some((key) => key in record)) out.push(record);
        else Object.values(record).forEach(add);
      }
    };
    add(reviewFixture);
    add(flightFixture);
    for (const raw of [validatorCases, processorCases, reservedCases]) {
      for (const testCase of parse(raw) as Record<string, unknown>[]) {
        if ((testCase.protocolVersion ?? "1.0") !== "1.0") continue;
        add(normalizeCatalogs(testCase, new Set()));
      }
    }
    return out;
  };
  const mutate = (message: Record<string, unknown>, rand: () => number): Record<string, unknown> => {
    const copy = JSON.parse(JSON.stringify(message)) as Record<string, unknown>;
    const objects: Record<string, unknown>[] = [];
    const visit = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (typeof value === "object" && value !== null) {
        objects.push(value as Record<string, unknown>);
        Object.values(value).forEach(visit);
      }
    };
    visit(copy);
    const target = objects[Math.floor(rand() * objects.length)]!;
    const keys = Object.keys(target);
    const key = keys[Math.floor(rand() * keys.length)];
    const roll = rand();
    if (key === undefined || roll < 0.2) target.unexpected = 1;
    else if (roll < 0.45) delete target[key];
    else if (roll < 0.6) target[key] = 7;
    else if (roll < 0.7) target[key] = "text";
    else if (roll < 0.8) target[key] = { "@path": "/x" };
    else if (roll < 0.9) target[key] = { "@call": "formatString", args: { value: "x" } };
    else target[key] = [true];
    return copy;
  };
  const seeded = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  it("on a few thousand valid and invalid messages", () => {
    const base = collect().filter((message) => callDepth(message) <= 3);
    expect(base.length).toBeGreaterThan(150);
    const rand = seeded(20261208);
    const corpus = [...base];
    for (let round = 0; round < 12; round += 1) for (const message of base) corpus.push(mutate(message, rand));
    let valid = 0;
    let invalid = 0;
    for (const message of corpus) {
      if (callDepth(message) > 3 || !MESSAGE_KEYS.some((key) => key in message)) continue;
      const expected = official(message) as boolean;
      const issues = gateMessage(message, "/m");
      expect(issues.length === 0, `${JSON.stringify(message).slice(0, 400)} -> ${JSON.stringify(issues.slice(0, 2))}`).toBe(expected);
      if (expected) valid += 1;
      else invalid += 1;
    }
    expect(valid).toBeGreaterThan(300);
    expect(invalid).toBeGreaterThan(1000);
  });
});
