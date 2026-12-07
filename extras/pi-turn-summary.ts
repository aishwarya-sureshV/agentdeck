/**
 * Turn summary for Pi, like Claude Code's: after each turn the transcript gets
 * a line such as "✻ Baked for 6s · done Friday, 4:26 PM".
 *
 * The line is a custom entry (pi.appendEntry), so it is saved with the session
 * and drawn in the transcript but never sent to the model.
 *
 * Install: copy to ~/.pi/agent/extensions/turn-summary.ts, then /reload.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

const VERBS = ["Baked", "Brewed", "Churned", "Cooked", "Crunched", "Simmered", "Sautéed", "Whisked", "Worked"];

type Summary = { verb: string; ms: number; at: number; aborted?: boolean };

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function formatDone(at: number): string {
  const d = new Date(at);
  const day = d.toLocaleDateString("en-US", { weekday: "long" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day}, ${time}`;
}

export default function turnSummary(pi: ExtensionAPI) {
  let startedAt: number | null = null;

  // agent_start repeats for retries and queued follow-ups; keep the first one.
  pi.on("agent_start", async () => {
    startedAt ??= Date.now();
  });

  pi.on("agent_settled", async (event) => {
    if (startedAt === null) return;
    const now = Date.now();
    const summary: Summary = {
      verb: VERBS[Math.floor(Math.random() * VERBS.length)]!,
      ms: now - startedAt,
      at: now,
      aborted: event.aborted || undefined,
    };
    startedAt = null;
    pi.appendEntry("turn-summary", summary);
  });

  pi.registerEntryRenderer("turn-summary", (entry) => {
    const { verb, ms, at, aborted } = entry.data as Summary;
    const end = aborted ? "stopped" : "done";
    // Same faint grey as tool arguments; it should not compete with replies.
    return new Text(`\x1b[38;2;142;145;150m✻ ${verb} for ${formatDuration(ms)} · ${end} ${formatDone(at)}\x1b[39m`, 1, 0);
  });
}
