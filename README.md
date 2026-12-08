<h1 align="center">AgentDeck</h1>

<p align="center">
  <strong>Your coding agents in real terminals, with AgentDeck's session management.</strong>
</p>

AgentDeck is a fork of [MonoCode](https://github.com/hardbeat920/monocode) that replaces the chat UI with embedded terminals:

- **Every session is a terminal** running Claude Code, Codex, Pi or any CLI agent. Pick the agent when you open a new session.
- **Sessions you start appear in the sidebar** (Claude, Codex and Pi), and reopening one resumes it.
- **iTerm look:** your iTerm2 profile's font, spacing, cursor and keys, with a built-in One Dark theme.
- **Split panes:** ⌘D / ⇧⌘D, ⌥-click or right-click a session to open it beside the current one, with Working / Needs you status on each pane.

Customize anything without reading the code: see [CUSTOMIZING.md](CUSTOMIZING.md). Each change is written so one prompt to a coding agent can make it.

```bash
npm install
npx tauri dev
```

---

_The original AgentDeck README follows._

<h1 align="center">AgentDeck</h1>

<p align="center">
  <strong>A GUI for your coding agents.</strong>
</p>

<p align="center">
  <img width="1680" height="1050" alt="AgentDeck with agent sessions open side by side" src="https://github.com/user-attachments/assets/89e04066-69de-473d-9aab-88b9ca3e3b7b" />
</p>

> [!NOTE]
> **Try the new [AgentDeck Native preview](https://github.com/aishwarya-sureshV/agentdeck/releases)**, our experimental Rust + GPUI app for macOS, Linux and Windows. Read the [preview details](#agentdeck-native-preview) before installing.

Works with your subscriptions on Claude Code, Codex, Cursor, Grok Build, OpenCode, Antigravity, Pi, omp, fx, Hermes Agent, and Devin. If they’re installed and logged in, AgentDeck can run them. Tabs are sessions. The composer is the input. AgentDeck does not sell tokens.

## Install

Install and sign in to at least one supported agent first. See [provider setup](docs/providers.md) for instructions.

| Platform | Native | Tauri |
| --- | --- | --- |
| macOS, Apple Silicon | [AgentDeckNative_aarch64.dmg](https://github.com/aishwarya-sureshV/agentdeck/releases/download/native-v0.16.0-preview.14/AgentDeckNative_0.16.0-preview.14_aarch64.dmg) | [AgentDeck.dmg](https://dl.usemono.dev/AgentDeck.dmg) |
| macOS, Intel | [AgentDeckNative_x64.dmg](https://github.com/aishwarya-sureshV/agentdeck/releases/download/native-v0.16.0-preview.14/AgentDeckNative_0.16.0-preview.14_x64.dmg) | [AgentDeck_x64.dmg](https://dl.usemono.dev/AgentDeck_x64.dmg) |
| Linux, x86_64 | [.deb, .rpm, or AppImage](https://github.com/aishwarya-sureshV/agentdeck/releases/tag/native-v0.16.0-preview.14) | [.deb, .rpm, or AppImage](https://github.com/aishwarya-sureshV/agentdeck/releases/latest) |
| Windows, x86_64 | [Installer](https://github.com/aishwarya-sureshV/agentdeck/releases/download/native-v0.16.0-preview.14/AgentDeckNative_0.16.0-preview.14_x64-setup.exe) | [Installer](https://github.com/aishwarya-sureshV/agentdeck/releases/latest) |

On macOS, open the DMG and drag AgentDeck to Applications. On Windows, run the installer. See [Linux setup](docs/install.md) for dependencies and package instructions.

## Get started

Open a project folder, choose an agent, and send a message. Each tab is a session. Split panes to work with sessions side by side.

- Keep conversations organized by project.
- Use separate Git worktrees for parallel tasks.
- Edit files and review changes in the app.
- Start a message with `/operator` to let an agent open sessions and manage worktrees and notes.

Monos are experimental agents that work across your projects. They keep a memory and can run scheduled tasks you set up with them.

AgentDeck is still early. If something breaks, [report a bug](https://github.com/aishwarya-sureshV/agentdeck/issues).

## Guides

- [Provider setup](docs/providers.md)
- [Linux installation](docs/install.md)
- [Agent access with /operator](docs/agent-access.md)
- [Remote sessions, experimental](docs/remote-access.md)

## Build from source

You’ll need Node.js 20+ and a stable Rust toolchain. See [build setup](docs/building.md) for platform dependencies and packaging.

The mobile app is a separate Expo project in [`mobile/`](mobile/README.md). Run it with `cd mobile && npm install && npm start`.

```bash
npm install
npm run tauri dev
```

Small, focused contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## AgentDeck Native preview

The Rust + GPUI app is an experimental preview. React/Tauri remains the
production app.

Download a packaged preview for macOS, Linux or Windows from the
[releases page](https://github.com/aishwarya-sureshV/agentdeck/releases). See
[known limitations](docs/native/parity.md) before testing.

You can install it alongside AgentDeck, but **the preview uses your existing
AgentDeck database and saves changes there**. Back up your data with the app
closed before testing, and avoid editing the same conversations in both apps
at once.

To try GPUI from this checkout with Node.js 22+, Rust and Xcode on macOS:

```sh
npm run native:dev     # launch with a separate development database
npm run native:build   # create an optimized app using installed AgentDeck data
```

Type `r` then Enter in the development terminal to rebuild and restart; there is
no hot reload. The release app saves changes to your installed AgentDeck data.
See the [native guide](docs/native/README.md) for prerequisites, build output,
checks and preview limitations.

## Pi extras

`extras/` holds my own versions of pi add-ons: the [Codex bridge](extras/pi-codex-bridge/README.md)
(runs the real Codex harness inside pi) and patches for pi's look. They are inspired by these projects
and changed for AgentDeck; they are not affiliated with or endorsed by them:

- [pi-open-tui](https://github.com/OldSuns/pi-open-tui) by OldSuns (MIT): footer, input, tool colours, tok/s
- [rpiv-todo](https://github.com/buihongduc132/rpiv-todo) by buihongduc132 (MIT): todo list look
- [pi](https://github.com/earendil-works/pi) by Earendil Works: core look
- [openai/codex](https://github.com/openai/codex) (Apache-2.0): the Codex bridge talks to its `codex app-server`

See [CUSTOMIZING.md](CUSTOMIZING.md) for how to apply them.

## Contributors

Thanks to everyone who contributes to AgentDeck!

[![AgentDeck contributors](https://contrib.rocks/image?repo=aishwarya-sureshV/agentdeck)](https://github.com/aishwarya-sureshV/agentdeck/graphs/contributors)

Contributor image by [contrib.rocks](https://contrib.rocks).

## License

[MIT](LICENSE). Provider names and logos are trademarks of their owners. See [NOTICE](NOTICE).
