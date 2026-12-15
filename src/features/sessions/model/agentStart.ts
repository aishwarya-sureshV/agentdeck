import type { HarnessId } from "./session";

// Menus that create a session and pick its agent in one go (a project card's
// +, the new tab's folder chip) hand the agent to the tab about to mount.
const presets = new Map<string, HarnessId>();
// Sessions whose agent was chosen; until then a tab shows no agent's mark.
const picked = new Set<string>();

export function forgetAgentStart(sessionId: string) {
  presets.delete(sessionId);
  picked.delete(sessionId);
}

export function presetAgent(sessionId: string, harness: HarnessId) {
  presets.set(sessionId, harness);
  picked.add(sessionId);
}

export function markAgentPicked(sessionId: string) {
  picked.add(sessionId);
}

export function agentPicked(sessionId: string): boolean {
  return picked.has(sessionId);
}

/** Read, not taken: StrictMode runs state initializers twice. */
export function presetAgentFor(sessionId: string): HarnessId | null {
  return presets.get(sessionId) ?? null;
}

/** `harness` null is a plain terminal; `fromSessionId` null closes no tab. */
type StartElsewhere = (
  fromSessionId: string | null,
  cwd: string,
  harness: HarnessId | null,
) => void;
let startElsewhereHandler: StartElsewhere | null = null;

/** The app says how a blank tab moves its start to another folder. */
export function setStartElsewhere(handler: StartElsewhere | null) {
  startElsewhereHandler = handler;
}

/** Closes the blank tab and starts the agent in a new tab in that folder. */
export function startElsewhere(
  fromSessionId: string | null,
  cwd: string,
  harness: HarnessId | null,
) {
  startElsewhereHandler?.(fromSessionId, cwd, harness);
}
