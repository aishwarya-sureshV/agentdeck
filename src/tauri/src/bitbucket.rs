//! Bitbucket pull requests for the Inbox. Bitbucket Cloud signs in with the
//! Atlassian email + API token pair Jira uses (Basic auth); Data Center signs in
//! with an HTTP access token (Bearer). Results reuse the GitLab shapes so the
//! Inbox renders them through the same components.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::gitlab::{
    diff_counts, encode_path_component, host_without_port, remote_authority_path,
    valid_project_path, write_secret_file, GitlabAssignee, GitlabMrDiff, GitlabMrFile,
    GitlabWorkItem, GitlabWorkItemComment, GitlabWorkItemDetails, GitlabWorkItemThread,
};

const CLOUD_URL: &str = "https://bitbucket.org";
const CLOUD_API: &str = "https://api.bitbucket.org/2.0";
const DEFAULT_LIMIT: u32 = 40;
const HTTP_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_DIFF_BYTES: usize = 2 * 1024 * 1024;
const USER_AGENT: &str = "AgentDeck";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BitbucketStatus {
    pub connected: bool,
    pub url: String,
    pub email: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct BitbucketConfig {
    url: String,
    #[serde(default)]
    email: String,
    token: String,
}

impl BitbucketConfig {
    fn cloud(&self) -> bool {
        self.url == CLOUD_URL
    }
}

#[tauri::command(async)]
pub fn bitbucket_status(app: AppHandle) -> Result<BitbucketStatus, String> {
    Ok(status_for(read_config(&app)?.as_ref()))
}

#[tauri::command]
pub async fn bitbucket_set_config(
    app: AppHandle,
    url: String,
    email: String,
    token: String,
    use_jira: Option<bool>,
) -> Result<BitbucketStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let url = normalize_url(&url)?;
        let (email, token) = if use_jira.unwrap_or(false) {
            crate::jira::jira_credentials(&app)?
                .ok_or_else(|| "Connect Jira first, or enter a token".to_string())?
        } else {
            (email.trim().to_string(), token.trim().to_string())
        };
        if token.is_empty() {
            delete_config(&app)?;
            return Ok(status_for(None));
        }
        let config = BitbucketConfig { url, email, token };
        if config.cloud() {
            if !config.email.contains('@') {
                return Err("Enter the email address of your Atlassian account".into());
            }
            let me = bitbucket_get(&config, "/user")?;
            if str_at(&me, &["uuid"]).is_empty() {
                return Err("Bitbucket did not return the current user".into());
            }
        } else {
            bitbucket_get(&config, "/dashboard/pull-requests?limit=1")?;
        }
        write_config(&app, &config)?;
        Ok(status_for(Some(&config)))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn bitbucket_repo(app: AppHandle, cwd: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let url = read_config(&app)?
            .map(|config| config.url)
            .unwrap_or_else(|| CLOUD_URL.into());
        repo_for(&expand_home(&cwd), &url)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn bitbucket_list_work_items(
    app: AppHandle,
    cwd: String,
    kind: String,
    state: String,
    limit: Option<u32>,
) -> Result<Vec<GitlabWorkItem>, String> {
    if kind != "pr" {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let config = require_config(&app)?;
        let repo = repo_for(&expand_home(&cwd), &config.url)?;
        let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, 50);
        let all = state.trim().eq_ignore_ascii_case("all");
        let path = if config.cloud() {
            let states = if all {
                "state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED"
            } else {
                "state=OPEN"
            };
            format!(
                "/repositories/{}/pullrequests?{states}&sort=-updated_on&pagelen={limit}",
                repo_path(&repo)
            )
        } else {
            let state = if all { "ALL" } else { "OPEN" };
            format!(
                "/{}/pull-requests?state={state}&order=NEWEST&limit={limit}",
                repo_path_dc(&repo)
            )
        };
        let page = bitbucket_get(&config, &path)?;
        Ok(parse_pull_requests(&page, config.cloud(), ""))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Pull requests that involve the signed-in user. Cloud lists the ones they
/// authored; Data Center's dashboard also includes the ones they review.
#[tauri::command]
pub async fn bitbucket_list_todos(
    app: AppHandle,
    kind: String,
    limit: Option<u32>,
) -> Result<Vec<GitlabWorkItem>, String> {
    if kind != "pr" {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let config = require_config(&app)?;
        let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, 50);
        if config.cloud() {
            let me = bitbucket_get(&config, "/user")?;
            let uuid = str_at(&me, &["uuid"]);
            let page = bitbucket_get(
                &config,
                &format!(
                    "/pullrequests/{}?state=OPEN&pagelen={limit}",
                    encode_path_component(&uuid)
                ),
            )?;
            Ok(parse_pull_requests(&page, true, "authored"))
        } else {
            let page = bitbucket_get(
                &config,
                &format!("/dashboard/pull-requests?state=OPEN&order=NEWEST&limit={limit}"),
            )?;
            Ok(parse_pull_requests(&page, false, "review_requested"))
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn bitbucket_work_item_details(
    app: AppHandle,
    repo: String,
    number: i64,
) -> Result<GitlabWorkItemDetails, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = require_config(&app)?;
        let row = bitbucket_get(&config, &pr_path(&config, &repo, number)?)?;
        Ok(parse_details(&row, config.cloud()))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn bitbucket_work_item_thread(
    app: AppHandle,
    repo: String,
    number: i64,
) -> Result<GitlabWorkItemThread, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = require_config(&app)?;
        let base = pr_path(&config, &repo, number)?;
        let row = bitbucket_get(&config, &base)?;
        let details = parse_details(&row, config.cloud());
        let (comments, truncated) = if config.cloud() {
            let page = bitbucket_get(&config, &format!("{base}/comments?pagelen=100"))?;
            (parse_cloud_comments(&page), page.get("next").is_some())
        } else {
            let page = bitbucket_get(&config, &format!("{base}/activities?limit=100"))?;
            (
                parse_dc_comments(&page, &str_at(&row, &["links", "self", "0", "href"])),
                page.get("isLastPage") == Some(&Value::Bool(false)),
            )
        };
        Ok(GitlabWorkItemThread {
            comments,
            truncated,
            review_decision: details.review_decision,
            base_ref_name: details.base_ref_name,
            head_ref_name: details.head_ref_name,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn bitbucket_work_item_comment(
    app: AppHandle,
    repo: String,
    number: i64,
    body: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = require_config(&app)?;
        let body = body.trim();
        if body.is_empty() {
            return Err("Comment cannot be empty".into());
        }
        let base = pr_path(&config, &repo, number)?;
        if config.cloud() {
            let made = bitbucket_post(
                &config,
                &format!("{base}/comments"),
                &json!({ "content": { "raw": body } }),
            )?;
            Ok(str_at(&made, &["links", "html", "href"]))
        } else {
            bitbucket_post(&config, &format!("{base}/comments"), &json!({ "text": body }))?;
            let row = bitbucket_get(&config, &base)?;
            Ok(str_at(&row, &["links", "self", "0", "href"]))
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn bitbucket_pr_diff(
    app: AppHandle,
    repo: String,
    number: i64,
) -> Result<GitlabMrDiff, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = require_config(&app)?;
        let base = pr_path(&config, &repo, number)?;
        let path = if config.cloud() {
            format!("{base}/diff")
        } else {
            format!("{base}.diff")
        };
        Ok(parse_raw_diff(&bitbucket_get_text(&config, &path)?))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn status_for(config: Option<&BitbucketConfig>) -> BitbucketStatus {
    BitbucketStatus {
        connected: config.is_some(),
        url: config
            .map(|config| config.url.clone())
            .unwrap_or_else(|| CLOUD_URL.into()),
        email: config.map(|config| config.email.clone()).unwrap_or_default(),
    }
}

fn pr_path(config: &BitbucketConfig, repo: &str, number: i64) -> Result<String, String> {
    if number <= 0 || !valid_repo(repo) {
        return Err("Invalid Bitbucket pull request".into());
    }
    Ok(if config.cloud() {
        format!("/repositories/{}/pullrequests/{number}", repo_path(repo))
    } else {
        format!("/{}/pull-requests/{number}", repo_path_dc(repo))
    })
}

fn valid_repo(repo: &str) -> bool {
    repo.split('/').count() == 2 && valid_project_path(repo)
}

fn repo_path(repo: &str) -> String {
    repo.split('/')
        .map(encode_path_component)
        .collect::<Vec<_>>()
        .join("/")
}

fn repo_path_dc(repo: &str) -> String {
    let (project, slug) = repo.split_once('/').unwrap_or((repo, ""));
    format!(
        "projects/{}/repos/{}",
        encode_path_component(project),
        encode_path_component(slug)
    )
}

/// Walks `keys` through objects and arrays ("0" indexes an array).
fn str_at(value: &Value, keys: &[&str]) -> String {
    let mut current = value;
    for key in keys {
        current = match key.parse::<usize>() {
            Ok(index) if current.is_array() => &current[index],
            _ => &current[*key],
        };
    }
    match current {
        Value::String(text) => text.trim().to_string(),
        Value::Number(number) => number.to_string(),
        _ => String::new(),
    }
}

fn millis_to_rfc3339(value: &Value) -> String {
    value
        .as_i64()
        .and_then(|ms| time::OffsetDateTime::from_unix_timestamp_nanos(ms as i128 * 1_000_000).ok())
        .and_then(|time| time.format(&time::format_description::well_known::Rfc3339).ok())
        .unwrap_or_default()
}

fn person(user: &Value, cloud: bool) -> GitlabAssignee {
    if cloud {
        GitlabAssignee {
            login: str_at(user, &["display_name"]),
            avatar_url: str_at(user, &["links", "avatar", "href"]),
        }
    } else {
        GitlabAssignee {
            login: str_at(user, &["displayName"]),
            avatar_url: String::new(),
        }
    }
}

fn parse_pull_requests(page: &Value, cloud: bool, reason: &str) -> Vec<GitlabWorkItem> {
    page["values"]
        .as_array()
        .map(|rows| {
            rows.iter()
                .filter_map(|row| parse_pull_request(row, cloud, reason))
                .collect()
        })
        .unwrap_or_default()
}

fn parse_pull_request(row: &Value, cloud: bool, reason: &str) -> Option<GitlabWorkItem> {
    let number = row["id"].as_i64()?;
    let (url, updated_at, repo, reviewers) = if cloud {
        (
            str_at(row, &["links", "html", "href"]),
            str_at(row, &["updated_on"]),
            str_at(row, &["destination", "repository", "full_name"]),
            row["reviewers"].clone(),
        )
    } else {
        let repo = format!(
            "{}/{}",
            str_at(row, &["toRef", "repository", "project", "key"]),
            str_at(row, &["toRef", "repository", "slug"])
        );
        let users = row["reviewers"]
            .as_array()
            .map(|rows| rows.iter().map(|row| row["user"].clone()).collect())
            .unwrap_or_default();
        (
            str_at(row, &["links", "self", "0", "href"]),
            millis_to_rfc3339(&row["updatedDate"]),
            repo,
            Value::Array(users),
        )
    };
    Some(GitlabWorkItem {
        kind: "pr".into(),
        number,
        title: str_at(row, &["title"]),
        url,
        state: str_at(row, &["state"]).to_ascii_lowercase(),
        updated_at,
        labels: Vec::new(),
        assignees: reviewers
            .as_array()
            .map(|rows| rows.iter().map(|user| person(user, cloud)).collect())
            .unwrap_or_default(),
        draft: row["draft"].as_bool().unwrap_or(false),
        repo,
        attention_reason: reason.into(),
    })
}

fn parse_details(row: &Value, cloud: bool) -> GitlabWorkItemDetails {
    let author = if cloud {
        person(&row["author"], true)
    } else {
        person(&row["author"]["user"], false)
    };
    let (body, base, head) = if cloud {
        (
            str_at(row, &["summary", "raw"]),
            str_at(row, &["destination", "branch", "name"]),
            str_at(row, &["source", "branch", "name"]),
        )
    } else {
        (
            str_at(row, &["description"]),
            str_at(row, &["toRef", "displayId"]),
            str_at(row, &["fromRef", "displayId"]),
        )
    };
    GitlabWorkItemDetails {
        body,
        author: author.login,
        author_avatar_url: author.avatar_url,
        base_ref_name: base,
        head_ref_name: head,
        review_decision: review_decision(row, cloud),
    }
}

/// Bitbucket has no single review decision; derive GitHub's from reviewers.
fn review_decision(row: &Value, cloud: bool) -> String {
    let people = if cloud { &row["participants"] } else { &row["reviewers"] };
    let states: Vec<String> = people
        .as_array()
        .map(|rows| {
            rows.iter()
                .map(|row| {
                    if cloud {
                        str_at(row, &["state"]).to_ascii_lowercase()
                    } else {
                        str_at(row, &["status"]).to_ascii_lowercase()
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    if states
        .iter()
        .any(|state| state == "changes_requested" || state == "needs_work")
    {
        "CHANGES_REQUESTED".into()
    } else if states.iter().any(|state| state == "approved") {
        "APPROVED".into()
    } else {
        String::new()
    }
}

fn comment(
    id: String,
    author: GitlabAssignee,
    body: String,
    created_at: String,
    url: String,
    path: String,
    line: Option<i64>,
) -> GitlabWorkItemComment {
    GitlabWorkItemComment {
        thread_id: id.clone(),
        id,
        kind: if path.is_empty() { "comment" } else { "review_comment" }.into(),
        author: author.login,
        author_avatar_url: author.avatar_url,
        body,
        created_at,
        url,
        state: String::new(),
        path,
        line,
        resolved: false,
        replies: Vec::new(),
    }
}

/// Cloud returns a flat page with `parent` links; replies nest under their root.
fn parse_cloud_comments(page: &Value) -> Vec<GitlabWorkItemComment> {
    let rows: Vec<&Value> = page["values"]
        .as_array()
        .map(|rows| {
            rows.iter()
                .filter(|row| !row["deleted"].as_bool().unwrap_or(false))
                .collect()
        })
        .unwrap_or_default();
    let parent_of = |row: &Value| row["parent"]["id"].as_i64();
    let root_of = |mut id: i64| {
        for _ in 0..rows.len() {
            match rows
                .iter()
                .find(|row| row["id"].as_i64() == Some(id))
                .and_then(|row| parent_of(row))
            {
                Some(parent) => id = parent,
                None => break,
            }
        }
        id
    };
    let mut roots: Vec<GitlabWorkItemComment> = Vec::new();
    let mut replies: Vec<(i64, GitlabWorkItemComment)> = Vec::new();
    for row in &rows {
        let Some(id) = row["id"].as_i64() else { continue };
        let line = row["inline"]["to"]
            .as_i64()
            .or_else(|| row["inline"]["from"].as_i64());
        let item = comment(
            id.to_string(),
            person(&row["user"], true),
            str_at(row, &["content", "raw"]),
            str_at(row, &["created_on"]),
            str_at(row, &["links", "html", "href"]),
            str_at(row, &["inline", "path"]),
            line,
        );
        match parent_of(row) {
            Some(_) => replies.push((root_of(id), item)),
            None => roots.push(item),
        }
    }
    for (root, mut reply) in replies {
        if let Some(parent) = roots.iter_mut().find(|item| item.id == root.to_string()) {
            reply.thread_id = parent.id.clone();
            parent.replies.push(reply);
        }
    }
    roots.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    roots
}

/// Data Center returns comments inside the activity feed, newest first, with
/// replies already nested under `comments`.
fn parse_dc_comments(page: &Value, pr_url: &str) -> Vec<GitlabWorkItemComment> {
    fn convert(row: &Value, path: &str, line: Option<i64>, pr_url: &str, root: &str) -> GitlabWorkItemComment {
        let id = str_at(row, &["id"]);
        let mut item = comment(
            id.clone(),
            person(&row["author"], false),
            str_at(row, &["text"]),
            millis_to_rfc3339(&row["createdDate"]),
            format!("{pr_url}?commentId={id}"),
            path.into(),
            line,
        );
        if !root.is_empty() {
            item.thread_id = root.into();
        }
        let root = if root.is_empty() { id } else { root.to_string() };
        let mut replies = Vec::new();
        for child in row["comments"].as_array().into_iter().flatten() {
            let reply = convert(child, path, line, pr_url, &root);
            replies.push(GitlabWorkItemComment { replies: Vec::new(), ..reply.clone() });
            replies.extend(reply.replies);
        }
        item.replies = replies;
        item
    }
    let mut roots: Vec<GitlabWorkItemComment> = page["values"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|row| str_at(row, &["action"]) == "COMMENTED")
        .filter(|row| row["comment"].is_object())
        .map(|row| {
            let anchor = &row["commentAnchor"];
            convert(
                &row["comment"],
                &str_at(anchor, &["path"]),
                anchor["line"].as_i64(),
                pr_url,
                "",
            )
        })
        .collect();
    roots.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    roots
}

fn parse_raw_diff(raw: &str) -> GitlabMrDiff {
    let truncated = raw.len() > MAX_DIFF_BYTES;
    let mut end = raw.len().min(MAX_DIFF_BYTES);
    while !raw.is_char_boundary(end) {
        end -= 1;
    }
    let patch = &raw[..end];
    let mut files = Vec::new();
    for block in patch.split("\ndiff --git ").filter(|block| !block.trim().is_empty()) {
        let header = block.trim_start_matches("diff --git ").lines().next().unwrap_or("");
        let path = block
            .lines()
            .find_map(|line| line.strip_prefix("+++ b/"))
            .or_else(|| header.rsplit_once(" b/").map(|(_, path)| path))
            .or_else(|| block.lines().find_map(|line| line.strip_prefix("--- a/")))
            .unwrap_or("")
            .trim()
            .to_string();
        if path.is_empty() {
            continue;
        }
        let (additions, deletions) = diff_counts(block);
        files.push(GitlabMrFile { path, additions, deletions });
    }
    GitlabMrDiff {
        additions: files.iter().map(|file| file.additions).sum(),
        deletions: files.iter().map(|file| file.deletions).sum(),
        files,
        patch: patch.to_string(),
        truncated,
    }
}

fn normalize_url(raw: &str) -> Result<String, String> {
    let raw = raw.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Ok(CLOUD_URL.into());
    }
    let value = if raw.contains("://") {
        raw.to_string()
    } else {
        format!("https://{raw}")
    };
    let Some(rest) = value
        .strip_prefix("https://")
        .or_else(|| value.strip_prefix("http://"))
    else {
        return Err("Bitbucket URL must use HTTP or HTTPS".into());
    };
    if rest.is_empty()
        || rest.contains(['@', '?', '#', '\\'])
        || rest.chars().any(char::is_whitespace)
        || rest.split('/').any(|part| part == "." || part == "..")
    {
        return Err("Bitbucket URL is invalid".into());
    }
    let host = host_without_port(rest.split('/').next().unwrap_or(""));
    if host == "bitbucket.org" || host == "www.bitbucket.org" || host == "api.bitbucket.org" {
        return Ok(CLOUD_URL.into());
    }
    let value = value.strip_suffix("/rest/api/1.0").unwrap_or(&value);
    Ok(value.to_string())
}

fn repo_for(root: &Path, url: &str) -> Result<String, String> {
    let mut cmd = Command::new("git");
    crate::hide_window_console(&mut cmd);
    let output = cmd
        .args(["config", "--get-regexp", r"^remote\..*\.url$"])
        .current_dir(root)
        .output()
        .map_err(|_| "Could not run git".to_string())?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut matches: Vec<(bool, String)> = stdout
        .lines()
        .filter_map(|line| {
            let (name, remote) = line.split_once(char::is_whitespace)?;
            Some((name == "remote.origin.url", repo_from_remote(remote, url)?))
        })
        .collect();
    matches.sort_by_key(|(origin, _)| !origin);
    matches
        .into_iter()
        .next()
        .map(|(_, repo)| repo)
        .ok_or_else(|| "No Bitbucket remote matches the configured host".to_string())
}

/// `workspace/repo` on Cloud, `PROJECT/repo` on Data Center (from either the
/// `/scm/` HTTPS path or the `:7999` SSH path).
fn repo_from_remote(remote: &str, url: &str) -> Option<String> {
    let (authority, path) = remote_authority_path(remote.trim())?;
    let configured = url.split_once("://").map(|(_, rest)| rest).unwrap_or(url);
    let (configured_host, context) = configured.split_once('/').unwrap_or((configured, ""));
    if host_without_port(&authority) != host_without_port(configured_host) {
        return None;
    }
    let mut path = path.trim_matches('/');
    let context = context.trim_matches('/');
    if !context.is_empty() {
        path = path.strip_prefix(context).unwrap_or(path).trim_start_matches('/');
    }
    let path = path.strip_prefix("scm/").unwrap_or(path);
    let path = path.strip_suffix(".git").unwrap_or(path);
    valid_repo(path).then(|| path.to_string())
}

fn api_url(config: &BitbucketConfig, path: &str) -> String {
    if config.cloud() {
        format!("{CLOUD_API}{path}")
    } else {
        format!("{}/rest/api/1.0{path}", config.url)
    }
}

fn authorization(config: &BitbucketConfig) -> String {
    if config.cloud() {
        let pair = format!("{}:{}", config.email, config.token);
        format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(pair))
    } else {
        format!("Bearer {}", config.token)
    }
}

fn request(config: &BitbucketConfig, method: &str, path: &str, redirects: u32) -> ureq::Request {
    ureq::AgentBuilder::new()
        .timeout(HTTP_TIMEOUT)
        .redirects(redirects)
        .build()
        .request(method, &api_url(config, path))
        .set("Authorization", &authorization(config))
        .set("User-Agent", USER_AGENT)
}

fn bitbucket_get(config: &BitbucketConfig, path: &str) -> Result<Value, String> {
    let body = read_response(request(config, "GET", path, 0).set("Accept", "application/json").call())?;
    serde_json::from_str(&body).map_err(|_| "Bitbucket returned invalid JSON".to_string())
}

/// Cloud answers `/diff` with a redirect on the same API host.
fn bitbucket_get_text(config: &BitbucketConfig, path: &str) -> Result<String, String> {
    read_response(request(config, "GET", path, 3).call())
}

fn bitbucket_post(config: &BitbucketConfig, path: &str, body: &Value) -> Result<Value, String> {
    let body = read_response(
        request(config, "POST", path, 0)
            .set("Accept", "application/json")
            .set("Content-Type", "application/json")
            .send_string(&body.to_string()),
    )?;
    Ok(serde_json::from_str(&body).unwrap_or(Value::Null))
}

fn read_response(result: Result<ureq::Response, ureq::Error>) -> Result<String, String> {
    match result {
        Ok(response) => response
            .into_string()
            .map_err(|_| "Bitbucket returned an unreadable response".to_string()),
        Err(ureq::Error::Status(status, response)) => Err(http_error(
            status,
            &response.into_string().unwrap_or_default(),
        )),
        Err(_) => Err("Could not reach Bitbucket".into()),
    }
}

fn http_error(status: u16, body: &str) -> String {
    match status {
        401 => "Bitbucket rejected the email or API token".into(),
        403 => "The Bitbucket token lacks permission for this repository".into(),
        429 => "Bitbucket rate limit reached. Try again in a minute".into(),
        _ => serde_json::from_str::<Value>(body)
            .ok()
            .map(|value| {
                let cloud = str_at(&value, &["error", "message"]);
                if cloud.is_empty() {
                    str_at(&value, &["errors", "0", "message"])
                } else {
                    cloud
                }
            })
            .filter(|message| !message.is_empty())
            .unwrap_or_else(|| format!("Bitbucket request failed ({status})")),
    }
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("bitbucket-config.json"))
}

fn read_config(app: &AppHandle) -> Result<Option<BitbucketConfig>, String> {
    match fs::read_to_string(config_path(app)?) {
        Ok(raw) => {
            let config: BitbucketConfig = serde_json::from_str(&raw)
                .map_err(|_| "Bitbucket settings are invalid".to_string())?;
            Ok((!config.token.trim().is_empty()).then_some(config))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn require_config(app: &AppHandle) -> Result<BitbucketConfig, String> {
    read_config(app)?.ok_or_else(|| "Connect Bitbucket in Settings".to_string())
}

fn write_config(app: &AppHandle, config: &BitbucketConfig) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let value = serde_json::to_string(config).map_err(|error| error.to_string())?;
    write_secret_file(&path, &value)
}

fn delete_config(app: &AppHandle) -> Result<(), String> {
    match fs::remove_file(config_path(app)?) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn expand_home(input: &str) -> PathBuf {
    match input.strip_prefix("~/").or(if input == "~" { Some("") } else { None }) {
        Some(rest) => crate::dirs_home()
            .map(|home| PathBuf::from(home).join(rest))
            .unwrap_or_else(|| PathBuf::from(input)),
        None => PathBuf::from(input),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls_normalize_to_cloud_or_data_center() {
        assert_eq!(normalize_url("").unwrap(), CLOUD_URL);
        assert_eq!(normalize_url("bitbucket.org/").unwrap(), CLOUD_URL);
        assert_eq!(
            normalize_url("https://git.acme.io/bb/rest/api/1.0").unwrap(),
            "https://git.acme.io/bb"
        );
        assert!(normalize_url("ftp://x").is_err());
        assert!(normalize_url("https://a@b").is_err());
    }

    #[test]
    fn remotes_resolve_cloud_and_data_center_repos() {
        assert_eq!(
            repo_from_remote("git@bitbucket.org:acme/web.git", CLOUD_URL).as_deref(),
            Some("acme/web")
        );
        assert_eq!(
            repo_from_remote("https://ada@bitbucket.org/acme/web.git", CLOUD_URL).as_deref(),
            Some("acme/web")
        );
        let dc = "https://git.acme.io/bb";
        assert_eq!(
            repo_from_remote("https://git.acme.io/bb/scm/PROJ/web.git", dc).as_deref(),
            Some("PROJ/web")
        );
        assert_eq!(
            repo_from_remote("ssh://git@git.acme.io:7999/proj/web.git", dc).as_deref(),
            Some("proj/web")
        );
        assert_eq!(repo_from_remote("git@github.com:acme/web.git", CLOUD_URL), None);
    }

    #[test]
    fn pull_requests_parse_from_cloud_and_data_center() {
        let cloud = json!({ "values": [{
            "id": 7, "title": "Fix", "state": "OPEN", "updated_on": "2026-12-01T00:00:00Z",
            "links": { "html": { "href": "https://bitbucket.org/acme/web/pull-requests/7" } },
            "destination": { "repository": { "full_name": "acme/web" }, "branch": { "name": "main" } },
            "reviewers": [{ "display_name": "Ada", "links": { "avatar": { "href": "a.png" } } }],
            "participants": [{ "state": "approved" }]
        }]});
        let items = parse_pull_requests(&cloud, true, "");
        assert_eq!(items[0].repo, "acme/web");
        assert_eq!(items[0].state, "open");
        assert_eq!(items[0].assignees[0].login, "Ada");
        assert_eq!(review_decision(&cloud["values"][0], true), "APPROVED");

        let dc = json!({ "values": [{
            "id": 3, "title": "Feat", "state": "MERGED", "updatedDate": 1764547200000_i64,
            "links": { "self": [{ "href": "https://git.acme.io/projects/P/repos/web/pull-requests/3" }] },
            "toRef": { "displayId": "main", "repository": { "slug": "web", "project": { "key": "P" } } },
            "reviewers": [{ "user": { "displayName": "Bo" }, "status": "NEEDS_WORK" }]
        }]});
        let items = parse_pull_requests(&dc, false, "review_requested");
        assert_eq!(items[0].repo, "P/web");
        assert_eq!(items[0].state, "merged");
        assert!(items[0].updated_at.starts_with("2025-12-01"));
        assert_eq!(review_decision(&dc["values"][0], false), "CHANGES_REQUESTED");
    }

    #[test]
    fn cloud_replies_nest_under_their_root_comment() {
        let page = json!({ "values": [
            { "id": 1, "content": { "raw": "root" }, "user": { "display_name": "A" }, "created_on": "1" },
            { "id": 2, "content": { "raw": "reply" }, "user": { "display_name": "B" }, "created_on": "2", "parent": { "id": 1 } },
            { "id": 3, "content": { "raw": "deep" }, "user": { "display_name": "C" }, "created_on": "3", "parent": { "id": 2 } },
            { "id": 4, "content": { "raw": "gone" }, "deleted": true, "created_on": "4" }
        ]});
        let comments = parse_cloud_comments(&page);
        assert_eq!(comments.len(), 1);
        assert_eq!(comments[0].replies.len(), 2);
        assert_eq!(comments[0].replies[1].thread_id, "1");
    }

    #[test]
    fn raw_diff_counts_lines_per_file() {
        let raw = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n-x\n+y\n+z\ndiff --git a/gone.ts b/gone.ts\n--- a/gone.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-q\n";
        let diff = parse_raw_diff(raw);
        assert_eq!(diff.files.len(), 2);
        assert_eq!((diff.files[0].additions, diff.files[0].deletions), (2, 1));
        assert_eq!(diff.files[1].path, "gone.ts");
        assert_eq!((diff.additions, diff.deletions), (2, 2));
    }
}
