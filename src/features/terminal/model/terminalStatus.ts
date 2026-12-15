import { useSyncExternalStore } from "react";

/** What a session's terminal is doing, for pane headers and sidebar rows. */
export type TerminalStatus = "working" | "needs-you";

let statuses: ReadonlyMap<string, TerminalStatus> = new Map();
const listeners = new Set<() => void>();

export function setTerminalStatus(
  sessionId: string,
  status: TerminalStatus | null,
): void {
  if ((statuses.get(sessionId) ?? null) === status) return;
  const next = new Map(statuses);
  if (status) next.set(sessionId, status);
  else next.delete(sessionId);
  statuses = next;
  for (const listener of listeners) listener();
}

export function terminalStatusOf(sessionId: string): TerminalStatus | null {
  return statuses.get(sessionId) ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Every terminal's status; a new map only when one changes. */
export function useTerminalStatuses(): ReadonlyMap<string, TerminalStatus> {
  return useSyncExternalStore(subscribe, () => statuses);
}

export function useTerminalStatus(sessionId: string): TerminalStatus | null {
  return useSyncExternalStore(subscribe, () => statuses.get(sessionId) ?? null);
}

/** Quiet this long after output and the agent counts as idle. */
export const IDLE_AFTER_MS = 1500;

/**
 * Turns terminal activity into a status. Output (a TUI's spinner, streamed
 * text) means working; a bell or notification escape means the agent is
 * waiting on you, until you type.
 */
export function trackTerminalStatus(sessionId: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let needsYou = false;
  let idleAt = 0;
  // One timer per stream. A redraw only moves the deadline.
  const checkIdle = () => {
    const remaining = idleAt - performance.now();
    if (remaining > 0) {
      timer = setTimeout(checkIdle, Math.ceil(remaining));
      return;
    }
    timer = undefined;
    setTerminalStatus(sessionId, null);
  };
  return {
    activity(kind: "output" | "bell" | "input") {
      if (kind === "bell") {
        needsYou = true;
        clearTimeout(timer);
        timer = undefined;
        setTerminalStatus(sessionId, "needs-you");
        return;
      }
      if (kind === "input") {
        if (needsYou) {
          needsYou = false;
          setTerminalStatus(sessionId, null);
        }
        return;
      }
      if (needsYou) return;
      idleAt = performance.now() + IDLE_AFTER_MS;
      if (timer !== undefined) return;
      timer = setTimeout(checkIdle, IDLE_AFTER_MS);
      setTerminalStatus(sessionId, "working");
    },
    dispose() {
      clearTimeout(timer);
      timer = undefined;
      setTerminalStatus(sessionId, null);
    },
  };
}
