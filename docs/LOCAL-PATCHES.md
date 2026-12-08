# Local patches: reapply after every update

The owner updates pi, pi extensions and monocode **only through coding agents**.
If you are that agent, this file is your checklist. An update is not finished
until the patches below are back in place and verified.

## When you update pi or pi extensions

Covers `pi update`, `pi update --extensions`, `brew upgrade`, `npm i -g
@earendil-works/pi-coding-agent`, or any change to pi's install.

1. Do the update.
2. Run `node scripts/pi-patches/apply.mjs` (from this repo; any cwd works if you
   give the full path `~/Documents/agentdeck/scripts/pi-patches/apply.mjs`).
3. Every line must say `ok` or `done`. Restart open pi sessions to load them.
4. Any `FAIL` means pi's code moved. Do not skip it:
   - Find the new code by the behaviour described below (grep the bundle for the
     anchor strings' distinctive parts, e.g. `showPackageUpdateNotification`).
   - Redo the change, update the anchors in `apply.mjs`, run it again until it
     passes, and commit the script.

Facts that bite:
- `pi` runs the **bundled** build: `dist/bundle/cli.js` → `dist/bundle/chunks/chunk-*.js`.
  Chunk names change every release, so find files by content, never by name.
  Edits to the unbundled `dist/modes/...` files alone have no effect.
- Install path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/`.
- Backups go to `~/.pi/patches-backup-<patch>-<date>/`.

### The pi patches

| Patch | Behaviour | Where |
|---|---|---|
| `package-banner-at-start` | "Package Updates Available" shows only in a brand-new session, at the top: never after a turn, never when a session is resumed (`pi --session`, e.g. a session dragged into a pane). The npm check is async and used to append the banner wherever the chat had got to; now it records `chatContainer.children.length` when the check starts and splices the banner in there. | `apply.mjs` |
| Claude-style UI | Tool-call headers, diff context lines, add/remove summary. | `~/.pi/patch-claude-style-ui.sh` (run by `apply.mjs`) |
| Preview lines | Compact tool-preview line counts. | `~/.pi/patch-preview-lines.sh` (run by `apply.mjs`) |

The two `~/.pi/*.sh` scripts predate pi's bundled build and patch the
unbundled `dist/` files. If their behaviour is missing in pi, port them into
`apply.mjs` against the bundle the same way.

## When you update monocode

This repo is a fork: `origin` = the owner's repo, `upstream` = monocode.

1. `git fetch upstream` and merge `upstream/main` into `main`.
2. Keep every local change. `git log upstream/main..main` lists them; resolve
   conflicts in their favour unless upstream now does the same thing.
3. Check the local behaviours still work, including:
   - Terminal bold colour is Heliotrope `#b98cf5` (`src-tauri/defaults/terminal-theme.json`, `"bold"`).
   - `.html` files in commit and PR diffs have a Preview / Source toggle
     (`src/features/source-control/ui/HtmlFilePreview.tsx`, served by
     `html_preview_put` in `src-tauri/src/artifacts.rs`).
4. Run the checks in `AGENTS.md`, then `node scripts/pi-patches/apply.mjs`.

## Adding a new local patch

Patching pi: add it to `PATCHES` in `apply.mjs` (anchors that match exactly
once, plus a `done` marker string) and a row to the table above. Changing
monocode: commit it here and add it to the list under "When you update monocode".
