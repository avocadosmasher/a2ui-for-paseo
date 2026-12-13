A2UI for Paseo lets a coding agent ask you several decisions at once as a small form in the chat: include or exclude items with checkboxes, pick options, add a note per item, pick a period, attach screenshots or record a voice note. It provides the whole A2UI v1.0 basic catalog, all 18 components and all 14 functions, drawn with native Paseo components. It adds its own components and features where the A2UI standard allows extensions. Phones are first-class: forms work in the iOS and Android apps, with phone layouts and touch-sized controls.

## How it works

Interactive agents get a tool named `a2ui_render` and a short paragraph about it in their system prompt. The paragraph asks the agent to show a form whenever it needs your answer: a question with options (even one), approval of a plan before it proceeds, feedback per item on a review or list, two or more decisions, or a visual value such as a size or colour, shown as candidates with a live preview before the agent guesses. Open questions without options stay in prose.

The agent sends a form as A2UI v1.0 JSON or as A2UI Express, a compact notation that the daemon compiles to the same JSON. The plugin checks the form against the official A2UI schemas; an invalid form is not shown, and the agent receives the errors to correct.

When you press the form's submit button, the form is locked and the agent receives your answers as its next message: a readable list plus the A2UI action JSON.

## Setup

- Requires Paseo 0.19.1 or later on the daemon and in the app. Tested on Paseo 0.21.1.
- Works in the desktop app, the browser and the iOS and Android apps. No account, token or external tool is needed.
- Agent tools must be enabled for the agent's provider.
- Agents in an "always ask" permission mode ask before each form. Background agents never receive the tool.
- Voice typing is off by default; see "Settings".

## The A2UI basic catalog

Every component and function of the A2UI v1.0 basic catalog is drawn with native Paseo components, so forms follow your theme.

- All 18 components: Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, CheckBox, TextField, DateTimeInput, ChoicePicker and Slider.
- All 14 functions, plus the system function `@index`: required, regex, length, numeric, email, formatString, formatNumber, formatCurrency, formatDate, pluralize, openUrl, and, or, not.
- Video and AudioPlayer are a card that opens the media in your player or browser. DateTimeInput uses the plugin's own picker, with steppers or wheels for the time.
- Text supports simple Markdown; images, links and HTML inside it are shown as plain text.

## The plugin's own components

- OpenChoicePicker: a choice whose last row takes your own answer when no option fits.
- Question: a title, a short explanation, and longer background folded behind "More".
- StylePreview: a sample drawn with style values (size, weight, colour, border, corners, padding, opacity) bound to a slider or a choice, so it changes as you drag, before anything is sent.
- DateRangeInput: a period picked on one calendar, first day then last day, with optional earliest and latest days and a minimum and maximum length.
- AttachmentInput: images (photo library or camera) or files, several per field, with thumbnails and upload progress.
- VoiceInput: a voice recording you can play back before you send it.

## Beyond the standard

- An expand button on growing text fields that opens a large editor: a dialog on wide windows, a full-screen editor on phones.
- Edits saved on the daemon as you type, so you can continue on another device.
- Agent changes marked until you press "Acknowledge changes": a field shows old → new (`320,000 → 345,000`), displayed text shows what it was (`was 320,000`).
- A field you are editing is never overwritten: you choose "Keep mine" or "Use agent's".
- At the end of a turn, a changed form moves below the agent's reply, so it stays visible.
- "Edit again" reopens a submitted form; asked to show a form again, the agent brings it to the end of the chat with your values untouched.
- A note that an agent update removes is shown whole under a notice, with Copy.
- A character counter such as `132 / 200` on fields with a fixed maximum length.
- Selectable text: any text in a form can be copied, except on buttons, options, checkboxes and tabs.
- A Korean interface besides the English one.
- Agents started by another agent get no form tool by default, so the plugin stays out of orchestration.

## On phones

- Tapping a text field opens a card docked above the keyboard, with the field's name, its checks and counter, and "Done". The expand button opens a full-screen editor. This keeps what you type in view, which an inline field low on the screen would not.
- Text fields in the form grow up to 6 lines (8 on wider screens), then scroll inside.
- Controls use 44 pt touch targets.
- Edits are also saved when the form scrolls away or the app goes to the background.

