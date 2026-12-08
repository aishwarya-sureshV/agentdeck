# AgentDeck: setup, updates, new machines

AgentDeck is the owner's fork of MonoCode. All work on it is done by coding
agents; this file is their map. Patch reapply steps: `docs/LOCAL-PATCHES.md`.

## The repo

- Local checkout: `~/Documents/agentdeck`. Open coding agents here to work on AgentDeck.
- `origin` = https://github.com/aishwarya-sureshV/agentdeck (push here, `main`). **Public.**
- `upstream` = https://github.com/hardbeat920/monocode (pull only, never push).
- Code identifiers stay `monocode` (storage keys, `~/.config/monocode`, crate
  names). Renaming them would break saved settings and turn every upstream
  merge into conflicts. Only the product name (`AgentDeck`) and folder differ.

## New machine (agent: do all of this)

The owner will clone this repo and ask you to set it up. Do it end to end:

1. Clone to `~/Documents/agentdeck` if not already there:
   `git clone https://github.com/aishwarya-sureshV/agentdeck ~/Documents/agentdeck`
2. Run `bash scripts/setup-machine.sh`. It checks the tools, copies the owner's
   settings from `machine-setup/home/` into `~` (never overwriting existing
   files), clones the `ponytail` pi package, adds the `upstream` remote, runs
   `npm install`, and reapplies the pi patches.
3. For every `TODO` line it prints: run the install command it gives, then run
   the script again. Repeat until it exits 0. Stop and ask the owner only for:
   - Xcode's install dialog or licence, and admin password prompts (Homebrew).
   - Signing in: `pi` then `/login`, `claude`, `codex`. Never copy or ask for
     auth files, tokens or keys.
4. Start the app (the script prints the command) and confirm the window opens.
5. Tell the owner: theme and accent picked in the app's Settings are stored per
   machine; set them again there.

If the owner already has settings on that machine and wants theirs replaced,
run `bash scripts/setup-machine.sh --force` (old files kept as `*.pre-agentdeck`).

What `machine-setup/home/` holds: `~/.config/monocode` (agents, terminal theme),
`~/.pi/agent` (settings, models, open-tui, themes, extensions, skills, agents,
AGENTS.md), and the global `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`.
Never put secrets there (the repo is public): no `auth.json`, sessions, API
keys or tokens. When the owner changes one of those settings on their main
Mac, copy the file into `machine-setup/home/` at the same path and commit.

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

## Moving the checkout

Cargo caches absolute paths. After moving the folder, if `tauri dev` fails with
"failed to read plugin permissions … old path", clean the crates that cache it:
`grep -rl '<old path>' target/debug/build/*/output` names them, then
`cargo clean -p <crate>` for each. Also update the pi-codex-bridge path in
`~/.pi/agent/settings.json` (`setup-machine.sh` does this).
