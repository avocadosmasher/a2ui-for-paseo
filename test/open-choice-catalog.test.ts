/**
 * The plugin's mix-in catalog (`shared/a2ui/schemas/paseo_catalog.json`) and how forms that
 * use it are validated:
 * - the document is a valid A2UI v1.0 catalog (the official `catalog_definition.json` and
 *   the structural rules of the spec, "Catalog Schema Rules and Conventions");
 * - a component is validated against the catalog it resolves to (its `@catalogId`, else the
 *   surface default; no fallback), and every rejection names the exact fix.
 */
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { getAjv, FLAT_PASEO_CATALOG_ID, CATALOGS } from "../server/validation/schemas";
import { validateBatch } from "../server/validation/validate";
import {
  CATALOG_COMPONENTS,
  OPEN_CHOICE_PICKER,
  PASEO_CATALOG_ID,
  PASEO_COMPONENTS,
  QUESTION,
  catalogDefining,
  isOpenChoicePicker,
  resolveCatalogId,
} from "../shared/a2ui/catalogs";
import { isIdentifier } from "../shared/a2ui/identifier";
import basicCatalog from "../shared/a2ui/schemas/basic_catalog.json";
import commonTypes from "../shared/a2ui/schemas/common_types.json";
import paseoCatalog from "../shared/a2ui/schemas/paseo_catalog.json";
import { BASIC_CATALOG_ID, BASIC_COMPONENTS } from "../shared/a2ui/spec";
import { createScope, failingChecks } from "../shared/eval/evaluate";
import { FUNCTIONS } from "../shared/functions/registry";
import { RENDERED_BY_CATALOG, SUPPORTED_CATALOG_IDS, isRenderedComponent } from "../shared/protocol/capabilities";
import type { SurfaceMap } from "../shared/surface/reducer";
import catalogDefinition from "./conformance/upstream/catalog_definition.json";

type Schema = Record<string, unknown>;
const isObject = (value: unknown): value is Schema => typeof value === "object" && value !== null && !Array.isArray(value);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const catalog = paseoCatalog as unknown as { $id: string; catalogId: string; protocolVersion: string; components: Record<string, Schema>; functions?: Record<string, Schema>; $defs: Record<string, Schema> };

/** `catalog_definition.json` with the documents it refers to (the draft 2020-12 meta-schema ships with Ajv). */
function catalogValidator() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  ajv.addSchema(commonTypes as Schema);
  return ajv.compile(catalogDefinition as Schema);
}

/** Every `$ref` in a schema, with where it stands. */
function refsOf(schema: unknown, path = "#"): { ref: string; path: string }[] {
  if (Array.isArray(schema)) return schema.flatMap((entry, index) => refsOf(entry, `${path}/${index}`));
  if (!isObject(schema)) return [];
  const own = typeof schema.$ref === "string" ? [{ ref: schema.$ref, path }] : [];
  return [...own, ...Object.entries(schema).flatMap(([key, value]) => refsOf(value, `${path}/${key}`))];
}

/** Property names declared anywhere in a schema (`properties` maps at every depth). */
function propertyNames(schema: unknown): string[] {
  if (Array.isArray(schema)) return schema.flatMap(propertyNames);
  if (!isObject(schema)) return [];
  const own = isObject(schema.properties) ? Object.keys(schema.properties) : [];
  return [...own, ...Object.values(schema).flatMap(propertyNames)];
}

/** The property map of a component, flattened through its trait `allOf`. */
function componentProperties(definition: Schema): Record<string, Schema> {
  const out: Record<string, Schema> = {};
  const visit = (schema: Schema) => {
    for (const part of (Array.isArray(schema.allOf) ? schema.allOf : []) as Schema[]) visit(part);
    Object.assign(out, (schema.properties ?? {}) as Record<string, Schema>);
  };
  visit(definition);
  return out;
}

function withoutDescriptions(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutDescriptions);
  if (!isObject(schema)) return schema;
  return Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "description").map(([key, value]) => [key, withoutDescriptions(value)]));
}

