import { describe, expect, it } from "vitest";
import {
  codeHostFromRemote,
  codeHostFromRemotes,
  commitWebUrl,
  remoteHostAndPath,
} from "./codeHost";

describe("codeHostFromRemote", () => {
  it("reads https, ssh and scp-style remotes", () => {
    expect(codeHostFromRemote("https://github.com/a/b.git")).toBe("github");
    expect(codeHostFromRemote("git@github.com:a/b.git")).toBe("github");
    expect(codeHostFromRemote("git@bitbucket.org:team/repo.git")).toBe("bitbucket");
    expect(codeHostFromRemote("https://me@bitbucket.org/team/repo.git")).toBe("bitbucket");
    expect(codeHostFromRemote("https://gitlab.com/g/p.git")).toBe("gitlab");
    expect(codeHostFromRemote("https://dev.azure.com/o/p/_git/r")).toBe("azuredevops");
  });

  it("recognises Bitbucket Data Center on its own host", () => {
    expect(codeHostFromRemote("https://git.corp.example/scm/PROJ/repo.git")).toBe("bitbucket");
    expect(codeHostFromRemote("ssh://git@git.corp.example:7999/proj/repo.git")).toBe("bitbucket");
    expect(codeHostFromRemote("https://bitbucket.corp.example/scm/p/r.git")).toBe("bitbucket");
  });

  it("returns null for unknown or malformed remotes", () => {
    expect(codeHostFromRemote("")).toBeNull();
    expect(codeHostFromRemote("/Users/me/repo")).toBeNull();
    expect(codeHostFromRemote("not a url")).toBeNull();
    expect(codeHostFromRemote("https://git.example.com/a/b.git")).toBeNull();
    expect(remoteHostAndPath("git@host:/abs/path")).toBeNull();
  });

  it("takes the first known host", () => {
    expect(codeHostFromRemotes(["/local/mirror", "git@bitbucket.org:t/r.git"])).toBe("bitbucket");
    expect(codeHostFromRemotes([])).toBeNull();
  });
});

describe("commitWebUrl", () => {
  const sha = "07c0e3a1";
  it("builds each host's commit page", () => {
    expect(commitWebUrl("git@github.com:o/r.git", sha)).toBe("https://github.com/o/r/commit/07c0e3a1");
    expect(commitWebUrl("https://gitlab.com/g/sub/p.git", sha)).toBe("https://gitlab.com/g/sub/p/-/commit/07c0e3a1");
    expect(commitWebUrl("git@bitbucket.org:team/repo.git", sha)).toBe("https://bitbucket.org/team/repo/commits/07c0e3a1");
    expect(commitWebUrl("https://git.corp.example/scm/PROJ/repo.git", sha)).toBe(
      "https://git.corp.example/projects/PROJ/repos/repo/commits/07c0e3a1",
    );
    expect(commitWebUrl("ssh://git@git.corp.example:7999/proj/repo.git", sha)).toBe(
      "https://git.corp.example/projects/proj/repos/repo/commits/07c0e3a1",
    );
    expect(commitWebUrl("https://dev.azure.com/o/p/_git/r", sha)).toBe("https://dev.azure.com/o/p/_git/r/commit/07c0e3a1");
    expect(commitWebUrl("git@ssh.dev.azure.com:v3/o/p/r", sha)).toBe("https://dev.azure.com/o/p/_git/r/commit/07c0e3a1");
  });
  it("refuses unknown hosts and bad hashes", () => {
    expect(commitWebUrl("https://git.example.com/a/b.git", sha)).toBeNull();
    expect(commitWebUrl("git@github.com:o/r.git", "HEAD")).toBeNull();
  });
});
