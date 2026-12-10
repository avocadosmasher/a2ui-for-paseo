A2UI for Paseo lets a coding agent ask you several decisions at once as a small form in the chat: include or exclude items with checkboxes, pick options, and add a note per item. It provides the whole A2UI v1.0 basic catalog, all 18 components and all 14 functions, drawn with native Paseo components. It adds its own features where the A2UI standard allows extensions. Phones are first-class: forms work in the iOS and Android apps, with phone layouts and touch-sized controls.

## How it works

Interactive agents get a tool named `a2ui_render` and a short paragraph about it in their system prompt. The agent sends a form as A2UI v1.0 JSON or as A2UI Express, a compact notation that the daemon compiles to the same JSON. The plugin checks the form against the official A2UI schemas; an invalid form is not shown, and the agent receives the errors to correct.

When you press the form's submit button, the form is locked and the agent receives your answers as its next message: a readable list plus the A2UI action JSON.

## Setup

- Requires Paseo 0.19.1 or later on the daemon and in the app.
- Works in the desktop app, the browser and the iOS and Android apps. No account, token or external tool is needed.
- Agent tools must be enabled for the agent's provider.
- Agents in an "always ask" permission mode ask before each form. Background agents never receive the tool.

## The A2UI basic catalog

Every component and function of the A2UI v1.0 basic catalog is drawn with native Paseo components, so forms follow your theme.

- All 18 components: Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, CheckBox, TextField, DateTimeInput, ChoicePicker and Slider.
- All 14 functions, plus the system function `@index`: required, regex, length, numeric, email, formatString, formatNumber, formatCurrency, formatDate, pluralize, openUrl, and, or, not.
- Video and AudioPlayer are a card that opens the media in your player or browser. DateTimeInput uses the plugin's own picker.
- Text supports simple Markdown; images, links and HTML inside it are shown as plain text.

## Beyond the standard

A2UI lets a renderer add its own catalog and choose how it presents a form. This plugin adds:

- An expand button on growing text fields that opens a large editor: a dialog on wide windows, a sheet on phones.
- Edits saved on the daemon as you type, so you can continue on another device.
- Agent changes marked until you press "Acknowledge changes": a field shows old → new (`320,000 → 345,000`), displayed text shows what it was (`was 320,000`).
- A field you are editing is never overwritten: you choose "Keep mine" or "Use agent's".
- At the end of a turn, a changed form moves below the agent's reply, so it stays visible.
- "Edit again" reopens a submitted form; asked to show a form again, the agent brings it to the end of the chat with your values untouched.
- A note that an agent update removes is shown whole under a notice, with Copy (a very long one keeps its beginning).
- A character counter such as `132 / 200` on fields with a fixed maximum length.
- OpenChoicePicker, its own component: a choice whose last row takes your own answer when no option fits.
- Question, its own component: a title, a short explanation, and longer background folded behind "More".
- Selectable text: any text in a form can be copied, except on buttons, options, checkboxes and tabs.
- A Korean interface besides the English one.
- Agents started by another agent get no form tool by default, so the plugin stays out of orchestration.

## On phones

- Forms work in the Paseo iOS and Android apps.
- Text fields grow up to 6 lines on a phone (8 on wider screens), then scroll inside, so you can still scroll the chat.
- The large editor opens as a sheet and keeps its counter, checks and "Done" above the keyboard.
- Controls use 44 pt touch targets.
- Edits are also saved when the form scrolls away or the app goes to the background.

## Settings

Settings > Plugins > A2UI for Paseo has three settings, stored on the daemon and shared by every app. A change to the first two applies to agents started afterwards.

- "Agents started by another agent": "No form tool (recommended for orchestration)" (default) or "Form tool, asked to use it only when told to".
- "Format taught to agents": A2UI JSON (default) or A2UI Express. The tool accepts both, and forms are always stored as A2UI JSON.
- "Time picker": "Steppers (− / +)" (default) or "Wheels", for the time in date and time pickers. It applies at once, on every device.
- The label `a2ui-for-paseo/enabled=true` gives one sub-agent the tool whatever the setting says; `a2ui-for-paseo/enabled=false` turns the plugin off for any agent.

## Languages

The plugin's own texts follow the Paseo app's language: English and Korean are included, and other languages show English. Each device uses its own language, also on the same form.

What the agent writes and what you type are not translated. Numbers, currencies and dates formatted with A2UI functions stay in en-US style, and answers reach the agent in a fixed English format.

## Data and privacy

Do not type real passwords, API keys or other secrets into a form, because what you send reaches the agent and its model provider.

- Forms, their data and your edits are stored in the agent's Paseo timeline.
- Submitted answers become a message to the agent and go to its model provider like any other message.
- A password-style field is hidden in the answer list and the list of changes, and emptied once you have answered and the agent next changes or reopens the form; its text reaches the agent only if the form's button sends it.
- The daemon side makes no network requests. Ajv (schema validation) and the Express compiler of the official A2UI agent SDK (`@a2ui/agent`) run locally.
- The app loads images a form shows; one whose address comes from the form's data loads only after you tap it. Links and media open only when you tap, and only for `http` and `https`.

## Limits

- A form holds at most 60 KiB of components, data and unsent edits (about 20,000 Korean characters); it warns you from 80%.
- A form draws at most 2,000 components after its lists are expanded, nested at most 50 levels deep.
- Not supported: catalogs other than the basic catalog and the plugin's own, and the messages that let an agent call a function on the device (`callRendererFunction`, `agentFunctionResponse`).