describe("the mix-in catalog document", () => {
  it("is a valid catalog by the official catalog_definition.json", () => {
    const validate = catalogValidator();
    expect(validate(paseoCatalog), JSON.stringify(validate.errors)).toBe(true);
    // The same check accepts the official basic catalog and refuses what the definition forbids.
    expect(validate(basicCatalog), JSON.stringify(validate.errors)).toBe(true);
    const unionAtRoot = clone(catalog);
    unionAtRoot.components.OpenChoicePicker!.oneOf = [{ type: "object" }];
    expect(validate(unionAtRoot)).toBe(false);
    const noFunctionUnion = clone(catalog);
    delete noFunctionUnion.$defs.anyFunction;
    expect(validate(noFunctionUnion)).toBe(false);
    const componentInDefs = clone(catalog);
    componentInDefs.$defs.Hidden = { type: "object", properties: { component: { const: "Hidden" } } };
    expect(validate(componentInDefs)).toBe(false);
    const extraKey = { ...clone(catalog), extra: true };
    expect(validate(extraKey)).toBe(false);
    const surface = clone(catalog);
    surface.components.Surface = clone(surface.components.OpenChoicePicker!);
    expect(validate(surface)).toBe(false);
  });

  it("states one id as $id and catalogId, and the protocol version", () => {
    expect(catalog.$id).toBe("urn:a2ui-for-paseo:catalog:v1");
    expect(catalog.catalogId).toBe(catalog.$id);
    expect(PASEO_CATALOG_ID).toBe(catalog.catalogId);
    expect(catalog.protocolVersion).toBe("1.0");
    expect(catalog.protocolVersion).toBe((basicCatalog as { protocolVersion: string }).protocolVersion);
  });

  it("has only the root keys a catalog may have", () => {
    const allowed = ["$schema", "$id", "protocolVersion", "title", "description", "catalogId", "instructions", "metadata", "components", "functions", "$defs"];
    expect(Object.keys(paseoCatalog).filter((key) => !allowed.includes(key))).toEqual([]);
  });

  it("declares every component at the top level, flat, with its name as the discriminator", () => {
    expect(Object.keys(catalog.components)).toEqual([...PASEO_COMPONENTS]);
    for (const [name, definition] of Object.entries(catalog.components)) {
      expect(definition.type, name).toBe("object");
      expect("oneOf" in definition || "anyOf" in definition, name).toBe(false);
      const properties = componentProperties(definition);
      expect(properties.component, name).toEqual({ const: name });
      const required = ((definition.allOf ?? []) as Schema[]).flatMap((part) => (Array.isArray(part.required) ? (part.required as string[]) : []));
      expect([...((definition.required ?? []) as string[]), ...required], name).toContain("component");
      // `allOf` only mixes in a trait (`Checkable`), as the basic ChoicePicker and DateTimeInput do;
      // no ComponentCommon. A component without a trait is one flat object, as the basic Card is.
      const parts = (definition.allOf ?? []) as Schema[];
      const traits = parts.filter((part) => typeof part.$ref === "string").map((part) => part.$ref);
      if ([OPEN_CHOICE_PICKER, "DateRangeInput", "AttachmentInput", "VoiceInput"].includes(name)) {
        expect(traits, name).toEqual(["common_types.json#/$defs/Checkable"]);
        expect(parts.filter((part) => typeof part.$ref !== "string"), name).toHaveLength(1);
      } else {
        expect(definition.allOf, name).toBeUndefined();
        expect(Object.keys(definition).sort(), name).toEqual(["description", "properties", "required", "type"]);
      }
      expect(JSON.stringify(definition), name).not.toContain("ComponentCommon");
    }
    expect(Object.keys(catalog.components)).not.toContain("Surface");
  });

  it("has its own $defs with both unions, and the function union admits nothing", () => {
    expect(catalog.$defs.anyComponent).toEqual({
      oneOf: Object.keys(catalog.components).map((name) => ({ $ref: `#/components/${name}` })),
      discriminator: { propertyName: "component" },
    });
    expect(catalog.functions ?? {}).toEqual({});
    expect(catalog.$defs.anyFunction).toEqual({ not: {} });
    const anyFunction = getAjv().getSchema(`${FLAT_PASEO_CATALOG_ID}#/$defs/anyFunction`)!;
    for (const value of [{ "@call": "required", args: { value: 1 } }, { "@call": "x" }, {}, "x", null, 1]) expect(anyFunction(value)).toBe(false);
    // No component schema hides in $defs.
    for (const [name, definition] of Object.entries(catalog.$defs)) {
      if (name === "anyComponent" || name === "anyFunction") continue;
      expect(JSON.stringify(definition), name).not.toContain('"component"');
    }
  });

  it("references only its own leaf definitions and the allowed common types, never another catalog", () => {
    const allowedCommon = ["ComponentId", "Child", "ChildList", "DynamicString", "DynamicNumber", "DynamicBoolean", "DynamicStringList", "DynamicValue", "AccessibilityAttributes", "CheckRule", "Checkable", "Action", "DataBinding", "FunctionCall"];
    const refs = refsOf(paseoCatalog);
    expect(refs.length).toBeGreaterThan(5);
    for (const { ref, path } of refs) {
      const common = /^common_types\.json#\/\$defs\/(\w+)$/.exec(ref);
      const leaf = /^#\/\$defs\/(\w+)$/.exec(ref);
      const component = /^#\/components\/(\w+)$/.exec(ref);
      if (common) expect(allowedCommon, `${path}: ${ref}`).toContain(common[1]);
      else if (leaf) {
        expect(["anyComponent", "anyFunction"], `${path}: ${ref}`).not.toContain(leaf[1]);
        expect(Object.keys(catalog.$defs), `${path}: ${ref}`).toContain(leaf[1]);
      } else {
        // The only other refs are the union's refs to the top-level components.
        expect(component, `${path}: ${ref}`).not.toBeNull();
        expect(path.startsWith("#/$defs/anyComponent/"), `${path}: ${ref}`).toBe(true);
        expect(Object.keys(catalog.components)).toContain(component![1]);
      }
    }
    expect(JSON.stringify(paseoCatalog)).not.toContain("catalogs/basic");
    expect(JSON.stringify(paseoCatalog)).not.toContain("http://");
  });

  it("names every component and property by the UAX #31 rule", () => {
    const names = [...Object.keys(catalog.components), ...Object.keys(catalog.$defs), ...propertyNames(catalog.components)];
    expect(names).toContain("otherLabel");
    for (const name of names) expect(isIdentifier(name), name).toBe(true);
  });

  it("shares no component name with the basic catalog, and the code lists the same names", () => {
    const basicNames = Object.keys((basicCatalog as { components: Schema }).components);
    expect(Object.keys(catalog.components).filter((name) => basicNames.includes(name))).toEqual([]);
    expect([...CATALOG_COMPONENTS[BASIC_CATALOG_ID]!].sort()).toEqual([...basicNames].sort());
    expect([...CATALOG_COMPONENTS[PASEO_CATALOG_ID]!]).toEqual(Object.keys(catalog.components));
    expect([...BASIC_COMPONENTS].sort()).toEqual([...basicNames].sort());
    expect(CATALOGS.map((entry) => entry.id)).toEqual([...SUPPORTED_CATALOG_IDS]);
    expect([...SUPPORTED_CATALOG_IDS]).toEqual([BASIC_CATALOG_ID, PASEO_CATALOG_ID]);
    expect(catalogDefining("Text")).toBe(BASIC_CATALOG_ID);
    expect(catalogDefining(OPEN_CHOICE_PICKER)).toBe(PASEO_CATALOG_ID);
    expect(catalogDefining(QUESTION)).toBe(PASEO_CATALOG_ID);
    expect(catalogDefining("Nope")).toBeNull();
    expect(catalogDefining("constructor")).toBeNull();
    expect([...RENDERED_BY_CATALOG[PASEO_CATALOG_ID]!]).toEqual([OPEN_CHOICE_PICKER, QUESTION, "StylePreview", "DateRangeInput", "AttachmentInput", "VoiceInput"]);
  });

  it("gives OpenChoicePicker the properties of the basic ChoicePicker plus otherLabel", () => {
    const basic = componentProperties((basicCatalog as unknown as { components: Record<string, Schema> }).components.ChoicePicker!);
    const ours = componentProperties(catalog.components.OpenChoicePicker!);
    // Same order (the positional order of A2UI Express), with otherLabel before weight, which stays last.
    expect(Object.keys(ours)).toEqual(["component", "label", "variant", "options", "value", "displayStyle", "filterable", "otherLabel", "weight"]);
    expect(Object.keys(ours).filter((name) => name !== "otherLabel")).toEqual(Object.keys(basic));
    for (const name of Object.keys(basic)) {
      if (name === "component") continue;
      expect(withoutDescriptions(ours[name]), name).toEqual(withoutDescriptions(basic[name]));
    }
    expect(ours.otherLabel!.$ref).toBe("common_types.json#/$defs/DynamicString");
    const required = (definition: Schema) => ((definition.allOf as Schema[]).find((part) => Array.isArray(part.required))!.required as string[]).filter((name) => name !== "component");
    expect(required(catalog.components.OpenChoicePicker!)).toEqual(required((basicCatalog as unknown as { components: Record<string, Schema> }).components.ChoicePicker!));
    expect(catalog.$defs.Weight).toEqual((basicCatalog as unknown as { $defs: Record<string, Schema> }).$defs.Weight);
  });
});

