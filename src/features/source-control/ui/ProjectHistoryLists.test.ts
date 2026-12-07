import { describe, expect, it } from "vitest";
import type { GitHistoryCommit } from "../../../platform/tauri/fs";
import { groupCommitsByDay } from "./ProjectHistoryLists";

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
