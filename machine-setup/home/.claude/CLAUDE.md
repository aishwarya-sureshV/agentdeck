# graphify
- **graphify** (`~/.claude/skills/graphify/SKILL.md`) - any input to knowledge graph. Trigger: `/graphify`
When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

# Token-efficient coding workflow

For implementation and debugging tasks:

- Start from the repository root. If the repository is unknown, locate it with one targeted search.
- Before editing, inspect git status and the existing diff. Preserve unrelated user changes.
- Search for all relevant symbols in one pass, then read only the required file ranges.
- Batch independent searches and reads when possible.
- Prefer bounded output; avoid full-file reads when targeted ranges are sufficient.
- Consolidate edits by file instead of alternating between small reads and edits.
- Do not reread unchanged sections after every edit. Inspect the final diff once after editing.
- Run the smallest relevant checks first, then build or run broader tests only when justified.
- Before starting a server, check whether the required port or application is already running; inspect project scripts and configured ports before launching previews.
- Reuse an existing healthy server. Do not create or modify launch configuration merely to preview a change, and do not create persistent launch configuration solely for temporary verification.
- For routine browser verification, batch DOM/state checks into one script and take one final screenshot. Use additional screenshots only to investigate an observed failure.
- Ask one concise clarification only when different answers would materially change the implementation. Otherwise state the reasonable assumption and proceed.
- Do not expand into configuration or unrelated files without a clear requirement.
- Stop when the requested acceptance criteria pass and the scoped final diff has been reviewed.
- If a routine localized task is approaching 25 tool calls, reassess the approach before continuing.

## Cost discipline

- Cost = API calls x context size. Every call resends the whole conversation, so the
  same tool call costs ~2.5x at the end of a session as at the start. Front-load the
  expensive stuff; do verification early or in a subagent.
- Browser verification is the single most expensive phase of a UI task. Use
  browser_batch: a click-then-screenshot sequence is ONE call, not two. One
  accessibility dump per verification pass, never per interaction. Verify all
  changes in one pass at the end, not after each change.
- If cwd is not the target repo, stop and say so. Never search the filesystem for
  the project; ask for the path. (Wrong cwd also means this file is not loaded.)
- If the working tree is dirty with unrelated changes, say so before starting a
  multi-file feature. On a dirty tree, revert costs ~13 edits instead of one
  `git checkout`.
- Reverting: prefer `git checkout -- <files>` / `git stash`. Hand-revert only when
  the tree has unrelated uncommitted work, and say why.
- Prefer `grep -n` / `sed -n 'A,Bp'` over reading a file repeatedly in slices. If a
  file needs a 4th read, read it once in full instead.

## Multi-part requests

- When a request bundles 3+ independent changes, list them back as a numbered
  checklist and confirm scope BEFORE exploring. A run-on sentence of features is
  not a "bug fix".
- Splitting one task across sessions only divides the transcript-growth term, not
  the fixed per-call baseline (~56k), and each new session re-pays recon. It is
  worth ~20% above ~120 calls and is NET NEGATIVE below ~70. Do not split a task
  that fits in one focused session.

## Delegation

- Do not delegate localized *edits* affecting only a few known files — handle those directly.
- DO delegate browser/UI verification and wide searches. A subagent runs in its own
  context window, so a 40-call click-and-screenshot pass costs ~55k per call there
  instead of ~140k here, and its screenshots never enter this session's context.
- After receiving a subagent report, do not repeat its searches unless the exact source is required for editing.
- When delegation is used, the subagent must return only:
  - relevant files
  - exact symbols and line ranges
  - existing mode/session APIs
  - any risks from current uncommitted changes
  Maximum 500 words. Do not explain unrelated architecture to the root agent.

# Local patches
- After updating pi, pi extensions or agentdeck, reapply local patches: follow `~/Documents/agentdeck/docs/LOCAL-PATCHES.md` (runs `node ~/Documents/agentdeck/scripts/pi-patches/apply.mjs`).