describe("catalog resolution of a component", () => {
  it("is its own @catalogId, else the surface default, else nothing", () => {
    expect(resolveCatalogId({ "@catalogId": PASEO_CATALOG_ID }, BASIC_CATALOG_ID)).toBe(PASEO_CATALOG_ID);
    expect(resolveCatalogId({}, BASIC_CATALOG_ID)).toBe(BASIC_CATALOG_ID);
    expect(resolveCatalogId({}, null)).toBeNull();
    expect(resolveCatalogId({}, undefined)).toBeNull();
    expect(resolveCatalogId({ "@catalogId": 5 }, PASEO_CATALOG_ID)).toBe(PASEO_CATALOG_ID);
  });

  it("tells an OpenChoicePicker by name and resolved catalog together", () => {
    const tagged = { id: "c", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID };
    expect(isOpenChoicePicker(tagged, BASIC_CATALOG_ID)).toBe(true);
    expect(isOpenChoicePicker({ id: "c", component: OPEN_CHOICE_PICKER }, PASEO_CATALOG_ID)).toBe(true);
    expect(isOpenChoicePicker({ id: "c", component: OPEN_CHOICE_PICKER }, BASIC_CATALOG_ID)).toBe(false);
    expect(isOpenChoicePicker({ id: "c", component: OPEN_CHOICE_PICKER }, null)).toBe(false);
    expect(isOpenChoicePicker({ id: "c", component: "ChoicePicker", "@catalogId": PASEO_CATALOG_ID }, BASIC_CATALOG_ID)).toBe(false);
    expect(isRenderedComponent(tagged, BASIC_CATALOG_ID)).toBe(true);
    expect(isRenderedComponent({ id: "c", component: OPEN_CHOICE_PICKER }, BASIC_CATALOG_ID)).toBe(false);
    expect(isRenderedComponent({ id: "t", component: "Text" }, BASIC_CATALOG_ID)).toBe(true);
    // No catalog at all: looked up in the basic catalog, as every component was before there were two.
    expect(isRenderedComponent({ id: "t", component: "Text" }, null)).toBe(true);
    expect(isRenderedComponent({ id: "c", component: OPEN_CHOICE_PICKER }, null)).toBe(false);
    expect(isRenderedComponent({ id: "t", component: "Text", "@catalogId": "constructor" }, BASIC_CATALOG_ID)).toBe(false);
  });
});

