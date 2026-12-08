# Sidebar "B": QA report

Built from `HANDOFF.md` (sections 1–7) on `main`. Screenshots are in `qa/`. They come from
`tests/browser/sidebar-b.spec.ts` running against the browser harness
(`tests/browser/workspace-performance.html`, which mocks every backend command).

```bash
npx playwright test tests/browser/sidebar-b.spec.ts --project=chromium
```

## What was built

| Handoff section | Where |
| --- | --- |
| 1. Shell: one column, card, bottom bar | `src/app/shell/Sidebar.tsx:1028` (`stacked`), `ProjectRail.tsx:150` (`column`), `ProjectRail.tsx:1326` (`RailBottomBar`), `RailAction.tsx:14` (`stacked` rows) |
| 2. Card header: logo, name, provider chip, Go to File, collapse, working copy | `Sidebar.tsx:2471` (`projectCardHeader`), `Sidebar.tsx:2453` (collapse, persisted as `agentdeck.workspaceCollapsed`); host from the remote in `src/features/source-control/model/codeHost.ts` and `hooks/useCodeHost.ts` |
| 3. Tabs Sessions · Files · Changes | `Sidebar.tsx` (tab label "Files", no diff stat in B) |
| 4. Changes: Commits by day and Pull requests under the working changes | `src/features/source-control/ui/ProjectHistoryLists.tsx:113` (`CommitsSection`), `:273` (`PullRequestsSection`); `src/features/inbox/model/inboxRailList.ts`; Rust `git_commit_stats` / `git_remote_urls` in `src/tauri/src/fs.rs:968,976` |
| 5. Commit in the main view | `src/features/source-control/ui/CommitDiff.tsx:350` (`CommitHeader`: identity row, title, meta, Revert / Copy hash / Open in host, Summary · Code, Hunks / Full file), `:550` (`CommitSummary`); Code tab uses the read-only `ChangeList` tree beside `UnifiedDiffView`; `git_revert_commit` in `fs.rs:1244` |
| 6. Pull request in the main view | Unchanged `InboxView` with a new `focusItem` prop that hides the list (`src/features/inbox/ui/InboxView.tsx:402`); `onOpenPullRequest` in `src/app/App.tsx:12291` |
| 7. Bitbucket parity + onboarding | `src/tauri/src/bitbucket.rs` (Cloud via Atlassian email + API token, Data Center via HTTP access token; list, todos, details, thread, comment, diff), `src/features/inbox/model/bitbucket.ts`, `src/features/settings/ui/BitbucketSettings.tsx:28` (same form as `JiraSettings`, plus "Use my Jira account"), `src/features/projects/ui/AddProjectDialog.tsx:36` (opened by `pickProject`, `App.tsx:6635`) |

## Checks

- `npx vitest run src/features/terminal src/features/sessions src/features/source-control src/features/inbox`:
  1788 pass. 163 test files/cases fail, and those are the **same 163 that fail on `1b147c0f`**,
  before this work. They are environment issues such as `localStorage.clear` being undefined
  and usage-chip assertions. No new failures.
- `cargo test --manifest-path src/tauri/Cargo.toml --no-default-features`: 698 pass. New:
  commit stats ×2, sha validation, and Bitbucket ×5 (URLs, remotes, PR parsing for Cloud
  and Data Center, nested replies, raw diff).
- `tsc`: clean.
- `tests/browser/sidebar-b.spec.ts`: 14/14 pass on Chromium.

## Adversarial QA checklist

