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
3. Every bundled patch must report `ok` or `done`. Treat legacy-script
   warnings separately; they do not verify the bundle. Restart open pi sessions.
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
| Claude-style UI | Tool-call headers, diff context lines, add/remove summary. | `apply.mjs` |
| Preview lines | Compact tool and interactive shell previews. | `apply.mjs` |

The runner also invokes the two legacy `~/.pi/*.sh` scripts for unbundled
`dist/` files. Their output does not verify bundled pi. Extra Claude-style
changes in the legacy script (such as grouped tool runs, turn timing, and
conversation spacing) have not been ported to the bundle.

## When you update monocode

This repo is a full fork: `origin` = the owner's repo, `upstream` = monocode.

1. `bash scripts/port-upstream.sh` (details: `docs/AGENTDECK-SETUP.md`).
2. Keep every local change; resolve conflicts in their favour unless upstream
   now does the same thing.
3. Check the local behaviours still work, including:
   - Terminal bold colour is Heliotrope `#b98cf5` (`src/tauri/defaults/terminal-theme.json`, `"bold"`).
   - `.html` files in commit and PR diffs have a Preview / Source toggle
     (`src/features/source-control/ui/HtmlFilePreview.tsx`, served by
     `html_preview_put` in `src/tauri/src/artifacts.rs`).
4. Run the checks in `AGENTS.md`, then `node scripts/pi-patches/apply.mjs`.

## Adding a new local patch

Patching pi: add it to `PATCHES` in `apply.mjs` (before and after anchors that each match exactly
once in their respective versions) and a row to the table above. Changing
monocode: commit it here and add it to the list under "When you update monocode".
