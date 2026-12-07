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
| 2. Card header: logo, name, provider chip, Go to File, collapse, working copy | `Sidebar.tsx:2471` (`projectCardHeader`), `Sidebar.tsx:2453` (collapse, persisted as `monocode.workspaceCollapsed`); host from the remote in `src/features/source-control/model/codeHost.ts` and `hooks/useCodeHost.ts` |
| 3. Tabs Sessions · Files · Changes | `Sidebar.tsx` (tab label "Files", no diff stat in B) |
| 4. Changes: Commits by day and Pull requests under the working changes | `src/features/source-control/ui/ProjectHistoryLists.tsx:113` (`CommitsSection`), `:273` (`PullRequestsSection`); `src/features/inbox/model/inboxRailList.ts`; Rust `git_commit_stats` / `git_remote_urls` in `src-tauri/src/fs.rs:968,976` |
| 5. Commit in the main view | `src/features/source-control/ui/CommitDiff.tsx:350` (`CommitHeader`: identity row, title, meta, Revert / Copy hash / Open in host, Summary · Code, Hunks / Full file), `:550` (`CommitSummary`); Code tab uses the read-only `ChangeList` tree beside `UnifiedDiffView`; `git_revert_commit` in `fs.rs:1244` |
| 6. Pull request in the main view | Unchanged `InboxView` with a new `focusItem` prop that hides the list (`src/features/inbox/ui/InboxView.tsx:402`); `onOpenPullRequest` in `src/app/App.tsx:12291` |
| 7. Bitbucket parity + onboarding | `src-tauri/src/bitbucket.rs` (Cloud via Atlassian email + API token, Data Center via HTTP access token; list, todos, details, thread, comment, diff), `src/features/inbox/model/bitbucket.ts`, `src/features/settings/ui/BitbucketSettings.tsx:28` (same form as `JiraSettings`, plus "Use my Jira account"), `src/features/projects/ui/AddProjectDialog.tsx:36` (opened by `pickProject`, `App.tsx:6635`) |

## Checks

- `npx vitest run src/features/terminal src/features/sessions src/features/source-control src/features/inbox`:
  1788 pass. 163 test files/cases fail, and those are the **same 163 that fail on `1b147c0f`**,
  before this work. They are environment issues such as `localStorage.clear` being undefined
  and usage-chip assertions. No new failures.
- `cargo test --manifest-path src-tauri/Cargo.toml --no-default-features`: 698 pass. New:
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
| No git repo / detached HEAD / no commits | Partial: the Commits section renders nothing without history. Not driven in the harness. | — |
| 0 / 1 / 50+ files; long branch, project, commit and PR titles truncate | Pass for commits (45), PRs (24) and long titles; no sideways overflow in the column (asserted) | `qa/06-changes-tab.png`, `qa/18-narrow.png` |
| Staged / unstaged / untracked / renamed / binary / huge diff | Not re-tested: the working-changes list is today's `GitChangesPanel`, unchanged | — |
| Worktree switch, create worktree | Not re-tested: `SidebarWorktreeSwitcher` is reused unchanged | — |
| Commit / Commit & Push / ⌘↩ / generate message | Not re-tested: the commit box is unchanged | — |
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

## Real-app pass: not done yet (blocked)

The follow-up asks for every row to be checked in the running app (`npx tauri dev`), using
throwaway git repos. That pass has **not** been done:

- Computer-use tools were not available in the session that did this QA, so nothing could
  click inside the native Tauri window. Only the browser harness was driven.
- The user's own `tauri dev` holds port 1420. A QA instance needs its own port, identifier
  and `CARGO_TARGET_DIR`, so it can't touch that app's data or binary. For example:
  `npx tauri dev --config '{"identifier":"com.monocode.qa","productName":"MonoCode QA","build":{"devUrl":"http://localhost:1421","beforeDevCommand":"npx vite --port 1421 --strictPort"}}'`.
- `host/workspace-commands.ts` serves the real git commands (`git_history`, `git_commit`,
  `git_push`, `git_worktrees`, …) to the same UI. Pointing the browser harness at it would let
  Playwright check the git states (staged, renamed, binary, huge, detached HEAD, no commits)
  against real repos without a native window.

Until then, rows marked "Not re-tested" or "Partial" above are **unverified**, not passes.
Nothing can be tested against a real Bitbucket service without a real account or Data
Center server. That covers live sign-in, API-token scopes, Cloud's `/diff` redirect, Data
Center's `.diff` and activities endpoints, real rate limits, and posting comments.
