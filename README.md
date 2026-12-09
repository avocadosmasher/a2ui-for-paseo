# A2UI for Paseo

A [Paseo](https://paseo.sh) plugin that lets coding agents ask you several decisions at once as an interactive [A2UI v1.0](https://a2ui.org) form in the chat. You tick, pick and type instead of writing a long reply. It works in the desktop app, the browser and the iOS and Android apps.

<img src="assets/screenshots/01-form.png" alt="A release plan form with checkboxes and a note per feature" width="640">

- **The whole A2UI basic catalog**: all 18 components and 14 functions, drawn with native Paseo components.
- **Beyond the standard**: change tracking, conflict choices, a large editor and two components of its own, as extensions the A2UI standard allows.
- **Phones are first-class**: phone layouts, bottom sheets and touch-sized controls.

## The A2UI basic catalog

Choices, free text, sliders, chips, dates, tabs and modals, all from the standard catalog. An OpenChoicePicker takes your own answer when no option fits.

| | |
|---|---|
| <img src="assets/screenshots/02-form-continued.png" alt="A choice with your own answer, a slider and chips" width="400"> | <img src="assets/screenshots/11-date-picker.png" alt="The date and time picker" width="300"> |
| <img src="assets/screenshots/12-tabs-and-slider.png" alt="Tabs, a modal trigger and a slider" width="400"> | <img src="assets/screenshots/13-modal.png" alt="A modal opened from the form" width="400"> |

## Beyond the standard

When the agent changes a form you are filling in, every changed value is marked until you acknowledge it, and a field you were editing is never overwritten: you choose. Long answers get a large editor.

| Agent changes | Your edit vs. the agent's | Large editor |
|---|---|---|
| <img src="assets/screenshots/03-agent-changes.png" alt="Prices marked with their previous values" width="300"> | <img src="assets/screenshots/04-conflict.png" alt="Keep mine or use the agent's value" width="300"> | <img src="assets/screenshots/05-large-editor.png" alt="The large editor dialog with a character counter" width="200"> |

## On phones

Your edits are saved as you type, so you can start on one device and finish on another.

| Form | Large editor | Date picker |
|---|---|---|
| <img src="assets/screenshots/06-phone-form.png" alt="The form on a phone" width="240"> | <img src="assets/screenshots/08-phone-large-editor.png" alt="The editor as a bottom sheet" width="240"> | <img src="assets/screenshots/09-phone-date-picker.png" alt="The date picker as a bottom sheet" width="240"> |

## Install

Requires Paseo 0.19.1 or later, with plugins enabled on the daemon.

```sh
paseo plugin add github:avocadosmasher/a2ui-for-paseo
```

Settings > Plugins > A2UI for Paseo chooses the format taught to agents and whether agents started by another agent get the form tool (by default they do not, so the plugin stays out of orchestration).

## Documentation

- [OVERVIEW.md](OVERVIEW.md): what the plugin does, settings, data and limits (also in [Korean](OVERVIEW.ko.md))
- [ARCHITECTURE.md](ARCHITECTURE.md): how it is built
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): included third-party code

Do not type real passwords, API keys or other secrets into a form: what you send reaches the agent and its model provider.

## Development

```sh
npm install
npm run typecheck
npm test
```

Install a working copy with `paseo plugin install /absolute/path/to/a2ui-for-paseo` and load edits with `paseo plugin reload a2ui-for-paseo`.
