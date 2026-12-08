#!/usr/bin/env bash
# Sets up AgentDeck on a new Mac from this checkout. Safe to re-run.
#   bash scripts/setup-machine.sh          # never overwrites existing files
#   bash scripts/setup-machine.sh --force  # overwrites, keeping a .pre-agentdeck backup
# Steps an agent can't do (sign-ins, Xcode licence, admin passwords) are
# printed at the end as TODO lines for the human.
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
FORCE=0; [[ "${1:-}" == "--force" ]] && FORCE=1
TODO=()
ok()   { echo "ok    $*"; }
todo() { echo "TODO  $*"; TODO+=("$*"); }

echo "== Tools"
xcode-select -p >/dev/null 2>&1 && ok "Xcode tools" || todo "Install Xcode tools: xcode-select --install (needs the human to click Install)"
command -v brew >/dev/null && ok "Homebrew" || todo 'Install Homebrew: /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" (asks for the admin password)'
if command -v node >/dev/null && [[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]]; then ok "Node $(node -v)"; else todo "Install Node 20+: brew install node"; fi
if rustc -V >/dev/null 2>&1; then ok "Rust $(rustc -V | cut -d' ' -f2)"
elif command -v rustup >/dev/null; then todo "Pick a Rust toolchain: rustup default stable"
else todo "Install Rust: brew install rustup && rustup-init -y && source ~/.cargo/env"; fi
command -v pi >/dev/null && ok "pi $(pi --version)" || todo "Install pi: npm i -g @earendil-works/pi-coding-agent"
command -v claude >/dev/null && ok "Claude Code" || todo "Install Claude Code: curl -fsSL https://claude.ai/install.sh | bash"
command -v codex >/dev/null && ok "Codex" || todo "Install Codex: npm i -g @openai/codex"

echo "== Settings (machine-setup/home -> ~)"
cd "$REPO/machine-setup/home"
while IFS= read -r -d '' rel; do
  rel="${rel#./}"; dest="$HOME/$rel"
  mkdir -p "$(dirname "$dest")"
  if [[ -e "$dest" && $FORCE -eq 0 ]]; then
    if [[ "$rel" == .claude/CLAUDE.md || "$rel" == .codex/AGENTS.md ]] && ! grep -q LOCAL-PATCHES "$dest"; then
      printf '\n' >> "$dest"; sed -n '/^# Local patches/,$p' "$rel" >> "$dest"; ok "added Local patches pointer to ~/$rel"
    else
      echo "keep  ~/$rel (exists; --force to replace)"
    fi
    continue
  fi
  [[ -e "$dest" ]] && cp "$dest" "$dest.pre-agentdeck"
  cp "$rel" "$dest" && ok "~/$rel"
done < <(find . -type f -print0)

# pi loads pi-codex-bridge from this checkout: point it at wherever the repo is.
node -e '
  const fs = require("fs"), path = require("path");
  const file = path.join(process.env.HOME, ".pi/agent/settings.json");
  const s = JSON.parse(fs.readFileSync(file, "utf8"));
  const bridge = path.relative(path.dirname(file), process.argv[1] + "/extras/pi-codex-bridge");
  s.packages = (s.packages || []).map((p) => (p.endsWith("extras/pi-codex-bridge") ? bridge : p));
  fs.writeFileSync(file, JSON.stringify(s, null, 2) + "\n");
' "$REPO" && ok "pi-codex-bridge path -> $REPO/extras/pi-codex-bridge"

echo "== pi packages"
if [[ -d "$HOME/dev/ponytail" ]]; then ok "~/dev/ponytail"
else git clone -q https://github.com/DietrichGebert/ponytail "$HOME/dev/ponytail" && ok "cloned ~/dev/ponytail" || todo "Clone ponytail: git clone https://github.com/DietrichGebert/ponytail ~/dev/ponytail"; fi

echo "== Repo"
cd "$REPO"
git remote get-url upstream >/dev/null 2>&1 || git remote add upstream https://github.com/hardbeat920/monocode
ok "upstream = $(git remote get-url upstream)"
if command -v npm >/dev/null; then npm install --no-fund --no-audit >/dev/null && ok "npm install" || todo "npm install failed: run it and fix the error"; fi
if command -v pi >/dev/null; then node scripts/pi-patches/apply.mjs || todo "pi patches failed: follow docs/LOCAL-PATCHES.md"; fi

echo
if ((${#TODO[@]})); then
  echo "== Not done yet (${#TODO[@]}). Install what's missing, then run this script again:"
  printf '  - %s\n' "${TODO[@]}"
fi
echo "== For the human: sign in to each agent once: pi (then /login), claude, codex."
echo "== Start the app: cd \"$REPO\" && npx tauri dev --config '{\"identifier\":\"com.agentdeck.iterm-dev\",\"productName\":\"AgentDeck iTerm Dev\"}'"
((${#TODO[@]})) && exit 1 || exit 0
