import { describe, expect, it } from "vitest";
import type { WorkspaceTab } from "./layout";
import { mountedTabIds, touchTabRecency } from "./tabKeepAlive";

const tab = (id: string, extra: Partial<WorkspaceTab> = {}) =>
  ({ id, editorPanes: [], terminalPanes: [], ...extra }) as unknown as WorkspaceTab;

describe("tab keep-alive", () => {
  it("moves the active tab to the front of the recency list", () => {
    expect(touchTabRecency(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
  });

  it("keeps the active and most recent tabs, plus terminal and dirty tabs", () => {
    const tabs = [
      tab("a"),
      tab("b"),
      tab("c"),
      tab("term", { terminalPanes: [{ id: "p", files: [] }] } as Partial<WorkspaceTab>),
      tab("dirty", { editorPanes: [{ id: "p", files: [{ id: "f1" }] }] } as Partial<WorkspaceTab>),
    ];
    const mounted = mountedTabIds(tabs, "a", ["a", "b", "c"], new Set(["f1"]), 1);
    expect([...mounted].sort()).toEqual(["a", "b", "dirty", "term"]);
  });
});
