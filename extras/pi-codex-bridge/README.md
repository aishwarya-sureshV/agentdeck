# pi-codex-bridge

My own pi extension, part of AgentDeck.

Runs the real Codex harness inside pi's terminal UI. Pi becomes the screen; `codex app-server` runs the work: Codex's own prompt, tools, sandbox, approvals, compaction, review, goals and subagents. Your Codex (ChatGPT) subscription pays for it.

## Needs

- `codex` CLI installed and on `PATH` (or set `CODEX_BIN`), signed in: `codex login status`
- pi 1.8 or newer

## Install

```bash
pi install /path/to/agentdeck/extras/pi-codex-bridge
```

Then in pi: `/model` → pick a model marked **(Codex harness)**.

pi also ships its own `openai-codex` provider with the same model names: those run pi's harness, not Codex's. If you run a Codex command (`/goal`, `/plan`, `/review`, `/agents`, `/revert`, `/codex-compact`, or opening a thread from `/threads`) on one of those, the bridge offers to switch you to the same model on the Codex harness and then carries on.

### AgentDeck

Add an agent to `~/.config/agentdeck/agents.json`:

```json
"pi-codex": { "new": "pi --model codex/gpt-6.2-sol", "resume": "pi --session {id}" }
```

## What maps to what

| Codex | In pi |
|---|---|
| Messages, reasoning | Normal text and thinking blocks |
| Commands, patches, MCP, web search, images, subagents, review | Tool rows (`shell`, `apply_patch`, `mcp`, `web_search`, `view_image`, `agents`, `review`); ctrl+o expands |
| Plan updates | Plan widget above the editor |
| Approvals, questions, MCP forms | pi dialogs with Codex's own choices |
| Typing while it works | Steers the running turn (`turn/steer`) |
| Esc | Interrupts the turn |
| `/codex-compact` | Codex compacts now. Codex also compacts on its own when its context fills. pi's built-in `/compact` can't be replaced by an extension and usually reports "Nothing to compact", since pi only holds a short copy of a Codex conversation |
| `/tree`, `/fork`, `/clone` | Forks the Codex thread at that turn |
| `/name` | Renames the Codex thread |

### Commands

| Command | What it does |
|---|---|
| `/approvals` | Read Only, Auto (default), Untrusted, Full Access |
| `/plan` · `on` · `off` | Codex Plan mode: read-only, proposes a plan, then asks "Implement this plan?" |
| `/review` | Review uncommitted changes, a base branch, a commit, or custom instructions |
| `/goal <objective>` · `pause` · `resume` · `clear` | Thread goal; Codex keeps working on its own until it is done |
| `/diff` | Full-screen diff of the turn (or `git diff`) |
| `/agents` | Subagents of the thread; open one to read its transcript |
| `/status` | Account, plan limits, context, approvals |
| `/ps` | Codex background terminals: commands still running after their turn ended, with their output so far |
| `/threads` · `/threads archived` | All Codex threads: open in pi, rename, archive, unarchive, delete |
| `/revert` | Undo back to before an earlier turn |

## Not included

Realtime voice, remote control, attestation, Windows sandbox setup.

## Debug

`PI_CODEX_BRIDGE_LOG=/tmp/bridge.log pi …` logs every app-server message.

## Tests

```bash
npm test                     # pure logic
python3 test/live_rpc.py     # end to end against real Codex (uses your subscription)
python3 test/live_switch.py  # every Codex command started from pi's own openai-codex model
python3 test/tui_verify.py  # real TUI: folding, clicks, Claude-style ⎿ output, tok/s, queued follow-up, /ps (needs pyte)
python3 test/tui_capture.py OUT && python3 test/make_replay.py OUT   # record the TUI, replay in xterm.js
```

## Credits

This is my own version, written for AgentDeck. It is inspired by and built on:

- [openai/codex](https://github.com/openai/codex) (Apache-2.0): the bridge drives the `codex app-server` you install yourself over its public JSON-RPC protocol. No Codex code is copied here.
- [pi](https://github.com/earendil-works/pi) by Earendil Works: the extension API, terminal UI and RPC mode it plugs into.
- [pi-open-tui](https://github.com/OldSuns/pi-open-tui) (MIT): tool rows follow its compact `● Label(detail)` / `⎿ summary` style.
