import { invoke } from "@tauri-apps/api/core";
import { recordInboxSelfActivity } from "./inboxSelfActivity";
import { normalizeProjectPath } from "../../projects/model/recents";
import type {
  GitlabKind,
  GitlabMrDiff,
  GitlabWorkItem,
  GitlabWorkItemDetails,
  GitlabWorkItemThread,
} from "./gitlab";

// Bitbucket answers in the GitLab shapes (see src/tauri/src/bitbucket.rs), so
// the Inbox renders both through the same components. Pull requests only.

export type BitbucketStatus = {
  connected: boolean;
  url: string;
  email: string;
};

export const BITBUCKET_CLOUD_URL = "https://bitbucket.org";
export const BITBUCKET_CHANGE_EVENT = "agentdeck:bitbucket-change";

const repoByPath = new Map<string, string>();
const detailsByKey = new Map<string, GitlabWorkItemDetails>();
const threadByKey = new Map<string, GitlabWorkItemThread>();
const diffByKey = new Map<string, GitlabMrDiff>();
const inflight = new Map<string, Promise<unknown>>();

function itemKey(repo: string, number: number): string {
  return `${repo.trim().toLowerCase()}:${number}`;
}

/** One request per item at a time; `store` keeps the answer for peeks. */
function once<T>(
  store: Map<string, T>,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const id = `${store === detailsByKey ? "details" : store === threadByKey ? "thread" : "diff"}:${key}`;
  const pending = inflight.get(id) as Promise<T> | undefined;
  if (pending) return pending;
  const next = load()
    .then((value) => {
      store.set(key, value);
      return value;
    })
    .finally(() => {
      if (inflight.get(id) === next) inflight.delete(id);
    });
  inflight.set(id, next);
  return next;
}

export function clearBitbucketCache() {
  repoByPath.clear();
  detailsByKey.clear();
  threadByKey.clear();
  diffByKey.clear();
  inflight.clear();
}

export function bitbucketConnected(): Promise<BitbucketStatus> {
  return invoke<BitbucketStatus>("bitbucket_status");
}

export async function saveBitbucketConfig(config: {
  url: string;
  email: string;
  token: string;
  useJira?: boolean;
}): Promise<BitbucketStatus> {
  const status = await invoke<BitbucketStatus>("bitbucket_set_config", {
    url: config.url.trim(),
    email: config.email.trim(),
    token: config.token.trim(),
    useJira: config.useJira ?? false,
  });
  clearBitbucketCache();
  notifyBitbucketChange();
  return status;
}

export function disconnectBitbucket(url: string): Promise<BitbucketStatus> {
  return saveBitbucketConfig({ url, email: "", token: "" });
}

export async function bitbucketRepo(cwd: string): Promise<string> {
  const key = normalizeProjectPath(cwd);
  const cached = repoByPath.get(key);
  if (cached !== undefined) return cached;
  const repo = await invoke<string>("bitbucket_repo", { cwd });
  repoByPath.set(key, repo);
  return repo;
}

export function listBitbucketWorkItems(
  cwd: string,
  query: {
    kind: GitlabKind;
    assignedToMe: boolean;
    state: "open" | "all";
    limit?: number;
  },
): Promise<GitlabWorkItem[]> {
  // assignedToMe is always false here; "mine" goes through listBitbucketTodos.
  return invoke<GitlabWorkItem[]>("bitbucket_list_work_items", {
    cwd,
    kind: query.kind,
    assignedToMe: query.assignedToMe,
    state: query.state,
    limit: query.limit,
  });
}

export function listBitbucketTodos(query: {
  kind: GitlabKind;
  limit?: number;
}): Promise<GitlabWorkItem[]> {
  return invoke<GitlabWorkItem[]>("bitbucket_list_todos", query);
}

export function peekBitbucketWorkItemDetails(repo: string, number: number) {
  return detailsByKey.get(itemKey(repo, number)) ?? null;
}

export function bitbucketWorkItemDetails(repo: string, number: number) {
  return once(detailsByKey, itemKey(repo, number), () =>
    invoke<GitlabWorkItemDetails>("bitbucket_work_item_details", {
      repo,
      number,
    }),
  );
}

export function peekBitbucketWorkItemThread(repo: string, number: number) {
  return threadByKey.get(itemKey(repo, number)) ?? null;
}

export function bitbucketWorkItemThread(
  repo: string,
  number: number,
  options?: { force?: boolean },
): Promise<GitlabWorkItemThread> {
  const key = itemKey(repo, number);
  if (options?.force) {
    threadByKey.delete(key);
    inflight.delete(`thread:${key}`);
  }
  return once(threadByKey, key, () =>
    invoke<GitlabWorkItemThread>("bitbucket_work_item_thread", {
      repo,
      number,
    }),
  );
}

export async function bitbucketWorkItemComment(
  repo: string,
  number: number,
  body: string,
): Promise<string> {
  const url = await invoke<string>("bitbucket_work_item_comment", {
    repo,
    number,
    body: body.trim(),
  });
  const key = itemKey(repo, number);
  threadByKey.delete(key);
  inflight.delete(`thread:${key}`);
  recordInboxSelfActivity({ provider: "bitbucket", kind: "pr", repo, number });
  return url;
}

export function peekBitbucketPrDiff(repo: string, number: number) {
  return diffByKey.get(itemKey(repo, number)) ?? null;
}

export function bitbucketPrDiff(
  repo: string,
  number: number,
): Promise<GitlabMrDiff> {
  return once(diffByKey, itemKey(repo, number), () =>
    invoke<GitlabMrDiff>("bitbucket_pr_diff", { repo, number }),
  );
}

export function notifyBitbucketChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(BITBUCKET_CHANGE_EVENT));
}