const OPTIONS = [
  { label: "This sprint", value: "this_sprint" },
  { label: "Later", value: "later" },
];
const picker = (extra: Record<string, unknown> = {}) => ({
  id: "when",
  component: OPEN_CHOICE_PICKER,
  "@catalogId": PASEO_CATALOG_ID,
  label: "Release timing",
  options: OPTIONS,
  value: { "@path": "/release" },
  ...extra,
});
const untagged = (extra: Record<string, unknown> = {}) => {
  const { "@catalogId": _tag, ...rest } = picker(extra);
  return rest;
};
const root = (extra: Record<string, unknown> = {}) => ({ id: "root", component: "Column", children: ["when"], ...extra });

function create(components: unknown[], surface: Record<string, unknown> = { catalogId: BASIC_CATALOG_ID }) {
  return [{ version: "1.0", createSurface: { surfaceId: "s", ...surface, components, dataModel: { release: [] } } }];
}
const update = (components: unknown[]) => [{ version: "1.0", updateComponents: { surfaceId: "s", components } }];

function issuesOf(messages: unknown[], current: SurfaceMap = {}): string[] {
  return validateBatch(messages, current).issues.map((issue) => `${issue.path}: ${issue.message}`);
}

/** The surfaces a valid batch leaves behind. */
function surfacesAfter(messages: unknown[]): SurfaceMap {
  const validation = validateBatch(messages, {});
  expect(validation.issues).toEqual([]);
  return validation.result!.surfaces;
}