| Item | Result | Evidence |
| --- | --- | --- |
| Colours are tokens only: no `#hex` or `rgb(` added in TSX | Pass | `git diff 1b147c0f -- 'src/**/*.tsx'` grep is empty. The Bitbucket mark uses `currentColor`. |
| Dark, light, workspace theme | Pass | `qa/01-shell-dark.png`, `qa/02-light.png`, `qa/03-workspace-theme-harbor.png` |
| Inset layout | Pass, unchanged (B applies to the classic layout only) | `qa/04-inset-layout.png` |
| No remote / no PRs / no project | Pass: chip hidden, PR section empty, rail empty state | `qa/10-no-remote-no-prs.png`, `qa/11-no-project.png` |
| No git repo / detached HEAD / no commits | Pass. Backend: `sidebar_b_no_repo_detached_head_and_no_commits` (fs.rs) on real repos. A non-repo gives no files, no branch, no history and no remotes; detached HEAD labels the copy with its short sha; no commits gives an untracked file and empty history. UI: "No uncommitted changes" / "No commits yet", sha shown in the header. | `qa/23-not-a-git-repo.png`, `qa/24-detached-head.png`, `qa/25-no-commits.png` |
| 0 / 1 / 50+ files; long branch, project, commit and PR titles truncate | Pass: 0, 1 and 60 changed files, 45 commits, 24 PRs, a long file path and a long worktree branch; no sideways overflow (asserted) | `qa/06-changes-tab.png`, `qa/18-narrow.png`, `qa/22-sixty-files.png`, `qa/26-working-copies.png` |
| Staged / unstaged / untracked / deleted / renamed / binary / huge diff | Pass. Backend: `sidebar_b_changes_panel_states_from_a_real_repo` (fs.rs) checks each status and staged/unstaged flag. A rename is a staged delete plus a staged add (`--no-renames`, existing behaviour). A binary file gives `binary`; a file over 8 MB gives `tooLarge` and no contents. UI: Staged Changes / Changes groups inside the card, "Binary file changed", "Diff is too large to display". | `qa/19-git-states.png`, `qa/20-huge-diff.png`, `qa/21-binary-diff.png` |
| Worktree switch, create worktree | Partial. Backend: the 10 existing `worktrees::tests` (create, isolate changes, reuse branches, remove) pass. UI: the Working copies popover opens from the card, lists both copies with the long branch truncated, takes arrow keys, and closes on Escape. Switching while a session runs and creating from the popover need the real window (below). | `qa/26-working-copies.png` |
| Commit / Commit & Push / ⌘↩ / generate message | Partial. Backend: `sidebar_b_commit_push_revert_against_a_bare_remote` commits, pushes to a local bare remote (ahead 1 → 0, `headPushed`), reads stats, remote URLs and commit files, and reverts. UI: ⌘↩ in the card's message box sends `git_commit` with the message (asserted from recorded calls). The split menu lists Commit & Push, Commit, Push & Create PR and Amend Last Commit (push items disabled without a remote, as designed). The generate button is present and named. Running generate and the PR step need the real window. | `qa/27-commit-menu.png` |
| Commit opens the main view; second click reuses the tab; file tree scrolls the diff; Hunks / Full file | Pass | `qa/07-commit-summary.png`, `qa/08-commit-code.png` |
| PR opens InboxDetail; unread dot clears | Pass. Merge, Ask, checks and CI repair are InboxDetail's own and unchanged. | `qa/09-pr-detail.png` |
| Bitbucket: no creds, bad token, Data Center URL, Jira reuse, rate limit, offline | Pass. Each error shows in the form's alert; a Data Center URL swaps the email field for "HTTP access token". | `qa/12`–`qa/16`, `qa/17-bitbucket-inbox.png` |
| Keyboard: Escape closes dialogs, ⌘K, ⌘, | Pass | spec "keyboard" and "add project" |
| Screen-reader names on icon buttons | Pass: every button in the column has a name (asserted) | spec "shell" |
| Collapse persisted across restart | Pass (reload) | `qa/05-card-collapsed.png` |
| Narrow window | Pass | `qa/18-narrow.png` |
| Settings, Inbox, Notes, Automations from the bottom bar | Pass | spec "shell", `qa/17` |

## Bugs found and fixed during QA

- The column kept its own `sidebar-glass` and border in column mode. The unlayered class beat
  Tailwind, so it is now dropped rather than overridden.
