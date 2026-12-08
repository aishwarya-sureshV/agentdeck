# Sidebar "B" — design handoff

Source of truth for the look: the Design canvas
https://claude.ai/artifact/YFbzdr34vZsGHUB2Do6WUh — row **"B + C · dock, project panel, Bitbucket"**
(boards `BC`, `BCChanges`, `BCBranches`, `BCCommitView`, `BCPRs`, `AddProject`) and, above it, board
**"B · Workspace inside the project"** (`AltProject`), which is the approved overall shape.
Renders of each board are in [`boards/`](boards/).

## Ground rules (read first)

1. **Reuse agentdeck components; invent nothing.** Every piece below names the component to reuse.
   Where a board and a component disagree on a detail (size, weight, spacing, wording), **the
   component wins**. The boards are drawings of the components, not new designs.
2. **Colours come only from the theme tokens** in `src/styles/index.css`: `bg-background-base`,
   `text-content` and its opacities (`content/5 … /55`), `border-stroke`, `bg-selection`,
   `bg-selection-strong`, `bg-selection-hover`, `bg-accent` (unread dots, count pills only),
   `text-diff-add-fg` / `text-diff-del-fg`, `bg-skill/15 text-skill`, `.sidebar-glass`, `.body-glass`.
   No hex values in components (AGENTS.md). Workspace themes must keep working.
3. Classic layout first (`html:not(.layout-inset)`); inset layout must not break.
4. Nothing in the old sidebar is removed **functionally** unless listed in "Removed" below.

## What the user decided (the whole history, in order)

- Layout B: one column; projects listed; the **open project is a card** holding its workspace.
- No dock / icon strip (C was dropped). No "N need you" pills. No blue buttons or chips — blue
  (`accent`) only on unread dots and count pills, as agentdeck does today.
- Tabs in the project card: **Sessions · Files · Changes** (Files and Changes separate).
- Project heading = project name; under it the **existing worktree/branch switcher** (`⇕`).
- Changes tab = commit box + changed files + **Commits** list + **Pull requests** list.
- Commits and PRs open **in the main view** (where sessions open), not inline.
- PR view = **today's Inbox PR detail, unchanged**, without the Inbox list column.
- Bitbucket gets the same features as GitHub (commits are git-local; PRs/checks via Bitbucket).
  Onboarding asks "where does your code live" when adding a project; Bitbucket sign-in reuses
  the Jira (Atlassian API token) path — no OAuth.
- Removed later by the user: tab-row `+51 −1`, branch-line `↑1` and `PR #14` chips, "Bitbucket · 3 PRs"
  became just the provider chip, the per-project dock.

## 1. Sidebar shell (board `BC`, shape from `AltProject`)

Top to bottom, one column (replaces the two-pane ProjectRail + Sidebar in the classic layout;
default width = today's sidebar width, resizable as today):

| Part | Reuse | Notes |
|---|---|---|
| Header row (h-10): traffic-light spacer, `Development` badge, back / forward / hide | `TitleBar.tsx` `DevModeSlot`, `TabVisitNav`, `IconButton` | unchanged |
| Search `⌘K` row | `RailAction.tsx` row | same as rail action rows |
| "Projects" label + `+` | `ProjectRail.tsx` section header (~:706) | `+` = existing add-project action |
| Other projects | `ProjectRail` project row, shown as a folded card with "N sessions ›" | click = switch project (existing) |
| Open project card | new container, `rounded-md` + `border-stroke` on `body-glass` | see §2 |
| Bottom bar: Inbox (unread dot) · Notes · Automations · Settings | `RailAction` items laid out as a 4-up bar | Settings sits next to Automations; `⌘,` still works |

Projects list and the open card are **collapsible** (chevron in the card header = existing
collapse behaviour of the workspace section).

## 2. Project card header (boards `BC`, `BCBranches`)

- Line 1: project icon (`project-card-logo`), **project name** (`text-sm font-semibold`), provider
  chip (`GitHub` / `Bitbucket` / `GitLab` …, neutral: `bg-content/10 text-content/60 text-[10px]`),
  collapse chevron (IconButton) on the right.
- Line 2: **`SidebarWorktreeSwitcher`** title button, unchanged component, showing
  `repo/branch` + `ChevronsUpDown`. Clicking opens its existing **"Working copies"** popover
  (search "Search or create a worktree...", rows with GitBranch/FolderTree icon, label 12px,
  detail 10px, OpenTabs count + pulse dot, ✓ selected, footer "Create worktree").
  Picking a working copy switches the Sessions/Files/Changes content to that working copy (existing behaviour).

## 3. Tabs + Sessions tab (board `BC`)

- Tablist = `Sidebar.tsx` workspace tabs (~:2687), labels **Sessions · Files · Changes**. No diff stat in this row.
- Sessions tab = today's content, unchanged: search row (`Search conversations...`, filter
  `SessionFiltersMenu`, `+`), folder cards (`rounded-md bg-content/5`), session cards, pane squares,
  `+ New session` footer.
- Files tab = today's Explorer, unchanged.

## 4. Changes tab (board `BCChanges`)

Built from `GitChangesPanel.tsx`, `GitHistoryGraph.tsx` data, Inbox data. Order:

1. **Commit box**: the panel's textarea (+ generate-message wand) and split **Commit** button
   with its existing menu (Commit & Push; Commit, Push & Create PR). Board shows them on one row;
   if the component's own layout differs, keep the component's.
