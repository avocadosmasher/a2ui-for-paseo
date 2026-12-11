# shared/changes

Pure functions that track what an agent update changed on a form the user is working on.
The server calls them and stores the result in the timeline row; the client only draws it.
`ARCHITECTURE.md` ("Agent updates on a form in use") describes the behaviour.

| File | Contents | Used by |
| --- | --- | --- |
| `slots.ts` | Which properties of a component show a value, read from the catalog schemas (the basic catalog and the plugin's mix-in catalog); a `Question`'s `summary` and `details` and an `OpenChoicePicker`'s `otherLabel` are slots also while absent, so adding or removing one is a text change; a `StylePreview`'s `label` and style values are slots like any other displayed value; a `DateRangeInput`'s `start` and `end` are slots like an input's `value` | server |
| `view.ts` | A view: the full text of every slot of every drawn component, the layout, list sizes, and the `action` / `@checks` of the drawn components; a slot is marked `input` when it is one of the component's input properties (`inputProperties`: `value`, or `start` and `end`), and `inputPaths` are the paths the user edits; `rebaseView` moves a view to where its list items are now | server |
| `diff.ts` | Two views -> pending "last acknowledged → latest" entries, notices, change log; texts are compared in full. Notices are codes and the plugin's own wording in a log line is a token (`../i18n/`); `formatLogEntry` is the English line for the agent | server |
| `drafts.ts` | User edits against agent data: agent model, conflicts, resolving, edits following their list item | server |
| `rebase.ts` | Where a list item is after the agent replaced its list (id, value, naming field, neighbours); never a guess | server |
| `labels.ts` | The names of values (`Price`, `2. CSV export › Note`) and the walk that hands every drawn component its caption, item heading and the title of the `Question` it sits in (which names an input without a label); `view.ts` builds its labels with it and the client names the large text editor with it (`inputLabel`), so both always read the same | server, client |
| `display.ts` | The text a user reads for one property, in two forms: the canonical text that is compared (the same in every language) and what is stored or drawn for it (a token where the plugin supplies the words); the paths an input writes (`inputBindings`: one per input property) | server, client |
| `keys.ts` | Node and slot keys | server, client |
| `hash.ts` | Digests (128-bit SHA-256) for what is stored or sent instead of a text: the acknowledged text of a pending value, the agent value of a conflict choice. Reads the 32-bit hashes of older rows | server, client |
| `budget.ts`, `limits.ts` | Keeping the row under the 64 KiB row limit: what is trimmed (the full texts of removed edits go after the history and before pending values), and the one notice that replaces pending values that do not fit; the size of the form itself (`formBytesOf`) and the 80 % threshold from which it is stored in the row for the "almost full" notice | server, client (threshold) |

`slots.ts` and `view.ts` import the catalog JSON and must not be imported by client code.

Nothing here writes a sentence into a row. What the plugin words itself is stored as a code
with its values and worded by each device in its own language; `../i18n/` holds the codes,
their English wording and the functions that word them (`ARCHITECTURE.md`, "Languages").
