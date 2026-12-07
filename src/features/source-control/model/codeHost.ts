/** Where a project's code is hosted, read from its git remote. */
export type CodeHost = "github" | "bitbucket" | "gitlab" | "azuredevops";

export const CODE_HOST_LABELS: Record<CodeHost, string> = {
  github: "GitHub",
  bitbucket: "Bitbucket",
  gitlab: "GitLab",
  azuredevops: "Azure DevOps",
};

/** `https://host/path`, `ssh://git@host:7999/path` or `git@host:path`. */
export function remoteHostAndPath(
  remote: string,
): { host: string; path: string } | null {
  const text = remote.trim();
  const scp = /^[^@/\s]+@([^:/\s]+):(?!\/)(.+)$/.exec(text);
  if (scp) return { host: scp[1].toLowerCase(), path: scp[2] };
  try {
    const url = new URL(text);
    if (!url.hostname) return null;
    return { host: url.hostname.toLowerCase(), path: url.pathname.slice(1) };
  } catch {
    return null;
  }
}

/**
 * The host behind a remote URL. Bitbucket Data Center runs on any host, so
 * its `/scm/` clone paths and port 7999 SSH remotes count as Bitbucket too.
 */
export function codeHostFromRemote(remote: string): CodeHost | null {
  const parsed = remoteHostAndPath(remote);
  if (!parsed) return null;
  const { host, path } = parsed;
  if (host === "github.com" || host.endsWith(".ghe.com")) return "github";
  if (host === "bitbucket.org" || host.includes("bitbucket")) return "bitbucket";
  if (/^scm\//i.test(path) || /:7999(\/|$)/.test(remote)) return "bitbucket";
  if (host === "gitlab.com" || host.includes("gitlab")) return "gitlab";
  if (
    host === "dev.azure.com" ||
    host.endsWith(".visualstudio.com") ||
    host === "ssh.dev.azure.com"
  )
    return "azuredevops";
  return null;
}

/** The first remote that names a known host, `origin` first. */
export function codeHostFromRemotes(remotes: readonly string[]): CodeHost | null {
  for (const remote of remotes) {
    const host = codeHostFromRemote(remote);
    if (host) return host;
  }
  return null;
}

/** The web page for a commit, from the remote it was pushed to. */
export function commitWebUrl(remote: string, sha: string): string | null {
  const host = codeHostFromRemote(remote);
  const parsed = remoteHostAndPath(remote);
  if (!host || !parsed || !/^[0-9a-f]{4,64}$/i.test(sha)) return null;
  const path = parsed.path.replace(/\.git$/, "").replace(/^\/+|\/+$/g, "");
  if (!path) return null;
  if (host === "github") return `https://${parsed.host}/${path}/commit/${sha}`;
  if (host === "gitlab") return `https://${parsed.host}/${path}/-/commit/${sha}`;
  if (host === "azuredevops") {
    // ssh: v3/org/project/repo; https: org/project/_git/repo
    const ssh = /^v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path);
    const base = ssh
      ? `https://dev.azure.com/${ssh[1]}/${ssh[2]}/_git/${ssh[3]}`
      : `https://${parsed.host}/${path}`;
    return `${base}/commit/${sha}`;
  }
  if (parsed.host === "bitbucket.org")
    return `https://bitbucket.org/${path}/commits/${sha}`;
  // Data Center: /scm/PROJ/repo (https) or PROJ/repo (ssh, port 7999).
  const parts = path.replace(/^scm\//i, "").split("/");
  if (parts.length < 2) return null;
  const [project, repo] = parts.slice(-2);
  return `https://${parsed.host}/projects/${project}/repos/${repo}/commits/${sha}`;
}