- "Automations" was truncated in the bottom bar (`w-full` → `flex-auto`).
- The commit identity row showed the worktree folder, not the project.
- The harness's `linear_status` mock threw, which emptied the whole PR list. Mocks were added.
- The Add-project dialog first nested the Bitbucket sign-in form inside its own form, which is
  invalid HTML. It is now a plain container.

### Found by the user in the real window

- **Commit added a third pane.** With sessions split side by side, a commit opened as one more
  pane. A commit now opens as its own full page, like a pull request. Its close button, Back,
  another page, or a different tab brings the panes back unchanged.
- **Commits did nothing on the PR page.** The commit opened behind the page. Now any page drawn
  over the workspace (pull request, Inbox, Notes, Automations, Search) steps aside.
- **Files did nothing on the Automations page.** Same cause, same fix, in `onOpenFile`.
- **"Workspace" label.** The project name is now the working-copies button (name ⇅); the second
  row is gone. A picked worktree's branch shows after the name.
- Evidence: `sidebar-b.spec.ts` "from the … page" tests open the PR, Inbox, Notes and
  Automations pages, then click a commit and a file from the sidebar (8 tests). The commit page is
  checked to be full width. Screenshot `28-commit-page-from-pr.png`.
- **Commit page opens on Summary**, with Code one click away.
- **Images in commits.** A changed image shows Before and After instead of "Binary file
  changed" (new `git_commit_file_blob` command; bytes are sniffed, so only real images show).
  Screenshot `29-commit-image.png`.