2. **CHANGES** = `FileSection` + `ChangeList` (and "Staged Changes" when present) exactly as today:
   header with count pill and actions, list/tree toggle, `ChangeRow`s with FileTypeIcon, status letter colours.
3. **COMMITS** (new list, replaces the swimlane graph in this tab): same `FileSection`-style
   header; grouped by day ("Commits on Dec 7", `text-[10px] text-content/45` + stroke rule);
   row = author avatar 18px, subject `text-[12px]`, meta `text-[10px] text-content/55`
   (author · relative age), `+/−` in diff tokens, short sha chip `bg-content/8 font-mono`.
   Data: the same git log source `GitHistoryGraph` uses. "Show more" pages it.
   Click → opens the commit in the main view (§5).
4. **PULL REQUESTS** (new list): same header with count pill; row = avatar, title, meta
   (`●` state, `#n · author · age`, checks ✓/✕), `source → target` in mono 10px; "Show more".
   Data: Inbox items of kind `pr` matched to this project (same matching as Inbox `scopeProject`).
   Click → opens the PR in the main view (§6).

Push / pull / publish: today's sync actions must remain reachable (Commit ▾ menu covers push;
keep the panel's existing pull/publish affordance where `GitChangesPanel` shows it today).
**Open question for the user**: the header `↑1` chip was removed — confirm pull/publish placement.

## 5. Commit in the main view (board `BCCommitView`)

Reuse `CommitDiff` (opened today via `FilePane.tsx`) and `UnifiedDiffView`. Add a header that
copies the Inbox detail header (`InboxView.tsx` `InboxDetail`, ~:2640–2990):
identity row (repo › branch › sha, close), `h1` title (Inbox: `text-[20px] font-semibold`),
meta row (avatar · "committed N ago" · parent sha · files · +/−), actions in Inbox `ACTION_*`
styles (Ask = `ACTION_OUTLINE`; Revert, Copy hash, Open in <provider> = `ACTION_GHOST`),
tabs `InboxDetailTab` **Summary · Code(n)** and the existing **Hunks / Full file** toggle.
Code tab body: **left** file tree (240px) using `ChangeList` tree view rows (folder chevrons,
FileTypeIcon, name, +/−, status letter; selected = `bg-selection`); **right** `UnifiedDiffView`
cards, selected file expanded, others folded, fold rows "Expand N lines".

## 6. Pull request in the main view (board `BCPRs`)

`InboxDetail` exactly as today (identity row, title, meta, Merge pull request ▾ / Ask, Summary ·
Code · Checks, overview, diff, checks, CI repair) — **no Inbox list column**, no changes.
Bitbucket PRs render through the same component.

## 7. Bitbucket parity + onboarding (board `AddProject`)

- Provider detection from the git remote (`bitbucket.org` / Data Center host).
- Inbox provider for Bitbucket PRs (list, detail, diff, checks/pipelines, merge) alongside
  `githubTasks.ts`, `gitlab.ts`, `azureDevOps.ts`; matched to projects like the others.
- Sign-in: reuse the Jira path (`JiraSettings.tsx`: Atlassian email + API token,
  "Create API token" → `openUrl(id.atlassian.com/manage-profile/security/api-tokens)`); offer
  "Use my Jira account" when Jira is connected. No OAuth.
- Add project: after the folder pick (`ProjectRail` `AddProjectButton` → `onOpenFolder`) show
  "Where does your code live?" (GitHub / Bitbucket / local only) in **one screen**, pre-selecting
  the detected host. Build it from existing dialog + settings components; the board's colours
  predate the token pass — use tokens.

## Removed

Dock/icon strip; "need you" pills; blue buttons/chips; tab-row diff stat; branch-line `↑1` and
`PR #14` chips; the inline commit/diff expansion in the sidebar; the Inbox list in the PR view;
the "CHECKED OUT / REMOTE" branch menu (use Working copies popover instead).

## Adversarial QA checklist

Run `npx vitest run src/features/terminal src/features/sessions src/features/source-control src/features/inbox`,
`cargo test --manifest-path src/tauri/Cargo.toml --no-default-features`, `npx tauri dev`, then check:

- Every colour resolves to a token; grep the diff for `#[0-9a-f]{3,6}` and `rgb(` in TSX.
- Light theme, dark theme, a workspace theme, inset layout: nothing unreadable or hard-coded.
- No project / no git repo / detached HEAD / empty Changes / no commits / no PRs / no provider.
- 0, 1, 50+ changed files; very long branch, project, commit and PR titles (truncate, no overflow).
- Staged + unstaged; untracked; deleted; renamed; binary; huge diff (`truncated`).
- Worktree switch while a session is running; creating a worktree from the popover.
- Commit / Commit & Push / Commit, Push & Create PR; ⌘↩ in the message box; generate message.
- Commit click opens main view; second click reuses the tab; file tree selection scrolls the diff;
  Hunks/Full file; "Expand N lines".
- PR click opens InboxDetail; merge, Ask, checks, CI repair still work; unread dot clears.
- Bitbucket: no creds, bad token, Data Center URL, Jira reuse, rate limit, offline.
- Keyboard only: tab order, focus rings, Escape closes popovers, arrow keys in Working copies.
- Screen reader names on icon buttons; collapse states persisted across restart.
- Sidebar resize min/max; narrow window; hide/show sidebar.
- Settings, Inbox, Notes, Automations reachable from the bottom bar; `⌘,` and `⌘K` still work.
- Regressions: everything the old ProjectRail + Sidebar could do is still reachable.
