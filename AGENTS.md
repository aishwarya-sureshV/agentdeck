# Notes for coding agents

**Updating pi, pi extensions or porting MonoCode (upstream)? Follow `docs/LOCAL-PATCHES.md`.**
Local patches must be reapplied after every update. Setup, remotes and the
MonoCode → AgentDeck porting flow: `docs/AGENTDECK-SETUP.md`.

AgentDeck is a Tauri 2 app: Rust in `src/tauri/`, React and TypeScript in `src/`.
Sessions are terminals (xterm.js on a real PTY) running CLI agents.

- Read `CUSTOMIZING.md` first. It maps every setting and feature to its file
  and has worked examples of common changes.
- Look changes: edit `src/tauri/defaults/terminal-theme.json` for everyone, or
  `~/.config/agentdeck/terminal-theme.json` for one machine. Don't hard-code
  colors in components.
- Agent commands live in `default_agents()` in `src/tauri/src/agents.rs` and in
  the user's `~/.config/agentdeck/agents.json`.
- Checks: `npx vitest run src/features/terminal src/features/sessions` and
  `cargo test --manifest-path src/tauri/Cargo.toml --no-default-features`.
- Run the app with `npx tauri dev`; Rust changes rebuild and relaunch it.
