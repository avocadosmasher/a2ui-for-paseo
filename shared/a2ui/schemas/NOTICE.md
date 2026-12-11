# Vendored A2UI schemas

These files are unmodified copies from the A2UI project
(https://github.com/a2ui-project/a2ui), licensed under the Apache License 2.0
(see `LICENSE` in this folder).

Source commit: `aaf3b14ece0688a1818bd968cf2991ed85899d8e` (branch `main`, fetched 2026-12-07).

| File in this folder      | Upstream path                                         |
| ------------------------ | ----------------------------------------------------- |
| `agent_to_renderer.json` | `specification/v1_0/json/agent_to_renderer.json`      |
| `common_types.json`      | `specification/v1_0/json/common_types.json`           |
| `renderer_to_agent.json` | `specification/v1_0/json/renderer_to_agent.json`      |
| `basic_catalog.json`     | `catalogs/basic/v1/catalog.json`                      |

The envelope schemas reference the component catalog as `catalog.json`. The spec says to
map that name to the catalog in use; `server/validation/schemas.ts` registers
`basic_catalog.json` under that name at load time. The files themselves are not edited.

`server/validation/schemas.ts` also registers a second, derived copy of the three
agent-to-renderer documents in memory (under `.../a2ui-for-paseo-flat/`), in which the
recursive `FunctionCall` and `Component` definitions are replaced by stand-ins so that each
component and each function call can be validated on its own (see that file). The derived
copies exist only at run time; nothing in this folder is changed.

To move to a newer spec version, replace these files and update `shared/a2ui/spec.ts`.

## Not vendored: `paseo_catalog.json`

`paseo_catalog.json` is not a copy from the A2UI project. It is this plugin's own catalog
(`urn:a2ui-for-paseo:catalog:v1`, four components, `OpenChoicePicker`, `Question`,
`StylePreview` and `DateRangeInput`), written to
the A2UI v1.0 catalog rules and licensed with the plugin (Apache-2.0). The definition of
`OpenChoicePicker` starts from the basic catalog's `ChoicePicker` (same properties, plus
`otherLabel`); `Question` is the plugin's own (a title, a summary, details and one child), and so is
`StylePreview` (one child, a label, and nine style values typed as `DynamicNumber` or
`DynamicString`; the colour pattern `^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$` is the one the spec's
catalog guide uses for a colour). `DateRangeInput` is the plugin's own as well; it mixes in
`Checkable` as the basic `DateTimeInput` does, and its `min` and `max` are `DynamicString`
with `format: "date"` (the format the basic `DateTimeInput` admits for a date-only limit). The
catalog's `Weight` leaf definition is a copy of the basic catalog's, because a catalog may not
reference another catalog. `server/validation/schemas.ts` registers it next to the basic catalog
as `paseo_catalog.json`; `test/open-choice-catalog.test.ts`, `test/question.test.ts`, `test/style-preview.test.ts` and
`test/date-range.test.ts` check it
against the official `catalog_definition.json`. See `ARCHITECTURE.md`, "Catalogs and the
plugin's own components".
