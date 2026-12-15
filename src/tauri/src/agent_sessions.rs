//! Agent CLI sessions on disk for one project folder, so sessions started in
//! any terminal show up in the sidebar.
//!
//! - claude: `~/.claude/projects/<cwd, non-alnum → ->/<id>.jsonl`
//! - codex:  `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`, cwd in `session_meta`
//! - pi:     `~/.pi/agent/sessions/--<cwd, / → ->--/*.jsonl`, cwd in the `session` header

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    harness: &'static str,
    id: String,
    title: Option<String>,
    created_at: u64,
    updated_at: u64,
}

/// The `clientInfo.name` pi's Codex harness gives `codex app-server`.
const PI_CODEX_BRIDGE: &str = "pi-codex-bridge";

/// What one transcript says about itself; `None` = not a session for us.
#[derive(Clone)]
struct Parsed {
    id: String,
    cwd: Option<String>,
    title: Option<String>,
}

/// Parsed files by path, reused while the mtime is unchanged.
static CACHE: Mutex<Option<HashMap<PathBuf, (SystemTime, Option<Parsed>)>>> = Mutex::new(None);

fn text_of(content: &Value, kind: &str) -> Option<String> {
    match content {
        Value::String(text) => Some(text.clone()),
        Value::Array(parts) => parts
            .iter()
            .find(|p| p.get("type").and_then(Value::as_str) == Some(kind))?
            .get("text")?
            .as_str()
            .map(str::to_string),
        _ => None,
    }
}

/// A prompt the user typed, not an injected context block.
fn real_prompt(text: String) -> Option<String> {
    let text = text.trim();
    let injected = text.starts_with('<') || text.starts_with("# AGENTS.md");
    (!text.is_empty() && !injected).then(|| text.chars().take(80).collect())
}

fn claude_prompt(v: &Value) -> Option<String> {
    if v.get("type")?.as_str()? != "user" || v.get("isMeta") == Some(&Value::Bool(true)) {
        return None;
    }
    real_prompt(text_of(v.get("message")?.get("content")?, "text")?)
}

fn codex_prompt(v: &Value) -> Option<String> {
    let p = v.get("payload")?;
    if v.get("type")?.as_str()? != "response_item"
        || p.get("type")?.as_str()? != "message"
        || p.get("role")?.as_str()? != "user"
    {
        return None;
    }
    real_prompt(text_of(p.get("content")?, "input_text")?)
}

fn pi_prompt(v: &Value) -> Option<String> {
    let m = v.get("message")?;
    if v.get("type")?.as_str()? != "message" || m.get("role")?.as_str()? != "user" {
        return None;
    }
    real_prompt(text_of(m.get("content")?, "text")?)
}

fn parse(harness: &str, path: &Path) -> Option<Parsed> {
    let file = std::fs::File::open(path).ok()?;
    // ponytail: first 400 lines only; a prompt later than that lists untitled.
    let mut lines = BufReader::new(file)
        .lines()
        .take(400)
        .map_while(Result::ok)
        .filter_map(|line| serde_json::from_str::<Value>(&line).ok());
    let (id, cwd) = match harness {
        "claude" => (path.file_stem()?.to_str()?.to_string(), None),
        "codex" => {
            let head = lines.next()?;
            let meta = head.get("payload")?;
            // pi's Codex harness (extras/pi-codex-bridge) runs its turns as Codex
            // threads; they are pi sessions already, so they are not listed twice.
            if meta.get("originator").and_then(Value::as_str) == Some(PI_CODEX_BRIDGE) {
                return None;
            }
            (meta.get("id")?.as_str()?.to_string(), meta.get("cwd")?.as_str().map(str::to_string))
        }
        _ => {
            let head = lines.next()?;
            if head.get("type")?.as_str()? != "session" {
                return None;
            }
            (head.get("id")?.as_str()?.to_string(), head.get("cwd")?.as_str().map(str::to_string))
        }
    };
    let prompt = match harness {
        "claude" => claude_prompt,
        "codex" => codex_prompt,
        _ => pi_prompt,
    };
    let title = lines.find_map(|v| prompt(&v));
    Some(Parsed { id, cwd, title })
}

fn jsonl_files(dir: &Path, recursive: bool, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if recursive && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            jsonl_files(&path, true, out);
        } else if path.extension().is_some_and(|e| e == "jsonl") {
            out.push(path);
        }
    }
}

