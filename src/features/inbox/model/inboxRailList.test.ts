import { describe, expect, it } from "vitest";
import type { InboxItem } from "./githubTasks";
import { projectPullRequests } from "./inboxRailList";

const item = (overrides: Partial<InboxItem>): InboxItem =>
  ({
    kind: "pr",
    provider: "github",
    projectPath: "/work/app",
    repo: "o/app",
    number: 1,
    title: "t",
    url: "",
    state: "OPEN",
    updatedAt: "2026-12-01T00:00:00Z",
    labels: [],
    ...overrides,
  }) as InboxItem;

describe("projectPullRequests", () => {
  it("keeps this project's open pull requests, newest first", () => {
    const items = [
      item({ number: 1, updatedAt: "2026-12-01T00:00:00Z" }),
      item({ number: 2, updatedAt: "2026-12-05T00:00:00Z" }),
      item({ number: 3, kind: "issue" }),
      item({ number: 4, projectPath: "/work/other" }),
      item({ number: 5, state: "MERGED" }),
      item({ number: 6, state: "closed" }),
      item({ number: 7, provider: "bitbucket" as InboxItem["provider"], state: "DECLINED" }),
      item({ number: 8, projectPath: "/work/app/" }),
    ];
    expect(projectPullRequests(items, "/work/app").map((i) => i.number)).toEqual([2, 1, 8]);
  });

  it("is empty without a project", () => {
    expect(projectPullRequests([item({})], "")).toEqual([]);
    expect(projectPullRequests([item({})], "~")).toEqual([]);
  });
});
