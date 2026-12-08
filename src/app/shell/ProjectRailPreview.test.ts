import { describe, expect, it } from "vitest";
import { visiblePreviewSessions } from "./ProjectRail";
import type { SessionSummary } from "../../features/sessions/data/sessionStore";

const row = (id: string, updatedAt: number, extra: Partial<SessionSummary> = {}) =>
  ({ id, updatedAt, title: id, model: "m", ...extra }) as SessionSummary;

describe("other projects' session preview", () => {
  it("lists newest first and skips archived, hidden and orchestration workers", () => {
    const rows = [
      row("old", 1),
      row("new", 3),
      row("archived", 5, { archived: true }),
      row("hidden", 6, { sidebarHidden: true }),
      row("worker", 7, { orchestrationLeadId: "lead" }),
    ];
    expect(visiblePreviewSessions(rows).map((r) => r.id)).toEqual(["new", "old"]);
  });
});
