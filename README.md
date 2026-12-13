# A2UI for Paseo

A [Paseo](https://paseo.sh) plugin that lets coding agents ask you several decisions at once as an interactive [A2UI v1.0](https://a2ui.org) form in the chat. You tick, pick and type instead of writing a long reply. It works in the desktop app, the browser and the iOS and Android apps.

<img src="assets/screenshots/01-form.png" alt="A release plan form with checkboxes and a note per feature" width="640">

- **The whole A2UI basic catalog**: all 18 components and 14 functions, drawn with native Paseo components.
- **Beyond the standard**: change tracking, conflict choices, a large editor and six components of its own, as extensions the A2UI standard allows.
- **Attachments and voice**: screenshots, files and voice notes in the form; voice typing through Paseo's own speech recognition (experimental).
- **Phones are first-class**: a card docked above the keyboard, a full-screen editor, phone layouts and touch-sized controls.

## The A2UI basic catalog

Choices, free text, sliders, chips, dates, tabs and modals, all from the standard catalog. An OpenChoicePicker takes your own answer when no option fits.

| | |
|---|---|
| <img src="assets/screenshots/02-form-continued.png" alt="A choice with your own answer, a slider and chips" width="400"> | <img src="assets/screenshots/11-date-picker.png" alt="The date and time picker" width="300"> |
| <img src="assets/screenshots/12-tabs-and-slider.png" alt="Tabs, a modal trigger and a slider" width="400"> | <img src="assets/screenshots/13-modal.png" alt="A modal opened from the form" width="400"> |

## The plugin's own components

A live style preview for "how faint, how large, which colour" questions, a period picked on one calendar, attachments and voice notes. Plus OpenChoicePicker and Question.

| Style preview | Date range | Attachments and voice |
|---|---|---|
| <img src="assets/screenshots/15-style-preview.png" alt="A heading sample that follows a size slider and a colour choice" width="300"> | <img src="assets/screenshots/16-date-range.png" alt="A trip period picked on one calendar" width="300"> | <img src="assets/screenshots/17-attachments-voice.png" alt="Attached screenshots with thumbnails and a voice note" width="300"> |

## Beyond the standard

When the agent changes a form you are filling in, every changed value is marked until you acknowledge it, and a field you were editing is never overwritten: you choose. Long answers get a large editor.

| Agent changes | Your edit vs. the agent's | Large editor |
|---|---|---|
| <img src="assets/screenshots/03-agent-changes.png" alt="Prices marked with their previous values" width="300"> | <img src="assets/screenshots/04-conflict.png" alt="Keep mine or use the agent's value" width="300"> | <img src="assets/screenshots/05-large-editor.png" alt="The large editor dialog with a character counter" width="200"> |

## On phones

A tap on a text field opens a card docked above the keyboard, so what you type stays in view; the expand button opens a full-screen editor. Your edits are saved as you type, so you can start on one device and finish on another.

| Form | Docked input | Full-screen editor | Date picker |
|---|---|---|---|
| <img src="assets/screenshots/06-phone-form.png" alt="The form on a phone" width="200"> | <img src="assets/screenshots/18-phone-dock.png" alt="A text field's card docked above the keyboard" width="200"> | <img src="assets/screenshots/08-phone-large-editor.png" alt="The full-screen editor on a phone" width="200"> | <img src="assets/screenshots/09-phone-date-picker.png" alt="The date picker as a bottom sheet" width="200"> |

## Voice typing (experimental)

Off by default. When it is on, text fields get a microphone that uses Paseo's own speech recognition on your computer, and a voice note gets a transcript. Your words wait for review: listen, then use them, continue, record again or discard. For Korean, choose a multilingual model in Paseo (Settings > Host > Voice > Dictation > Speech-to-text > Local, for example SenseVoice or Whisper Turbo).

<img src="assets/screenshots/19-voice-review.png" alt="Dictated words waiting for review with Use it, Continue recording, Record again and Discard" width="320">

## Install

Requires Paseo 0.19.1 or later, with plugins enabled on the daemon.

```sh
paseo plugin add github:avocadosmasher/a2ui-for-paseo
```

Settings > Plugins > A2UI for Paseo has four settings: whether agents started by another agent get the form tool (by default they do not, so the plugin stays out of orchestration), the format taught to agents, the time picker (steppers or wheels) and voice typing (experimental, off by default).

## Documentation

- [OVERVIEW.md](OVERVIEW.md): what the plugin does, settings, data and limits (also in [Korean](OVERVIEW.ko.md))
- [ARCHITECTURE.md](ARCHITECTURE.md): how it is built, with the version history
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): included third-party code

Do not type real passwords, API keys or other secrets into a form: what you send reaches the agent and its model provider. Attachments and recordings stay on the computer that runs Paseo (images you send also go to the model provider) and are deleted after 7 days unsent, 30 days after the last submit, or when the agent is archived. Attachments and voice on phones and voice typing rely on undocumented internals of Paseo; if an update breaks them they show as unavailable. iOS is untested.

## Development

```sh
npm install
npm run typecheck
npm test
```

Install a working copy with `paseo plugin install /absolute/path/to/a2ui-for-paseo` and load edits with `paseo plugin reload a2ui-for-paseo`.