## Voice typing (experimental)

When the setting is on, text fields, the free-text row and the large editor get a microphone, and a VoiceInput recording gets a transcript. The plugin adds no speech engine: it uses Paseo's own speech recognition on the computer that runs Paseo. When you stop, the words wait for review: listen, then "Use it", "Continue recording", "Record again" or "Discard". Nothing goes into the field before you choose.

Paseo's default local model understands English only. For Korean and other languages, choose a multilingual model in Paseo: Settings > (your host) > Voice > Dictation > Speech-to-text > Local, for example SenseVoice or Whisper Turbo. The settings screen shows whether Paseo's speech recognition answers, and why not.

## Settings

Settings > Plugins > A2UI for Paseo has four settings, stored on the daemon and shared by every app. A change to the first two applies to agents started afterwards; the other two apply at once.

- "Agents started by another agent": "No form tool (recommended for orchestration)" (default) or "Form tool, asked to use it only when told to".
- "Format taught to agents": A2UI JSON (default) or A2UI Express. The tool accepts both, and forms are always stored as A2UI JSON.
- "Time picker": "Steppers (− / +)" (default) or "Wheels", for the time in date and time pickers. Both can switch to typing.
- "Voice typing (experimental)": off (default) or on.
- The label `a2ui-for-paseo/enabled=true` gives one sub-agent the tool whatever the setting says; `a2ui-for-paseo/enabled=false` turns the plugin off for any agent.

## Languages

The plugin's own texts follow the Paseo app's language: English and Korean are included, and other languages show English. Each device uses its own language, also on the same form.

What the agent writes and what you type are not translated. Numbers, currencies and dates formatted with A2UI functions stay in en-US style, and answers reach the agent in a fixed English format.

## Data and privacy

Do not type real passwords, API keys or other secrets into a form, because what you send reaches the agent and its model provider.

- Forms, their data and your edits are stored in the agent's Paseo timeline. Submitted answers become a message to the agent and go to its model provider like any other message.
- A password-style field is hidden in the answer list and the list of changes, and emptied once you have answered and the agent next changes or reopens the form. It never gets a microphone.
- Attachments and recordings are stored on the computer that runs Paseo, under `$PASEO_HOME/plugin-data/a2ui-for-paseo/uploads/` (`~/.paseo` by default). They are deleted when you remove them, 7 days after upload if never sent, 30 days after the last submit that sent them, and when the agent is archived.
- Images you send go to the agent's model provider as images. Other files and recordings reach the agent as a path on that computer; the agent may open them with its own tools.
- Audio for voice typing goes from your device to the daemon and to Paseo's speech recognition on that computer. It leaves the computer only if you configured a cloud speech engine in Paseo. A text field's audio is kept in memory only until you choose in the review.
- The daemon side makes no network requests of its own; voice typing connects only to the Paseo daemon on the same computer. Ajv (schema validation) and the Express compiler of the official A2UI agent SDK (`@a2ui/agent`) run locally.
- The app loads images a form shows; one whose address comes from the form's data loads only after you tap it. Links and media open only when you tap, and only for `http` and `https`.

## Limits

- A form holds at most 60 KiB of components, data and unsent edits; it warns you from 80%. A form draws at most 2,000 components after its lists are expanded, nested at most 50 levels deep.
- An attachment field takes at most 10 files of up to 25 MB each, 100 MB per form; a recording lasts at most 10 minutes, a dictation into a text field 5 minutes.
- Attachments and recordings on phones, and voice typing on every device, rely on undocumented internals of the Paseo app and daemon. They are detected when used: if a Paseo update changes them, the controls hide or say "unavailable", and the rest of the plugin keeps working. They were tested on Android and on the Windows desktop app; iOS is untested. On a phone, one file per pick.
- Not supported: catalogs other than the basic catalog and the plugin's own, and the messages that let an agent call a function on the device (`callRendererFunction`, `agentFunctionResponse`).

Details: [ARCHITECTURE.md](https://github.com/avocadosmasher/a2ui-for-paseo/blob/main/ARCHITECTURE.md).