describe("validation of forms that use the mix-in catalog", () => {
  it("accepts an OpenChoicePicker tagged with its catalog on a basic-default surface", () => {
    const validation = validateBatch(create([root(), picker()]), {});
    expect(validation.issues).toEqual([]);
    expect(validation.warnings).toEqual([]);
    const state = validation.result!.surfaces.s!;
    expect(state.catalogId).toBe(BASIC_CATALOG_ID);
    // Stored as written: the tag stays on the component, and only on it.
    expect(state.components.when!["@catalogId"]).toBe(PASEO_CATALOG_ID);
    expect(state.components.root!["@catalogId"]).toBeUndefined();
  });

  it("accepts every property, with otherLabel as a literal, a binding or a call", () => {
    for (const otherLabel of ["Another date", { "@path": "/label" }, { "@call": "formatString", args: { value: "Other (${/unit})" } }]) {
      const full = picker({ otherLabel, variant: "multipleSelection", displayStyle: "chips", filterable: true, weight: 1, "@checks": [{ condition: { "@call": "required", args: { value: { "@path": "/release" } } }, message: "Pick one" }] });
      expect(issuesOf(create([root(), full])), JSON.stringify(otherLabel)).toEqual([]);
    }
  });

  it("checks its properties as precisely as those of a basic component", () => {
    const issues = issuesOf(create([root(), picker({ variant: "single", colour: "red", otherLabel: 5, options: [{ label: "A" }] })])).join("\n");
    expect(issues).toContain('unknown property "colour"');
    expect(issues).toContain('variant: must be one of "multipleSelection", "mutuallyExclusive"');
    expect(issues).toContain('options/0: missing required property "value"');
    expect(issues).toContain("otherLabel: expected a string");
    expect(issuesOf(create([root(), { id: "when", component: OPEN_CHOICE_PICKER, "@catalogId": PASEO_CATALOG_ID }])).join("\n")).toContain('missing required property "options"');
    expect(issuesOf(create([root(), picker({ value: ["a", 1] })])).join("\n")).toContain("value: expected an array of strings");
    expect(issuesOf(create([root(), picker({ child: "x" })])).join("\n")).toContain('unknown property "child"');
  });

  it("rejects an OpenChoicePicker without @catalogId on a basic-default surface, naming the fix", () => {
    const issues = issuesOf(create([root(), untagged()]));
    expect(issues).toEqual([
      `/messages/0/createSurface/components/1: "OpenChoicePicker" is not in the basic catalog, the default of this surface: add "@catalogId":"${PASEO_CATALOG_ID}" to this component`,
    ]);
  });

  it("rejects an update that does not carry @catalogId, and says that every update has to", () => {
    const current = surfacesAfter(create([root(), picker()]));
    const issues = issuesOf(update([untagged({ label: "When" })]), current);
    expect(issues).toEqual([
      `/messages/0/updateComponents/components/0: "OpenChoicePicker" is not in the basic catalog, the default of this surface: add "@catalogId":"${PASEO_CATALOG_ID}" to this component. Every updateComponents has to carry it: a component without @catalogId resolves to the surface default`,
    ]);
    // The same update with the tag is accepted, and the component keeps it.
    const repeated = validateBatch(update([picker({ label: "When" })]), current);
    expect(repeated.issues).toEqual([]);
    expect(repeated.result!.surfaces.s!.components.when).toMatchObject({ label: "When", "@catalogId": PASEO_CATALOG_ID });
    // In the call that creates the surface, too.
    expect(issuesOf([...create([root(), picker()]), ...update([untagged()])]).join("\n")).toContain("Every updateComponents has to carry it");
  });

  it("words that the same way for a picker that is new in the update: nothing is said about an earlier version", () => {
    const current = surfacesAfter(create([{ id: "root", component: "Column", children: ["note"] }, { id: "note", component: "Text", text: "x" }]));
    const added = update([{ id: "root", component: "Column", children: ["note", "when"] }, untagged()]);
    const issues = issuesOf(added, current);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(`/messages/0/updateComponents/components/1: "OpenChoicePicker" is not in the basic catalog, the default of this surface: add "@catalogId":"${PASEO_CATALOG_ID}" to this component.`);
    expect(issues[0]).toContain("Every updateComponents has to carry it: a component without @catalogId resolves to the surface default");
    expect(issues[0]).not.toMatch(/earlier|repeat|before/);
    expect(issuesOf(update([{ id: "root", component: "Column", children: ["note", "when"] }, picker()]), current)).toEqual([]);
  });

  it("reports a @catalogId that is not a string by its type, not as a missing one", () => {
    for (const bad of [5, null, true, ["urn:a2ui-for-paseo:catalog:v1"], { id: PASEO_CATALOG_ID }]) {
      const issues = issuesOf(create([root(), picker({ "@catalogId": bad })]));
      expect(issues, JSON.stringify(bad)).toHaveLength(1);
      expect(issues[0], JSON.stringify(bad)).toContain(`/messages/0/createSurface/components/1/@catalogId: must be the string "${PASEO_CATALOG_ID}", got `);
      expect(issues[0]).not.toContain("add ");
    }
    expect(issuesOf(create([root(), picker({ "@catalogId": 5 })]))).toEqual([`/messages/0/createSurface/components/1/@catalogId: must be the string "${PASEO_CATALOG_ID}", got number 5`]);
    // On a surface whose default is the mix-in catalog as well: the tag does not fall back to the default.
    expect(issuesOf(create([root({ "@catalogId": BASIC_CATALOG_ID }), picker({ "@catalogId": 5 })], { catalogId: PASEO_CATALOG_ID }))).toEqual([
      `/messages/0/createSurface/components/1/@catalogId: must be the string "${PASEO_CATALOG_ID}", got number 5`,
    ]);
    // A basic component is told what it was told before there were two catalogs.
    expect(issuesOf(create([root({ "@catalogId": 5 }), picker()]))).toEqual(["/messages/0/createSurface/components/0/@catalogId: must be string"]);
  });

  it("rejects an OpenChoicePicker tagged with the basic catalog", () => {
    expect(issuesOf(create([root(), picker({ "@catalogId": BASIC_CATALOG_ID })]))).toEqual([
      `/messages/0/createSurface/components/1/@catalogId: "OpenChoicePicker" is not in the basic catalog: its "@catalogId" must be "${PASEO_CATALOG_ID}"`,
    ]);
  });

  it("points from otherLabel on a basic ChoicePicker to the new component", () => {
    const basicPicker = { id: "when", component: "ChoicePicker", options: OPTIONS, value: { "@path": "/release" }, otherLabel: "Another date" };
    const issues = issuesOf(create([root(), basicPicker]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('/components/1: unknown property "otherLabel": a ChoicePicker has no free-text row.');
    expect(issues[0]).toContain(`use "component":"OpenChoicePicker" with "@catalogId":"${PASEO_CATALOG_ID}"`);
    // Any other unknown property of a ChoicePicker reads as before.
    const { otherLabel: _other, ...plain } = basicPicker;
    expect(issuesOf(create([root(), { ...plain, colour: "red" }]))).toEqual(['/messages/0/createSurface/components/1: unknown property "colour"']);
    expect(issuesOf(create([root(), plain]))).toEqual([]);
  });

  it("rejects a basic component tagged with the mix-in catalog", () => {
    expect(issuesOf(create([root({ "@catalogId": PASEO_CATALOG_ID }), picker()]))).toEqual([
      `/messages/0/createSurface/components/0/@catalogId: "Column" is not in catalog "${PASEO_CATALOG_ID}" (it has: OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput, VoiceInput): remove "@catalogId"`,
    ]);
  });

  it("allows a surface whose default catalog is the mix-in, with every basic part tagged", () => {
    const surface = { catalogId: PASEO_CATALOG_ID };
    const basic = { "@catalogId": BASIC_CATALOG_ID };
    const validation = validateBatch(create([root(basic), untagged()], surface), {});
    expect(validation.issues).toEqual([]);
    expect(validation.result!.surfaces.s!.catalogId).toBe(PASEO_CATALOG_ID);
    // Tagging the picker as well is redundant and valid.
    expect(issuesOf(create([root(basic), picker()], surface))).toEqual([]);
    // A function call without a catalog resolves to the mix-in catalog, which has no functions.
    const check = (call: Record<string, unknown>) => untagged({ "@checks": [{ condition: { "@call": "required", args: { value: { "@path": "/release" } }, ...call }, message: "Pick one" }] });
    expect(issuesOf(create([root(basic), check({})], surface))).toEqual([
      `/messages/0/createSurface/components/1/@checks/0/condition: "required" resolves to the surface default catalog "${PASEO_CATALOG_ID}", which has no functions: add "catalogId": "${BASIC_CATALOG_ID}" to this call, or use "catalogId": "${BASIC_CATALOG_ID}" on createSurface and tag only the mix-in components`,
    ]);
    expect(issuesOf(create([root(basic), check({ catalogId: BASIC_CATALOG_ID })], surface))).toEqual([]);
    // An update resolves against the same default, which it cannot change any more: there
    // the fix is the tag on the component, or the catalog on the call.
    const current = surfacesAfter(create([root(basic), untagged()], surface));
    expect(issuesOf(update([untagged({ label: "When" })]), current)).toEqual([]);
    expect(issuesOf(update([{ id: "note", component: "Text", text: "x" }, root({ ...basic, children: ["when", "note"] })]), current)).toEqual([
      `/messages/0/updateComponents/components/0: "Text" is not in catalog "${PASEO_CATALOG_ID}", the default of this surface (it has: OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput, VoiceInput): add "@catalogId":"${BASIC_CATALOG_ID}" to this component`,
    ]);
    expect(issuesOf(update([check({})]), current)).toEqual([
      `/messages/0/updateComponents/components/0/@checks/0/condition: "required" resolves to the surface default catalog "${PASEO_CATALOG_ID}", which has no functions: add "catalogId": "${BASIC_CATALOG_ID}" to this call`,
    ]);
  });

  it("when createSurface names the mix-in catalog and the basic components name none, recommends the usual shape, once", () => {
    // What a model does that read "it needs the catalog id" as "the surface needs it".
    const surface = { catalogId: PASEO_CATALOG_ID };
    const components = [{ id: "root", component: "Column", children: ["title", "when", "note"] }, { id: "title", component: "Text", text: "When?" }, untagged(), { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } }];
    const issues = issuesOf(create(components, surface));
    // One message for the surface, at the place to change, not one per basic component; the
    // fix comes first, in one sentence.
    expect(issues).toEqual([
      `/messages/0/createSurface/catalogId: Use "catalogId":"${BASIC_CATALOG_ID}" here and put "@catalogId":"${PASEO_CATALOG_ID}" on each OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput and VoiceInput component instead. Catalog "${PASEO_CATALOG_ID}" has only OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput and VoiceInput and no functions, so as the surface default it leaves the other components and every function call without a catalog. (To keep this default instead, every other component needs "@catalogId":"${BASIC_CATALOG_ID}" and every function call "catalogId":"${BASIC_CATALOG_ID}".)`,
    ]);
    // Following the first advice gives a valid form.
    expect(issuesOf(create(components.map((component) => (component.component === OPEN_CHOICE_PICKER ? picker() : component))))).toEqual([]);
    // So does the second.
    expect(issuesOf(create(components.map((component) => (component.component === OPEN_CHOICE_PICKER ? component : { ...component, "@catalogId": BASIC_CATALOG_ID })), surface))).toEqual([]);
  });

  it("rejects a function call that names the mix-in catalog", () => {
    const call = { "@call": "formatString", catalogId: PASEO_CATALOG_ID, args: { value: "x" } };
    expect(issuesOf(create([root(), picker({ label: call })]))).toEqual([
      `/messages/0/createSurface/components/1/label/catalogId: Catalog "${PASEO_CATALOG_ID}" has no functions; "formatString" is a basic catalog function: remove catalogId`,
    ]);
  });

  it("resolves nothing on a surface without a default catalog unless the component names one", () => {
    const noDefault = {};
    const basic = { "@catalogId": BASIC_CATALOG_ID };
    expect(issuesOf(create([root(basic), picker()], noDefault))).toEqual([]);
    const issues = issuesOf(create([root(basic), untagged()], noDefault));
    expect(issues).toEqual([
      `/messages/0/createSurface/components/1: CATALOG_NOT_FOUND: surface "s" has no default catalogId (createSurface omitted it): give this component "@catalogId": "${PASEO_CATALOG_ID}"`,
    ]);
    // A basic component is told what it was told before.
    expect(issuesOf(create([root(), picker()], noDefault))).toEqual([
      `/messages/0/createSurface/components/0: CATALOG_NOT_FOUND: surface "s" has no default catalogId (createSurface omitted it): give createSurface "catalogId": "${BASIC_CATALOG_ID}", or this component "@catalogId"`,
    ]);
  });

  it("rejects unknown catalog ids as before, on the surface, a component and a call", () => {
    const other = "https://example.com/other.json";
    expect(issuesOf(create([root(), picker()], { catalogId: other }))).toEqual([
      `/messages/0/createSurface/catalogId: Catalog not found: this renderer has one catalog; use "${BASIC_CATALOG_ID}" or omit catalogId`,
    ]);
    expect(issuesOf(create([root({ "@catalogId": other }), picker()]))).toEqual([
      "/messages/0/createSurface/components/0/@catalogId: Catalog not found: this renderer has one catalog; remove @catalogId",
    ]);
    expect(issuesOf(create([root(), picker({ label: { "@call": "formatString", catalogId: other, args: { value: "x" } } })]))).toEqual([
      "/messages/0/createSurface/components/1/label/catalogId: Catalog not found: this renderer has one catalog; remove catalogId",
    ]);
    // On the new component the message names the catalog it belongs to.
    expect(issuesOf(create([root(), picker({ "@catalogId": "urn:a2ui-for-paseo:catalog:v2" })]))).toEqual([
      `/messages/0/createSurface/components/1/@catalogId: Catalog not found: "OpenChoicePicker" belongs to catalog "${PASEO_CATALOG_ID}"; use that as @catalogId`,
    ]);
  });

  it("reads a bare catalogId on the component as @catalogId, like on a basic one", () => {
    const { "@catalogId": tag, ...rest } = picker();
    const validation = validateBatch(create([root(), { ...rest, catalogId: tag }]), {});
    expect(validation.issues).toEqual([]);
    expect(validation.result!.surfaces.s!.components.when).toMatchObject({ "@catalogId": PASEO_CATALOG_ID });
    expect(validation.result!.surfaces.s!.components.when!.catalogId).toBeUndefined();
  });

  it("names an unknown component with the catalogs that could have it", () => {
    expect(issuesOf(create([root(), { id: "when", component: "OpenChoice", "@catalogId": PASEO_CATALOG_ID }]))[0]).toContain(
      `/components/1/component: unknown component "OpenChoice"; catalog "${PASEO_CATALOG_ID}" has: OpenChoicePicker, Question, StylePreview, DateRangeInput, AttachmentInput, VoiceInput; the basic catalog has: Text, `,
    );
    expect(issuesOf(create([root(), { id: "when", component: "OpenChoice" }]))[0]).toContain('/components/1/component: unknown component "OpenChoice"; the basic catalog has: Text, ');
  });

  it("counts the new input in the media URL rule: what is typed must not travel in a URL", () => {
    const image = (url: unknown) => ({ id: "pic", component: "Image", url });
    const leaking = create([root({ children: ["when", "pic"] }), picker(), image({ "@call": "formatString", args: { value: "https://example.com/?q=${/release}" } })]);
    expect(issuesOf(leaking)).toEqual([
      '/messages: surface "s": Image "pic" builds its url from /release, which the OpenChoicePicker "when" lets the user edit: what the user types would be sent to that host without a submit. Use a literal URL, or data no input is bound to.',
    ]);
    expect(issuesOf(create([root({ children: ["when", "pic"] }), picker(), image("https://example.com/a.png")]))).toEqual([]);
  });

  it("validates against the catalog document itself: the stored component satisfies anyComponent", () => {
    const anyComponent = getAjv().getSchema(`${FLAT_PASEO_CATALOG_ID}#/$defs/anyComponent`)!;
    const { id: _id, "@catalogId": _tag, ...properties } = picker({ otherLabel: "Another date" });
    expect(anyComponent(properties), JSON.stringify(anyComponent.errors)).toBe(true);
    expect(anyComponent({ ...properties, component: "ChoicePicker" })).toBe(false);
    expect(anyComponent({ component: OPEN_CHOICE_PICKER })).toBe(false);
  });
});

describe("required on an OpenChoicePicker", () => {
  const rules = [{ condition: { "@call": "required", args: { value: { "@path": "/release" } } } }];
  const failing = (release: unknown) => failingChecks(rules, createScope({ release } as never, FUNCTIONS)).length;

  it("fails until an option or a typed text is in the array", () => {
    expect(failing([])).toBe(1);
    expect(failing(undefined)).toBe(1);
    expect(failing(["later"])).toBe(0);
    expect(failing(["after the audit"])).toBe(0);
    expect(failing(["later", "after the audit"])).toBe(0);
  });
});
