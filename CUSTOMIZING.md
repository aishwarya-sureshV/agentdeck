# Customizing AgentDeck

AgentDeck is AgentDeck with the chat replaced by real agent terminals. Every
session is a terminal running Claude Code, Codex, Pi or any CLI agent, with
an iTerm-style look, split panes and AgentDeck's session sidebar.

This guide lists every setting and where it lives, so you can make any change
yourself or hand one sentence to a coding agent. Each recipe below works as a
one-off prompt: paste it into Claude Code, Codex or Pi opened in this repo.

## Settings you change without touching code

Both files live in `~/.config/agentdeck/`. AgentDeck reads them when it starts,
so press **⌘R** (or restart the app) after editing.

### `agents.json`: which agents you can start

Created on first run. One entry per agent:

```json
{
  "claude": { "new": "claude", "resume": "claude --resume {id}" },
  "codex":  { "new": "codex",  "resume": "codex resume {id}" },
  "pi":     { "new": "pi",     "resume": "pi --session {id}" }
}
```

- `new` starts a fresh session; `resume` reopens one, with `{id}` replaced by
  the agent's own session id.
- Add flags freely, e.g. `"new": "claude --model opus"`.
- An agent shows up in the picker only when its `new` command is on your PATH.

### `terminal-theme.json`: font and colors

Every key is optional and wins over the built-in look:

