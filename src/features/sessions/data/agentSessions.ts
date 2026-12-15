import { invoke } from "@tauri-apps/api/core";
import { newSession, type HarnessId, type Session } from "../model/session";
import { upsertSession, type SessionSummary } from "./sessionStore";

/** Agents whose own session files AgentDeck reads (see agent_sessions.rs). */
export const DISCOVERED_AGENTS: readonly HarnessId[] = ["claude", "codex", "pi"];

export type AgentSession = {
  harness: HarnessId;
  id: string;
  title: string | null;
  createdAt: number;
  updatedAt: number;
};

/** A terminal AgentDeck started a new agent in, waiting for its transcript. */
export type PendingTerminal = {
  sessionId: string;
  harness: HarnessId;
  cwd: string;
  startedAt: number;
};

export function agentSessions(cwds: string[]): Promise<AgentSession[][]> {
  return invoke<AgentSession[][]>("agent_sessions", { cwds });
}

/** Shell line for a session's agent, from `~/.config/agentdeck/agents.json`. */
export function agentCommand(
  harness: HarnessId,
  resumeId?: string,
): Promise<string> {
  return invoke<string>("agent_command", {
    harness,
    agentSessionId: resumeId ?? "",
    resume: !!resumeId,
  });
}

const pending: PendingTerminal[] = [];

/** Remember a fresh agent terminal so its transcript lands on that same tab. */
export function registerPendingTerminal(entry: PendingTerminal): void {
  if (!DISCOVERED_AGENTS.includes(entry.harness)) return;
  forgetPendingTerminal(entry.sessionId);
  pending.push(entry);
}

export function forgetPendingTerminal(sessionId: string): void {
  const index = pending.findIndex((entry) => entry.sessionId === sessionId);
  if (index >= 0) pending.splice(index, 1);
}

/** Agent sessions to add to the sidebar, and which open tab each one belongs to. */
export function planImports(
  found: readonly AgentSession[],
  known: ReadonlySet<string>,
  waiting: PendingTerminal[],
  cwd: string,
): { session: AgentSession; rowId: string }[] {
  const plan: { session: AgentSession; rowId: string }[] = [];
  // Oldest first, so two new tabs of one agent pair with their transcripts in order.
  const fresh = found
    .filter((s) => s.title && !known.has(s.id))
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const session of fresh) {
    // A transcript is created a moment after its terminal; allow clock slack.
    const index = waiting.findIndex(
      (p) =>
        p.harness === session.harness &&
        p.cwd === cwd &&
        session.createdAt >= p.startedAt - 5000,
    );
    const [owner] = index >= 0 ? waiting.splice(index, 1) : [];
    plan.push({ session, rowId: owner?.sessionId ?? session.id });
  }
  return plan;
}

const IMPORTED_KEY = "agentdeck.agentSessionsImported";

function importedIds(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(IMPORTED_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}

/**
 * Save agent sessions found on disk for this project as sidebar rows. Each
 * is imported once, so deleting a row sticks. Returns the saved sessions, so
 * an open tab that started one can pick up its title and id.
 */
export async function importAgentSessions(
  cwd: string,
  rows: readonly SessionSummary[],
  found: readonly AgentSession[],
): Promise<Session[]> {
  const known = importedIds();
  const previousSize = known.size;
  for (const row of rows) {
    known.add(row.id);
    if (row.providerSessionId) known.add(row.providerSessionId);
  }
  const saved: Session[] = [];
  for (const { session, rowId } of planImports(found, known, pending, cwd)) {
    const title = session.title!;
    const row: Session = {
      ...newSession(session.harness, cwd),
      id: rowId,
      title,
      providerSessionId: session.id,
      blocks: [
        {
          id: crypto.randomUUID(),
          role: "user",
          text: title,
          startedAt: session.createdAt,
        },
      ],
    };
    await upsertSession(row).catch(() => undefined);
    known.add(session.id);
    saved.push(row);
  }
  if (known.size === previousSize) return saved;
  // Other project imports may have completed while these rows were saving.
  if (saved.length) for (const id of importedIds()) known.add(id);
  try {
    localStorage.setItem(IMPORTED_KEY, JSON.stringify([...known]));
  } catch {
    // Without storage a deleted row may come back; nothing is lost.
  }
  return saved;
}
