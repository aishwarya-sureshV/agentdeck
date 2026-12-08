import { describe, expect, it } from "vitest";
import { planImports, type AgentSession, type PendingTerminal } from "./agentSessions";

const at = (harness: AgentSession["harness"], id: string, createdAt: number, title: string | null = "t") =>
  ({ harness, id, title, createdAt, updatedAt: createdAt }) satisfies AgentSession;

describe("planImports", () => {
  it("gives a new transcript to the tab that started that agent, in order", () => {
    const waiting: PendingTerminal[] = [
      { sessionId: "tab-a", harness: "codex", cwd: "/p", startedAt: 1000 },
      { sessionId: "tab-b", harness: "codex", cwd: "/p", startedAt: 2000 },
    ];
    const plan = planImports([at("codex", "x2", 2100), at("codex", "x1", 1100)], new Set(), waiting, "/p");
    expect(plan.map((p) => [p.session.id, p.rowId])).toEqual([
      ["x1", "tab-a"],
      ["x2", "tab-b"],
    ]);
    expect(waiting).toEqual([]);
  });

  it("imports sessions started outside AgentDeck under their own id", () => {
    const waiting: PendingTerminal[] = [{ sessionId: "tab", harness: "pi", cwd: "/p", startedAt: 1000 }];
    const plan = planImports([at("claude", "c1", 1100)], new Set(), waiting, "/p");
    expect(plan.map((p) => p.rowId)).toEqual(["c1"]);
    expect(waiting).toHaveLength(1); // the pi tab is still waiting for its own transcript
  });

  it("skips known, untitled, and older-than-the-tab sessions", () => {
    const waiting: PendingTerminal[] = [{ sessionId: "tab", harness: "claude", cwd: "/p", startedAt: 100_000 }];
    const plan = planImports(
      [at("claude", "known", 100_100), at("claude", "blank", 100_100, null), at("claude", "old", 1)],
      new Set(["known"]),
      waiting,
      "/p",
    );
    expect(plan.map((p) => [p.session.id, p.rowId])).toEqual([["old", "old"]]);
  });
});
