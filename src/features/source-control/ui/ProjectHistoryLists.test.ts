import { describe, expect, it } from "vitest";
import type { GitHistoryCommit } from "../../../platform/tauri/fs";
import { commitWhen, splitCommitsByRemote } from "./ProjectHistoryLists";

const at = (iso: string, sha: string): GitHistoryCommit => ({
  sha,
  shortSha: sha.slice(0, 7),
  parents: [],
  author: "a",
  timestamp: Math.floor(new Date(iso).getTime() / 1000),
  subject: sha,
  refs: [],
  head: false,
});

describe("commitWhen", () => {
  const now = new Date(2026, 11, 9, 12, 0).getTime();
  const sec = (ms: number) => Math.floor(ms / 1000);
  it("shows the age within the last day and the date after", () => {
    expect(commitWhen(sec(now - 5 * 60_000), now, "en-US")).toMatch(/5m/);
    expect(commitWhen(sec(now - 23 * 3_600_000), now, "en-US")).toMatch(/23h/);
    expect(commitWhen(sec(new Date(2026, 11, 7, 9).getTime()), now, "en-US")).toBe("Dec 7");
    expect(commitWhen(sec(new Date(2025, 0, 3).getTime()), now, "en-US")).toBe("Jan 3, 2025");
    expect(commitWhen(0, now)).toBe("");
  });
});

describe("splitCommitsByRemote", () => {
  const c = (sha: string, parents: string[], extra: object = {}) => ({
    sha, shortSha: sha, parents, author: "a", timestamp: 1, subject: sha, refs: [], head: false, ...extra,
  });
  // base <- pushed <- local1 <- local2 (HEAD); pushed <- remote1 (origin/main)
  const commits = [
    c("local2", ["local1"], { head: true }),
    c("remote1", ["pushed"], { refs: [{ name: "origin/main", kind: "remote" }] }),
    c("local1", ["pushed"]),
    c("pushed", ["base"]),
    c("base", []),
  ];
  it("splits by reachability from HEAD and upstream", () => {
    const out = splitCommitsByRemote(commits, "origin/main");
    expect(out.unpushed.map((x) => x.sha)).toEqual(["local2", "local1"]);
    expect(out.incoming.map((x) => x.sha)).toEqual(["remote1"]);
    expect(out.pushed.map((x) => x.sha)).toEqual(["pushed", "base"]);
  });
  it("lists all HEAD history as pushed without an upstream", () => {
    const out = splitCommitsByRemote(commits, null);
    expect(out.unpushed).toEqual([]);
    expect(out.pushed.map((x) => x.sha)).toEqual(["local2", "local1", "pushed", "base"]);
  });
});
