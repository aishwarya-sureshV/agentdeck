# AgentDeck: setup, updates, new machines

AgentDeck is the owner's fork of MonoCode. All work on it is done by coding
agents; this file is their map. Patch reapply steps: `docs/LOCAL-PATCHES.md`.

## The repo

- Local checkout: this folder (on the owner's Mac, `~/Documents/agentdeck`,
  formerly `~/Documents/monocode`).
- `origin` = https://github.com/aishwarya-sureshV/agentdeck (push here, `main`).
- `upstream` = https://github.com/hardbeat920/monocode (pull only, never push).
- Code identifiers stay `monocode` (storage keys, `~/.config/monocode`, crate
  names). Renaming them would break saved settings and turn every upstream
  merge into conflicts. Only the product name (`AgentDeck`) and folder differ.

## Pull a MonoCode update into AgentDeck

1. Clean tree first: commit or stash local work.
2. `git fetch upstream && git merge upstream/main` (merge, never rebase: rebasing
   rewrites the commits already pushed to `origin`).
3. Conflicts: keep the owner's changes (`git log upstream/main..main` lists
   them) unless upstream now does the same thing. Then check every behaviour
   listed in `docs/LOCAL-PATCHES.md` § monocode.
4. `npm install` (dependencies may have changed), then the checks in `AGENTS.md`.
5. `git push origin main`.
6. Restart the running dev app.

## Update pi or pi extensions

Do the update, then `node scripts/pi-patches/apply.mjs`. Details and failure
handling: `docs/LOCAL-PATCHES.md`.

## New machine

Tools (versions in use on the owner's Mac):
- Xcode (or Command Line Tools) — `xcode-select --install`
- Homebrew
- Node.js 20+ (26.8 in use) and npm
- Rust stable via rustup (1.97 in use)
- Agent CLIs, each installed and signed in: pi (`@earendil-works/pi-coding-agent`,
  1.8), Claude Code, Codex. See `docs/providers.md`.

Steps:
1. `git clone https://github.com/aishwarya-sureshV/agentdeck ~/Documents/agentdeck`
2. `cd ~/Documents/agentdeck && git remote add upstream https://github.com/hardbeat920/monocode`
3. `npm install`
4. Copy the owner's settings from the old machine (not secrets):
   - `~/.config/monocode/` (terminal theme, agents)
   - `~/.pi/agent/` minus `auth.json` and `sessions/`: settings.json, models.json,
     extensions/, skills/, themes/, AGENTS.md. Sign in to pi again instead of
     copying `auth.json`.
   - `~/.pi/patch-*.sh` (older pi patches run by `apply.mjs`)
   - The "Local patches" lines in `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`
5. `node scripts/pi-patches/apply.mjs`
6. Run: `npx tauri dev --config '{"identifier":"com.monocode.iterm-dev","productName":"MonoCode iTerm Dev"}'`

App settings made in the UI (theme, accent) live in the webview's local
storage and do not travel; set them again in Settings.