fn millis(time: std::io::Result<SystemTime>) -> u64 {
    time.ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

fn list(home: &Path, cwds: &[String]) -> Vec<Vec<AgentSession>> {
    // Codex stores every project in one tree. Walk it once per sidebar refresh.
    let mut sources = vec![("codex", home.join(".codex/sessions"), None)];
    let mut projects = HashMap::new();
    for (index, path) in cwds.iter().enumerate() {
        let cwd = path.trim_end_matches('/');
        projects.insert(cwd, index);
        let claude_dir: String = cwd.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
        let pi_dir = format!("--{}--", cwd.trim_start_matches('/').replace('/', "-"));
        sources.push(("claude", home.join(".claude/projects").join(claude_dir), Some(index)));
        sources.push(("pi", home.join(".pi/agent/sessions").join(pi_dir), Some(index)));
    }
    let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let cache = guard.get_or_insert_with(HashMap::new);
    let scanned: Vec<PathBuf> = sources.iter().map(|(_, dir, _)| dir.clone()).collect();
    let mut found = vec![Vec::new(); cwds.len()];
    let mut seen = std::collections::HashSet::new();
    for (harness, dir, project) in sources {
        let mut files = Vec::new();
        jsonl_files(&dir, project.is_none(), &mut files);
        for path in files {
            let Ok(meta) = std::fs::metadata(&path) else { continue };
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            seen.insert(path.clone());
            let entry = cache.entry(path.clone()).or_insert_with(|| (modified, parse(harness, &path)));
            if entry.0 != modified {
                *entry = (modified, parse(harness, &path));
            }
            let Some(parsed) = &entry.1 else { continue };
            let cwd = parsed.cwd.as_deref().map(|c| c.trim_end_matches('/'));
            let targets = match (project, cwd) {
                (None, Some(cwd)) => {
                    let Some(&i) = projects.get(cwd) else { continue };
                    &mut found[i..=i]
                }
                (Some(i), Some(cwd)) if cwd != cwds[i].trim_end_matches('/') => continue,
                (Some(i), _) => &mut found[i..=i],
                (None, None) => &mut found[..],
            };
            for rows in targets {
                rows.push(AgentSession {
                    harness,
                    id: parsed.id.clone(),
                    title: parsed.title.clone(),
                    created_at: millis(meta.created()),
                    updated_at: millis(meta.modified()),
                });
            }
        }
    }
    // Files deleted since the last scan leave the cache; it tracks what is on
    // disk under the scanned folders, not every file ever seen. Entries for
    // other projects' Claude/pi folders survive until their next scan.
    cache.retain(|path, _| seen.contains(path) || !scanned.iter().any(|dir| path.starts_with(dir)));
    found
}

/// Off the main thread: it walks every Codex day folder and stats each file.
#[tauri::command(async)]
pub fn agent_sessions(cwds: Vec<String>) -> Vec<Vec<AgentSession>> {
    match crate::dirs_home() {
        Some(home) => list(Path::new(&home), &cwds),
        None => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: PathBuf, lines: &[&str]) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, lines.join("\n")).unwrap();
    }

    #[test]
    fn finds_each_agents_sessions_for_the_project_only() {
        let home = std::env::temp_dir().join(format!("agentdeck-agents-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        write(
            home.join(".claude/projects/-w-my-app/c1.jsonl"),
            &[
                r#"{"type":"user","isMeta":true,"message":{"content":"meta"}}"#,
                r#"{"type":"user","message":{"content":"<command-name>/x</command-name>"}}"#,
                r#"{"type":"user","message":{"content":[{"type":"text","text":"fix claude"}]}}"#,
            ],
        );
        write(
            home.join(".codex/sessions/2026/12/04/rollout-a.jsonl"),
            &[
                r#"{"type":"session_meta","payload":{"id":"x1","cwd":"/w/my.app"}}"#,
                r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>"}]}}"#,
                r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"fix codex"}]}}"#,
            ],
        );
        // pi's Codex harness: a pi session already, so not listed as codex.
        write(
            home.join(".codex/sessions/2026/12/04/rollout-pi.jsonl"),
            &[
                r#"{"type":"session_meta","payload":{"id":"bridge","cwd":"/w/my.app","originator":"pi-codex-bridge"}}"#,
                r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"via pi"}]}}"#,
            ],
        );
        write(
            home.join(".codex/sessions/2026/12/04/rollout-b.jsonl"),
            &[r#"{"type":"session_meta","payload":{"id":"other","cwd":"/elsewhere"}}"#],
        );
        write(
            home.join(".pi/agent/sessions/--w-my.app--/t_p1.jsonl"),
            &[
                r#"{"type":"session","id":"p1","cwd":"/w/my.app"}"#,
                r#"{"type":"message","message":{"role":"user","content":[{"type":"text","text":"fix pi"}]}}"#,
            ],
        );
        let mut batch = list(&home, &["/w/my.app/".into(), "/elsewhere".into()]);
        let other = batch.pop().unwrap();
        assert_eq!(other.len(), 1);
        assert_eq!(other[0].id, "other");
        let mut got: Vec<_> = batch.pop().unwrap()
            .into_iter()
            .map(|s| (s.harness, s.id, s.title.unwrap_or_default()))
            .collect();
        got.sort();
        assert_eq!(
            got,
            vec![
                ("claude", "c1".into(), "fix claude".into()),
                ("codex", "x1".into(), "fix codex".into()),
                ("pi", "p1".into(), "fix pi".into()),
            ]
        );
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn smoke_this_machine() {
        if let Some(home) = crate::dirs_home() {
            for s in list(Path::new(&home), std::slice::from_ref(&home)).into_iter().flatten() {
                eprintln!("{} {} {:?}", s.harness, s.id, s.title);
            }
        }
    }
}
