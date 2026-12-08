import { describe, expect, it } from "vitest";
import type { GitHistoryCommit } from "../../../platform/tauri/fs";
import { groupCommitsByDay, splitCommitsByRemote } from "./ProjectHistoryLists";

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

describe("groupCommitsByDay", () => {
  it("groups consecutive commits on one local day, keeping list order", () => {
    const groups = groupCommitsByDay(
      [
        at("2026-12-07T18:00:00", "c1"),
        at("2026-12-07T09:00:00", "c2"),
        at("2026-12-03T12:00:00", "c3"),
        // Topological order can return to an earlier day: a new group.
        at("2026-12-07T08:00:00", "c4"),
      ],
      "en-US",
    );
    expect(groups.map((group) => group.label)).toEqual([
      "Commits on Dec 7",
      "Commits on Dec 3",
      "Commits on Dec 7",
    ]);
    expect(groups[0]!.commits.map((commit) => commit.sha)).toEqual(["c1", "c2"]);
  });

  it("puts undated commits under their own label", () => {
    const [group] = groupCommitsByDay([{ ...at("2026-12-07T00:00:00", "x"), timestamp: 0 }]);
    expect(group!.label).toBe("Undated commits");
  });

  it("is empty for no commits", () => {
    expect(groupCommitsByDay([])).toEqual([]);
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
