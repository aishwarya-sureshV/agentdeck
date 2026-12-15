//! The command each session's embedded terminal runs, per agent, from the
//! editable `~/.config/agentdeck/agents.json`.

use serde_json::{json, Map, Value};
use std::path::PathBuf;

fn config_path() -> Option<PathBuf> {
    Some(PathBuf::from(crate::dirs_home()?).join(".config/agentdeck/agents.json"))
}

/// `{id}` = the agent's own session id, for `resume`.
fn default_agents() -> Value {
    json!({
        "claude":   { "new": "claude",       "resume": "claude --resume {id}" },
        "codex":    { "new": "codex",        "resume": "codex resume {id}" },
        "cursor":   { "new": "cursor-agent", "resume": "cursor-agent --resume {id}" },
        "opencode": { "new": "opencode",     "resume": "opencode --session {id}" },
        // New pi sessions start on Codex's own harness (extras/pi-codex-bridge); plain pi if Codex isn't set up.
        // A resumed session keeps the model it was saved with.
        "pi":       { "new": "pi --model codex/gpt-6.2-sol || pi", "resume": "pi --session {id}" },
        "grok":     { "new": "grok" },
        "devin":    { "new": "devin" },
        "hermes":   { "new": "hermes --tui", "resume": "hermes --tui --resume {id}" },
        "omp":      { "new": "omp" },
        "fx":       { "new": "fx" }
    })
}

/// The built-in agents with `~/.config/agentdeck/agents.json` laid over them,
/// so an agent added to the defaults later still shows up once installed.
/// The file's entries win; `"new": ""` hides one. Written on first use.
fn agents() -> Map<String, Value> {
    let defaults = default_agents();
    let mut merged = defaults.as_object().cloned().unwrap_or_default();
    let Some(path) = config_path() else { return merged };
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(Value::Object(map)) = serde_json::from_str(&text) {
            merged.extend(map);
        }
    } else if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
        let _ = std::fs::write(&path, serde_json::to_string_pretty(&defaults).unwrap_or_default());
    }
    merged
}

fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

/// The agent command for a session; empty (a plain shell) for an unknown harness.
fn command_line(agents: &Map<String, Value>, harness: &str, id: &str, resume: bool) -> String {
    let agent = agents.get(harness);
    let pick = |key: &str| agent.and_then(|a| a.get(key)).and_then(Value::as_str);
    let template = if resume { pick("resume").or(pick("new")) } else { pick("new") };
    template.map(|t| t.replace("{id}", &shell_quote(id))).unwrap_or_default()
}

#[tauri::command]
pub fn agent_command(harness: String, agent_session_id: String, resume: bool) -> String {
    command_line(&agents(), &harness, &agent_session_id, resume)
}

/// Whether the first word of a command is an executable on the terminal's PATH.
fn on_path(command: &str, path: &str) -> bool {
    use std::os::unix::fs::PermissionsExt;
    let Some(bin) = command.split_whitespace().next() else { return false };
    std::env::split_paths(path).any(|dir| {
        std::fs::metadata(dir.join(bin)).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    })
}

/// Agents from the config whose `new` command is installed, for the picker.
/// Off the main thread: the first call can wait on the login shell (5 s).
#[tauri::command(async)]
pub fn installed_agents() -> Vec<String> {
    let path = crate::harness::gui_search_path();
    agents()
        .into_iter()
        .filter(|(_, agent)| agent.get("new").and_then(Value::as_str).is_some_and(|c| on_path(c, &path)))
        .map(|(name, _)| name)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_command_lines() {
        let agents = default_agents().as_object().cloned().unwrap();
        assert_eq!(command_line(&agents, "claude", "it's", true), r"claude --resume 'it'\''s'");
        assert_eq!(command_line(&agents, "claude", "", false), "claude");
        assert_eq!(command_line(&agents, "pi", "p1", true), "pi --session 'p1'");
        assert_eq!(command_line(&agents, "pi", "", false), "pi --model codex/gpt-6.2-sol || pi");
        assert_eq!(command_line(&agents, "grok", "x", true), "grok");
        assert_eq!(command_line(&agents, "hermes", "h1", true), "hermes --tui --resume 'h1'");
        assert_eq!(command_line(&agents, "nope", "x", false), "");
        assert!(on_path("sh -c x", "/nowhere:/bin"));
        assert!(!on_path("definitely-not-a-binary", "/bin:/usr/bin"));
    }
}
