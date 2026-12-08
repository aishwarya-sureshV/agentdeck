import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { trackTerminalStatus } from "../../terminal/model/terminalStatus";
import { TerminalView } from "../../terminal/ui/TerminalView";
import { agentCommand, registerPendingTerminal } from "../data/agentSessions";
import { HARNESSES, type HarnessId, type Session } from "../model/session";
import { AgentPicker } from "./AgentPicker";

type Run = { harness: HarnessId; command: string };

/**
 * In place of the chat: the session is a terminal running its agent. A saved
 * session resumes right away; a new one first asks which agent to start.
 */
export function SessionTerminal({
  session,
  active,
  seeThrough,
  onHarnessChange,
}: {
  session: Session;
  active: boolean;
  /** A background image is set for this project or the app. */
  seeThrough: boolean;
  onHarnessChange: (harness: HarnessId) => void;
}) {
  const cwd = session.worktreeCwd ?? session.cwd;
  // Decided once per tab: later title/id updates must not respawn the shell.
  const [resumeId] = useState(session.providerSessionId);
  const [picked, setPicked] = useState<HarnessId | null>(
    resumeId ? session.harness : null,
  );
  const [run, setRun] = useState<Run | null>(null);
  const [installed, setInstalled] = useState<HarnessId[] | null>(null);
  const [tracker] = useState(() => trackTerminalStatus(session.id));
  useEffect(() => () => tracker.dispose(), [tracker]);

  useEffect(() => {
    if (picked) return;
    let live = true;
    invoke<string[]>("installed_agents")
      .catch(() => [] as string[])
      .then((names) => {
        if (live) setInstalled(HARNESSES.filter((h) => names.includes(h)));
      });
    return () => {
      live = false;
    };
  }, [picked]);

  useEffect(() => {
    if (!picked) return;
    let live = true;
    agentCommand(picked, resumeId)
      .catch(() => "")
      .then((command) => {
        if (live) setRun({ harness: picked, command });
      });
    return () => {
      live = false;
    };
  }, [picked, resumeId]);

  if (session.cwd === "~") {
    return (
      <div className="grid h-full flex-1 place-items-center text-xs text-content/60">
        Open a project (⌘O) to start a session.
      </div>
    );
  }

  if (!picked) {
    const choose = (harness: HarnessId) => {
      onHarnessChange(harness);
      registerPendingTerminal({ sessionId: session.id, harness, cwd, startedAt: Date.now() });
      setPicked(harness);
    };
    return (
      <div className="grid h-full flex-1 place-items-center p-6">
        {installed === null ? null : installed.length === 0 ? (
          <div className="max-w-xs text-center text-xs leading-5 text-content/50">
            No agents found on your PATH. Install one, or add its command to
            ~/.config/agentdeck/agents.json.
          </div>
        ) : (
          <AgentPicker agents={installed} project={cwd} onPick={choose} />
        )}
      </div>
    );
  }

  // Only a command made for the picked agent may start the shell.
  if (!run || run.harness !== picked) return null;
  return (
    <TerminalView
      id={`session-${session.id}`}
      cwd={cwd}
      active={active}
      command={run.command || undefined}
      onActivity={tracker.activity}
      seeThrough={seeThrough}
    />
  );
}
