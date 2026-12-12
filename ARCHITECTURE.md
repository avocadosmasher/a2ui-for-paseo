# Architecture

A2UI for Paseo lets an agent show an A2UI v1.0 form in the Paseo chat. The daemon side
owns all state; every app (desktop, web, phone) only draws the timeline row and sends user
edits back. This file describes the module boundaries and the data flow.

## Data flow

```text
agent ──a2ui_render({messages} | {express})──▶ server/tool/render-tool.ts
   │                                         │ server/formats/input.ts (Express is compiled to
   │                                         │   the same A2UI v1.0 messages first)
   │                                         │ server/validation/validate.ts
   │                                         │   (size and depth guards, precise errors, official JSON
   │                                         │    schemas node by node, structure, limits; see "Validation")
   │                                         ▼
   │                              server/surfaces/agent-updates.ts ── shared/surface/reducer.ts
   │                                         │
   │                                         ▼
   │                        timeline row  kind "a2ui-for-paseo-surface", id "<surfaceId>~<generation>"
   │                        (full surface state: components, dataModel, revision, status, ...)
   │                                         │
   │       agent.turn.after: server/hooks.ts re-appends changed surfaces below the reply
   │       (generation + 1) and replaces the old row with a "moved" marker
   │                                         ▼
   │                     client/renderer/SurfaceRow.tsx ─▶ SurfaceView ─▶ Node ─▶ components/*
   │                                         │
   │       user edits ──(debounced)──▶ RPC surface.save_draft ─▶ server/surfaces/drafts.ts
   │                                         │   writes the edit into the row (all devices see it)
   │       a picked file ──▶ RPC attachment.begin/chunk/finish ─▶ server/attachments/ (bytes on disk;
   │                          the reference it returns is written to the field like any edit)
   │       voice typing: 16 kHz PCM ──▶ RPC dictation.start/chunk/finish ─▶ server/dictation/ ─▶ Paseo's
   │                          dictation on the daemon (internal client); text back on dictation.events
   │       Button action.event ──▶ RPC surface.submit ─▶ server/surfaces/submit.ts
   │                                         │   checks @checks + revision, builds the spec
   │                                         │   `action` message (shared/action), locks the row
   ◀──── paseo.agents.ref(id).send(prompt, {activeTurnBehavior: "queue"[, images]}) ──┘
```

- The server never trusts client-side resolution: on submit it applies the last edits,
  evaluates `@checks` and resolves the action `context` from its own copy of the form.
