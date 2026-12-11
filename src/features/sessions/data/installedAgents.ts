import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { HARNESSES, type HarnessId } from "../model/session";
import { agentCommand } from "./agentSessions";

// Pickers and + menus paint from the last answer at once; each mount asks
// again quietly, so an agent installed or added to agents.json shows up.
let installedCache: HarnessId[] | null = null;
const newCommands = new Map<HarnessId, string>();

function refreshInstalled(): Promise<HarnessId[]> {
  return invoke<string[]>("installed_agents")
    .catch(() => [] as string[])
    .then((names) => {
      const agents = HARNESSES.filter((h) => names.includes(h));
      installedCache = agents;
      // The start command too, so picking one spawns without another round trip.
      for (const harness of agents)
        void agentCommand(harness)
          .then((command) => newCommands.set(harness, command))
          .catch(() => {});
      return agents;
    });
}

/** A fresh session's command for an agent, if already known. */
export function newAgentCommand(harness: HarnessId): string | undefined {
  return newCommands.get(harness);
}

/** Agents found on PATH, in harness order; null while first looking. */
export function useInstalledAgents(enabled = true): HarnessId[] | null {
  const [installed, setInstalled] = useState<HarnessId[] | null>(installedCache);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void refreshInstalled().then((agents) => {
      if (live) setInstalled(agents);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return installed;
}
