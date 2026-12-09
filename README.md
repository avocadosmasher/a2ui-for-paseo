# A2UI for Paseo

A [Paseo](https://paseo.sh) plugin that lets coding agents ask you several decisions at once as an interactive [A2UI v1.0](https://a2ui.org) form in the chat, on desktop and on the iOS and Android apps.

![A release plan form in a Paseo chat](assets/screenshots/01-form.png)

## Install

Requires Paseo 0.19.1 or later, with plugins enabled on the daemon.

```sh
paseo plugin add github:avocadosmasher/a2ui-for-paseo
```

## Documentation

- [OVERVIEW.md](OVERVIEW.md): what the plugin does, settings, data and limits (also in [Korean](OVERVIEW.ko.md))
- [ARCHITECTURE.md](ARCHITECTURE.md): how it is built
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): included third-party code

## Development

```sh
npm install
npm run typecheck
npm test
```

Install a working copy with `paseo plugin install /absolute/path/to/a2ui-for-paseo` and load edits with `paseo plugin reload a2ui-for-paseo`.
