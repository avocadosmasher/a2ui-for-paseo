# Additional vendored A2UI conformance cases (review)

Unmodified copies from the A2UI project (https://github.com/a2ui-project/a2ui), Apache
License 2.0 (see `../LICENSE`), at the same commit as the files one folder up:
`aaf3b14ece0688a1818bd968cf2991ed85899d8e`.

| File here | Upstream path |
| --- | --- |
| `*.yaml` | `conformance/core/<same name>` |
| `e2e/*.yaml` | `conformance/e2e/<same name>` |
| `adapter/markdown_subset.yaml` | `conformance/adapter/markdown_subset.yaml` |
| `catalog_definition.json` | `specification/v1_0/json/catalog_definition.json` |

They are run by `test/review/conformance-*.test.ts`; `adapter/markdown_subset.yaml` is run by
`test/hardening.test.ts`. `catalog_definition.json` is the schema every A2UI catalog document
has to satisfy; `test/open-choice-catalog.test.ts` checks both catalogs of the plugin against it.