- `revision` increments on every agent change. A submit names the revision the user saw;
  a mismatch is rejected (`stale`) and nothing is sent to the agent. What the agent changed
  is in the row, so the user sees it and acknowledges it first (see "Agent updates on a
  form in use").
- After a daemon or plugin restart, the first access to an agent (a tool call, a request
  from a device, or the end of a turn) rebuilds its surfaces from the newest rows in its
  timeline (`server/surfaces/rebuild.ts`).
- Memory and row change together: a new state is written to the row first and becomes the
  server's state only when that write succeeded (`commitRecord` in `timeline-sync.ts`). The
  one exception is a submit whose answer went out but whose row could not be written
  (`not_marked`): the form counts as answered in memory, and a note in the plugin's folder
  (`server/surfaces/answered.ts`, `answered/<agent>/<surface>.json`, the passwords the answer
  carried set back) keeps it answered across a restart; the rebuild applies a note whose row
  does not know that submission, writes the row again, and drops the note once a row knows it.
- An answer is sent again without its images only when the first send was refused. When it is
  not known whether the first send was queued (Paseo's `DaemonConnectionError`: the connection
  dropped or the request timed out after it was made), nothing more is sent, the form stays
  open, and the device says so (`send_failed` / `send_unknown`).
- The tool returns immediately. The answer reaches the agent later as a queued prompt
  (tool calls have a 10-minute ceiling; the user may answer much later, from another device).

## Folders and ownership

| Folder | Contents | Owner (Phase B lane) |
| --- | --- | --- |
| `shared/a2ui/` | **Everything spec-version-specific**: `spec.ts` (version, `@path`/`@call`/`@checks` keys, message names, catalog id, component and function lists), `types.ts`, `dynamic.ts`, vendored schemas in `schemas/` (Apache-2.0, see `NOTICE.md`); `catalogs.ts` (the supported catalog ids, how a component resolves its catalog, the inputs of both catalogs and the properties each writes, `inputProperties`) and `schemas/paseo_catalog.json`, the plugin's own mix-in catalog (see "Catalogs and the plugin's own components") | shared; touch only for a spec upgrade |
| `shared/model/` | JSON helpers and JSON Pointer reads/writes (conformance-tested) | shared core |
| `shared/eval/` | Binding resolution, coercion, `@checks` evaluation; `probe.ts` (which expressions of a component fail), `reads.ts` (which data paths an expression reads) | shared core |
| `shared/functions/` | One module per catalog function group + `registry.ts`; `expression.ts` is the `formatString` parser; `regex-dialect.ts` parses and vets `regex` patterns and `regex-engine.ts` matches them (never the JavaScript `RegExp`) | **B-1** (add remaining functions) |
| `shared/surface/` | Surface state, reducer for the four messages, tree helpers, render walk and render plan (`walk.ts`), the limits shared by server and client (`limits.ts`) | shared core |
| `shared/pcm.ts`, `shared/dictation.ts` | Voice typing: the PCM format of Paseo's dictation, resampling, chunks, WAV (`pcm.ts`); the reasons, the snapshot the daemon side sends, the states of one dictation and where the final text goes in a field (`dictation.ts`); see "Voice typing" | shared core |
| `shared/attachments.ts` | The attachment reference of `AttachmentInput` / `VoiceInput` (`readAttachmentRef`), limits, chunk framing (`encodeChunk`), sizes and lengths, image scaling, stored file names, image sniffing; the same on the daemon and every device | shared core |
| `shared/date-range.ts` | Whole days and periods of whole days (`parseDay`, `spanDays`: both ends count) for `DateRangeInput`, the same on the server (validation, answer summary) and on the client (the picker) | shared core |
| `shared/text/` | Markdown helpers: `toMarkdownSubset` (what `Text` hands to the Markdown renderer), `stripMarkdown`; `question.ts` (a `Question`'s title as a name, and when an input's label only repeats it) | shared core |
| `shared/action/` | Spec `action` message builder, readable answer summary | shared core |
| `shared/protocol/` | Timeline row schema, RPC contracts, rendered-component list | shared core |
| `shared/changes/` | Pure change tracking: display slots, views, "acknowledged → latest" diff, drafts against agent data, list-item matching, row budget and the size of the form itself; `labels.ts` names values for the change log and for the client (see its `README.md`) | **B-2** |
| `shared/i18n/` | Wording without a language, for what a row stores (see "Languages"): `text.ts` (tokens, labels, notice codes), `stored-en.ts` (their English wording, the one source of it), `render.ts` (words them with a given translator), `legacy.ts` (rows written before the codes) | shared core |
| `client/locales/`, `client/messages.ts`, `client/message.ts` | The translations (`en.json`, `ko.json`), the one module that registers them with Paseo (`defineTranslations`, `useT`), and the `Message` type (key + values) that pure modules return in place of a sentence | shared core |
| `client/components/` | One file per catalog component + `registry.ts` (a renderer table per catalog; `catalog-dispatch.ts` decides which catalog a component is looked up in); unknown types render `Placeholder.tsx`; `text-field-logic.ts` holds every decision of `TextField` and its large editor as pure functions, `open-choice-logic.ts` those of `OpenChoicePicker`, `question-logic.ts` those of `Question` (what is folded, when an input's label is drawn), `date-range-logic.ts` those of `DateRangeInput` (the two-tap selection, disabled days, its texts); `calendar.tsx` (the field, buttons, month header and day grid both date pickers draw); `check-text.ts` (what a failing check says), `datetime-text.ts` (dates and times of the plugin's own UI) | **B-1** |
| `client/renderer/` | Row renderers, surface view, `Node` (dispatch, accessibility, error boundary), child lists; `frame-policy.ts` (which components are always framed); `ReviewFrame` (changes and conflicts around any component; `change-mark.ts` decides how a changed value is marked), `ReviewPanel` (acknowledge control, every unresolved conflict, with its choices when its field does not show them, change history) with `NoticeQuote` (the whole text of a removed edit, to copy; its decisions are in `notice-quote.ts`); `FieldEditor` (the large text editor, one per form) | shared core / **B-2** |
| `client/state/` | `useSurfaceSession` (submit/unlock/acknowledge/resolve calls); `outbox.ts` (unsaved edits per surface, outside React: debounced save, ordered requests, retry, flush); `save-policy.ts` (what a rejection means for the edits); `rpc-message.ts` (the message for a refused request, from its code); `seen.ts` (reporting a form as drawn); `review.ts` reads what needs review from the row; `inline-conflicts.ts` + `useDrawnConflicts.ts` (which conflicts show their choices next to their field, per form); `useFieldEditor.ts` + `editor-memory.ts` (which field the large editor is open on); `other-text-memory.ts` (the text of a deselected free-text row of an `OpenChoicePicker`, kept on the device only); `capacity.ts` (the "almost full" notice); `uploads.ts` (uploads of attachment fields, outside React, the thumbnails this device picked, files recovered for a field after the app was ended, and the device's copy of a continuation held for the user; the registry of the app session in `uploads-instance.ts`); `previews.ts` (thumbnails fetched from the daemon); `dictation.ts` (voice typing on the device, held recordings) | **B-2** |
| `client/media/` | The device side of attachment fields: `types.ts` (picked file, recorder, player, capabilities), `sources.ts` (one API, the platform chosen at run time), `native.ts` (iOS and Android through the app's Expo modules, undocumented, see "AttachmentInput and VoiceInput"; the raw-audio recorder of voice typing through `ExpoTwoWayAudio`, see "Voice typing"), `pending-pick.ts` (a pick the app was ended during: the field written down, the result recovered); the web side is in `client/web.ts` | **B-1** |
| `client/transform.ts` | Hides the raw tool-call row of the render tool | shared core |
| `server/surfaces/` | Store (per-agent queue + rebuild), drafts, submit/lock/unlock, timeline sync (`commitRecord`: row first, then memory); `changes.ts` (plans agent updates and user edits with change tracking, as copies), `review.ts` (seen, acknowledge, resolve conflict) | **B-2** |
| `server/dictation/` | Voice typing on the daemon side: `rpc.ts` (the setting, the requests, the subscription), `sessions.ts` (one dictation per id, chunks forwarded in order, snapshots, a `VoiceInput` recording kept and saved), `recordings.ts` (the recording as WAV with its transcript in the attachment store), `engine.ts` (what a recognizer must offer), `daemon-link.ts` (Paseo's dictation through Paseo's internal daemon client: the one undocumented dependency, isolated here), `host-require.d.ts` | shared core |
| `server/attachments/` | `store.ts` (files on disk under the plugin's data folder, chunks, limits, retention, `sweep`), `rpc.ts` (the upload requests), `fields.ts` (what a submit checks and sends: references, paths, image blocks), `node-api.d.ts` (the few Node APIs used, declared like `client/web.ts` declares the DOM) | shared core |
| `server/validation/` | `validate.ts` (the pipeline), `guards.ts` (size, depth, deadline), `explain.ts` (precise messages), `schemas.ts` + `gate.ts` (official schemas and both catalogs, applied node by node, each component against the catalog it resolves to), `surface-checks.ts` (depth, reachability, expansion, media URLs, expressions) | shared core |
| `server/formats/` | Tool input schema (`input.ts`: `messages` or `express`), the Express compiler wrapper (`express.ts`: one catalog, or both for a program that uses the mix-in component, then normalised) and a scanner for what the compiler does not report (`express-scan.ts`) | **B-3** |
| `server/prompt/` | Tool description and system-prompt hint per taught format, submit prompt text | **B-3** |
| `server/settings.ts`, `shared/settings.ts` | The `prompt` settings document (`format`: `json` \| `express`; `subAgents`: `noTool` \| `hint`) and its server-side cache | **B-3** |
| `client/settings/` | Settings screen (Settings > Plugins) | **B-3** |
| `server/tool/` | The agent tool (one definition per taught format, same execution) | shared core |
| `server/hooks.ts` | `agent.open.before` (attach the tool + hint for the current format; a sub-agent gets nothing under `subAgents=noTool`, and with `hint` or the label `enabled=true` a hint with one more sentence), `agent.turn.after` (move rows; loads the agent from its timeline after a restart) | shared core |
| `test/` | Vitest; `test/conformance/` holds vendored official A2UI conformance cases | everyone (own files) |
| `scripts/measure/` | Offline prompt-format measurement (`npm run measure`); not part of the bundles, own `scripts/tsconfig.json` with Node types | **B-3** |

Parallel work rules: B-1 adds files under `client/components/` and `shared/functions/` and
edits only the two registries plus `shared/protocol/capabilities.ts`. B-2 works in
`client/state/`, `server/surfaces/`, `shared/changes/` and may add fields to the row schema in
`shared/protocol/timeline.ts` (bump `ROW_VERSION` only with a renderer for the old version).
B-3 works in `server/formats/`, `server/prompt/`, `server/tool/`, `client/settings/` and
`scripts/measure/`, and owns the settings in `server/settings.ts` and `shared/settings.ts`.

## Input formats and the taught format

The tool always accepts two alternative fields; giving both or neither is a tool error.

- `messages`: A2UI v1.0 agent-to-renderer messages (wire JSON).
- `express`: an [A2UI Express](https://a2ui.org/concepts/inference-formats/) program. `server/formats/express.ts`
  compiles it with the official compiler (the compile path of `@a2ui/agent`'s `ExpressParser`, over
  the vendored basic catalog) and hands the resulting messages to the same `validateBatch` +
  `applyAgentBatch` path. Rows therefore always hold standard A2UI JSON; nothing downstream knows
  which format the agent wrote, and changing the setting never affects existing forms.
  - The compiler is not an installed dependency. Its code ships in the plugin as one generated
    module, `server/vendor/a2ui-express.mjs` (see [The vendored Express compiler](#the-vendored-express-compiler)).
  - The module is imported on first use (about 15 ms) and preloaded when Express is the
    taught format. It stays out of the client bundle: only `server/formats/express.ts` imports it.
  - Compile errors become one issue each: `/express line 3, column 1: syntax error: ... — in: <statement>`.
    Errors without a position (unknown component or property, missing required property, too many
    component arguments) are located at the statement that assigns the component the error names
    (`express-scan.ts` records where each variable is assigned), else by searching for the culprit.
  - The official compiler maps positional function arguments to parameters in order and silently
    ignores the ones left over (`formatNumber($/n, 1, false, 9)` compiles without the 9).
    `surplusArgumentIssues` counts the arguments of every call and `?check(...)` in the source and
    rejects a program that has more than the function takes, with line, column and the parameter list.
  - Validation issues on the compiled JSON are rewritten to name the Express variable
    (`/express component "memo" (TextField)/value`); a program that recreates an existing surface gets
    a hint on how to write an update (`surface("<id>")` without `root`).
  - A program that calls a mix-in component, `OpenChoicePicker(...)`, `Question(...)`, `StylePreview(...)`, `DateRangeInput(...)`, `AttachmentInput(...)` or `VoiceInput(...)` (found by
    `express-scan.ts`, so not inside a string or a comment), is compiled with both catalogs; every other program goes through the one-catalog
    compiler and compiles to exactly what it did before the second catalog existed
    (`test/open-choice-express.test.ts`). With several catalogs the official compiler binds a
    surface to none: `createSurface` has no `catalogId`, every component carries `@catalogId` and
    every function call `catalogId`. `normalizeMixedCatalogs` turns that into the form an agent
    writes in JSON and the plugin stores: the basic catalog as the surface default, `@catalogId` on
    the mix-in components only. A later update written without the component compiles with one
    catalog and carries no stamps, so it resolves on that surface. An update that does use the
    component is settled in `render-tool.ts`, inside the agent's queue, against the default catalog
    the surface actually has: stamps that repeat it are removed; on a surface without a default they
    all stay. Only component lists are rewritten, never `dataModel`.
  - Limits: 64 KiB of program text; a `surface("<id>")` line is required; with a mix-in component
    the `surface` line must not name a catalog (the compiler's own rule for several catalogs; the
    error then says to write `surface("<id>")` without one, also when the line names the plugin's
    own catalog). The scan reads what the compiler reads: strings and comments (`#`, `//`, `/* */`
    and `--`, which the official lexer turns into `//`) are skipped, and when the text has
    `<a2ui>` tags only the blocks inside them count, as in the compiler's `stripSentinelTags`.
    A basic program whose comment or surrounding prose mentions `Question(` therefore compiles
    through the one-catalog path to exactly its old output. Should a program still reach the
    two-catalog compiler and compile with one catalog, it is compiled so.
  - The checks of a tool call (structure, size, the 2,000-component limit, media URLs) run on
    what every device will draw, the user's unsent edits included. Only the texts that quote or
    judge data, expression warnings and OpenChoicePicker notes, are computed on the agent's own
    data (`agentSurfaceMapOf`: each surface with its edits replayed out, as `planAgentUpdate`
    does), or left out when the batch does not apply to it, so a tool result never quotes, or
    blames the agent for, what the user typed and did not send.

Only one format is taught, to keep the per-request prompt short. `shared/settings.ts` defines the
host-scoped document `prompt` (`{ format: "json" | "express", subAgents: "noTool" | "hint" }`,
defaults `json` and `noTool`); `server/settings.ts` registers it and caches both values from
`read()` and `subscribe()` (one cache, one read per session open, never waiting longer than 2 s
for the first read; an unreadable document means the defaults). `subAgents` was added to a document
that held only `format`: the field has a zod default, so a stored document without it parses to
`noTool`, and `version` stays 1. Paseo's reference asks for defaults so that `{}` parses, and
offers `migrate` for conversions between stored versions; a field with a default needs neither
a conversion nor a new version, and keeping 1 means a document written now is still one an older
build of the plugin reads (zod drops the unknown key). A test pins both.
`index.server.ts` builds two tool definitions (same name, same `execute`, different description)
and `agent.open.before` attaches the one for the current format together with
`systemPromptHint(format, { subAgent, provider })`. A changed setting therefore reaches sessions that open after it: new
agents, and existing agents when Paseo reopens their session (plugin reload, daemon restart, agent
reload). Paseo reruns the hook only on plugin start/stop/reload, so an open session keeps the text
it was given; it keeps working because both fields are always accepted.

**Sub-agents.** The plugin must never get in the way of agent orchestration, so by default an
agent that another agent started gets nothing: no tool and no paragraph, exactly like an agent
labelled `a2ui-for-paseo/enabled=false` (the hook returns the request unchanged). The host setting
`subAgents` chooses: `noTool` (default) or `hint`, which gives such an agent the tool and a hint
that ends with one more sentence (`SUB_AGENT_RULE`, 134 characters): "If another agent started you,
ask that agent in prose instead of showing a form, unless your instructions say to show the user a
form." The per-agent label `a2ui-for-paseo/enabled` overrides the setting: `false` turns the plugin
off for any agent (checked first, before the settings are read); `true` gives a sub-agent the tool
under `noTool` too, with the same sentence, which already allows a form when the agent's
instructions ask for one. `true` means nothing to a top-level agent. Every agent that no other
agent started gets the hint without that sentence, under both values (a test pins the text and
each combination). The decision, in order: opted out, nothing; not started by an agent, tool and
paragraph; started by an agent: tool, paragraph and sentence when the setting is `hint` or the
label is `true`, otherwise nothing. How the hook tells: the `agent.open.before` request has no
`parentAgentId`. The SDK documents the parent only as `parentAgentId` of `PluginHookAgent`, the
agent in event hooks (`agent.create.after`, `agent.turn.*`, ...), and of the client's agent
snapshot; the daemon fills it from the agent label `paseo.parent-agent-id`
(`PARENT_AGENT_ID_LABEL` of `@getpaseo/protocol/agent-labels`), which it sets on every agent an
agent creates. The open request carries the agent's labels on every kind of open (create, resume,
refresh, import), while on creation the agent record does not exist yet when the hook runs, so
the hook reads that label (`startedByAgent` in `hooks.ts`, non-empty after trimming, as
`getParentAgentIdFromLabels` reads it). The label is a protocol constant, not part of the plugin
SDK's documented request; a test compares the constant and the reading with the protocol
package's own.

### Prompt text

`server/prompt/tool-description.ts` generates both descriptions from the catalog schema, the
rendered-component list and the function registry, so components and functions added later appear
without edits. Express signatures follow the official positional order (a test compares them with
`@a2ui/agent`'s prompt generator); `weight` and `checks` are left out and checks are taught as
trailing `?fn(...)` arguments. Both texts carry the same form-writing rules and one equivalent
example (a test checks that they are valid and produce the same answer summary). Tests cap the
sizes: JSON 7046 characters, Express 6150 (6934 and 6038 before the first line named every case a form is for, 6872 and 5973 before the StylePreview rule named the weights, 6243 and 5572 before `AttachmentInput` and `VoiceInput`, 5891 and 5336 before `DateRangeInput`, 5445 and 4962 before `StylePreview`); the hint is 919 characters
(JSON) and 921 (Express), 1054 and 1056 for a sub-agent; a Claude agent's is 142 longer (1061
and 1063, 1196 and 1198 for a Claude sub-agent).

Decisions recorded here:

- **When to show a form: the hint and the first line name every case.** The hint (`systemPromptHint`)
  says "Default to a form whenever you need the user's answer" and lists the cases: any question
  with options, even one; approving a plan before proceeding; feedback per item; 2+ decisions; a
  visual value previewed with `StylePreview`. One sentence is for visual changes: "Before applying
  a visual change whose value you would have to guess (size, colour, weight, opacity, spacing),
  show candidates with StylePreview and a control, and apply the user's choice." It says when
  prose is right (open questions without
  options, updates that need no answer, a yes/no question with an obvious answer) and keeps the
  end-your-turn, update-the-same-form and reopen sentences. The description's first line
  (`PURPOSE`) names the same cases. A Claude agent (`provider` "claude") gets one more sentence
  (`CLAUDE_HINT_SUFFIX`): the tool is `mcp__paseo__a2ui_render` there; if it is listed without a
  schema, load it with ToolSearch first; use it instead of AskUserQuestion. `SUB_AGENT_RULE` comes
  last and is unchanged, so orchestration works as before. Chosen by a measurement of 56 runs
  (2026-12-11; top-level agents started with `paseo run` in a fresh copy of a small to-do app;
  eight scenarios: a single question with options, a plan to approve, feedback on six backlog
  items, three decisions at once, "make the headings lighter", a mixed release form, and two that
  call for prose; Sonnet 5.5, Opus 5.5 and Antigravity gemini-4-neon). With the earlier hint ("when
  you need the user to decide several things at once") Sonnet and Opus showed a form in 3 of 6
  form cases each: the single question, the plan and the visual change went to prose,
  AskUserQuestion or an edit with guessed values. With this hint Sonnet showed one in 5 of 6 (the
  visual change was still edited directly) and Opus in 6 of 6; gemini 6 of 6 with both. No model
  showed a form in a prose case (0 over-use with either hint). Turning Claude Code's tool search
  off (`ENABLE_TOOL_SEARCH=false`) made no difference with the earlier hint (Sonnet 3 of 6), so
  the deferred schema was not the cause and the Claude sentence only names the tool and how to
  load it. The visual-change sentence was added for the one miss left, Sonnet editing the CSS for
  "make the headings lighter", and measured on that scenario alone (2026-12-12, Paseo 0.21.1, one
  run each): without it Sonnet edited the file again, Opus and gemini showed a form; with it all
  three showed a form with two `StylePreview`s (Opus used the numeric weights, Sliders from 300 to
  900). With the final text Sonnet still asked the single question with a form and answered the
  status question (line counts) in prose. The text costs 428 more characters per session than
  the earlier hint (491 -> 919).

- **`OpenChoicePicker` is taught as one rule, not as a signature.** It is always present (there
  is no handshake in which the agent could learn the catalog) and cost 272 characters in JSON and
  206 in Express (273 and 207 with the line break; the two descriptions were 4727 and 4433 before).
  Since `Question` the JSON rule is 201 characters: the catalog id is a line of its own before
  both rules (`MIX_IN_CATALOG_RULE`, JSON only), said once for both components,
  so a model that reads only the rule it needs still meets it. That line was 98 characters
  ("need `@catalogId`…, in updates too") until a repeat test (Haiku 5.5, Sonnet 5.5, GPT-6 Luna,
  10 runs each, JSON taught) found 9 first calls that put the plugin's id on
  `createSurface.catalogId` (8 of 10 for GPT-6 Luna), one that put `@catalogId` on
  `createSurface`, and two that tagged `OpenChoicePicker` but not `Question`. It is now 189: it
  says "every" component of both kinds, shows a component carrying the id
  (`{"id":"q","component":"Question","@catalogId":"urn:…",...}`) and that `createSurface` keeps the
  basic catalog id. The example stays basic-only; a fragment costs less than a mix-in component
  in an example that has to be equivalent in both formats.
  The rule says when to use it (whenever the user may want an answer the agent did not list: in
  the repeat test a plain ChoicePicker was used where the user only hinted at that; 194 and 199
  characters since, 201 and 206 before), that
  the form adds neither an "other" option nor a TextField of its own (the component draws that
  row), and that its properties are ChoicePicker's plus `otherLabel`; a test compares that
  statement with the official prompt generator over both catalogs. Express teaches `otherLabel`
  as a named argument (`otherLabel="..."`): positionally it is the seventh, and "the next argument
  after `value`" is `displayStyle`. JSON also gives the catalog id and says that an update
  carries it too; Express needs neither, because its compiler finds the catalog by the
  component's name. How a typed answer reads is explained with the answer
  (`TYPED_CHOICE_LEGEND`, added to the submit prompt only for a form that draws the component),
  not on every request.
- **`Question` is taught as one rule with its properties** (`QUESTION_RULE`; 259 characters in
  JSON, 255 in Express, +260 and +256 with the line break; the descriptions grew from 5000 and
  4640 to 5288 and 4896, the JSON one by 288 with the catalog line, which the OpenChoicePicker
  rule no longer carries). The rule says when to use it (a question that needs explaining, instead of
  a Text before the input, which put the explanation above the input's own title), where the
  explanation goes (`summary` short, `details` longer, behind "More"), that the input is
  `child`, and that an input label equal to the title is not shown again, because `TextField`
  and `CheckBox` must have a label. JSON lists the properties as the component reference does
  (`title*, child*:id, summary, details`), after the catalog line both mix-in components
  need; Express lists the positional order, which a test compares with the official prompt
  generator over both catalogs (`title, child (component ID), summary?, details?`). The answer
  needs no legend: an input inside is named by the title (see "Catalogs and the plugin's own
  components"). Since the repeat test, in which one model wrapped each option in a Question of
  its own, the rule ends "One Question per input, not per option; explain options in their
  labels." (332 and 328 characters). With these three changes the descriptions grew from 5288
  and 4896 to 5445 (+157) and 4962 (+66) characters. What the texts leave out (`checks` without
  the "@", checks on a Question, `reopen` inside `messages`) is said by the rejections (see
  "Validation").
- **`StylePreview` is taught as one rule with its properties** (`STYLE_PREVIEW_RULE`; 437
  characters in JSON, 373 in Express; 499 and 438 since it names the weights it takes). The catalog line names it with the other two (189 -> 197
  characters), so the descriptions grew from 5445 and 4962 to 5891 (+446) and 5336 (+374). See
  "StylePreview". Not measured with models yet.
- **`DateRangeInput` is taught as one rule with its properties** (`DATE_RANGE_RULE`; 335
  characters in JSON, 128 of them the fragment with the catalog id, and 235 in Express). It says
  when to use it (a period, instead of two DateTimeInputs), that start and end bind two paths
  holding `YYYY-MM-DD`, and shows one fragment with `maxDays`. The catalog line names it too
  (197 -> 213 characters), so the descriptions grew from 5891 and 5336 to 6243 (+352) and 5572
  (+236). The date form of `min`/`max`, two separate paths and a check that names a path are
  left to the rejections. See "DateRangeInput". Not measured with models yet.
- **`AttachmentInput` and `VoiceInput` are taught as one rule each with their properties**
  (`ATTACHMENT_RULE`, 325 characters in JSON, 222 in Express; `VOICE_RULE`, 273 and 177). Each
  says when to use it, that `value` binds an array that starts `[]` (a path that starts `null`),
  what the answer gives (the saved paths; the recording's path and length), and shows one
  fragment. The catalog line names both (213 -> 242 characters), so the descriptions grew from
  6243 and 5572 to 6872 (+629) and 5973 (+401). Limits and other spellings are left to the
  rejections. See "AttachmentInput and VoiceInput". Not measured with models yet.
- **ChoicePicker option values are short ids, labels are display text.** The answer summary shows
  labels, the action JSON and the data model hold ids. Ids stay stable when wording or language
  changes, are what the agent writes back in later `updateDataModel` calls, and never collide when
  two options share a label. They should be self-explanatory (`next_sprint`, not `b`).
- **Interpretation rules live in the submit prompt** (`ANSWER_LEGEND` in `submit-prompt.ts`):
  `[ ]` is "excluded", a memo is a comment or change request, `(empty)` is no comment. They are needed
  when an answer arrives, not on every request. The tool description only states the design
  consequence (use a ChoicePicker when "undecided" must be possible).
- **Per-item attribution** comes from a Text bound to the item's name at the start of each
  template item: `shared/action/summary.ts` uses the first Text of an item as its heading and falls
  back to `item N` otherwise.
- **Note fields are `longText`.** A TextField without `variant` is `shortText` (catalog default),
  a one-line value. Agents copy the example, so its per-item Note carries `variant: "longText"`,
  and one rule says when to use which. The two budgets were raised for this (from 4400 and 4100).
  The committed measurement in `scripts/measure/results/` was collected with the earlier text; the
  replay still passes, and the results file is not regenerated because its replies were not
  produced by the current text.

### Measurement

`npm run measure` (`scripts/measure/`) writes the exact prompts, replays stored model replies through
the real render tool with an in-memory Paseo (compile, validate, apply, in turn order so the
update task runs against the model's own form) and writes `results/results.md`. `collect.mjs` copies
replies, wall time and token counts out of Claude Code or Codex transcripts into `runs/`.
The committed run (2026-12-08; Haiku 5.5, Sonnet 5.5, GPT-6 Luna; three turns per model and
format) found both formats valid on 8 of 9 first attempts and 9 of 9 after one retry, Express
payloads about 40 % smaller (median 968 vs 1636 characters), and all three models reading a submit
prompt correctly. Nine generations per format do not separate the formats on validity, so the
default stays `json`; see the results file before changing `DEFAULT_PROMPT_FORMAT`.

### Dependency notes

The plugin has two production dependencies, `ajv` and `ajv-formats`. `paseo-plugin.json` declares
`build: npm ci --omit=dev --ignore-scripts` so Git installs get the locked tree: six packages,
1.3 MB, and `npm audit --omit=dev` reports nothing.

`@a2ui/agent` is a devDependency, pinned to an exact version (0.x: minor releases have had breaking
changes). Installing it brings `@a2ui/web_core` (with `lit`, `zod` 3, `zod-to-json-schema`,
`@preact/signals-core`, `validate-color`) and `antlr4ng`: 37.7 MB, and an `npm audit` finding on the
`zod` 3 copy nested under `@a2ui/web_core` (GHSA-mrhx-c7xc-m3w5, memory use on oversized
collections, no fixed 3.x release). That was the production install while the package was a
dependency. It is still what a development install has, so `npm audit` without `--omit=dev` still
lists the advisory; only the tests and the build script load that tree.

#### The vendored Express compiler

`server/vendor/a2ui-express.mjs` is generated by `npm run build:express` from the installed
`@a2ui/agent` (`scripts/vendor/`: `build-express.mjs` writes what `express-bundle.mjs` bundles with
Rolldown, tree-shaken and not minified, starting from `a2ui-express.entry.mjs`). Do not edit the
generated file; its types are the hand-written `a2ui-express.d.mts` next to it, so the type checker
never reads the bundle.

- **Inside (17 modules, 0.5 MB):** from `@a2ui/agent`, the Express compiler, its generated ANTLR
  lexer, parser and visitor, the schema helper, the catalog helpers, the error classes and the
  function that wraps compiler errors; from `@a2ui/web_core`, five modules without dependencies
  (`errors.js`, `common/semver.js`, `common/uax31.js` and the two `standard_defs.js` tables of
  common types); and the `antlr4ng` runtime, which is three fifths of the file.
- **Left out:** the `ExpressParser` and `InMemoryCatalogProvider` classes themselves.
  `ExpressParser` also builds a decompiler and opens response streams, which need the renderer
  state of `@a2ui/web_core`; `InMemoryCatalogProvider` calls `Catalog.fromJson`, which turns every
  catalog entry into a Zod schema. Those two paths are what pulled in `zod`, `zod-to-json-schema`
  and `@preact/signals-core`. Compiling uses neither: the compiler reads five members of a catalog
  (`id`, `protocolVersion`, `toJson()`, `components.has`, `functions.has`). The entry builds that
  object from the catalog document (`catalogFromDocument`) and repeats the few lines of
  `ExpressParser.compile` (`createExpressCompiler`). So there is no `zod`, `lit` or signals code in
  the file, and it imports nothing. `createExpressCompiler` takes one catalog document or a list,
  as `ExpressParser` does; the plugin builds one compiler over the basic catalog and one over the
  basic catalog and its own.
- **Kept equal by tests** (`test/express-vendor.test.ts`, which loads the package from
  devDependencies): the catalog object has the same id, version, names and `toJson()` text as the
  package's, for both catalogs (the mix-in one has no functions and an `anyFunction` union that
  admits nothing); about 290 programs (every component and function, each error the compiler
  raises, replies stored from real models, and damaged programs) compile to the same messages or
  fail with the same error, field by field, with one catalog, and about 150 more with both
  (every component of both catalogs, check rules on `OpenChoicePicker`, `Question` around inputs
  of either catalog, update programs, the errors of the two-catalog mode, damaged programs). The
  bundle did not change for `Question`: the compiler reads it from the catalog document; the committed file and `THIRD_PARTY_NOTICES.md` are byte for byte
  what the build produces from the installed package, so a version bump without a rebuild, or a
  hand edit, fails; and the file contains only the three packages above.
- **Licences:** the file starts with a notice for each bundled package (Apache-2.0 for the two A2UI
  packages, BSD-3-Clause with its full text for `antlr4ng`), and `THIRD_PARTY_NOTICES.md`, generated
  with it and listed in `package.json` `files`, reproduces the licence texts. The build stops if a
  package without an entry in `PACKAGES` (`express-bundle.mjs`) gets into the bundle.
- **Not minified** because `A2uiError` takes its `name` from the class name, and so that stack
  traces and diffs between versions stay readable. Paseo compiles it into the server bundle anyway.

To move to another `@a2ui/agent` version: change the pin in `devDependencies`, run `npm install`,
`npm run build:express` and `npm test`, and commit `package.json`, `package-lock.json`,
`server/vendor/a2ui-express.mjs` and `THIRD_PARTY_NOTICES.md` together. If the comparison tests
fail, the package's `ExpressParser.compile` or `Catalog.fromJson` changed and the entry has to
follow. If the build reports a new package, find out why the compile path now needs it and what
its licence asks before adding it to `PACKAGES`.

## Validation

The agent's payload is untrusted: it is checked on the one thread of the plugin process, and
what passes is evaluated on every render on every device, phones included. `validateBatch`
therefore does bounded work at every step, in this order:

1. **Guards** (`guards.ts`), without recursion: total size (`MAX_BATCH_BYTES`) and JSON nesting
   (`MAX_JSON_DEPTH`, counted from each message as the reference does). Everything after this may
   recurse, because depth is known to be small.
2. **Precise checks** (`explain.ts`): walks the official schemas but follows only the branch the
   agent evidently meant (`@call` names the function, `component` names the component), so one
   mistake gives one located message. Bindings, calls and reserved single-`@` keys are also checked
   inside literal arrays and objects and in positions the schema leaves open (`required.args.value`),
   because renderers resolve them there. A component is checked against the catalog it resolves
   to: its `@catalogId`, else the default of its surface (`CatalogContext`; for an update that is
   the default the surface was created with). A type that is declared in the other catalog gets a
   message with the exact fix (see "Catalogs and the plugin's own components"). Mistakes measured
   in a repeat test get the right form in the rejection, which costs nothing until it is sent
   (`test/rejection-hints.test.ts`):
   - `checks` without the "@" on a component that takes checks:
     `unknown property "checks": did you mean "@checks"?`
   - `checks` or `@checks` on a component that takes none (the `Checkable` trait decides):
     `unknown property "@checks": a Question takes no checks; put "@checks" on its input (the component "child" names)`,
     or for another component `… "Column" takes no checks; put "@checks" on an input or a Button`.
   - `reopen` inside `messages`, as a message or as a key of one, gives that message alone:
     `Call with only {"reopen":"<the id it named>"}, without "messages": "reopen" is not an A2UI message.`

   These hints are JSON's: in Express the compiler itself rejects checks on a component without
   them, and a program has no `messages`. Messages for other unknown properties are unchanged.
3. **Official schemas as the gate** (`schemas.ts`, `gate.ts`). The official `FunctionCall` is a
   `oneOf` over 14 signatures plus `@index`, each of which validates arguments that may be calls
   again; Ajv's work grows about 9 times per nesting level, so the schema cannot be run as one
   piece (a 600-byte message took hours). The schemas are registered a second time as "flat"
   copies in which `FunctionCall` means "an object with `@call`" and `Component` means "an
   object"; the gate validates the envelope, then each component against `ComponentCommon` + the
   one catalog component it names (in the catalog it resolves to; the mix-in catalog is registered
   as a second flat copy), then each call at any depth against `FunctionCommon` + the one
   function it names, each with `unevaluatedProperties: false`. Every `oneOf` branch has a distinct
   `const` name, so the verdict equals the official schema's, in time proportional to the message.
4. **Semantic checks**: catalog ids, functions this renderer implements, each function's static
   argument check (`checkArgs`: regex patterns, `openUrl` URLs), `formatString` templates, the
   user-gesture rule for `openUrl`, what the mix-in's schema cannot say about a `DateRangeInput`
   (`date-range-checks.ts`). Only components are searched; the data model is plain data.
5. **State checks** on what the batch would leave behind: `root`, dangling references, cycles,
   component depth, components sent in this call that nothing drawn refers to, data model depth,
   row size, and then, with the form expanded over its data (`surface-checks.ts`): number of drawn
   components, media URLs that read user input, and one evaluation of every binding and call.

`MAX_VALIDATION_MS` (2 s) is a wall-clock backstop checked between steps; no payload of 64 KiB
comes near it (`test/hardening.test.ts` times adversarial ones).

Expression errors: `@index` outside a list template is an error (official case). Any other
expression that throws with the agent's own data is returned as a **warning** in the tool result
(the form is shown; the agent can fix it with an update), and the client draws a warning mark at
that component instead of blank text (`displayErrors`, `ExpressionErrorMark`).

### Limits

| Limit | Value | Where | Enforced |
| --- | --- | --- | --- |
| JSON nesting of a message / of the stored data model | 50 | `MAX_JSON_DEPTH` | validation; `updateDataModel.path` and bindings: at most 50 segments |
| Component nesting (`root` = 0) | 50 | `MAX_COMPONENT_DEPTH` | validation; client draws a placeholder below it |
| Drawn components after template expansion | 2,000 | `MAX_RENDERED_NODES` | validation (with the data of that call); the same constant stops the server walks (answer summary, change tracking) and the client (`renderPlan`: each list draws what the walk reached, then a notice; the summary ends with a "not listed" line) |
| One tool call | 256 KiB | `MAX_BATCH_BYTES` | validation |
| One surface (components + data) | 60 KiB | `MAX_ROW_BYTES` | validation |
| One attached file | 25 MiB (`maxSizeMB` at most 25, default 10) | `MAX_ATTACHMENT_BYTES` | device, upload (`attachment.begin`, every chunk), submit |
| Files of one `AttachmentInput` | 10 (`maxCount`, default 5) | `MAX_ATTACHMENT_COUNT` | device, submit |
| All files stored for one form | 100 MiB | `MAX_SURFACE_BYTES` | upload |
| One recording | 600 s (`maxSeconds`, default 120) | `MAX_VOICE_SECONDS` | device |
| Image blocks in one answer | 20 (more are listed by path) | `MAX_PROMPT_IMAGES` | submit |
| One upload request | 256 KiB of file | `CHUNK_BYTES` | device |
| Regex pattern | 256 code points, 2,500 instructions | `MAX_PATTERN_CODE_POINTS`, `MAX_PROGRAM_SIZE` | validation (`EXCESSIVE_REPETITION`) and at match time |
| Regex value | 4,096 code points | `MAX_VALUE_CODE_POINTS` | match time: longer values do not match (spec) |
| One regex match | 500,000 state visits (about 10 ms on a desktop) | `MAX_MATCH_STEPS` | match time: expression error |
| All regex checks of a surface with the agent's data | 1,000,000 state visits | `MAX_SURFACE_REGEX_STEPS` | validation |
| All regex matches of a process per second | 2,000,000 state visits | `REGEX_WINDOW_STEPS` | match time: expression error until the next second |
| Function call nesting at evaluation | 100 | `MAX_EVAL_DEPTH` | evaluation (conformance) |

### Regex matching

The spec's four static rules do not catch every pattern that backtracks exponentially:
`^(?:aa?)*b$` passes them and takes hours on 60 characters in a backtracking engine. Patterns are
therefore not handed to `RegExp`. `regex-dialect.ts` parses the dialect into a tree and applies the
spec rules; `regex-engine.ts` compiles the tree to a small automaton and simulates all states at
once (time at most program size times value length, no backtracking). Lookahead bodies are compiled
in reverse and run once from the end of the value, which yields "matches from here" for every
position. Steps are counted, not timed, so Node and Hermes give the same result;
`test/regex-engine.test.ts` compares the engine with `RegExp` on 4,000 generated patterns.

### Media and Markdown

A URL the device requests by itself can carry data out of the form without a submit. Three layers:

- Validation refuses a form in which an Image, Video or AudioPlayer URL reads a data path that an
  input component writes (`readPaths` against the bound paths of the drawn inputs, per list item).
  Besides the drawn nodes, every list template is visited once as if its list had one item
  (`shapeNodes`), so an empty list (at creation, or filled only by the user's selection) hides
  nothing from the check.
- The client fetches an image (or video poster) automatically only when its URL property is a
  literal. Any `@path` or `@call` in the property means "ask first": a placeholder names the host
  and loads on tap (`needsLoadConsent`; the consent is kept per URL for the app session).
- `Text` passes its content through `toMarkdownSubset` before Paseo's `Markdown`: images and links
  become their text, other brackets and `<` before a tag are escaped (catalog: "simple Markdown
  ... without HTML, images, or links"; official cases `conformance/adapter/markdown_subset.yaml`).
  A `Question`'s summary and details take the same path. A `Text` inside a `StylePreview`
  that sets a text value is drawn plain, marks removed (see "StylePreview").

## Deliberate differences from the spec and the reference

Decisions follow the spec and catalog text first, the official conformance cases second, the
reference implementation (`web_core`) third. Where this renderer differs, it is on purpose:

| Topic | This renderer | Why |
| --- | --- | --- |
| Catalogs | Two fixed catalogs: the basic catalog and the plugin's own mix-in catalog with six components (see "Catalogs and the plugin's own components"). A `catalogId` / `@catalogId` that names any other one is `Catalog not found`; no inline catalogs. | A plugin cannot receive component code from an agent. `createSurface.catalogId` is optional as in the spec; a surface without it has no default catalog, so its components need `@catalogId` and its calls `catalogId` (official cases: no fallback even with a single catalog). |
| Validation unit | Each tool call is validated as a whole against the surfaces it leaves behind (always "strict"; no permissive buffering, no per-call `validationConfig`). | The tool call is the unit that is drawn and the only point where the agent can be told what is wrong. `createSurface` without components is accepted (spec: components may follow) with a note in the tool result; a surface that has components needs `root`, and no dangling references. |
| Unreachable components | Only components sent in the current call must be reachable from `root`. | The reference in strict mode also rejects a component that an update disconnects; A2UI has no message to delete a component, so a form could never drop a field. |
| Function-call messages | `callRendererFunction` and `agentFunctionResponse` are rejected by name; a call to a function the renderer lacks is an error, not a `callAgentFunction`. | The tool returns at once and the answer travels as a prompt; there is no channel for a response message. |
| Errors to the agent | Tool result text (issues with paths, or warnings), not spec `error` envelopes. | Same reason; the codes (`INTEGRITY_ERROR`, `CATALOG_NOT_FOUND`, `EXCESSIVE_REPETITION`, ...) appear in the text. |
| Video, AudioPlayer | A card that opens the media externally. | The client bundle cannot import a media player. |
| Files and recordings | `AttachmentInput` and `VoiceInput` keep the bytes on the daemon and write plain JSON references to the data model; a reference the daemon did not store for that form is refused at the submit. | The data model is plain JSON (the spec), so bytes cannot go into it; the A2UI action carries the references, and the paths and images reach the agent with the readable answer. |
| DateTimeInput | Own picker built from primitives. | Same: no native picker module can be imported. |
| TextField `shortText` | A wrapping input whose value is one line (Return ends the edit, a pasted line break becomes a space). The guide says "standard single-line input field". | A one-line box hides most of a long answer; the value the agent receives is the same. See "Text fields and the large editor". |
| Number, currency, date text | Always en-US, computed without `Intl`, in every app language. | Hermes ships a partial `Intl`; pinning the locale gives the same text on the daemon and on every device, which change tracking compares. Only the plugin's own UI follows the app's language (see "Languages"). |
| `formatCurrency` default decimals | ISO 4217 minor units (KRW, JPY: 0; BHD: 3). The reference uses 2 for every currency. | Catalog: "Defaults to 0 or 2 depending on locale"; guide: platform currency formatting. |
| `length` | Code points for text, digits of the string form for numbers. The reference counts UTF-16 units and gives 0 for a number. | The spec names no unit; its own length limits (`regex`) are in code points, and a number in a field has the length the user sees. |
| `email` | The guide's pattern (`[^\s@]+@[^\s@]+\.[^\s@.]{2,}`), at most 320 characters. The reference accepts ASCII letters only. | Internationalised addresses are valid; the official cases only require a top-level domain of two or more characters. |
| `openUrl` | `http` and `https` only. The reference also opens `mailto:` and `tel:`. | Basic catalog guide, mandatory rule: "either `https:` or `http:`". |
| Media URLs | `http`/`https` with a host, and `data:` images. No relative paths. Data-derived URLs load on tap; URLs that read user input are refused. | There is no page to resolve a relative path against; see "Media and Markdown". |
| Regex | Own matcher; additionally rejects patterns over 2,500 instructions and stops matches over the step budgets. | See "Regex matching". The spec's value cap and static rules are kept as written. |
| Check messages | A `CheckRule.message` replaces the default message of a condition function; a result read through `@path` keeps its own message. A default message that is shown is worded in the app's language; the function's result itself stays the reference's English. | Official cases (`validation_result.yaml`) and harness guide; the spec sentence alone ("fallback if ... omitted") would let built-in English defaults override the agent's text. The defaults are the plugin's wording, not the agent's (see "Languages"). |
| Legacy spellings | A bare `catalogId` on a component is read as `@catalogId`. The bare `metadata` key is not accepted. | The first is needed by an official v1.0 case; the published catalog forbids the second. |
| `@accessibility.live` | Mapped to a live region on Android and the web. | iOS has no live regions. |
| Submitted passwords | Kept in the data model right after the action; set back to the agent's own value before the agent's next update or reopen of that form (see "Masked edits"). | Interpretation: the spec neither requires nor forbids a renderer changing a value after an action. The official conformance case `e2e/login_form_action` checks the data model right after the action, and it passes; nothing checks it after a later agent update. Without the clearing a later tool result, media URL or change text could quote the password. |

The same decisions for functions are pinned by `test/review/functions-vs-reference.test.ts`
("documented deviations"), which fails if either side changes.

## Catalogs and the plugin's own components

The renderer supports two catalogs (`SUPPORTED_CATALOG_IDS` in `shared/protocol/capabilities.ts`):
the A2UI v1.0 basic catalog and a small mix-in catalog of its own,
`urn:a2ui-for-paseo:catalog:v1` (`shared/a2ui/schemas/paseo_catalog.json`), with six components,
`OpenChoicePicker`, `Question`, `StylePreview`, `DateRangeInput`, `AttachmentInput` and `VoiceInput` (see "Question", "StylePreview", "DateRangeInput" and "AttachmentInput and VoiceInput" below). There is no capability handshake with
the agent; the tool description is how it learns the second catalog.

**Why a component of its own.** A choice with an "Other (type your own)" answer needs, in the
basic catalog, a ChoicePicker plus a separate TextField. That text box is an input of its own: it
can be typed in while "Other" is not selected, and its text is sent anyway. A renderer may not
leave a bound value out (spec: the action `context` is the pairs "after resolving all dynamic data
bindings", and `sendDataModel` sends the entire data model), so this cannot be fixed by hiding
values. `OpenChoicePicker` has one binding, and a text that is not selected is not in it.

**The catalog document** is a valid A2UI v1.0 catalog by the official `catalog_definition.json`
and by the spec's "Catalog Schema Rules and Conventions" (`test/open-choice-catalog.test.ts`):
`$id` and `catalogId` are the same string, `protocolVersion` is "1.0", each component is declared
under top-level `components` with `component: {const}`, flat (`OpenChoicePicker` with `Checkable`
mixed in through `allOf` exactly as the basic ChoicePicker has it, `Question` one plain object
as the basic Card is); its own `$defs` hold `anyComponent`,
`anyFunction` (`{"not": {}}`: the catalog has no functions) and its own copy of the `Weight`
leaf; every `$ref` is local or one of the allowed `common_types.json` targets, none points into
another catalog; names follow UAX #31; no component name is shared with the basic catalog. The
id is a URN, so the document's relative refs (`common_types.json#/...`) cannot be resolved
against its own `$id` by a generic JSON Schema tool; like the basic catalog it is registered
under a name inside the schema folder (`schemas.ts`), which is what the spec's "map the catalog
name" rule does.

**Resolution** (spec: "Mixable catalogs and component resolution logic"): a component resolves to
its own `@catalogId`, else to the default of its surface, else to nothing; there is no fallback.
Forms keep the basic catalog as the surface default and tag only the mix-in components:

```json
{"id":"when","component":"OpenChoicePicker","@catalogId":"urn:a2ui-for-paseo:catalog:v1","label":"Release timing","options":[{"label":"This sprint","value":"this_sprint"},{"label":"Later","value":"later"}],"value":{"@path":"/release"},"otherLabel":"Another date"}
```

In Express the compiler finds the catalog by the name:
`when = OpenChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Later", value: "later"}], $/release, otherLabel="Another date")`.

What validation says when the catalog does not fit (each message names the fix; the same for
`Question` as for `OpenChoicePicker`, `test/question.test.ts`):

| Input | Result |
| --- | --- |
| `OpenChoicePicker` (or `Question`) without `@catalogId` on a basic-default surface | rejected: add `"@catalogId":"urn:a2ui-for-paseo:catalog:v1"` to this component |
| the same in an `updateComponents` | rejected, and: every `updateComponents` has to carry it, because a component without `@catalogId` resolves to the surface default (also when an earlier version of it named another catalog: official case `test_v10_component_update_without_catalog_id_uses_surface_default`). Worded so that it is true for a component that is new in the update as well |
| a `@catalogId` that is not a string | rejected by its type (`must be the string "urn:…", got number 5`); it names no catalog and does not fall back to the surface default |
| `otherLabel` on a basic `ChoicePicker` | rejected, pointing to `OpenChoicePicker` |
| a basic component tagged with the mix-in catalog, or a mix-in component tagged with the basic one | rejected |
| a surface whose default is the mix-in catalog | accepted when every basic component has `"@catalogId"` and every function call `"catalogId"` of the basic catalog (the mix-in has no functions). When `createSurface` names it and basic components name nothing, one message at `createSurface/catalogId` leads with the fix in one sentence (`Use "catalogId":"<basic>" here and put "@catalogId":"urn:…" on each OpenChoicePicker and Question component instead.`), then gives the reason and the other way; an update of such a surface, which cannot change the default, is told to tag the component or the call |
| `"@catalogId":"urn:a2ui-for-paseo:catalog:v1"` on `createSurface` or `updateComponents` (another value there keeps the plain `unknown property "@catalogId"`) | rejected, fix first: `Put "@catalogId":"urn:…" on each OpenChoicePicker and Question component instead, not on createSurface; createSurface keeps "catalogId":"<basic>".` (for an update: `…, not on updateComponents.`) |
| a surface without a default | as before: every component names its catalog |
| any other catalog id | `Catalog not found`, with the texts it always had |

The client draws a component from the renderer table of the catalog it resolves to
(`catalog-dispatch.ts`, `registry.ts`), not by its name alone. One exception keeps old rows
drawing: a component that resolves to no catalog at all (no `@catalogId` on a surface without a
default) is looked up in the basic table. The server refuses such a component when an agent sends
it, but an early version of the plugin accepted it, so a form stored then may hold one; it is
drawn as it always was. The shared code that reads a component
by name (`slots.ts`, `tree.ts`, `labels.ts`, the input list of `surface-checks.ts`) relies on
names being unique across the two catalogs and on validation having matched each stored
component to its catalog; the answer summary and the "is it drawn" check resolve the catalog.

**Properties.** Those of the basic `ChoicePicker` (`label`, `variant`, `options`, `value`,
`displayStyle`, `filterable`, `@checks`, `weight`), copied, plus one optional `otherLabel`
(a `DynamicString`): the label of the free-text row. Without it the row is still drawn; a
device words it from the locale files ("Other" / "직접 입력") and the answer summary says "Other".

**Data.** The bound value stays a string array. An element that equals an option value selects
that option. An element that equals no option value is the typed text. `mutuallyExclusive`
holds `[]`, `[optionValue]` or `[typedText]`; `multipleSelection` holds option values and then
at most one typed text. Three things follow from "the array is all there is":

- Whitespace-only text is never written, and other text is written exactly as typed (no
  trimming). "Row selected, box still empty" is therefore not in the data: it is view state of
  the device, and `required` on the component (or on a Button, naming the path) fails until an
  option or a real text is in the array.
- A text equal to an option value reads as that option, on every device and for the agent. While
  the user types through such a value ("yes please" passes "yes") the option shows as selected
  and is given back with the next keystroke (`OtherView.lent`).
- An element that matches no option reads as typed text. That is also how a value looks whose
  option the agent removed afterwards: the picker shows it in the box and the summary marks it as
  typed. The data cannot tell the two apart; an agent that removes an option should also write
  the value. When the agent's data holds several such elements, the box shows the last one and
  the user's first edit writes the array in its normal shape, without the others. Until then all
  of them are in the data, are submitted, and are each reported as typed by the user. The same
  goes for more than one element on a `mutuallyExclusive` picker. A tool call that sets either
  is accepted and gets a note in its result (`openChoiceNotes` in `surface-checks.ts`) that says
  what a single choice and the free-text element may hold. It is a note and not a rejection: the
  data model is plain data that neither the spec nor the catalog constrains, validation
  refuses data only where a form could not be drawn safely, and treats what the agent's own data
  gets wrong (an expression that fails) as something to report and fix with `updateDataModel`;
  the state also arises without a mistake, when an option is removed after it was chosen. Only
  what a call sets is noted (a picker whose definition and array are what they were is not
  reported again), and a basic `ChoicePicker` in the same state gets no note, as before.

**The free-text row** (`OpenChoicePicker.tsx`, decisions in `open-choice-logic.ts`). It comes
after the options and is never hidden by `filterable`; with `displayStyle: "chips"` it is the
last chip. Its one-line box sits on a line of its own below (full width with chips, indented to
the labels otherwise), is editable only while the row is selected and greyed out otherwise;
selecting the row, or pressing the greyed-out box, moves the focus into it. The options are the
marker, rows, chips and filter box of `ChoicePicker.tsx`, which exports them; the ChoicePicker
itself draws what it drew. The box is a controlled input whose value is exactly what the input
last reported (`OtherView.text`), never a text derived from the array, because a blank text is
not in the array; so nothing rewrites it during an IME composition. A text the input reports
while the row is not selected changes only the kept text, never the array or the selection:
deselecting takes the focus from the box, and iOS applies a pending autocorrection at that
moment, after the deselect.

**Typed, then deselected.** The text stays in the box, greyed out, and returns to the array
when the row is selected again. It is kept per device, in memory, outside React
(`other-text-memory.ts`, keyed by form and data path; rows are virtualised and a form moves to a
new row at the end of a turn). It is never in the row and never in a request, so it is on one
device only and does not survive an app restart. It is discarded when it no longer belongs to
the question drawn: the component's type, catalog, binding, variant or option values changed; or
the field sits in a list template and the form's revision changed (another item may be at that
position). Rewording labels keeps it. It is also discarded when the form is another one under
the same surface id (deleted and created again). The revision cannot tell that, because a new
form starts at revision 1 like the old one, and no field of the row names the form instance; the
device therefore watches two things, each of which is enough: the "removed" marker of the old
form is drawn (`removed`), or a row of that id shows a lower revision or a lower applied edit
number of this device (`clientSeqs`) than an earlier row of the id did (`observe`, called by
`SurfaceView` before its components draw). Both numbers only go up while a form lives, and a
kept text means this device edited the form. What is left: a device that neither draws the
marker nor ever saw its own edit confirmed on the old form (the row scrolled away within the
save delay and never came back) can still show the old text, greyed out, in a new form that
asks the same question under the same id.

**What the agent receives.** The action `context` and the data model hold the array as it is.
The readable list marks a typed element and quotes it as a JSON string, so that a comma, a quote
or a line break in it cannot read as another answer:
`- Release timing: Another date (typed by the user): "after the audit"`. `otherLabel` is read
like `label` there (Markdown marks removed) and brought onto one line, since it stands inside
the answer line. The submit prompt gets
one more sentence in its legend (`TYPED_CHOICE_LEGEND`) when, and only when, the submitted form
draws the component; the prompt of every other form is byte for byte what it was.

**Change tracking.** The value is one data path, so drafts, the list-item rebase, conflicts and
"last acknowledged → latest" work as for a ChoicePicker with no code of their own
(`test/open-choice-flow.test.ts`). A typed element shows as the typed text in those lines.
`slots.ts` reads both catalog schemas, so `otherLabel` is a tracked display value like `label`;
it is a slot also while absent (`ALWAYS_PRESENT`), so the agent adding or removing it is a text
change too. A blank `otherLabel` reads "Other" on the device as in the summary.
A removed edit of this component keeps its 120-character quote and not the full text
(`full` is for `TextField` only).

Limits: the deselected text is per device and per app session; the box is one line; typed text
that equals an option value is that option; the "this renderer has one catalog" wording of the
`Catalog not found` texts was kept unchanged although there are two now (the advice in them is
still right for a basic component, and `OpenChoicePicker` gets a text of its own). The row
itself (focus on select, the keyboard, an IME composition in the box, the chip layout on a narrow
phone) is verified by hand on a device, like the rest of the UI.

### Question

**Why.** An agent that wants to explain a question writes a `Text` before the input, so the
explanation stands above the input's own label: explanation, title, input. `Question` puts them
in reading order: title, short explanation, folded background, then the input. A Column or vertical
List draws a faint line (one point, the muted text colour at 20%) between two adjacent `Question`s (not between a Question and anything
else, so not around an agent's own `Divider`; `client/renderer/question-gaps.ts`), as a sibling with a key of its own, so the children keep their keys and no input remounts.

**Properties** (in this order, which is also the Express positional order): `title`
(`DynamicString`, required), `child` (`ComponentId`, required: the component that answers it,
usually one input, from either catalog), `summary` (`DynamicString`: a short explanation, always
shown), `details` (`DynamicString`: longer background behind "More"), `weight`. Not `Checkable`:
it holds an input, it is not one.

```json
{"id":"ask","component":"Question","@catalogId":"urn:a2ui-for-paseo:catalog:v1","title":"Release timing","child":"when","summary":"When the feature ships.","details":"This sprint needs **QA** by Friday."},
{"id":"when","component":"ChoicePicker","variant":"mutuallyExclusive","options":[{"label":"This sprint","value":"this_sprint"},{"label":"Later","value":"later"}],"value":{"@path":"/release"}}
```

In Express: `ask = Question("Release timing", when, "When the feature ships.", "This sprint needs **QA** by Friday.")`
with `when = ChoicePicker(_, "mutuallyExclusive", [...], $/release)`; the compiler finds the
catalog by the name, and the program is normalised like any program with a mix-in component.

**Conformance.** Checked against the spec text, not only the schemas:

- *Child reference.* The spec's validator rule ("Validator compliance when defining catalogs")
  says a property that holds one component id MUST use `ComponentId` from `common_types.json`, and
  `ComponentId` is one of the allowed external `$ref` targets ("Catalog Schema Rules", rule 3).
  `child` is `common_types.json#/$defs/ComponentId` (the basic Card uses `Child`, an alias of it;
  the official Express compiler and prompt generator treat both as a child reference). No `$ref`
  points into the basic catalog: none is needed, because component ids are per surface, not per
  catalog (spec: `ComponentId` is "a reference to the unique ID of another component within the
  same surface").
- *Children from another catalog.* "Mixable catalogs": "components from any of those catalogs can
  be combined in the same UI tree", each resolved on its own (`@catalogId`, else the surface
  default). A Question resolves to the mix-in, its child to whatever it names; neither inherits
  the other's catalog. Neither catalog declares `allowedChildren` / `allowedParents`, so no
  composition constraint applies.
- *Structure.* One flat `type: "object"` under `components`, `component: {const}` required, no
  root combinator, no `ComponentCommon`, listed in `anyComponent`; the catalog still validates
  against the official `catalog_definition.json`.

The tree helpers know the child (`PASEO_CHILD_REFERENCE_PROPERTIES`), so dangling ids, cycles,
reachability, depth and the render walk treat it like Card's.

**Drawing** (`Question.tsx`, decisions in `question-logic.ts`). The title in bold body text, like
an input label; the summary muted, then a "More" / "Less" control when there are details or the
summary is longer than three lines (`SUMMARY_LINES`), then the child. One control opens both: a
long summary in full and the details below it. Summary and details are Markdown as in `Text`:
plain text when they hold no Markdown syntax (muted), else Paseo's `Markdown` through
`toMarkdownSubset` (the host's colours; it cannot be muted). Whether a summary is longer than
three lines is decided by two invisible copies at the same width and style, one laid out whole
and one cut to three lines, whose heights are compared (`summaryOverflows`; `onLayout`, which
the web reports too, while `onTextLayout` does not exist there). Comparing two layouts of the
same text, not a height with a fixed line height, keeps the font scale, Android's font padding
and taller Hangul lines out of the decision. The copies sit in a clipped box with pointer events
off (in the style), so they add nothing to a web page's scroll height. Until then, and while
folded, the summary is drawn as plain text cut to three lines with an ellipsis
(`markdownAsPlainText`: links and images as their text, so no URL shows or counts), so the row
never shrinks from a longer first draw. The control is
44 pt, does not dim while pressed, and says "More" / "Less" ("자세히" / "접기") with
`accessibilityState.expanded`. Whether it is open is view state of the device (it closes when the
row is drawn again). A Question, like Tabs, is always drawn inside its review frame
(`frame-policy.ts`), so a change of its texts and the acknowledgement do not remount it and the
input inside keeps its focus, its IME composition and the fold.

**The input's own label.** `TextField` and `CheckBox` require a `label`; the pickers do not. A
label that only repeats the question's title (same words after Markdown marks, spacing, letter
case and a closing `:` or `?`: `labelRepeatsTitle`) is not drawn a second time inside the
Question; the input keeps it as its accessibility label (a group of options gets it on the group).
A different label is drawn as before. An input without a label is named by the title for
screen readers (a group of options, a slider, the date picker's sheet title; `inputName`). The
title reaches every input drawn inside the Question
through `QuestionTitleContext` (the innermost Question wins); a Modal's sheet resets it, since the
title is not on screen there. A `CheckBox` whose label repeats the title is drawn as the box alone
under the title. The tool description says "a label equal to title is not shown again", so an
agent may repeat the title in a required label or leave an optional one out. What is valid is
unchanged; only the drawing is.

**What the agent receives.** An input without a label of its own is named by the title of the
innermost Question around it that has one, in the answer summary and in the change-tracking names (the large
editor's title, the change log): `- Release timing: Later` instead of `- when: Later`. A label
of its own wins. A Question that starts a list item gives the item its heading, as a Text does.
The title is read as plain text on one line. Forms without a Question give byte for byte the same
summaries, names and prompts as before: the code paths only differ when a Question is drawn, and
the previous code was compared with the new on every stored form and model reply (18 surfaces;
`test/question.test.ts` pins the decision-review form).

**Change tracking.** `title`, `summary` and `details` are display slots read from the catalog
(`slots.ts`), so an agent change is highlighted and acknowledged like any text: `Release timing
(summary): ... → ...`; the title itself is named by the id (`Ask (title)`), as a `label` is.
`summary` and `details` are slots also while absent (`ALWAYS_PRESENT`), so adding or removing one
is a text change from or to "(empty)", not an unnoticed new property; basic components keep their
behaviour (an optional property that appears is not a value change).

Limits: the fold and the summary's length are drawn and measured on the device and verified by
hand (a narrow phone, a long Korean summary, Markdown in the summary); a Markdown summary or detail
uses the host's text colour; the open state does not survive a scroll that unmounts the row.

### StylePreview

**Why.** "How faint should the divider be", "how large the heading", "which accent colour" are
questions about something that is seen. A Slider or ChoicePicker alone gives a number or a name;
the user would have to submit, let the agent redraw, and look. `StylePreview` draws a sample
with style values that are data: bound to the path the input writes, the sample follows the
input on the device, with no call to the agent in between (the Slider writes while it is
dragged: "A Slider drag is one edit" under "Agent updates on a form in use").

**Properties** (in this order, which is also the Express positional order): `child`
(`ComponentId`, required: the sample, from either catalog), `label` (`DynamicString`: the
caption), then nine optional style values, each a literal, a binding or a call, and `weight`.

| Property | Type | Literal accepted | Bound value | Applies to |
| --- | --- | --- | --- | --- |
| `fontSize` | `DynamicNumber` | 8 to 48 | clamped to 8..48 | `Text` inside |
| `fontWeight` | union (below) | `regular`, `medium`, `bold`, or a number 100 to 900 | a name, or a number (also a decimal string) clamped to 100..900, drawn as the nearest of three; else ignored | `Text` inside |
| `color` | `DynamicString` | `#RGB`, `#RRGGBB` | the same, else ignored | `Text`, `Icon`, `Divider` lines inside |
| `backgroundColor` | `DynamicString` | `#RGB`, `#RRGGBB` | the same, else ignored | the box |
| `borderColor` | `DynamicString` | `#RGB`, `#RRGGBB` | the same, else ignored | the box |
| `borderWidth` | `DynamicNumber` | 0 to 8 | clamped to 0..8 | the box |
| `cornerRadius` | `DynamicNumber` | 0 to 32 | clamped to 0..32 | the box |
| `padding` | `DynamicNumber` | 0 to 32 | clamped to 0..32 | the box |
| `opacity` | `DynamicNumber` | 0 to 1 | clamped to 0..1 | the box and everything in it |

```json
{"id":"pv","component":"StylePreview","@catalogId":"urn:a2ui-for-paseo:catalog:v1","child":"sample","label":"Heading","fontSize":{"@path":"/size"},"color":{"@path":"/tone/0"}},
{"id":"sample","component":"Text","text":"Release notes"},
{"id":"size","component":"Slider","label":"Heading size","min":12,"max":40,"value":{"@path":"/size"}}
```

In Express: `pv = StylePreview(sample, "Heading", fontSize=$/size, color=$/tone/0)`. A
ChoicePicker binds a string array, so its choice is read at `/tone/0`; nothing chosen is a
missing value. The foreground colour is named `color` and not `textColor` because it also
reaches icons and divider lines (the spec's own catalog template gives its Text a `color`).

**Conformance.** Checked against the spec text, as for `Question`:

- *Structure.* One flat `type: "object"` under `components`, `component: {const}` required,
  no root combinator, no `ComponentCommon`, listed in `anyComponent`; `child` is
  `common_types.json#/$defs/ComponentId`; every other property but one is a `$ref` to
  `DynamicString` or `DynamicNumber` (allowed external targets). `fontWeight` takes a name or a
  number, which no single Dynamic type does, so it is a `oneOf` of a string with the names'
  pattern, a number from 100 to 900, a `DataBinding` and a `FunctionCall` (all four branches
  exclusive; the external refs are allowed targets). That is the shape of the basic catalog's own
  `Icon.name` (literal branches, then a binding). The names are a `pattern`, not an `enum`: the
  official Express compiler takes an `enum` anywhere in a union as the only literals a property
  takes and would refuse `fontWeight=600`. `id`, `@catalogId`,
  `@accessibility` and `@metadata` are not declared again. The catalog still validates against
  the official `catalog_definition.json` (`test/style-preview.test.ts`), and the official
  Express compiler and prompt generator read it (`test/express-vendor.test.ts`).
- *Limits next to a `$ref`.* A style property is `{"$ref": ".../DynamicString", "pattern": ...}`
  or `{"$ref": ".../DynamicNumber", "minimum": ..., "maximum": ...}`. In JSON Schema 2020-12
  keywords next to `$ref` apply together with it, `pattern` constrains strings only and a range
  numbers only, so the limit holds for a literal while a binding or a call (objects) passes. Any
  validator that follows the catalog therefore refuses `"color":"red"` and `"fontSize":100`
  without knowing this renderer. What a binding resolves to is not the schema's business; the
  renderer clamps or ignores it.
- *Style in a catalog.* The spec removed `theme` from the envelope in v1.0 and leaves a
  component's own properties to its catalog; its catalog template styles a Text with `color`.
  Nothing here is a theme: the values style one box.
- *Data, not markup.* No property takes CSS text, a style object, a class name or markup
  (a test checks the schema for it). The renderer never passes a value through: a colour is
  rebuilt from its hex digits, a number is a finite number inside its range, a weight is one of
  three constants (`style-preview-logic.ts`). A numeric weight is drawn as the nearest of 400,
  500 and 700, with 600 (semibold) as medium so that a choice between 600 and 700 still shows a
  difference: up to 450 regular, up to 650 medium, above that bold. `style`, `css` and other unknown names are
  rejected with the list of properties; common other spellings (`textColor`, `borderRadius`,
  `background`) name the property that is meant.

**Validation** (`explain.ts`, `test/style-preview.test.ts`). `shallow` replaces a leaf common
type by `{}`, so the limits next to the `$ref` are checked by `checkLiteralLimits`, generic for
any catalog property written that way: `"red" is not a colour: use "#RGB" or "#RRGGBB" (e.g.
"#3366cc"), or a {"@path": "/pointer"} binding`; `100 is outside the range 8 to 48`; for the
weight, `must be one of "regular", "medium", "bold", a number from 100 to 900, or a {"@path":
"/pointer"} binding` and `950 is outside the range 100 to 900` (`literalUnion` and
`checkLiteralUnion`, generic for a `oneOf` of literals, a binding and a call; `shallow` leaves
such a union out, so the agent gets one message instead of one per branch). The tree helpers know
the child (`PASEO_CHILD_REFERENCE_PROPERTIES`), so dangling ids, cycles, reachability, depth,
the expansion count and the render walk treat it like Card's and Question's; the missing-tag
messages are the mix-in's (they name every component of the mix-in).

**Drawing** (`StylePreview.tsx`, decisions in `style-preview-logic.ts`). Three boxes, outside in:

1. a caption, "Preview" or "Preview · <label>" ("미리보기"), small and muted, over a dashed frame
   in the theme's border colour. They mark the content as a sample and are never styled by the
   agent's values;
2. the styled box: fill, border, corner radius, padding, opacity;
3. the child, drawn by `Node` like any child. Inputs inside work as anywhere (the intended
   content is display components).

The text values travel through `PreviewStyleContext` (`client/renderer/preview-style.ts`), a
context of its own: `ContentColorContext` means "inside a button" (no margin, bold, not
selectable). `Text` reads size, weight and colour, `Icon` and `Divider` the colour. A
button's own colour wins inside the button; a nested preview hands on what it does not set; a
Modal's sheet resets the context, since the sheet is not inside the box. Nothing outside the
frame reads it, so the rest of the form keeps Paseo's theme.

What the values do **not** reach, by decision or by limit of the host:

- *Markdown.* Paseo's `Markdown` takes one string and draws it in the host's sizes and colours;
  there is no style input. Inside a preview that sets a text value, a `Text` is therefore
  drawn as plain text in that style, Markdown marks removed (`stripMarkdown`, as in a button or
  a caption): bold, lists, headings and code lose their formatting there. A preview that sets
  only box values leaves `Text` as it is, Markdown included; opacity and the box apply to
  Markdown too, since they belong to the view around it.
- *Other text.* Labels and values of inputs, a Button's own styling, a Question's title and
  explanations, and placeholders keep the theme. Only `Text`, `Icon` (colour, not size) and
  `Divider` (colour; it stays one point thick) follow.
- *Not offered.* Line thickness other than the box's border, line height, letter spacing, font
  family, gradients, shadows, colours with alpha (use `opacity`), per-side padding or radius.

**Fallbacks** (`resolvePreviewStyle`). Each value stands on its own: missing, of the wrong type,
not finite, or a string that is not a colour falls back to the theme (theme text, no fill, no
border, no padding, opaque) and leaves the others as they are; nothing throws. A bound number
may be a plain decimal string (`"20"`, what a ChoicePicker writes). A border colour without a
width is drawn one point wide, a width without a colour in the theme's border colour. Nothing
corrects contrast: white text on a white fill is what was chosen and is shown as such. With
opacity 0 the caption and the dashed frame are still drawn, so the sample reads as "nothing",
not as a gap in the form. A binding or call that fails is marked by `Node` like on any component.

**Layout.** The preview sets no width: it stretches in a Column and shrinks with its cell in a
Row (`minWidth: 0`, `maxWidth: "100%"`); both boxes clip (`overflow: "hidden"`), text wraps, and
the ranges cap what a value can do (48-point text, 32 points of padding on each side of a phone
row). The outer margin is the leaf margin, smaller on `layout.compact`; the values themselves
are not scaled down on a phone, a preview should show the value that was chosen.

**Accessibility.** The caption is text and is read; `@accessibility` label and description go on
the outer view as on a Card. The style values are not announced.

**Security and privacy.** No property is a URL and nothing is fetched, so the component adds no
way for data to leave the form: a style value that reads what the user typed changes pixels on
that device only. The media check still looks inside (an Image in a preview whose URL reads an
input is refused as anywhere). Values that are not well-formed never reach the platform's style
system.

**What the agent receives.** Nothing of its own: the preview is not an input and adds no line to
the answer; the inputs it follows are listed as always, and an input inside it as anywhere.

**Change tracking.** `label` and the nine style values are display slots read from the catalog
(`slots.ts`), so an agent change is highlighted and acknowledged like any value: `Heading
(opacity): 0.5 → 0.8` (the part is the property name in English, translated in Korean). The
user's own edit of the path a value follows is not a change of the preview. The preview is in
`ALWAYS_FRAMED` (`frame-policy.ts`): it holds a child and tracked values of its own, so its
review frame is always there and a change shown or acknowledged does not remount the sample.

**Prompt.** `STYLE_PREVIEW_RULE`: when to use it (a size, weight, colour or opacity), the
properties, the colour form, the weights (`"regular", "medium", "bold" or 100 to 900`), where a
ChoicePicker's choice is, and one fragment bound next to a Slider (499 characters in JSON, 438
in Express; 437 and 373 before the weights were named). The ranges are left to the rejections.

Limits: how the sample looks (the dashed frame on Android, a 48-point Korean line, a preview in a
Row on a narrow phone, the sample following a drag) is verified by hand on a device, like the
rest of the UI; Markdown and input labels do not follow the text values (above).

### DateRangeInput

**Why.** A period (a trip, a leave) asked with two `DateTimeInput`s lets the last day come
before the first, shows two calendars that know nothing of each other, and gives the agent two
answers to put together. `DateRangeInput` picks both days on one calendar, the pattern NN/g
recommends for a period: the first tap sets the first day, the second tap the last, the days
between are a band, the days that would make an impossible period are disabled once the first
day is set, and the months shown do not move after the first tap.

**Properties** (in this order, which is also the Express positional order): `label`
(`DynamicString`), `start` and `end` (`DynamicString`, required, each bound with `@path`: the
first and the last day, `YYYY-MM-DD`, `""` until set), `min` and `max` (`DynamicString` with
`format: "date"`: the earliest and latest day that may be picked, inclusive, as DateTimeInput's
date limits), `minDays` and `maxDays` (`integer`, `minimum` 1: the fewest and most days the
period may span, both ends counted), `@checks` (`Checkable` mixed in through `allOf`, as the
basic DateTimeInput has it) and `weight`.

```json
{"id":"trip","component":"DateRangeInput","@catalogId":"urn:a2ui-for-paseo:catalog:v1","label":"Trip dates","start":{"@path":"/from"},"end":{"@path":"/to"},"min":"2026-12-11","maxDays":14}
```

In Express: `trip = DateRangeInput("Trip dates", $/from, $/to, "2026-12-11", maxDays=14)`.

Decisions recorded here:

- *Two paths, not one object.* Each day is a plain string the agent reads and writes back, and
  each path is one draft, one change-tracking slot and one conflict: the agent moving the last
  day while the user changed only the first is no conflict, and a conflict on one day leaves
  the other day's edit alone (`test/date-range.test.ts`). An object at one path would turn
  every change of either day into a conflict of both.
- *Dates only.* No time in this version. `enableTime` fits later without breaking anything
  written now: an optional boolean, the values then `YYYY-MM-DDTHH:mm:ss` as DateTimeInput
  writes them, the time part drawn with the time picker style of the setting under the grid,
  and `min`/`max` taking date-times; `minDays`/`maxDays` would keep counting calendar days.
- *`minDays`/`maxDays` are literal integers*, like Slider's `min`/`max` in the basic catalog: a
  limit the agent sets, not data. They are therefore not display slots: changing one is not
  marked as a change of the form (`min`/`max`, being `DynamicString`, are).
- *`min`/`max` keep the date part of a bound value* (one with a time counts as its day), as
  DateTimeInput does; a literal must be a date (the catalog's `format`).

**Conformance.** One flat entry under `components` with `Checkable` in `allOf` (as the basic
inputs), `component: {const}` required, listed in `anyComponent`, every `$ref` to an allowed
common type; `format` next to a `$ref` applies to a literal string only, as `pattern` does for
StylePreview. The catalog still validates against the official `catalog_definition.json`, and
the official Express compiler and prompt generator read it (`test/date-range.test.ts`,
`test/express-vendor.test.ts`: the vendored compiler compiles its programs exactly as the
package does).

**Inputs with more than one path.** Until now an input wrote to the path its `value` is bound
to, and several places said so by name. That is now one rule, `inputProperties` in
`shared/a2ui/catalogs.ts` (`value`, or `start` and `end`), read wherever the code means "the
paths the user edits": `inputBindings` (`shared/changes/display.ts`), the `input` flag of a
view slot and `inputPaths` (`shared/changes/view.ts`; without it the server would drop the
user's edits as edits without an input), `inputSlot` in `server/surfaces/changes.ts` (labels and
both sides of a conflict), the media check (`surface-checks.ts`), the answer summary's
password rule, the name an input takes from a `Question`, `Node` and `ReviewFrame` (one
conflict box per path, each registering its path in `inlineConflicts`, named by its part when
the component writes two: "Start: …"), and `inlineConflictTexts`.

**Validation** (`explain.ts`, `date-range-checks.ts`): a literal `min`/`max` that is not a day:
`"tomorrow" is not a date: use "YYYY-MM-DD" (e.g. "2026-12-17"), or a {"@path": "/pointer"}
binding`; `start`/`end` that are not bindings, or overlap (`"/trip" and "/trip/end"`); `max`
before `min`; `minDays` above `maxDays`, or more days than lie between a literal `min` and
`max`; `value`, `from`/`to`, `startDate`/`endDate`, `enableTime` named with what is meant. A
check whose condition reads no data path is refused: the component has no `value`, so the
official Express compiler compiles `?required("Pick dates")` to `required` of the literal
message, which never fails; the rejection gives the Express fix `?required($/to, "…")`.

**Drawing** (`DateRangeInput.tsx`, decisions in `date-range-logic.ts`). The field is
DateTimeInput's (`PickerField` in `calendar.tsx`): `Dec 17 – Dec 20, 2026 (4 days)` (Korean
`2026년 12월 17일 – 12월 20일 (4일)`; across years both years; one day one date; `From …` /
`Until …` for half a period; values that are not days as written), else "Select dates". A
press opens the picker in the host's `Modal`, a sheet on phones, as DateTimeInput's. The
picker: a line saying which tap comes next ("Tap the first day." / "From Dec 17, 2026: tap the
last day.") or the period, the length limits in a few words ("2 to 14 days"), then the month
header and day grid DateTimeInput draws (`MonthHeader`, `MonthGrid`: same buttons, sizes,
today outline, theme). A day is drawn from a `DayLook` (`role`, `enabled`, spoken label): the
ends filled with the accent, the days between on a band of the accent at 18 % that runs from
the middle of the first day to the middle of the last (`Band`). After the first tap a tap
before it starts again from there, the first day again makes a one-day period (when `minDays`
allows), and only days giving minDays..maxDays days are enabled; before it, a day too late to
leave `minDays` before `max` is disabled. "Clear" empties both days and closes, as
DateTimeInput's; "Done" is disabled until both days are set and the period keeps every limit;
an agent's period that breaks one says so under the grid (DateTimeInput's out-of-range line,
or "The period can be at most 14 days."). The month moves only by the header's buttons.

**Writes.** "Done" writes each day to its own path with `setValue`, and only a day that
changed: two edits in the outbox, which go to the daemon in one `save_draft`, and two draft
entries, each with its own `base`. The field is shown but inert unless both are bindings.

**Accessibility.** The field is a button named by its label (or the Question's title) and the
period with whole dates and weekdays: "Trip dates: Thursday, December 17, 2026 to Sunday,
December 20, 2026, 4 days". Each day says its date and its place ("…, first day", "…, last
day", "…, in the period", "…, first and last day"), selected for the ends and disabled as an
accessibility state; the prompt line is a polite live region.

**What the agent receives.** The action and the data model hold the two strings. The readable
list has one line: `- Trip dates: 2026-12-17 – 2026-12-20 (4 days)`; a missing day is
`(empty)`, both missing `- Trip dates: (empty)`, and text that is not a day is quoted as it
is, without a length.

**Change tracking.** `label`, `start`, `end`, `min` and `max` are display slots read from the
catalog; `start` and `end` are named by their part ("Trip dates (start)", Korean "시작일").
The in-place mark is "old → new", as on any input.

Limits: the band, the sheet on a narrow phone, the Korean prompt line and the screen-reader
order of a day are verified by hand on a device, like the rest of the UI; whether the host knows
the `CalendarRange` icon is not known in tests (the field falls back to `Calendar`).

### AttachmentInput and VoiceInput

**Why.** "Send me a screenshot", "attach the contract", "tell me in your own words" are
answers a form could not take: the user left the form to paste a path or attach in the message
box, and the answer arrived without its context. The two components take them in the form, on
the phone as on the desktop.

**Properties** (in this order, which is also the Express positional order):

- `AttachmentInput`: `label` (`DynamicString`), `value` (`DataBinding`, required: the path of an
  array, initially `[]`), `accept` (`"image"` | `"file"`, default `"file"`), `maxCount`
  (integer 1 to 10, default 5), `maxSizeMB` (number, above 0, at most 25, default 10),
  `@checks` (`Checkable`), `weight`.
- `VoiceInput`: `label`, `value` (`DataBinding`, required: the path of one reference, initially
  `null`), `maxSeconds` (integer 5 to 600, default 120), `@checks`, `weight`.

```json
{"id":"pics","component":"AttachmentInput","@catalogId":"urn:a2ui-for-paseo:catalog:v1","label":"Screenshots","value":{"@path":"/pics"},"accept":"image","maxCount":3},
{"id":"memo","component":"VoiceInput","@catalogId":"urn:a2ui-for-paseo:catalog:v1","label":"Voice note","value":{"@path":"/memo"},"maxSeconds":60}
```

In Express: `pics = AttachmentInput("Screenshots", $/pics, "image", 3)` and
`memo = VoiceInput("Voice note", $/memo, 60)`; `?required("Attach one")` compiles to a check on
the bound path (the component has `value`, unlike `DateRangeInput`), and `required` fails on `[]`
and on `null`.

**Data: references, never bytes.** The data model is plain JSON, so a file cannot be in it. The
bound value holds references (`shared/attachments.ts`):

```json
{"id":"3f1c0a9d2b7e4c5a8f6e1d20","name":"photo.jpg","mimeType":"image/jpeg","size":1258291,"kind":"image"}
```

`kind` is `image`, `file` or `audio`; a recording adds `durationMs`. `id` is 24 hex digits the
daemon chose when the upload began; a path is never in a reference. A reader ignores keys it
does not know and reads `transcript` when it is a string: a recording made with voice typing
carries the words Paseo's speech recognition heard (see "Voice typing"), and a stored form or an
older device is not broken by it (the answer then quotes it under the recording). `value` is a `DataBinding`, an allowed common type,
so any validator that follows the catalog refuses a literal there; the catalog still validates
against the official `catalog_definition.json` and the official Express compiler and prompt
generator read it (`test/attachments.test.ts`, `test/express-vendor.test.ts`).

**The devices** (`client/media/`). Each control is drawn only when what it needs is there,
looked up at run time; with nothing, the field says "Attaching is not available on this device.
Attach it in Paseo's message box instead." An image field offers Photos and Camera, a file field
Photos, Camera and File.

| Platform | Photos / Camera / File | Images downscaled | Voice | Playback |
| --- | --- | --- | --- | --- |
| Desktop app (Electron), browsers | `<input type="file">` (`accept` per field; the camera through `capture`, offered only on a touch device), several files at once | canvas, JPEG, 2000 px long side | `getUserMedia` + Web Audio, 16 kHz PCM (`createWebPcmRecorder`), WAV written by the daemon | HTML audio: the device's own WAV copy, else the stored file fetched (`attachment.audio`) as an object URL |
| Android | `ExponentImagePicker.launchImageLibraryAsync` / `launchCameraAsync` (+ `requestCameraPermissionsAsync`), `ExpoDocumentPicker.getDocumentAsync`, bytes through `new FileSystem.FileSystemFile(uri).base64()`: the calls a probe on the owner's phone made (Paseo 0.19.1, Expo SDK 57); one file per pick | `ExpoImageManipulator` (present; the call itself not verified) | `ExpoTwoWayAudio`, 16 kHz PCM (`createNativePcmRecorder`, the composer's engine), WAV written by the daemon | Paseo's own audio output (`playAudio` of the plugin SDK) on the stored file fetched (`attachment.audio`); without it, `ExpoAudio.AudioPlayer` on a file in the app's cache |
| iOS | the same Expo APIs, not verified | the same, not verified | the same, not verified | the same, not verified |

The phone path is undocumented: plugin code reaches the app's own Expo modules through
`globalThis.expo.modules` (`client/media/native.ts`), and any Paseo update may change that.
Every module and function is feature-detected and every call wrapped; a failure says what went
wrong in the field. The recorder is a small interface (`VoiceRecorder`: permission, start,
elapsed, stop, cancel, and `onData` for raw audio) with one backend per platform, the raw-audio
recorder (`PcmRecorder`, see "Voice typing"): every `VoiceInput` recording is 16 kHz PCM streamed
to the daemon side, which writes the WAV, with voice typing on or off (see "VoiceInput" under
"Voice typing"). The file recorders (expo-audio's `.m4a` on a phone, `MediaRecorder`'s WebM in a
browser) are gone (a phone plays through Paseo's own audio output, see "Playing a recording"): the phone has one microphone engine, which the
composer's dictation shares, so one recorder that follows its rules is safer than two that do
not know of each other. A recording interrupted (the app going to the background, the
`VoiceInput` no longer drawn, the engine taken) stops at once and is held, never put in by itself
(see "Held recordings" under "Voice typing").

**Names.** A photo the camera took is named after the device's local time,
`photo-YYYY-MM-DD-HHmmss.jpg` (`cameraPhotoName`; a phone's picker names it by a UUID, a browser
`image.jpg`), also when it is recovered after the app was ended. The daemon keeps the names of a
form's files unique (`uniqueName`, letter case aside): a second `photo-...jpg` of the same second
is stored as `photo-...-2.jpg`, then `-3`; the name is chosen and `meta.json` written one file at
a time (`AttachmentStore.named`). A row shows the name on one line cut in the middle with its
extension kept (`very-long-na…ile.jpg`: `middleEllipsis`, wide characters and emoji counted as two
columns and never split, fitted to the row's measured width by `fitNameColumns`, React Native's
own middle ellipsis as the safety net), the whole name in the accessibility label and on a long
press (`FileName`, `test/file-names.test.ts`); a `VoiceInput` row shows its recording's name the
same way.

**A pick the app was ended during** (`client/media/pending-pick.ts`, `test/pending-pick.test.ts`).
On the owner's phone (Samsung, Android 16, Paseo 0.21.1) a photo taken with the camera was not
added, and the thumbnails of the images already attached were gone after it. Both need the
plugin's JavaScript to have started again: the thumbnails lived in module memory, which a field
drawn again, a reconnect or an unchanged plugin bundle keep (Paseo's registry keeps an installed
plugin whose bundle is the same, `installCatalog` in `packages/app/src/plugins/registry.ts`). The
camera is another app; while it is in front Android may end Paseo's process, and the promise of
`launchCameraAsync` goes with it (inferred: the phone's logs were not read). expo-image-picker
keeps the result of a pick whose launching activity was destroyed for `getPendingResultAsync`
(`handleResultUponActivityDestruction` in `ImagePickerModule.kt`, 57.0.20; Paseo's own composer
calls it before its library picker), but its registry saves what it needs only in `onHostDestroy`
(`AppContextActivityResultRegistry.persistInstanceState`, expo-modules-core 57.0.23), which a
process ended for memory never reaches. The camera has still written the photo into the file the
picker made for it, `<cache>/ImagePicker/<uuid>.jpeg` (`launchCameraAsync` deletes it in a
`finally` that never ran). So:

- before the photo library or the camera opens, the field the pick is for (form, component, data
  path, source, time, a random id) is written to `a2ui-for-paseo-pending-pick.json` in the app's
  document folder, and deleted when the pick answers;
- when an attachment field is drawn, and 10.5 s after the app comes back, the device reads it and
  takes the result Android kept, else (camera) the newest non-empty JPEG of the picker's cache
  folder written since the camera opened (`leftoverCapture`); the file's URI is written into the
  intent, so a second restart before the field took it still finds it;
- the file waits in the upload registry for that field (`offer`), which uploads it with the same
  checks as a pick there and then deletes the intent;
- a recovery never runs while this session's own pick waits for its answer, unless the app has
  been in front for 10 s without one (`ORPHANED_PICK_MS`: Android made the activity again and
  dropped it; time behind the camera does not count, `activeFor`); whichever gets the file first
  takes the pick (`claim`), so it is never added twice.

**What lost the photo, as far as the code tells** (the temporary diagnostics trail that found the
following was removed again). On the owner's phone, with the recovery above in place, one JS
context ran throughout, no form or field was drawn again, the app's state flipped background,
active, background, active around the picker's launch, and the picker's promise answered with the
photo after 4.8 s and 6.7 s: nothing was lost, and no recovery was needed. The original loss did
not happen again, so its cause is not confirmed. The code as it was before the thumbnails from the
daemon (`80fa019^`) was read for anything that such a flip could have reached (verified by reading
it): its only `AppState` listeners were the outbox's save (`useSurfaceSession`: sends the edits
not saved yet), voice typing's (it holds a dictation that runs; none ran) and the `VoiceInput`'s
(it ended its own recording; none ran). None touched the picker's promise, the upload registry or
the thumbnails: `uploads.ts` had no listener and no reset, a thumbnail left its map only when its
upload or file was removed, and `AttachmentInput`'s `add` went on after the picker from its own
closure and the module's registry, which a flip does not change. The field is drawn in the chat's
row, not in a sheet or a `Modal` that could close with it. So the flip, which the trail shows is
what a camera launch does, could not have dropped the photo or the thumbnails while the plugin's
JavaScript lived; both symptoms together need it to have started anew (inferred: Android ending
Paseo's process while the camera was in front, as the recovery assumes, or the plugin's client
bundle evaluated again, which Paseo's registry does only for a changed bundle). The current code
keeps both through that: the recovery, and thumbnails from the daemon.

One hazard of the flip was in the recovery itself, and is fixed: a look scheduled 10.5 s after an
"active" counted the time since that "active" even when the app had gone behind the camera again,
so a pick still waiting could be taken for orphaned while the camera was in front. Only the time
the app is in front now counts (`activeFor`: none while it is not; `test/pending-pick.test.ts`),
and a field no longer drawn clears the looks it scheduled.

Only the photo library and the camera (expo-image-picker); the document picker has no such API.
The file system calls (`FileSystemFile.write`/`text`/`delete`, `FileSystemDirectory.listAsRecords`,
the `documentDirectory` and `cacheDirectory` constants, expo-file-system 57.0.7) and
`getPendingResultAsync` are written to the versions Paseo 0.21.1 pins and feature-detected; not
verified on a device.

**Transport.** A plugin RPC carries binary data only as its whole input (a top-level
`Uint8Array`), and the relay caps a frame at 32 MiB (Android closes a send over 16 MiB). So a
file goes in pieces: `attachment.begin` (the field, name, type, size, length: the daemon checks
the field's type and size limits and the form's total, and gives the id), `attachment.chunk`
(256 KiB per request; the bytes start with `A2UC`, a header length and `<id>:<index>`, then the
payload, `encodeChunk`), `attachment.finish` (all bytes arrived: the daemon writes the file and
answers with the reference), `attachment.remove` (the user took it out). Chunks come in order; the
same chunk again is accepted (a retry after a lost answer), another order refused. The device
retries a chunk three times; a failed upload stays in the list with its reason and a retry
button. The uploads live outside React (`client/state/uploads.ts`), so a row that scrolls away
or moves below a reply does not stop one; the finished reference waits there until the field is
drawn and takes it. After every await an upload checks that the user did not remove it; one
removed before `begin` answered still tells the daemon to delete what began (its bytes would
otherwise count against the form for an hour).

Every id in these requests is checked where the request is read: an attachment id only as the
24 hex digits the daemon gives (`ATTACHMENT_ID`), the agent, form and component ids bounded, and
every size and length bounded (`shared/protocol/rpc.ts`). The store checks again where it builds
a path: an attachment folder is built only from such an id (`itemDir`), and every folder and
file it reads, writes or deletes must lie inside the uploads folder of its agent and form
(`inside`), so no id, name or `meta.json` can reach another form's files
(`test/attachment-paths.test.ts`).

**Drafts, conflicts, change tracking.** The reference array (or the one reference) is the
value: the field writes it with `setValue`, one edit of one path, so the outbox, drafts, the
conflict choices and "acknowledged → latest" work with no code of their own. A value reads as
its file names in change lines and marks (`photo.jpg, notes.pdf`; a recording
`voice-2026-12-11-153012.m4a (0:42)`).

**Storage, kept for, privacy.** The daemon stores each file under its own data folder,
`$PASEO_HOME/plugin-data/a2ui-for-paseo/uploads/<agent>/<surface>/<id>/<name>` (`~/.paseo` without
`PASEO_HOME`; `plugin-data/` is the folder plugins keep their data in, Paseo does not touch it),
with a `meta.json` (name, type, size, kind, length, upload and submit times). `<agent>` and
`<surface>` are the ids when plain, else a cleaned form with a digest; `<name>` is the device's
name reduced to `A-Z a-z 0-9 . _ -`. Files are removed:

- when the user removes one from the form before it was sent to the agent (at once);
- 7 days after the upload when it was never sent (`UNSUBMITTED_RETENTION_MS`);
- 30 days after the last submit that sent it (`SUBMITTED_RETENTION_MS`): the agent was given the
  path and may still read it;
- with every file of the agent when the agent is archived (`agent.archive.after`; if the agent is
  restored, its forms show the references and a submit says the files are gone);
- an upload that stopped halfway, an hour after its last chunk.

The daemon sweeps at plugin start and every 6 hours; it removes an emptied folder only if it is
empty at that moment (`rmdir`), so an upload that began in it meanwhile is never taken with it.
Files never leave the daemon's machine
except to the agent's model provider, as image blocks of the answer, and only images; everything
else is a path the agent opens on that machine with its own tools. The device keeps a thumbnail
or a recording it made in memory for the app session only (`uploads.ts`); it lets go of one (a
browser's object URL is revoked) when its upload or its file is removed, and of the original of a
downscaled image.

**Thumbnails from the daemon** (`attachment.preview`, `client/state/previews.ts`,
`test/attachment-previews.test.ts`). A thumbnail must not depend on that memory: an image field
asks the daemon for every image of its value that has no preview here, once per image and app
session, and keeps the answer as a data URI. The daemon hands back only an id its store gave for
this agent and form (`lookup`), only bytes that are an image (`sniffImageType`), and only up to
1.5 MB (`PREVIEW_MAX_BYTES`): a device downscales a photo to 2000 px before uploading it, so a
photo fits; a larger image (an original from the file picker) keeps its icon. The plugin has no
image decoder on the daemon (Paseo's own `@silvia-odwyer/photon-node` is not reachable in a way
the plugin could rely on), so the daemon does not make a smaller copy. So a thumbnail shows after
the field is drawn again, after the app started again, and on every other device.

A recording's length: for a WAV file the daemon reads it from the file's bytes (`wavDurationMs`;
the device's number is ignored), as for a recording voice typing saved; an `.m4a` or `.webm`
file's length is the device's word, marked so in `meta.json` (`durationFrom`) and in the answer.

**What the agent receives.** The submit checks every reference of every drawn field before
anything is sent: an id the store gave for this agent and this form (`lookup`), not more than
`maxCount`, an image in an image field and a recording in a `VoiceInput`, within the size limit.
Otherwise nothing is sent and the user is told which file (`attachment_missing`,
`attachment_count`, `attachment_type`, `attachment_size`). The readable answer is worded from the
daemon's facts, not from the reference in the data model; names are quoted as JSON strings:

```text
- Screenshots: 1 file
    - "photo.jpg" (image/jpeg, 1.2 MB; image 1): /home/me/.paseo/plugin-data/a2ui-for-paseo/uploads/agent-1/review/3f1c0a9d2b7e4c5a8f6e1d20/photo.jpg
- Documents: 1 file
    - "spec, v2.pdf" (application/pdf, 340 KB): /home/me/.paseo/plugin-data/a2ui-for-paseo/uploads/agent-1/review/abcdef0123456789abcdef01/spec_v2.pdf
- Voice note: voice recording 0:42 (length as the device reported it) "voice-2026-12-11-153012.m4a" (audio/mp4, 330 KB): /home/me/.paseo/plugin-data/a2ui-for-paseo/uploads/agent-1/review/fedcba9876543210fedcba98/voice-2026-12-11-153012.m4a
```

Images go with the prompt as image blocks (`send(text, { images: [{ data, mimeType }] })`, the
daemon resizes them), up to 20, numbered in the order listed; a file is sent as an image only
when its bytes are JPEG, PNG, GIF or WebP (`sniffImageType`), whatever type the device named. A
host that refuses the image blocks gets the answer again without them and a line that says to
open them from the paths; when it is not known whether the first send was queued, nothing is
sent again (see "Data flow"). The legend (`ATTACHMENT_LEGEND`) is added only for a form that draws one
of the two components; every other prompt is byte for byte what it was. Audio has no attachment
type in the agent API: a recording is a path and a length. The A2UI action's `context` holds the
references as the data model does.

**Validation** (`explain.ts`): the schema refuses a `value` that is not a binding, limits outside
their ranges and an unknown `accept`; other spellings name what is meant (`maxFiles`, `maxSize`,
`mimeTypes`, `maxDuration`, ...). The media check sees the bound path as written by the user, so
an Image URL built from a file name is refused.

Limits: the pickers, the camera, the recorder, the thumbnails, the recovery of a lost pick and
playback are verified by hand on a device; on a phone one file per pick; the browser cancel event is not reported everywhere (the
dialog then simply closes); a removed file is deleted from the daemon at once even if the removal
is later undone by a conflict choice (the submit then says the file is gone).

### Voice typing

**What.** An experimental setting, Settings > Plugins > A2UI for Paseo > "Voice typing
(experimental)" ("음성 입력 (실험)"), off by default, host-scoped (`shared/voice-typing-settings.ts`,
registered by `server/dictation/rpc.ts`; `test/settings-registered.test.ts`). When it is on and
Paseo's dictation answers, text fields get a microphone button, and a `VoiceInput` recording gets
its words. Both use Paseo's own speech recognition on the computer that runs Paseo: the plugin
adds no recognizer, model or cloud service. The settings screen says whether it answers, and why
not (`client/settings/VoiceTypingSettings.tsx`).

**The A2UI spec is untouched.** The button is renderer behaviour of `TextField` (`shortText`,
`longText`) and of the free-text row of `OpenChoicePicker`: the field still writes one string
with `setValue`, its definition and the catalog are what they were. A `number` or `obscured` field
has no button (a password is never sent to speech recognition). `VoiceInput` is the plugin's own
component; its reference gains the optional `transcript` its readers already accepted.

**How it works.**

```text
device: PcmRecorder (16 kHz 16-bit mono PCM)
   │  phone: ExpoTwoWayAudio (the app's one native audio engine, the composer's dictation engine)
   │  desktop app, browsers: getUserMedia + Web Audio, resampled to 16 kHz (Pcm16Resampler)
   │  PcmChunker: 250 ms chunks; ChunkSender: one request at a time, in order, a backlog joined
   ▼
RPC dictation.start {sessionId, target} ─ dictation.chunk (binary, encodeChunk(id, seq)) ─ dictation.finish {finalSeq, hold?, review?}
    (held: dictation.resolve {sessionId, use} ─ dictation.held {agentId, surfaceId} ─ dictation.audio {sessionId, offset, length})
   ▼
plugin server: server/dictation/sessions.ts ── server/dictation/daemon-link.ts
   │  its own session on the daemon, as Paseo's CLI opens one:
   │  @getpaseo/client/node/lean createLeanHostClient(<paseo.pid listen>, local credential)
   │  startDictationStream / sendDictationStreamChunk (base64) / finishDictationStream
   ▼
Paseo daemon: dictation_stream_* → the speech engine chosen in Paseo's settings
   │  _partial (per closed segment, about every 15 s) and _final
   ▼
subscription dictation.events {sessionId}: whole snapshots {state, text, ref?, reason?, detail?, durationMs?}
```

- A device starts a dictation with an id it chose (24 hex digits). The daemon side refuses
  before any audio is taken when the setting is off, when Paseo's dictation is off or its model
  is missing, or when the daemon cannot be reached; the field says why
  (`client/components/dictation-logic.ts`, `voiceTyping.reason.*`).
- One dictation holds the microphone at a time (`client/state/dictation.ts`, outside React, so a
  row that scrolls away or an editor that closes does not lose the words). The field is
  read-only while its dictation runs, so the words are its only writer; the final text, once the
  user chose "Use it" in the review (see "Review after a stop"), goes in once (`bindWriter`): at the caret of the editor that started it (dock, page or dialog: the same
  echo guard, writes and free-text bridge as typing), else at the caret of the inline field (on a
  phone, appended), else as soon as the field is drawn. `insertTranscript` adds a space where
  words meet (none after a line break, none in Chinese or Japanese) and keeps a `shortText` on one
  line. Partial text is shown under the field, never written into it, so drafts and conflicts see
  one edit.
- The caret after the words: the large editor (dock, page, desktop dialog) mounts its input again
  with the new text and puts the caret right after the inserted words (`setSelection`, on the web
  `setSelectionRange`), so pressing the microphone again goes on from there. The input mounted
  again reports a selection of its own while it settles (its start, or wherever the platform put
  the caret), which used to become the place of the next words; for `CARET_SETTLE_MS` a report
  other than the placed caret is ignored, and while a dictation runs the caret stays where the
  microphone was pressed (`caretPlaced`, `caretReported`, `test/dictation-caret.test.ts`).
- Where: the web's inline `shortText`/`longText` field and free-text row (a button left of the
  expand button); on every platform the large editor, always immediately left of "Done" and
  centred on it (`MicAndDone`): in the dock's input row, in the page's header bar (also on the
  page the card expands to), in the dialog's footer. On a phone the inline field stays a press
  target (the phone input rule), with its own microphone left of the expand button (also on the
  free-text row's box): one tap does what pressing the box does (opens the docked card) and starts
  dictating there, as the card's dictation (`MicButton`'s `beforeStart`, role `editor`), so the
  card shows the clock, the review and its choices, and closing it holds the recording. The box's
  text keeps clear of both 44 pt buttons.
- Snapshots are whole, so a device that subscribes again (a reconnect, a field drawn again) gets
  the latest. The daemon side holds a dictation whose device is silent for a minute after it sent
  audio (see "Held recordings"; one that sent none ends), keeps a result for ten, and drops audio beyond the dictation's length plus 2 s: 300 s in a text field,
  and for a `VoiceInput` the form's own `maxSeconds`, read by the daemon side (the device's
  number is ignored; the saved WAV is cut to it). A request has a 30 s limit (Paseo's plugin
  runtime), so `finish` answers at once and the text follows on the subscription. A recognizer
  that does not answer 60 s after the finish ends the dictation (a recording is saved without
  words), and the sweep reclaims one stuck longer. At most 8 dictations run at once, 2 for one
  form.
- The device's numbers never bound the daemon side's work: `finalSeq` is bounded like a chunk's
  number, the recording is built from the chunks received (not by counting up to `finalSeq`),
  and the recognizer is told the last chunk it was given. A chunk sent again is taken once, a
  gap refused (`test/dictation-limits.test.ts`).
- The device sends a chunk again when its request failed (three tries with a growing pause, like
  an upload); a refused chunk is not retried. A chunk given up ends the dictation at once, not
  when the user presses stop: a text field shows the reason and lets go of the microphone.
- The session owns its recorder from the moment it is made, and every end (refused, failed,
  interrupted, cancelled, stopped, the app in the background, the daemon side ending it) goes
  through one `release`, which lets go of it exactly once (`stop` takes it to stop it, otherwise
  it is cancelled), with its listeners and timers. A browser's permission already opens the
  microphone, so a refusal of the daemon side closes it too. While `start` awaits (the
  permission, the daemon side, the recorder starting), the recorder is `start`'s: after every
  await it checks that the dictation is still starting, and lets go of what it opened when not
  (`test/dictation-controller.test.ts`).
- While the words are recognized, the microphone button stops waiting for them ("X"): a text
  field gets nothing, and the daemon side forgets the dictation.
- The phone's audio engine is shared with Paseo's composer and voice mode. The recorder
  (`createNativePcmRecorder`) does not start while the engine records (`isRecording`: the
  composer is dictating), starts with `startDictation`, and when done stops the capture
  (`toggleRecording(false)`) and hands the audio session back (`releaseAudioSession`). It never
  calls `tearDown`: the app counts its own holders and frees the engine when the last lets go;
  freeing it here could pull it from under the composer. A dictation is interrupted (held) when
  the app goes to the background, and when the engine stops recording without being asked
  (`onRecordingChange`).
- Empty words are said, never shown as nothing: a text dictation whose words came back empty
  writes nothing and says "(no speech recognised)" under the field (`no_speech`); a recording
  with an empty transcript shows "Transcript: (no speech recognised)" (`transcriptLine`), and the
  agent reads `transcript: (no speech recognised: speech recognition heard no words in this
  recording)` instead of `transcript: ""` (`NO_SPEECH`, `shared/action/summary.ts`). The 3 s
  recording of the phone test that came back `""` (Parakeet v2) holds no speech: its stored WAV
  peaks at 410 of 32767 and stays at about -50 dBFS from start to end, flat, with no envelope of
  speech, so the empty transcript was right for that audio (whether the owner spoke and the
  microphone did not hear it is not known). Paseo skips the final commit of a tail whose peak is
  under 300 (`DICTATION_SILENCE_PEAK_THRESHOLD`); this one was over it and was committed, and the
  model heard no words. A risk read in Paseo's code, not seen: its Parakeet session's `commit`
  takes the last partial text while a decode may still run (`maybeDecode(true)` returns at once
  when `decoding`), so the last few hundred milliseconds of a recording could be missed.

**Held recordings** (`test/held-recordings.test.ts`). A recording interrupted is held, never put
in by itself. Every interruption ends in this one outcome: the editor's card or page closing
("Done", a tap on the dimmed chat, Android's back, the keyboard closing the card, the form going
away: `FieldEditor` interrupts the dictation started in it), the inline field or the `VoiceInput`
no longer drawn (`InlineDictation`, the VoiceInput's unmount), the app going to the background,
and the phone's audio engine taken away. The recorder stops at once (its audio counts), the rest
of the audio goes out, and `dictation.finish` asks the daemon side to `hold` it (the device shows
`holding`). The daemon side recognizes what it got as usual (a `VoiceInput` recording is saved as
a file the form does not hold yet) and keeps it as `held` instead of handing it over; a device
that went silent mid-recording (the app ended, the connection lost) is held the same way. The
audio is safe on the daemon, not in the device's memory.

- The field says so ("Recording on hold (0:12): it was interrupted. Nothing was put in yet."). On
  a phone the inline field says to tap it; the card that opens, the page, the dialog, a web field
  and the `VoiceInput` offer the choices (`heldChoices`): Use it (a text field gets the words
  heard so far at the cursor, through the same writers as a finished dictation; a `VoiceInput`
  keeps the recording so far, with its transcript, as its answer), Continue recording (see
  below), Record again (the held one is thrown away first), Discard. `dictation.resolve` tells the daemon side; discarding deletes a
  stored recording. While a recording is held its field's microphone waits, and no new dictation
  starts over it.
- The daemon side keeps a held dictation for a day (`DICTATION_HELD_MS`) and lists the held
  dictations of a form by the field each was for (`dictation.held`; the device names the field in
  `target.place`), so a device that started again (the app was ended meanwhile) shows them on
  their fields (`useRestoreHeld`, `restoreHeld`). Plugin memory: a restart of the plugin or the
  daemon loses a held text dictation; a held `VoiceInput` recording stays on disk as an
  unsubmitted file (deleted after 7 days).
- A `VoiceInput` recording is held this way with voice typing on or off (it is made through the
  same controller either way), so a held recording survives the app being ended in both modes. The
  upload registry's own holding (`start(..., { hold: true })`, `heldOf`, `useHeld`,
  `discardHeld`, in the device's memory) is left for one case only: the device's copy of a
  continuation the daemon side could not store (see "Continue recording").
- Stopping a text dictation with the button or at its length is not an interruption, but its words
  do not go in by themselves either: they wait for review (see below). A `VoiceInput` recording
  stopped goes into the field as before (the recording is the answer, with its own ▶, "Continue
  recording", "Record again" and remove).

**Review after a stop** (`test/dictation-review.test.ts`). Stopping the microphone of a text field
(the web's inline field, the phone's docked card, the full-screen page, the desktop dialog, the
free-text row) writes nothing. The device finishes the dictation with `hold` and `review`
(`dictation.finish`), the daemon side recognizes it and holds it like an interrupted one, marked
`review` (in the snapshot and in `dictation.held`, so a device that started again says the same),
and the field shows what was heard under it with the held choices: Use it (the words go in at the
caret, through the same writers as before), Continue recording, Record again, Discard. It is the
held state and its state machine, reached by a stop; only the line differs ("Review (0:12): nothing
was put in yet...", on a phone's inline field "Ready for review (0:12): tap the field...",
`voiceTyping.review`, `voiceTyping.reviewOpen`), and the microphone waits with its own hint.

- Listening: while a text dictation is held (for review or interrupted), the daemon side keeps its
  audio, the chunks it received joined into one WAV (16 kHz mono 16-bit), in memory
  (`heldAudio`): the field's ▶ fetches it in parts (`dictation.audio`: only a held text dictation,
  only for the form it was made in, `fetchRecording`) and plays it the way a `VoiceInput` recording
  plays (see "Playing a recording"). A held `VoiceInput` recording plays from its stored file.
- Continue joins the audio as well as the words (the held one's PCM, then the new: one WAV), so ▶
  plays the whole; the combined length is the field's 300 s (`at_limit` with less than a second
  left). A held dictation whose audio is no longer kept is continued with its words only, and the
  result has no audio rather than only its new part.
- Nothing is kept after the choice: use, discard, a cancel, the continuation that replaces it and
  the day's sweep delete the audio with the dictation, and the device lets go of what it prepared to
  play it (`onResolved`, `forgetRecording`). A dictation finished without `hold` (an older device)
  keeps no audio. At most 64 MB of held audio is kept, all forms together (about 35 minutes,
  `MAX_HELD_AUDIO_BYTES`); beyond it the oldest audio goes first and ▶ says it is gone
  (`gone`), while its words stay held. A restart of the plugin or the daemon loses a held text
  dictation, words and audio (plugin memory).

**Continue recording** ("이어서 녹음"; `test/continue-recording.test.ts`). A held recording (text or
`VoiceInput`) and a `VoiceInput` recording the field holds after a normal stop can be continued:
more is recorded after it, and the result is one recording and one text.

- The device starts a new dictation that names what it continues (`dictation.start` with
  `continueFrom`: `{held: <dictation id>}` or `{ref: <attachment id>}`; `continueHeld`, or `start`
  with `append`). The daemon side reads the old part itself: the held dictation's words, a stored
  recording's PCM and transcript from its own file and `meta.json` (`RecordingSink.read`: only an
  id its store gave for this form, only a WAV of voice typing's format, `pcmOfWav`), never the
  device's word.
- At the end it writes one WAV (the old PCM, then the new: `pcmToWav` writes the header's sizes
  anew; 16 kHz mono 16-bit, so no decoding) and one transcript (`joinTranscripts`: the old words
  and the new with one space; a part made without speech recognition adds no words). It is a new
  file with a new id. The combined length is the form's own `maxSeconds`: the room left is what the
  continuation may take (`continuationRoom`; the rest is cut as for any recording), and a recording
  with less than a second left is refused (`at_limit`); the device offers the choice only with a
  second left (`continuableRecording`). The clock counts the whole recording (`offsetMs`), so the
  stop at `maxSeconds` is the field's.
- A held dictation is claimed by one continuation at a time; meanwhile it is not listed, resolved
  or swept. When the continuation makes the combined result (done, or held again when interrupted
  in turn, with both parts), the held one and its stored file go; when it brings nothing, fails or
  is cancelled, the held one stays as it was, and the device shows it again with why
  (`continuationOutcome`).
- A recording in the field is never deleted by the daemon side: the combined reference goes into
  the field like any new recording (`adopt`), and the field lets go of the old file once it wrote
  the new one (as for "Record again"; a file already sent to the agent stays). So drafts, change
  tracking and conflicts see one edit of one path, and a device ended in between still holds the
  old reference to a file that is still there.
- The device's own copy of a continuation is only the new part. If the daemon side cannot store
  the whole, that copy is uploaded and held for the user's choice (`uploads.start(..., { hold })`),
  never put over the recording it continued; "Keep it without the words" is not offered while a
  continuation's words are recognized.
- A text field continued: the new words are joined to the held ones and go in once, at the caret,
  as one text. After a normal stop a text field needs no "continue": the caret sits after the
  inserted words (see above), and the microphone goes on from there.
  A failure on the way to holding a `VoiceInput` recording keeps it the way any failure does (the
  device's copy is uploaded into the field, `salvaged`).

**VoiceInput.** Every recording is made by the raw-audio recorder through the same controller
(`target: voice`), with voice typing on or off. The daemon side keeps the chunks it receives and,
at the end, saves them as one WAV file (`pcmToWav`, 16 kHz mono 16-bit, 32 KB per second, about
1.9 MB a minute; 600 s at most is 19.2 MB, under the 25 MB a recording may have) with the
transcript in its `meta.json`; the reference it hands back goes into the field like a finished
upload (`uploads.adopt`).

- Voice typing off or not available here: the device asks for no words (`transcribe: false`), and
  the daemon side opens no dictation on Paseo (no connection to it, no transcript, no note); a
  device that asks for words while the setting is off gets the same. The field says "Recording
  0:04 / 2:00" and "Saving the recording…" (`recordOnly`), not "Listening".
- Voice typing on, but Paseo's dictation cannot start (its model missing, the daemon
  unreachable): the recording goes on without words; the start's answer says why at once (the
  field's notice) and the end says it again (`no_transcript`). Before, the field fell back to the
  `.m4a` file recorder.
- Why one recorder (the owner's choice): the phone has one microphone engine, and a second
  recorder (expo-audio) cannot take the microphone while `ExpoTwoWayAudio` streams; one recorder
  means "Continue recording" works in both modes (only a WAV of this format can be appended to on
  the daemon), a held recording lives on the daemon in both modes, and nothing is uploaded twice
  (the audio already went to the daemon while it was recorded). What it costs: about 1.9 MB a
  minute instead of about 0.5 MB (`.m4a` at 64 kbit/s), sent while recording; a phone keeps no file
  of its recording, so it plays one from the daemon (see "Playing a recording" below); a recording needs the plugin's server to answer while it is recorded (with voice typing
  off it used to be uploaded at the end).

If recognition fails midway, the recording is still saved, without words, and the field says so
(`no_transcript`). The recording is never lost to the daemon side failing: the
device keeps its own copy (`keepAudio`), and when the daemon side cannot deliver the stored
recording (a chunk or the finish refused, the dictation failed or was lost there), or the user
presses "Keep it without the words" while the words are recognized, that copy is uploaded through
`attachment.*` like a file, without its words, and the field says why (`salvaged`).

**Playing a recording** (`client/state/playback.ts`, `client/components/recording-player.tsx`,
`test/recording-playback.test.ts`, `test/playback-route.test.ts`). Every device plays a
`VoiceInput` recording, also after the app started again, on another device, and after it was
continued, and the audio of a dictation held or waiting for review (see "Review after a stop"):
the desktop that made a recording plays its own WAV copy (an object URL); otherwise the device asks
the daemon for the bytes in parts (`attachment.audio` for a stored recording: only an id the store
gave for this form, only audio, at most 25 MB; `dictation.audio` for a dictation's audio; 1 MB a
request as base64, `fetchRecording` checks every part). How it plays (`playbackRoute`):

- the desktop app and browsers: HTML audio on an object URL (play and pause);
- a phone: Paseo's own audio output for plugins, `playAudio({ base64, mimeType })` of the plugin SDK
  (`PluginClientContext`, kept by `client/state/host-audio.ts`). It is the path Paseo plays its own
  audio files on (`playEncodedAudio` in Paseo's `audio-engine.native.ts`: `setAudioModeAsync`
  with `playsInSilentMode`, expo-audio's `createAudioPlayer` on a cache file, a load or decode
  failure rejected with its reason). It plays to the end: the button shows "playing" and cannot
  pause;
- a phone on a Paseo without `playAudio`: expo-audio's `AudioPlayer` on a file in the app's cache
  (`writeCacheFile`), constructed with its four arguments.

**Why phones did not play** (verified in the sources, not on the device): expo-audio SDK 57's
`AudioPlayer` constructor takes `(source, updateInterval, keepAudioSessionActive,
preferredForwardBufferDuration)` (`AudioModule.kt` and `AudioModule.swift`, expo-audio 57.0.5,
the version Paseo 0.21.1 pins; its `createAudioPlayer` passes all four), and expo-modules-core
57.0.23 requires every argument up to the last non-nullable one (`AnyFunction.requiredArgumentsCount`,
`InvalidArgsNumberException`). The plugin passed three, so `new AudioPlayer(...)` threw "Received 3
arguments, but 4 was expected"; the error was swallowed and the field said only "The recording
cannot be played here." The audio session was not the cause: `ExpoTwoWayAudio` in dictation mode
does not switch Android to `MODE_IN_COMMUNICATION`, and `releaseAudioSession` gives the focus
back (`AudioEngine.kt`), and the WAV header is a plain 44-byte PCM header (16 kHz, mono, 16 bit)
that ExoPlayer reads. A failure now says why under the field (`voice.cannotPlayDetail`,
`voice.cannotFetch`), never nothing.

What a device prepared is kept for the app session (`PlaybackCache`: at most 8 URIs, 2 files for
Paseo's output). A continued recording is a new file with a new id and is fetched as a whole: the
device's copy of only its new part is not taken for it. Nothing plays while a recording runs on the
device (the phone's audio engine is the composer's too): the button waits, a player lets go when a
recording starts, and when the field is no longer drawn. Playback on a phone is verified by hand.

The answer quotes the transcript under the recording, from the daemon's own `meta.json`, never
from the reference the device wrote (`voiceAnswer` in `shared/action/summary.ts`;
`test/dictation-server.test.ts`). The legend says that a transcript is what speech recognition
heard and may contain mistakes.

**The internal dependency, and its risk.** The plugin SDK has no speech API. Paseo's composer
streams PCM over its WebSocket (`dictation_stream_start` / `_chunk` / `_finish`, answered with
`_ack`, `_partial`, `_final`, `_error`: `packages/protocol/src/messages.ts` in Paseo v0.21.1), and
Paseo's CLI opens a daemon session with the local credential (`packages/cli/src/utils/client.ts`).
`server/dictation/daemon-link.ts` does the same with the daemon's own copies of
`@getpaseo/client/node/lean` and `@getpaseo/server/daemon-files`: the plugin's install has neither
(`npm ci --omit=dev`), and the `require` Paseo hands a server bundle resolves any name it does not
serve itself from the daemon's install (`runtimeRequire` in Paseo's `bundle-evaluator.ts`), so the
client always matches the daemon. The names are built at run time so the bundler leaves them to
the host. Every module, function and capability is looked up first; anything missing makes voice
typing "unavailable" with the reason, and nothing there can stop the rest of the plugin. The
connection opens on the first request while the setting is on and closes after two minutes
without a dictation; it shows in Paseo as a client named "A2UI for Paseo (voice typing)". Any
Paseo update may break this; the setting's hint says so. Verified on Paseo 0.21.1 (Windows): the
plugin compiled by Paseo's own compiler, its server bundle evaluated by Paseo's evaluator, a
synthesized English recording transcribed by the local Parakeet v2 model.

**Privacy.** The audio goes from the device to the plugin's server and to Paseo's daemon on the
user's computer, nowhere else by the plugin. Paseo transcribes it with the engine the user chose
in Paseo's settings (Voice > Dictation > Speech-to-text): a local model on that computer, or
OpenAI only if the user configured OpenAI there. A text field's audio is kept by the plugin only in
memory while its dictation is held or waits for review, and deleted when the user chose (see
"Review after a stop");
a `VoiceInput` recording is kept like any attachment (see "Storage, kept for, privacy" above).
Paseo itself keeps debug copies of dictation audio only when the `DICTATION_DEBUG_AUDIO_DIR` environment variable is set on the daemon (`server/agent/dictation-debug.ts` in Paseo).

**Korean.** Paseo's default local model (Parakeet v2) is English only. A multilingual model is
chosen in Paseo: Settings > (the host) > Voice > Dictation > Speech-to-text > Local > a model
such as SenseVoice (Chinese, Cantonese, English, Japanese, Korean), Whisper Base or Turbo, or
Dolphin, downloaded there. The local models detect the language themselves.

Tests: `test/pcm.test.ts`, `test/dictation-logic.test.ts`, `test/dictation-ui-logic.test.ts`,
`test/dictation-controller.test.ts`, `test/dictation-server.test.ts`, `test/dictation-limits.test.ts`,
`test/recorders.test.ts` (the recorders let go of what they hold, also before `start`; the phone's
hands the shared audio session back only if it took it), `test/held-recordings.test.ts`,
`test/continue-recording.test.ts`, `test/dictation-caret.test.ts`. The microphone on each
device, the button's place and the editor's caret are verified by hand.

## Agent updates on a form in use

The agent may update a surface the user is reading, editing or has already answered. All
state for this lives in the surface row and is computed on the server; clients only draw it
and send requests that name what their user was looking at.

**Locking.** Submitting locks the user's inputs only. An agent update always applies and
reopens a submitted form; "Edit again" reopens it by hand. The tool also takes
`{"reopen": "<surfaceId>"}` alone (`server/surfaces/reopen.ts`): the form unlocks and moves
below the reply at the end of the turn with every value as it is, and nothing is tracked as
a change. It exists because a model asked to "show the form again" otherwise re-sends the
data, retyping the user's answers, and gets long or repetitive text slightly wrong.

**Displayed values (acknowledged → latest).** A *slot* is a property of a drawn component
that shows a value (`Text.text`, `TextField.value`, `ChoicePicker.options/1/label`, ...;
the list is read from the catalog schema in `shared/changes/slots.ts`). The server compares
the *text the user reads* in every slot before and after an update (`view.ts`, `diff.ts`),
so values built with `formatString` and values inside list templates are covered, and raw
changes that read the same are ignored. That text is canonical: the same on the daemon and
on every device whatever the app's language (a boolean reads "Yes" / "No"); it is compared
and hashed, never shown. Both views are in memory and are compared as full
texts, never by hash. No full "acknowledged view" is stored: `row.pending[slotKey]` holds
the last acknowledged text of each slot that differs from it (shortened, plus a 128-bit
SHA-256 digest of the full text to notice a revert; `hash.ts` still reads the 32-bit hashes
of rows written earlier); any slot without an entry shows its acknowledged text. A second
change keeps the entry (intermediate values are skipped), a change back to the acknowledged
text removes it, and `surface.acknowledge` empties `pending` and `notices`.

*The mark in place* (`client/renderer/change-mark.ts`, presentation only). `ReviewFrame` draws
each changed slot above its component. On an input (a component with a `value` property:
TextField, CheckBox, ChoicePicker, Slider, DateTimeInput, OpenChoicePicker, AttachmentInput, VoiceInput; or with `start` and
`end`: DateRangeInput; `INPUT_COMPONENTS`, a test derives the list from the catalogs) it reads "old → new" (`320,000 → 345,000`; "Changed. Was: old" when
either side is longer than 80 characters). On a display-only component (a `Text`, a formatted
price, a Question's title, a tab title) the component already shows the new value, so the mark
says only what it was: "was $2,950.00" (`change.wasValue`; Korean "이전: $2,950.00"), muted and
not struck through, and is spoken "Changed. It was: …". The list of changes under the form
("Show all N changes") keeps "old → new": nothing is drawn next to it.

**Layout, actions and checks.** Components added, removed, retyped or moved, template lists
whose item count or order changed, and a changed `action` or `@checks` of a drawn component
(what a button sends, what a field requires; compared as written by the agent) cannot be
shown value by value. They become `row.notices`, acknowledged the same way. A notice is a
code with its values (`{ code: "layout", added: 1, ... }`), not a sentence: every device
words it in its own language (see "Languages").

**User edits.** `row.dataModel` is the effective model: agent data with the user's
unsubmitted edits on top. `row.drafts[path].base` is the agent's value under each edit. An
agent batch is replayed on the agent's own model (`agentModelOf`) and each edit is then
re-applied, dropped (its field was removed) or turned into a conflict (`conflict: true`,
`base` = the agent's proposal, the user's value stays on screen) by `reconcileDrafts`. An
entry from an obscured input also carries `masked: true` (see "Masked edits").
`surface.resolve_conflict` keeps the user's value or writes the agent's. An edit that was
typed on an older form and arrives after the agent's change is caught through the `base`
the client sends with it. A submit clears `drafts`: the answers are then what the agent knows.

**List items.** A data path names a list item by position, but an edit belongs to its
item. The batch is replayed message by message, and for every list the agent replaced (a
write at or above the list; a write INTO a list, such as `/legs/2`, keeps positions) the
old items are matched to the new ones (`shared/changes/rebase.ts`): by `id` or `key` when
the items have one, else by their value without the fields the user edited, else by a text
field that names every item, else as the one item changed between two unchanged neighbours.
Drafts, `pending` entries and the "before" view move with their item, so a memo stays on its
item and values are compared item by item. An edit whose item is gone, or whose item cannot
be told apart (duplicates, several candidates), is not placed by guess: it is removed and a
notice keeps it so the user can enter it again (see "Removed edits keep their text" below).
The tool description asks the agent to give list items a stable `id`, which makes every
match exact.

**Removed edits keep their text.** Every removed edit (`item-removed`, `unmatched`,
`no-input`, `field-removed`) becomes a `{ code: "dropped", reason, label, mine }` notice whose
`mine` is the short quote (120 characters, whitespace collapsed, Markdown marks removed: the
same text the change log cuts to 80). When the value is text the user typed into a `TextField`
that is not `obscured`, and the quote is not already all of it, the notice also carries
`full`: that text exactly as typed (line breaks, spaces, tabs, Markdown kept), at most
`MAX_DROPPED_TEXT_CHARS` (4,000 UTF-16 units, cut between code points). It is the one place
where long text outlives its field, and acknowledging removes the notice, so the notice
sentence tells the user to copy it first. `part: true` says that the text a device can show is
only the beginning of what was typed: `full` hit the 4,000 limit, or `fitRowToBudget` cut or
dropped it; the sentence then says "Only the beginning of your text could be kept." Nothing is
stored for an `obscured` input (the quote is the `hidden` token, as before), for a value that
is not typed text (a choice, a checkbox, a date), or for an edit that the device marked
`masked` (see "Masked edits" below), also when the component is not known any more. Only an
edit from an older device, which sends no mark, that reaches the server after the agent had
replaced its field still keeps the 120-character quote it always kept: the server cannot tell
whether it was a password. The agent
never reads `full`: the change log line keeps the 80-character quote and the submit prompt
does not mention removed edits at all (`test/dropped-text.test.ts` pins the prompt text).
Rows written before `full` existed, with or without codes, are worded as they were; both new
fields are optional and a notice with either is only longer, not different, for an older
bundle that ignores them. `ReviewPanel` draws `full` under the sentence in `NoticeQuote`:
selectable `Text`, line breaks kept, a quotation bar and `surface1` background, collapsed to
4 lines with "Show all" / "Show less" when `estimateQuoteLines` expects more (an estimate from
the width of the script, not a measurement), and a "Copy" control that uses `copyText` of
`@getpaseo/plugin/client/ui` (present in the pinned SDK; it rejects when the device has no
clipboard, and the control then says to select the text). Both controls are 44 pt high. The
UI itself is verified by hand on a device (see "Text fields and the large editor").

**Fields without an input.** An edit whose input the agent replaced or removed is removed
with a notice. A conflict on such a field stays a conflict; `row.conflictInfo[path]` holds
the label and both values of every conflict as the field showed them (`orphan` when no input
is bound to the path), and `ReviewPanel` lists all of them under the form. The two choices
"Keep mine" / "Use agent's" are drawn once: next to the field when it is drawn, else in the
panel, so a conflict can always be resolved, also when its field is in a closed Modal or
another tab. Acknowledging settles an `orphan` conflict with the agent's value (the
notice says so); "Keep mine" before that keeps the user's.

*Which choices are drawn where* (`client/state/inline-conflicts.ts`). Each form has one
registry, made by `SurfaceView` and handed to the frames in the render context and to the
panel. A `ReviewFrame` that shows a conflict's choices registers its data path from a layout
effect and unregisters when it stops showing them or unmounts (counted, so two inputs bound to
one path keep it until both are gone). The panel lists a registered conflict by the field's
name and "Choose next to the field above." (`conflict.chooseInline`), with no buttons; every
other conflict, and an `orphan` always, gets both values and the two buttons. "Drawn" means
mounted, and that is exact for the containers that hide content: `Modal` mounts its `content`
only while open (`open ? <Node id={def.content} …/> : null`) and `Tabs` mounts only the
selected tab's child, so a field in a closed modal or another tab never registers. A frame
inside a pressable (a Button, a Modal's trigger, which takes no touches of its own) or inside a
part hidden from screen readers (`@accessibility.hidden`, `ScreenReaderHiddenContext`) does not
register either, since its buttons cannot be pressed or reached there. The registry is plain
data outside React (no DOM): its snapshot keeps its identity until the set of paths changes and
listeners run only then, and the panel reads it in a layout effect (`useDrawnConflicts`), after
the frames above it registered and before paint, so it neither flickers nor loops. The large
editor shows the choices for its own field as before; submitting stays paused until every
conflict is resolved.

**Masked edits.** The server learns that a value is a password from the component, and a
field the agent replaced has none. So the device says it: an `obscured` `TextField` calls
`setValue(path, value, { masked: true })`, the outbox keeps `masked` on the edit (`LocalEdit`;
`toOps` keeps it when edits of one path are merged, and an edit put back after a failed request
is the same object), and both requests that carry operations (`surface.save_draft`,
`surface.submit`) take it as the optional `masked` of `draftOpSchema`. `applyUserOps` writes it
to the draft entry (`DraftEntry.masked`, optional: rows of earlier versions have none and
parse as before; once set it stays, and `reconcileDrafts`, "Keep mine" and `DroppedDraft`
carry it). Where the server words a draft's value (`describeConflict` in
`server/surfaces/changes.ts`: the notice of a removed edit, the change log, `conflictInfo`,
the `orphan` notice) a masked entry gives the `hidden` token for both sides and keeps no
`full` text, whatever the path is bound to now: the late edit of a replaced field, an orphan
conflict (an edit that crossed an agent change on a field without an input), an edit dropped
by a later update, and all of them after a restart. Agent changes are compared in `viewOf`,
in which every component that reads a masked path (a `Text` or a `Question` summary bound to
it, the field itself), also while the obscured input still exists, reads the agent's own value
there (the edit's `base`), so a change of that text never quotes the password in `pending`, the
log or the prompt that lists acknowledged changes. The mark is only for hiding: it comes from the user's own device, so it is trusted
for that, and `applyUserOps`, the checks of a submit and the stored value ignore it. The user's
value of an orphan conflict stays in `row.dataModel` (so "Keep mine" can keep it); every
other string of the row is free of it. An older device sends no mark, and such an edit is
hidden only while the server still knows the input (`test/masked-edit.test.ts`).

*Un-obscuring.* A masked edit whose field is no longer obscured (the agent changed its variant,
in the same batch as a new value or not, or a late edit arrives for a field that is plain now)
is removed like an edit without an input: the agent's value comes back and the notice says
`hidden`; a conflict on it goes too, since its "yours" would be the password. Turning a field's
`obscured` on or off is part of the node's layout signature (`view.ts`), so it is a change to
review. The client hides a masked conflict on both sides also where it words one itself: the
list under the form when the row has no prepared texts (`reviewInfoOf`), and the field's inline
conflict (`inlineConflictTexts`). Its change lines are compared and worded as the server's
`viewOf` compares: each masked path reads the agent's value under it (`maskedBasesOf`: the
row's masked drafts and this device's unsaved masked edits; `withMaskedBases`), so a `Text`
that reads a typed password shows what the agent wrote there, and a revert clears the line.
The readable answer list words everything (values, labels, option labels, `otherLabel`,
Question titles, list headings) on a model in which every password path (an obscured
TextField's binding, a masked edit, a submitted password not yet cleared) reads the agent's own
value, and shows "(hidden)" for every input whose value expression reads such a path.

*Submitted passwords* (`row.clearAtUpdate`, `server/surfaces/passwords.ts`). A submit clears the
drafts, and with them the mark; the password is the form's data from then on. Right after the
action the form keeps it: the official conformance case `e2e/login_form_action` checks the data
model then and expects the password in it. The submit records, for every edit typed into an
obscured input (flagged `masked`, or at or around the binding of an obscured TextField drawn at
that moment, since an older device sends no flag), its path and the agent's own value under it
(the edit's `base`; never the user's value) in `clearAtUpdate`, optional and absent when empty.
Before an agent update of that form (JSON or Express, also delete and re-create) is validated or
applied, and before an agent `reopen`, each is set back to the agent's value (the path deleted
when the agent had none) and the row is written (`clearSubmittedPasswords`), so no validation
message, media URL check, expression probe, change comparison or stored text sees it. It is not
a change: nothing is compared, noted or logged for it. The user's own "Edit again" does not
clear (the value is theirs and stays masked on their screen). Edits made since may overlap a
cleared path (a choice bound to the array that holds the password, a new password below a
cleared object), so the clearing rebuilds: the agent's model with every entry set back is the
clean model; the form keeps every edit except a cleared path the user has not changed since;
each edit's `base` is read from the clean model, and an edit that now equals its base is
dropped. An entry of an earlier submit not yet cleared is kept, since its base is the agent's
original value. An edit without the `masked` flag counts only at the exact path an obscured
TextField writes, and the server flags such an edit itself when it is saved. A refused, stale
or failed submit records nothing. An unknown `maskedPaths` key on a row (an
unmerged earlier design) is dropped when the row is read (`test/password-clearing.test.ts`).
This is an interpretation, listed under "Deliberate differences".

**Submit gate.** `surface.submit` is refused with `review` while `pending`, `notices` or a
conflict exist, and with `stale` when it names an older revision; edits that came with the
request are still saved. The client pauses buttons that send an answer in the same state.
The submit prompt lists the agent changes since the previous answer as acknowledged.

**First version.** While no device has drawn a new form, agent updates build its first
version and are not tracked as changes. `row.seenRevision` is 0 in that time. Tracking
starts with the first of: a device reports the row as drawn (`surface.seen`, sent once per
device and revision and only while the row says 0), the user edits or submits, or the
creating turn ends. A report can name an older revision than the current one (the agent
updated the form while the device was drawing it): the server keeps the last few unseen
versions in memory and turns the difference into changes to acknowledge; after a restart
those versions are gone and the user gets a notice to check the whole form instead.

**Replacing and deleting a form.** `deleteSurface` and `createSurface` of one id in the
same tool call replace a form the user may be working on; that is handled as an update of
the same row (diff against what the user saw, drafts reconciled, acknowledge gate).
`deleteSurface` alone turns the row into a "removed" marker and the user's unsent edits go
with the form. A `createSurface` of that id in a later call is a new form: a new row at the
end of the timeline with nothing carried over.

**Position.** A surface changed in a turn is re-appended below the reply when the turn
ends. The marker left at the old position carries the answer submitted on that copy
(`MovedRow.submission`, from `row.lastSubmission`). Row ids are `<surfaceId>~<generation>`;
the generation continues across a deletion (`AgentSurfaces.generations`, rebuilt from every
row and marker of the id), so a new row never takes the id of an old marker. `row.inTurn`
records that a turn changed the form and has not ended, so the move also happens when the
plugin or daemon restarted in between: `agent.turn.after` loads the agent from its timeline
if needed. (Rows written before `inTurn` existed: an open row still at generation 0 is
moved.)

**One state, one row.** No request changes a record in place. Each builds the next record
as a copy (`planAgentUpdate`, `planUserEdits`, `planAcknowledge`, ...), `commitRecord` fits
it to the row limit, writes the row and only then updates the record. If the write fails,
memory still equals the row every device shows. A tool call plans all its surfaces before
it writes any.

**History and size.** `row.changeLog` keeps the newest 30 change lines (each side cut to 80
characters) and counts older ones. `fitRowToBudget` keeps the row under `MAX_ROW_BYTES`
by trimming, in order: old log lines, the answer summary of the last submission, the full
texts of removed edits (each cut to 500 characters, then dropped; the notice then says only the
beginning is shown), the stored acknowledged texts (their digests stay), then the `pending`
entries themselves: as many as
needed are replaced by one notice (`{ code: "collapsed", count, some }`: "N more values
changed and are not marked one by one"; a later trim finds it by its code and adds to its
count), which must be acknowledged like any other, and last the prepared texts of conflicts.
The texts come before the last three because those are what the user must look at to submit,
and after the first two because log lines and the sent answer are history that exists
elsewhere, while a full text is the only copy of what the user typed. The
trimmed values become the record's own, so memory and row never differ. The form itself
(components, data, drafts) is never trimmed: if it still does not fit, an agent update fails
the tool call with `RowTooLargeError` (the agent is told the size and the limit, the user
keeps the form they see) and a user edit is refused with `too_large`. Before that happens the
row carries `formBytes` and devices show "almost full" (see "Text fields and the large editor").

**Several devices.** Requests for one agent run one at a time (`SurfaceStore.run`).

| Request | Names | If outdated or repeated |
| --- | --- | --- |
| `seen` | `revision` drawn | only the first report, or one of an earlier revision, changes anything; others are answered without a write |
| `save_draft` | `clientId`, `seq`, per edit the value seen before it | same field from two devices: the later request wins; a repeated batch is ignored |
| `submit` | `seenRevision` | older revision → `stale`, nothing sent; second submit → `locked` |
| `acknowledge` | `seenRevision` | older revision → `stale`, changes stay; repeat → no-op |
| `resolve_conflict` | digest of the agent value seen | already resolved → first choice stands, no-op; newer proposal → `stale` |
| `unlock` | — | repeat → no-op |

**Client.** A device keeps its unsaved edits in an outbox per surface, outside React
(`client/state/outbox.ts`), so they survive a row that unmounts (virtualised timeline) and
the move of a form to a new row. The outbox sends its requests in order (a save never
overtakes an earlier one, a submit follows the saves made before it), saves at once when
the row unmounts or the app goes to the background, and sends a save again, with a growing
delay, when it did not reach the server; the form then says "Not saved yet". What a
rejection means for the edits is decided in `client/state/save-policy.ts`: edits the server
did not store (`locked`, `not_found`, `invalid`, `too_large`) leave the screen with a
message, edits it stored with a refused submit (`stale`, `review`, `checks`,
`send_failed`) stay until the row shows them.

*A Slider drag is one edit.* The Slider writes to its bound path while the user drags, as the
spec requires ("immediately updates the value at the bound `path`"): each change of the
snapped value, not each pixel (`dragTo` in `client/components/slider-math.ts`), so a `Text`
or any other component bound to the same path follows the drag. These writes are
`setValue(path, value, { transient: true })`. The outbox draws a transient edit like any
other, but the next write of the same path takes its place (one entry with the `base` of the
first, the value the form showed before the drag), and it starts no save: only a safety
delay (`DRAG_SAVE_DELAY_MS`, 10 s) is armed, which also puts off a save still waiting for
an edit typed just before. The release writes the last value as a normal edit (`endDrag`;
also when the drag ended where it began), which replaces the transient entry and saves after
the usual pause. The daemon therefore gets one `save_draft` per drag, with one operation,
and makes at most one draft or conflict from it; an agent update that arrives mid-drag is
compared with the value before the drag, and the thumb, drawn from the Slider's own state
while dragging, does not move. An unmount or the background flushes a drag in progress like
any unsaved edit. The data model is one value in the render context, so each written value
re-renders the form as a keystroke in a `TextField` does; moves inside one step render
nothing.

**Component contract.** Review is drawn by `Node` for every component type; component
files contain no code for it. It holds as long as a renderer (1) draws children through
`Node` / `renderChildList` with the scope it was given, (2) writes user input to the paths
its input properties are bound to (`value`; `start` and `end` of a DateRangeInput:
`inputProperties`, `inputBindings`), each path one edit, and (3) does not fire an `action.event` while `locked`
is true (`Node` sets `locked` for such a component while review is pending). An input, and a
container that shows tracked text of its own (`ALWAYS_FRAMED` in `frame-policy.ts`: Question,
StylePreview, Tabs; a test derives the list from the catalogs), is always inside its `ReviewFrame`, so a
change shown or acknowledged never remounts it with what it holds; other components get the
frame only while it shows something.

Known limits: list items without an `id` that the agent changes beyond recognition lose
their edits (with a notice) instead of keeping them by position; changes inside content
that is not on screen (another tab, a closed modal) are listed in the panel under the form
but not marked in place (a conflict there keeps its choices in the panel); a value a button sends that is not displayed anywhere (a `context`
path nothing shows) is not tracked, only the action as written is; styling properties are
not reported; a form with more than 2000 drawn components is tracked up to that number.

## Text fields and the large editor

Everything here is presentation: a TextField writes a string to the path its `value` is bound
to and its `@checks` are evaluated as before, for every variant. The decisions are pure
functions in `client/components/text-field-logic.ts` (`test/text-field.test.ts`); the
components only draw them. The UI itself cannot be run in the test setup (no React Native
renderer), so what the components do with the host (`Modal`, the on-screen keyboard, layout)
is verified by hand on a desktop and a phone.

**Phone input rule.** On iOS and Android no inline field takes the keyboard; typing happens in a
surface the plugin owns. When the keyboard opens, Paseo (v0.19.1) moves the whole conversation and
composer up by its height without resizing or scrolling the list, nothing brings a focused field
into view, and the SDK cannot scroll the timeline: an inline input in the lower half of the screen
ended up behind the header. So on phones (`inlineFieldMode`) a `TextField` of any variant and the
free-text box of an `OpenChoicePicker` are a press target (`PressField.tsx`: the field's box, value
or placeholder, a dot per character for a password, greyed and inert when the field cannot be
typed in; a button named by the field and its value, hint "Opens the editor"). The press opens the
form's editor (`editorContainerFor`): every variant and the free-text row the docked input
(`EditorDock`), the full-screen page only from an expand button. The dock is a transparent React
Native `Modal` that fades in over the dimmed chat (50 % black: the host moves the chat and its
composer up with the keyboard behind it), with a card on the keyboard's top edge holding the
field's name (one line), the input with the field's keyboard (`editorKeyboard`), the microphone
when voice typing is on and "Done" (the two as one group, the microphone immediately left of
"Done" and centred on it), and the check messages and counter. The input is one line, except for a `longText`
(`dockMultiline`): it grows with its text from one line up to at most 6 lines, fewer where the
card would cover more than about half of the room above the keyboard (`dockInputBounds`: window
height minus keyboard, never under 2 lines), then scrolls inside itself (a native `Modal` has no
host sheet to share the drag with); "Done" sits at its foot. A tap on the dimmed chat, Android's
back and the Done button are "Done"; Return is "Done" for every variant but `longText`, where it
inserts a line break. The expand icon (`shortText`, `longText` and the free-text row,
`dockExpandable`) draws the page in the same window, on the same session, with the same text
(no second `Modal`). Selecting the "Other" row opens it where the web focuses the box. The
field's own expand button, next to it in the form, opens the page directly for every variant. It is the same `EditorBody` and session as the page
(echo guard, writes, drafts, conflicts, the other-editor bridge; a password written `masked`), and
the card follows the keyboard with the page's frame (`PhoneFrame`: `KeyboardAvoidingView` on iOS,
`AndroidPage` on Android). The editor now finds every variant (`fieldInfoOf`); a field that turns
from text into a number or a password (or back) detaches it. Locked fields behave as before: the
box does nothing, the expand button opens the read-only text. `test/phone-input.test.ts`. The web is
unchanged.

**Variants.** `number` and `obscured` are one fixed 44 pt line. `shortText` and `longText`
grow with their content from their minimum (44 pt, 88 pt) to 8 lines (190 pt), or 6 lines
(148 pt) on compact layouts, and scroll inside beyond that (`inlineHeights`). On a phone
with the keyboard open about 300 to 400 pt of the screen remain; a 6-line field leaves room
for its own item title and for a finger to scroll the chat instead of the field.

**Growing.** On iOS and Android the multi-line input grows by itself between a minimum and a
maximum height. A browser `textarea` does not, and reports no height it could shrink back
to, so on the web an invisible `Text` with the same font, line height and padding gives the
box its height and the input fills the box (`growthMode`, `mirrorText`). No measuring and
no state: the height follows the text in the same frame and shrinks again.

**One-line values (`shortText`).** The guide calls `shortText` a "single-line input field".
Here the value is one line, but the input wraps, so a long value is visible. The Return key
ends editing (`submitBehavior: "blurAndSubmit"`, plus `blurOnSubmit` and `onSubmitEditing`
for React Native Web). `toSingleLine` covers what still gets through (a paste, Shift+Enter
in a browser): a run of line breaks becomes one space, and a typed Enter stores nothing.

**IME (Korean, Japanese, ...).** Writing back a text that differs from what an input holds
resets a composition (a Korean final consonant is dropped, the cursor stutters on delete).
The large editor's input is therefore uncontrolled: the host draws a sheet's content through
a portal, one step behind the form, so a controlled input there was handed the text of a
moment ago on every keystroke. It keeps what is typed, and the model's text is written into
it (by mounting it again) only when that text came from elsewhere: the agent, another
device, a resolved conflict (`noteModelText`: an unchanged model text and a text this input
wrote within the last 2 s are never written back). The inline field is controlled and
follows three rules: (1) every
change is stored exactly as the input reports it, through the same synchronous path as
before (`setValue` → outbox → re-render); (2) the text is rewritten only by an edit that
adds a line break to a one-line value, which a composition keystroke never does, and a line
break that was already in the value (the agent's) is never touched; (3) Return is turned
into "done" by an input prop, not by changing text. Height never goes through state. The
value echoed by the server cannot differ from the input either: edits newer than the save
stay on top of the row (`applyEdits`), as before.

**Character counter.** `lengthLimit` reads a limit only where it is certain: a `length` call
on the field's own value (the same data path as its `value` binding) with a literal `max`,
as a rule's condition or directly inside `and`; several: the smallest. `counterOf` counts
with `lengthOf`, the function behind `length` (code points). The counter is muted, the
warning colour from 90 % of the limit, the danger colour above it. A `regex` limit, a
`max` read from data, or a limit inside `or`/`not` shows no counter.

**Large editor.** Each growing field has a 44 pt expand button. It opens one editor per form
(`FieldEditor`, hosted by `SurfaceView`; state in `useFieldEditor`). The editing itself
(`EditorBody`) is the same everywhere; only its container depends on the platform
(`editorContainer`):

- Web (the desktop app, browsers): Paseo's `Modal` dialog. The body is not the modal's
  scroller (`scrollable={false}`), so it fills the height the host gives it and the input
  takes the room between the context line and the footer, scrolling its own text. While an
  on-screen keyboard shows, the input's height is also capped at window height − keyboard −
  260 pt of chrome, at least four lines (`editorInputBounds`), so the counter, the check
  messages and "Done" end above the keyboard.
- iOS and Android: a full-screen page in React Native's own `Modal` (`EditorPage`, sliding in
  from below, `presentationStyle="fullScreen"` on iOS; Android's back button closes it like
  "Done"). A header with the title (the dialog's title), the microphone (voice typing) and "Done" ("Close" when read-only),
  then the context line, the input filling the rest, and the footer above the keyboard; the
  background is the theme's `surface0`. The header is one 44 pt bar (the title on one line, cut
  with an ellipsis, and "Done") plus at most one line of context, so the input gets the rest.
  `editorHeader` (pure, `text-field-logic.ts`) decides what is shown: the context is the list
  item's heading and is dropped when empty, identical to the title or already inside it
  (`Note (read-only)` holds `Note`; compared by words, case and spacing aside); a heading that
  only contains the title's words (`2. CSV export` for `CSV export`) says more and stays. A tap
  on the title or the context opens the full text in a scrolling panel laid over the top of
  the input (never in the column, so the input keeps its height; at most half the window and
  clear of the keyboard, `headerPanelMaxHeight`); a tap outside, the title again or Android's
  back closes it. A screen reader gets the full title and context on the title's button. The multiline input is the only scroller and scrolls
  itself natively; read-only text is in React Native's `ScrollView`. Why not the host's sheet:
  see "Gestures in the phone sheet".
  - iOS: `SafeAreaView` keeps the status bar and the home indicator clear and
    `KeyboardAvoidingView` (`padding`) lifts the content over the keyboard.
  - Android: the page's window is drawn under the status and navigation bars and is not
    resized for the keyboard. React Native's `Modal` follows the app into edge-to-edge (the
    app sets `edgeToEdgeEnabled`; RN then forces `statusBarTranslucent` and
    `navigationBarTranslucent`), and the app's keyboard library
    (react-native-keyboard-controller) sets every `Modal` window to `adjustNothing`. So the
    page pads itself: `StatusBar.currentHeight` on top; at the bottom the distance from its
    own measured bottom edge to the keyboard's top edge in the same window
    (`phoneBottomOffset`). Both editor `Modal`s set `statusBarTranslucent` and
    `navigationBarTranslucent`, so their root fills the window; the root's `onLayout` gives
    its bottom edge, and the window's height is the lowest bottom edge it has had at that
    width (a window that does resize for the keyboard shrinks the root, and nothing more is
    added). The keyboard's top edge is the window's height minus the keyboard's height, and
    each source says whether that height counts the navigation bar under the keyboard
    (`KeyboardInset`): the keyboard library's `KeyboardController::keyboard*` events (on the
    device event emitter, following the `Modal`'s own window) count it when the app is
    edge-to-edge (`KeyboardAnimationCallback.getCurrentKeyboardHeight` subtracts the bar only
    when it is opaque, and `KeyboardProvider` makes it translucent on edge-to-edge apps; read
    here as the library reads it, `hostCountsNavigationBar`); React Native's `Keyboard` does
    not (its Android height is the IME inset minus the system bars). Adding a guessed bar to
    the library's height is what left the docked card one bar (48 dp) above a Samsung's
    keyboard. Once the library is heard, `Keyboard` (the app's main window) is ignored. The
    navigation bar is still guessed (`navigationBarInset`: the screen - window gap when it
    looks like a bar, 0 when the window is narrower instead (a bar at a side), else 48 pt),
    but only for the padding without a keyboard and for a height that leaves the bar out.
    A suggestion strip is part of the keyboard's height and needs nothing of its own.
  - Focus, page and docked input alike (`useTypingFocus`): React Native's Android `Modal`
    creates its window with `FLAG_NOT_FOCUSABLE`, shows it, and clears the flag afterwards
    (`ReactModalHostView`); the input's `autoFocus` runs as it is attached
    (`ReactEditText.onAttachedToWindow` -> `showSoftInput`), before the window has focus, so
    the input method shows nothing and a second tap was needed. `onShow` comes before the
    window gains focus too. So the input is focused on `onShow` (blurred first: a focused
    input ignores a second focus) and again after `TYPING_FOCUS_RETRY_MS` while neither
    keyboard source reported a keyboard; the attempts stop when the `Modal` closes.
- iOS and Android, a press on a field: the docked input (see "Phone input rule" above), sharing
  this page's frame and keyboard handling; a `longText` card is simply taller.

- The editor's input holds the text being typed and nothing else is kept there: every
  change is written at once with the same `setValue` as the inline field, so an edit takes
  the normal path (outbox, debounced save, flush on unmount and in the background) and
  closing the editor loses nothing.
- In a list item the context line names what is answered with the names of the change log
  (`shared/changes/labels.ts`, `inputLabel`): the dialog shows `2. CSV export › Note` (the item
  heading is cut when long; the field's own label is kept), the phone page the heading alone,
  the title being the field's label. Outside a list there is no such line: it would only repeat
  the title.
- On a submitted form it is read-only: selectable text in a scroller, a notice that says so,
  "(read-only)" in the title, and "Close" in place of "Done".
- A conflict on the field shows in the editor with the same two choices as next to the field; a
  value the agent changed shows its previous text. Typing is never overwritten: that is the
  draft and conflict logic of "Agent updates on a form in use", which the editor does not
  bypass because it has no other way to write.
- The editor follows its field only while it is the field it was opened on (`EditorSession`,
  `advanceEditorSession`). A field the form no longer draws (removed, disconnected, its list
  item gone, another variant), a binding that changed, or another item at its position
  detaches it: read-only, with the last text it showed and the reason. Items are told apart
  by `id` or `key` (as the server matches them), else by their heading; a heading changes
  with the user's own typing too, so it counts only together with a new revision.
- The free-text row of an `OpenChoicePicker` has the same expand button, and the editor edits its
  typed text (`EditorTarget.kind: "other"`, `FieldSnapshot.other`; titled `Release timing: Another
  date`). It writes nothing itself while the row is drawn: each text goes to the row through
  `other-editor-bridge.ts`, which takes it as if typed into its box (so the row stays selected, a
  blank text clears the typed element, drafts, "was X" marks and conflicts are those of the
  field's one path); with no row drawn it writes the array (`writeOtherText`). It shows no
  character counter, since a `length` check on that array counts items, not characters.
- A deleted form unmounts its row, and the editor with it; the "removed" marker is the reason
  shown.
- When a turn ends the form moves to a new row. The new row takes over an editor that the
  old row had open (`editor-memory.ts`), but only within 3 s of the old row unmounting, so a
  form never opens an editor by itself later.

**Almost full.** `fitRecord` measures the form itself on every write: the row with
everything trimmed that `fitRowToBudget` may trim, which is exactly what decides `too_large`
(`formBytesOf`). From 80 % of `MAX_ROW_BYTES` the number is stored in the row as `formBytes`
(optional; absent on smaller forms and on rows written before it existed, and the row is
trimmed a little further when the field itself would not fit). `capacityNotice` turns it
into one line under the form, not per field, on forms that are not submitted.

## Languages

Every text the plugin itself shows follows the language of the Paseo app. English and
Korean ship. Two things make that work: the client's messages, and rows that store no
sentences.

**Messages.** Every text of the client is a key in `client/locales/en.json` (nested JSON,
`{{name}}` values, `key_one` / `key_other` chosen by a numeric `count`); `ko.json` translates
the same keys. `client/messages.ts` is the one module that hands them to Paseo
(`defineTranslations`), whose runtime picks the app's language, falls back to English and
re-renders mounted UI when the language changes. A form takes the translator once
(`useT()` in `SurfaceView`) and passes it down in the render context (`t`), so it also
reaches the content of modals and sheets, which the host may draw outside the form's React
subtree. Labels the host draws itself (the settings screen's title) are message references
(`messages.message(...)`).

Modules without React (`text-field-logic.ts`, `save-policy.ts`, `capacity.ts`,
`media-url.ts`, `rpc-message.ts`) return a `Message` (key + values, `client/message.ts`)
where a sentence used to be; the component words it. They stay testable without the
translation runtime, and `test/helpers/translate.ts` words a `Message` with the real
runtime in any language.

**What is translated, and what is not.**

| Text | Language | Why |
| --- | --- | --- |
| Buttons, banners, hints, placeholders, counters, error and capacity notices, screen-reader labels, the settings screen | the app's | the plugin's own wording |
| Month and weekday names, the date in a `DateTimeInput`, the period in a `DateRangeInput`, time stamps (`datetime-text.ts`, `date-range-logic.ts`) | the app's, from the locale files (`date.*`, `time.*`), never `Intl` | Hermes ships a partial `Intl`, and the app's language may differ from the device's |
| Notices, change-log lines and the tokens of names and values stored in a row | the app's, worded when drawn | see "Rows" below |
| The default message of `required`, `length`, `numeric`, `email` under a field | the app's (`check-text.ts`, `shared/eval/check-failure.ts`) | shown when the agent gave a rule no message; the function's result is unchanged |
| Labels, options, check messages, Markdown, surface ids, action names | as the agent wrote them | the agent's content |
| What the user typed | as typed | never translated, also when it reads "Yes" or "(empty)" |
| Output of `formatDate`, `formatNumber`, `formatCurrency`, `pluralize`; file sizes and recording lengths (`formatBytes`, `formatDuration`) | fixed (en-US) | the server compares displayed text; it must not depend on a device |
| Tool description, system prompt hint, submit prompt, tool results, validation errors | English | text for the agent (`test/prompt-format.test.ts` caps its size) |
| The answer kept in a "moved" marker (`lastSubmission.answers`) | the exact lines sent to the agent | it records what was answered; the words around it are translated |
| Errors of the daemon, the host or the expression evaluator, inside a translated sentence (`{{detail}}`) | as they are | not the plugin's wording, and the agent is given the same text |

**Rows.** A row is drawn on every device, each in its own language, and is the stored
record of the form, so it holds no sentence of the plugin's. Wherever the plugin supplies
the words, the row holds a code with its values (`shared/i18n/text.ts`):

- a *token* for a piece of wording: `{ t: "empty" }`, `{ t: "hidden" }`, `{ t: "yes" }`,
  `{ t: "items", n: 3 }`, `{ t: "layout", added, removed, changed }`, ...;
- a displayed value (`pending[].from`, `conflictInfo.mine/theirs`, the sides of a log line)
  is a string or a token. A string is always somebody's text: typed "(empty)" stays
  "(empty)" in every language, because typed text is never a token;
- a name (`label`) is a string, or parts when one of them is a token: `Item 2` for a list
  item without a heading, `Price (label)` for a property that is not the main text;
- a notice is `{ code, ...values }` (`list`, `layout`, `action`, `checks`, `order`,
  `dropped`, `orphan`, `collapsed`, `unseen`, `more`).

`shared/i18n/render.ts` words all of these with a translator it is given: the app's on a
device, `english` on the server. `shared/i18n/stored-en.ts` is the one source of the English
wording: the agent is told about acknowledged changes with it (`formatLogEntry` in the
submit prompt), and `en.json` carries the same texts under `stored` (a test compares the
two; the key types make a mismatch a compile error). Change detection is untouched: it
compares the canonical text of a slot and stores its digest (`display.ts`: `text` is
compared, `shown` is what is stored or drawn).

A request the server refuses carries a machine-readable `code` and, where that is not
enough, a `reason` and a `detail` (`shared/protocol/rpc.ts`); the device words it
(`client/state/rpc-message.ts`). The English sentence is still sent as `error`, for logs and
for a reason a device does not know.

**Rows written before the codes.** `ROW_VERSION` is unchanged and the row schema accepts
both shapes: where a code is expected, a plain string is valid (it is also what typed and
agent text looks like). An older row is therefore read and drawn exactly as it was, in
English. `shared/i18n/legacy.ts` turns into codes only what is certain to be the plugin's
own wording: the notices that quote no value (the server does this when it reads a row,
so the notice that stands for collapsed values is counted by its code from then on; the
device does it to draw them in its language), and the phrases of `list`, `layout` and
`action` log lines. The old tokens of displayed values ("(empty)", "Yes") are not touched:
in a stored row they cannot be told from typed text. A code or token a device does not know
(a row from a newer version) is worded in general terms, not refused. The reverse does not
hold: a client bundle from before the codes cannot parse a row that contains them, so do not
go back to an older plugin version while forms written by this one are in a chat.

**Adding a language.** Copy `client/locales/en.json` to `client/locales/<tag>.json` (a
canonical tag such as `ja` or `pt-BR`), translate every value, and add the file to
`resources` in `client/messages.ts`; nothing else. Keep every key, including both
`_one` and `_other` of a plural message even when the language has one form (on an engine
without `Intl.PluralRules` the runtime asks for `_one` at a count of 1 and would otherwise
show English), and add `_few` / `_many` where the language has them. Set `time.hourCycle`
to `"24"` for a 24-hour clock and order the parts of `date.*` as the language does.
`test/i18n.test.ts` fails when a file is not registered, lacks a key, has one too many,
uses other `{{values}}` than English, or leaves a message with words untranslated; it also
fails when a key is unused, when the code names a key that does not exist, and when a
component gets user-visible text written into it (JSX text, or a literal in `title`,
`label`, `placeholder`, `accessibilityLabel`, `accessibilityHint`, `actionLabel`, `hint`).
For the listing page, add `OVERVIEW.<tag>.md` next to `OVERVIEW.md`.

**Layout.** No width in the client assumes the English length of a text: buttons that
carry a translated label grow and wrap (`flexWrap`, `flexShrink`), and their labels wrap
inside them. How a longer or shorter language sits on a narrow phone is checked by hand,
like the rest of the UI.

## Platform rules

Client code uses React Native primitives only, Paseo's `TextInput`, `ScrollView`, `Modal`,
`Icon` and `Markdown` from `@getpaseo/plugin/client/ui`, colours from `theme.colors`, spacing
from `layout.compact`, and 44 pt touch targets. Icons the renderer chooses itself go through
`SafeIcon` (an error boundary with a fallback), like the catalog `Icon`.

**Selectable text.** Every React Native `Text` the plugin draws outside a `Pressable` has
`selectable`, so any text of a form can be selected and copied: `Text` (plain and caption), a
`Question`'s title, summary and details, input labels, check messages, counters, slider values,
notices, the review panel, change lines, conflicts, the large editor's texts, the moved-row marker
and the status lines. Text inside a `Pressable` is not (a long press or a drag competes with the
press, most of all on Android): option rows, check boxes, chips, tabs, buttons, the "More",
"Show all" and "Copy" controls. A Button's child and a Modal's trigger are form components drawn
inside something pressed; `InsidePressableContext` tells them (`useSelectableText`), and a
Modal's sheet sets it back. Left out on purpose: the invisible measuring copies, the date
picker's steppers, month header, weekday initials and ":", the "Saving..." status with its moving
dots, and the settings screen. `test/selectable-text.test.ts` reads the sources and keeps this
true. Markdown is drawn by Paseo's `Markdown`, whose only prop is its text (`MarkdownProps {
children: string }` in the pinned SDK 0.19.1, documented as rendering "using Paseo's theme,
selection, and link behavior"); whether Markdown text can be selected is the host's behaviour
and the plugin cannot set it.

`shared/` runs on Node (daemon) and on Hermes (phones): no `Intl` (the client does not use
it either; a test scans both); no regex literal with
`\p{...}` (a Hermes build without property escapes fails to load the whole module, so
`shared/a2ui/identifier.ts` probes for them at first use and falls back to a table; a test
scans the client sources for such literals); no recursion whose depth the payload controls
(validation bounds depth first, walks stop at `MAX_COMPONENT_DEPTH`, the regex engine and the
JSON guards use explicit stacks). No DOM APIs (`client/web.ts` is the only web-gated
module). Rows are virtualised, so nothing important lives only in component state: unsaved
edits are kept in the surface's outbox, saved when a row unmounts or the app goes to the
background (`AppState`), and shown again by the next row of the same form.

## Gestures in the phone sheet

On a phone the host draws `Modal` as a gorhom bottom sheet (`@gorhom/bottom-sheet` 5,
snap points 65 % and 90 %, pan down to close). Its content drag moves the sheet on any
finger movement; the SDK offers no prop to turn that off or to register a drag with it, and
the sheet's own content-drag API needs `react-native-gesture-handler`, which a plugin cannot
import. What follows from that (`test/sheet-gestures.test.ts`):

- The large editor is not drawn in the sheet on phones. Two attempts to scroll a long text
  inside it failed on an Android phone: with the input scrolling itself, a swipe up scrolled
  the text with a stutter and a swipe down dragged the sheet; with the input growing inside
  the SDK's `ScrollView` (the sheet's `BottomSheetScrollView`), neither swipe scrolled the
  text once the keyboard was up. React Native's own `Modal` has no sheet, so on iOS and
  Android the editor is a full-screen page there, whose input scrolls itself like any text
  editor (see "Large editor" under "Text fields and the large editor"). The web keeps the
  host's dialog, which has no drag.
- A JS responder that blocks native gestures cancels the sheet's drag if the drag has not
  started yet (Gesture Handler's `handleSetJSResponder`). The wheels claim the touch when
  the finger lands, on phones only, so a fast swipe reaches them before it reaches the
  sheet's threshold. It is a race the wheel now starts one move earlier, not a lock: a
  swipe faster than one JS frame can still move the sheet. Drawing the time picker in a
  native `Modal` as well would end the race (nothing there competes with the wheel's
  responder); that is not done yet.

## Time picker styles

The time part of the `DateTimeInput` picker has two styles, chosen in Settings > Plugins > A2UI
for Paseo > "Time picker": the steppers (default, `StepperTime.tsx`: bordered 44 pt - / + circles
for hour and minute) and the wheels (`WheelTime.tsx`: an hour and a minute wheel like the scroll
time pickers of iOS and Android). Both have a keyboard button that swaps them for two typed
fields (`TypedTimeFields` in `parts.tsx`). They sit in `client/components/time-picker/`; their
pure logic (wrap-around, digit fields, min/max, wheel snapping, fling and mouse-wheel steps) is
`time-logic.ts` (`test/time-picker-logic.test.ts`).

The setting is its own host-scoped document `time-picker` (`shared/time-picker-settings.ts`,
`style`: `steppers` | `wheels`), so one choice applies on every device. It is read only by the
client (`useTimePickerStyle`), but the server must register it (`index.server.ts`,
`test/settings-registered.test.ts`), or Paseo does not serve it. The stored value, `min`/`max`
and the catalog schema are untouched. The wheels use `PanResponder` + `Animated` and, on the web,
`attachWebInput` in `client/web.ts` (a non-passive wheel listener on the wheel itself); with
them the picker's body is its own `ScrollView`, locked while a finger is on a wheel. On a phone
a wheel takes the touch as soon as the finger lands (`wheelClaimsOnTouch`) and taps its rows
itself (`isWheelTap`, `wheelTapAction`): see "Gestures in the phone sheet". A released wheel
reports the value it will settle on at once (`settleTarget`), not when its glide ends, so "Done"
pressed during the glide writes that value.

## Commands

- `npm run typecheck` (plugin sources, then `scripts/`), `npm test`
- `npm run measure` (scores the replies stored under `scripts/measure/runs/`)
- Client audit: `rg -n "document\.|window\.|localStorage|navigator\.|<[a-z]+[ >]|className=|onClick=" client/`