| Key | What it sets |
|---|---|
| `fontFamily` | PostScript font name, e.g. `JetBrainsMono-Medium` |
| `fontSize` | Points, e.g. `13` |
| `foreground` | Main text, including the agents' replies |
| `background` | Terminal background when no background image is set |
| `bold` | Color for bold text that has no color of its own (iTerm's "Bold Color") |
| `cursor`, `cursorAccent` | Cursor and the text under it |
| `selectionBackground`, `selectionForeground` | Selected text |
| `black` … `brightWhite` | The 16 ANSI colors (`red`, `brightBlue`, …) |

The built-in look is `src/tauri/defaults/terminal-theme.json`. Change that file
to change what everyone gets on a fresh install.

Precedence: your iTerm2 default profile (font, spacing, cursor, keys), then
the built-in theme, then your `terminal-theme.json`.

## Where things are in the code

| Area | File |
|---|---|
| Session pane = terminal running the agent | `src/features/sessions/ui/SessionTerminal.tsx` |
| Agent picker on a new session | `src/features/sessions/ui/AgentPicker.tsx` |
| Default agent commands | `src/tauri/src/agents.rs` |
| Finding agent sessions on disk (sidebar) | `src/tauri/src/agent_sessions.rs` |
| Importing them as sidebar rows | `src/features/sessions/data/agentSessions.ts` |
| Reading iTerm's profile, cell size, theme layering | `src/tauri/src/iterm_profile.rs` |
| Applying font, spacing and colors to xterm | `src/features/terminal/model/itermProfile.ts` |
| Bold-text color rewrite | `src/features/terminal/model/boldColor.ts` |
| Terminal view, start-up and sizing | `src/features/terminal/ui/TerminalView.tsx`, `src/features/terminal/model/terminalLayout.ts` |
| Working / Needs you pane status | `src/features/terminal/model/terminalStatus.ts` |
| Split buttons in the tab bar | `src/app/shell/TitleBar.tsx` |
| Sidebar: open beside, pane markers | `src/app/shell/Sidebar.tsx` |
| Divider between panes | `src/features/workspace/ui/PaneTree.tsx` |
| Terminal CSS (margins, text rendering) | `src/styles/index.css` (`.agentdeck-terminal`) |

## One-off prompts

Paste any of these into an agent running in this repo:

- **New agent:** "Add the agent `aider` to AgentDeck: start command `aider`,
  resume not supported. Follow CUSTOMIZING.md, add it to the harness list and
  picker with a title and icon, and add it to `default_agents()` in agents.rs."
- **Sidebar sessions for a new agent:** "Make AgentDeck list `<agent>` sessions
  in the sidebar. Its transcripts live in `<path>`, with the project folder in
  `<field>`. Add a parser to agent_sessions.rs like the Pi one, with a fixture test."
- **Colors:** "In src/tauri/defaults/terminal-theme.json, make replies whiter
  and the ANSI blue softer."
- **Spacing:** "Give the AgentDeck terminal 20% more line spacing than iTerm."
- **Margins:** "Make the terminal's side margins 12px."
- **Status:** "Make the Working status wait 3 seconds of quiet before clearing."

## Making the agents themselves match

Some of the look comes from the agents' own settings, which live outside this
repo. To get the same setup:

- **Claude Code uses your palette:** set `"theme": "dark-ansi"` in
  `~/.claude.json`, or run `/theme` in Claude and choose
  "Dark mode (ANSI colors only)". Without it, Claude draws in its own fixed colors.
- **Pi: grey tool names, fainter tool arguments.** With the `pi-open-tui`
  extension installed, apply `extras/pi-open-tui-tool-colors.patch`:

  ```bash
  cd ~/.pi/agent/npm/node_modules/pi-open-tui && patch -p1 < /path/to/agentdeck/extras/pi-open-tui-tool-colors.patch
  ```

  Updating the extension undoes it; apply it again afterwards.
- **Pi: Claude-style input (soft grey line above and below), one-row footer (model name and live tok/s only), wrapping tool calls.** After the
  tool-colors patch, apply `extras/pi-open-tui-layout.patch` the same way.
- **Pi: tok/s next to the model, no line after each turn.** After the layout
  patch, apply `extras/pi-open-tui-tps.patch` the same way. While a turn runs the
  footer shows live `~N tok/s`; afterwards it shows the speed of the last model
  response (not the turn average). The open-tui **TPS** setting switches it. To drop
  the "TPS … | ✓ 5.3s" line after each turn, set `"telemetry": { "enabled": false }`
  in `~/.pi/agent/open-tui.json`. During tool calls, when nothing streams, it keeps
  showing the last response's speed instead of `~0 tok/s`.
- **Pi: Claude Code-style tool rows.** After the tps patch, apply
  `extras/pi-open-tui-folding.patch` the same way. Once a turn is done (or once Codex
  starts its final answer), each run of tool calls between two messages folds into one
  line: "Searched for 1 pattern, read 2 files, ran 7 shell commands". Nothing folds while
  the turn is still working, and edits never fold. Click a summary to open its group
  (the summary line goes away while it's open; click the group's first line to close
  it again). Each call is its own row (`● Shell(git status)` over `⎿  3 lines · 2ms`).
  Click any row, running ones too, to expand it the way Claude Code does: its output
  under the call behind a `⎿` gutter, the rest of the lines indented under it.
- **Sidebar: open project as a card ("B").** With the Projects rail open (classic layout),
  one column holds Search, Monos and Projects, then the open project as a card (name,
  provider chip from the git remote, working copy, tabs Sessions · Files · Changes), then
  Inbox · Notes · Automations · Settings at the bottom. See `stacked` in
  `src/app/shell/Sidebar.tsx`, `RailBottomBar` in `src/app/shell/ProjectRail.tsx`.
  Changes lists Commits (by day) and Pull requests under the working changes
  (`src/features/source-control/ui/ProjectHistoryLists.tsx`); a commit opens
  `CommitDiff.tsx` in the main view, a PR opens InboxDetail without the list.
- **Bitbucket.** Settings → Bitbucket signs in to Cloud with an Atlassian email + API
  token (or "Use my Jira account"), or to Data Center with its URL + an HTTP access
  token. Pull requests then show in the Inbox and the Changes tab. Rust:
  `src/tauri/src/bitbucket.rs`; TS: `src/features/inbox/model/bitbucket.ts`. Opening one
  folder asks "Where does your code live?" (`src/features/projects/ui/AddProjectDialog.tsx`).
- **Pi: the real Codex harness inside pi.** Install `extras/pi-codex-bridge`
  (needs the `codex` CLI, signed in), then pick a **(Codex)** model with `/model`:

  ```bash
  pi install /path/to/agentdeck/extras/pi-codex-bridge
  ```

  See [its README](extras/pi-codex-bridge/README.md) for commands and what maps to what.
  AgentDeck's pi agent starts new sessions on it (`pi --model codex/gpt-6.2-sol || pi`
  in `default_agents()`, `src/tauri/src/agents.rs`, and in `~/.config/agentdeck/agents.json`);
  without Codex set up it falls back to plain `pi`.
- **Pi: bold green and purple, a bullet before each reply, compact sent
  messages.** These edit Pi's own bundle, so they come as a script:

  ```bash
  python3 /path/to/agentdeck/extras/pi-core-look.py
  ```

  It is safe to run twice; run it again after updating Pi.
- **Pi: cleaner todo list** (plain indented title, no progress bar, no strike-through), with the
  `rpiv-todo` extension:

  ```bash
  cd ~/.pi/agent/npm/node_modules/rpiv-todo && patch -p1 < /path/to/agentdeck/extras/rpiv-todo-look.patch
  ```
- **Pi: a summary line after each turn,** like Claude's
  "✻ Baked for 6s · done Friday, 4:26 PM":

  ```bash
  cp /path/to/agentdeck/extras/pi-turn-summary.ts ~/.pi/agent/extensions/turn-summary.ts
  ```

  Then run `/reload` in Pi. The line is saved with the session but never sent
  to the model.
- **Pi: no scrollbar line while scrolling:** set `"fullscreenScrollbar": "hidden"`
  in `~/.pi/agent/settings.json`.
- **Font:** install [JetBrains Mono](https://www.jetbrains.com/lp/mono/), or
  set `fontFamily` to a font you have.

## Running it

```bash
npm install
npx tauri dev
```

`npx tauri build` makes the app bundle.
