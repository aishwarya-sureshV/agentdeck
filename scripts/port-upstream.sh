#!/usr/bin/env bash
# Ports MonoCode (upstream) commits into AgentDeck one at a time, translating
# the fork's renames: src-tauri -> src/tauri, monocode -> agentdeck. Commits
# for the deleted native GPUI app are skipped. Stops on the first conflict.
# Usage: bash scripts/port-upstream.sh   (resume after fixing: git am --continue,
# then rerun; the script records each ported commit in scripts/UPSTREAM_PORTED)
set -euo pipefail
cd "$(dirname "$0")/.."
git remote get-url upstream >/dev/null 2>&1 ||
  git remote add upstream https://github.com/hardbeat920/monocode.git
git fetch -q upstream
last=$(cat scripts/UPSTREAM_PORTED)
for sha in $(git rev-list --reverse --no-merges "$last"..upstream/main); do
  echo "== $(git log --oneline -1 "$sha")"
  git format-patch -1 --stdout "$sha" |
    perl -p -e 's{src-tauri}{src/tauri}g' |
    perl -p scripts/upstream-rename.pl |
    git am -3 --exclude='crates/agentdeck-core/*' --exclude='crates/agentdeck-gpui/*' \
      --exclude='vendor/gpui-pre*' --exclude='docs/native/*' \
      --exclude='scripts/*native*' --exclude='.github/workflows/native*' \
      --exclude='CHANGELOG.md'
  echo "$sha" > scripts/UPSTREAM_PORTED
  git commit -q --amend --no-edit scripts/UPSTREAM_PORTED
done
echo "Up to date with upstream/main."