- **Markdown Preview, per file (like GitHub's rich diff).** Each changed `.md` file's header has
  the app's own Preview / Source switch; Preview renders that file as it reads after the commit.
  Screenshot `30-commit-markdown-preview.png`.
- **Commit panes left from before** (restored on launch) close when a commit page opens.
- **Changes did nothing over the commit or PR page.** Opening a diff, all changes or a terminal
  now brings the workspace forward too (one `revealWorkspace` step). Tests: "from the … page, a
  changed file opens its diff".
- **Rust (or any big file) had no colours in Full file.** Diffs over 250 KB skipped highlighting
  entirely; now the stretches around each change are highlighted.
- **Removed lines orange, not red.** The dev app had the High contrast (blue/orange) palette. On
  Default they read grey: a 6% tint of the pale pink. They now use the solid red at 22%.
  Screenshot `31-commit-removed-red.png`.

## Open items

1. **Pull / publish placement**: kept as today (Changes header branch ⋯ menu and
   `GitSyncActions`), as asked.
2. **Ask is not in the commit view.** AgentDeck sessions are terminals, and there is no path
   that injects a prompt into one. The PR view keeps InboxDetail's Ask.
3. **No PR checks ✓/✕ in sidebar rows.** They aren't available without one request per PR.
   The checks tab in InboxDetail still works.
4. **"N sessions" on folded project cards** shows the component's existing diff stat. There
   is no session-count source.
5. **No collapse for the Projects list.** No such behaviour exists today, so none was invented.
6. **Commits open in a split editor pane beside the session**, which is today's
   `openCommitTab` behaviour.
7. **Bitbucket gaps.**
   - Merge and pipelines/checks aren't wired: InboxDetail's merge and checks are GitHub-only
     today, and GitLab and ADO lack them too.
   - "Mine" on Cloud lists only PRs you authored. Bitbucket Cloud has no cross-workspace "review
     requested" endpoint. Data Center's dashboard includes reviews.
   - The token is stored like the GitLab and Jira ones: an app-data file with mode 0600, not the
     keychain.
   - Not tried against a live Bitbucket account or Data Center server. Only parsers and errors
     are covered, by unit tests and the harness.
8. **Some checklist items were not re-tested** because those parts are reused unchanged (see
   the table). They need a pass in the real app (`npx tauri dev`).
9. **Pre-existing failures**: 163 vitest failures, the same set on the base commit.

## How the untested rows were covered

The native window couldn't be driven (no computer-use tools in this session), so each row was
covered twice:

- **Real git through the backend:** three new Rust tests in `src/tauri/src/fs.rs`
  (`sidebar_b_*`) build throwaway repos in a temp dir and call the same functions the UI's
  commands call.
- **The B container in the browser harness:** `?git=states|many|none|detached|empty` fixture
  states in `tests/browser/workspace-performance.tsx`, driven by `tests/browser/sidebar-b.spec.ts`
  (21 tests). They check for overflow and accessible names on every button and field in the
  column, and save the screenshots above.

Runs: cargo 701 pass; tsc clean; vitest 163 failures, the same set as on `1b147c0f`. The
browser spec passed 21/21 on two reruns. An earlier run failed one test with "element not
found" and didn't repeat. Treat it as a possible flake.

No new app bugs turned up. One fixture fix: `?git=none` no longer reports a remote or PRs,
which a real non-repo folder can't have.

## Needs a human in the real window

Run a separate QA copy so the everyday dev app and its data are untouched:

```bash
CARGO_TARGET_DIR=/tmp/agentdeck-qa-target npx tauri dev --config '{"identifier":"com.agentdeck.qa","productName":"AgentDeck QA","build":{"devUrl":"http://localhost:1421","beforeDevCommand":"npx vite --port 1421 --strictPort"}}'
```

Make a throwaway repo with a bare remote:

```bash
mkdir -p /tmp/qa && cd /tmp/qa && git init --bare -b main remote.git && git init -b main work && cd work && echo one > a.txt && git add . && git commit -m init && git remote add origin ../remote.git && git push -u origin main
```

1. **Open it.** In the sidebar, Projects **+** → Open folder… → `/tmp/qa/work`. "Add a
   project" should show **Local only** selected; press Add project. The card should show the
   project with no provider chip.
2. **Commit and push.** Changes tab: edit `a.txt`, stage it, type a message and press ⌘↩. The
   file leaves the list and the commit appears under Commits. Edit again, stage it, then
   Commit ▾ → Commit & Push. `git -C /tmp/qa/remote.git log` should show the commit.
3. **Generate.** With a staged change, press the wand. A message fills in (needs an agent on
   PATH), and pressing it again cancels.
4. **Create a PR.** On a new branch, Commit ▾ → Commit, Push & Create PR. It should fail
   cleanly, saying there's no GitHub or Bitbucket remote. Nothing should hang.
5. **Worktrees.** Start a session in the project. Click "Workspace" ↕ → type `qa-branch` →
   create. The card switches to the new copy, and the running session keeps running in the
   old one. Switch back, then press Escape on the popover.
6. **Commit view.** Click a commit. The main view opens it; click again and the same tab is
   reused. On the Code tab, pick a file and it scrolls there. Revert asks first, then adds a
   revert commit.
7. **PRs.** In a GitHub-backed project, click a PR under Changes. InboxDetail opens without
   the list. Check that merge, Ask, the checks tab and CI repair work there and the unread dot
   clears.
8. **Persistence.** Collapse the card, then quit and relaunch. It stays collapsed. Drag the
   sidebar edge to its min and max widths, then hide and show the sidebar with the toolbar's Toggle Sidebar
   button.
9. **Bitbucket** (needs a real account): Settings → Bitbucket → connect with email and API
   token, or "Use my Jira account". Open a Bitbucket repo. Its PRs show under Changes and in
   the Inbox; the detail opens, the Code tab diff loads (Cloud's `/diff` redirect), and posting
   a comment works. For Data Center, repeat with the server URL and an HTTP access token.

Until these are done, the steps above are the only rows without real-app evidence. Real
Bitbucket Cloud and Data Center are still untested: live sign-in, token scopes, the `/diff`
redirect, Data Center's `.diff` and activities endpoints, real rate limits and posting
comments.
