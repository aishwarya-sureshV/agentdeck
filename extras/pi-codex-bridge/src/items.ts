// Pure helpers (no pi imports): how Codex items show in pi, and which thread a prompt belongs to.

export type Anchor = { threadId: string; turnId: string };

/** Codex item type → display tool. Names read like the rest of pi's tool rows. */
export const DISPLAY_TOOLS: Record<string, { name: string; label: string }> = {
  commandExecution: { name: "shell", label: "Shell" },
  fileChange: { name: "apply_patch", label: "Apply Patch" },
  mcpToolCall: { name: "mcp", label: "MCP" },
  dynamicToolCall: { name: "tool", label: "Tool" },
  webSearch: { name: "web_search", label: "Web Search" },
  imageView: { name: "view_image", label: "View Image" },
  imageGeneration: { name: "image_gen", label: "Image Gen" },
  collabAgentToolCall: { name: "agents", label: "Agents" },
  subAgentActivity: { name: "agents", label: "Agents" },
  enteredReviewMode: { name: "review", label: "Review" },
  exitedReviewMode: { name: "review", label: "Review" },
  contextCompaction: { name: "compact", label: "Compact" },
};
export const FALLBACK_TOOL = { name: "codex_item", label: "Codex" };
export const TOOL_NAMES = [...new Set([...Object.values(DISPLAY_TOOLS).map((t) => t.name), FALLBACK_TOOL.name])];

export function toolFor(type: string) {
  return DISPLAY_TOOLS[type] ?? FALLBACK_TOOL;
}

/** First line of a finished item: open-tui shows it as the row's summary. */
export function itemSummary(item: any, output: string): string {
  switch (item.type) {
    case "commandExecution":
      if (item.status === "declined") return "Declined";
      return `Exit ${item.exitCode ?? "?"}${item.durationMs >= 1000 ? ` · ran ${(item.durationMs / 1000).toFixed(1)}s` : ""}`;
    case "fileChange": {
      let add = 0;
      let del = 0;
      for (const c of item.changes ?? [])
        for (const l of String(c.diff ?? "").split("\n")) {
          if (l.startsWith("+") && !l.startsWith("+++")) add++;
          else if (l.startsWith("-") && !l.startsWith("---")) del++;
        }
      const n = (item.changes ?? []).length;
      return item.status === "declined" ? "Declined" : `+${add} −${del} in ${n} file${n === 1 ? "" : "s"}`;
    }
    case "mcpToolCall":
      return item.error ? `Error: ${item.error.message ?? ""}` : "Done";
    case "collabAgentToolCall":
      return `${item.tool} · ${(item.receiverThreadIds ?? []).length} agent(s)`;
    case "exitedReviewMode":
      return "Review finished";
    default:
      return output.trim().split("\n")[0] || "Done";
  }
}

/** The argument open-tui shows next to the tool name. */
export function displayArgs(item: any): Record<string, string> {
  switch (item.type) {
    case "commandExecution":
      return { command: shellCommand(item.command ?? "") };
    case "fileChange":
      return { path: (item.changes ?? []).map((c: any) => c.path).join(", ") };  // open-tui shortens paths itself
    case "mcpToolCall":
      return { command: `${item.server}.${item.tool}` };
    case "dynamicToolCall":
      return { command: `${item.namespace ? item.namespace + "." : ""}${item.tool}` };
    case "webSearch":
      return { query: item.query ?? "" };
    case "imageView":
      return { path: item.path ?? "" };
    case "collabAgentToolCall":
      return { task: `${item.tool}${item.prompt ? ": " + item.prompt : ""}` };
    case "subAgentActivity":
      return { task: `${item.kind} ${item.agentPath}` };
    case "enteredReviewMode":
    case "exitedReviewMode":
      return { task: item.review ?? "" };
    default:
      // unknown or new item types: show the type, never the raw ids
      return { command: String(item.type ?? "item") };
  }
}

/**
 * Pure: decide which Codex thread a new prompt on the current pi branch belongs to.
 * - no anchor on the branch (fresh session or only other providers so far): start a thread
 * - anchor is the tip of a loaded thread: continue it
 * - anchor is older than the thread's tip (pi /tree, /fork, /clone moved back): fork at that turn
 */
export function threadAction(
  anchor: Anchor | undefined,
  lastTurn: Map<string, string | undefined>,
): { kind: "start" } | { kind: "continue"; threadId: string } | { kind: "resume"; threadId: string } | { kind: "fork"; threadId: string; turnId: string } {
  if (!anchor) return { kind: "start" };
  if (!lastTurn.has(anchor.threadId)) return { kind: "resume", threadId: anchor.threadId };
  if (lastTurn.get(anchor.threadId) === anchor.turnId) return { kind: "continue", threadId: anchor.threadId };
  return { kind: "fork", threadId: anchor.threadId, turnId: anchor.turnId };
}


/** Same choices, in the same order, as the Codex TUI approval prompt. */
export function commandChoices(p: any): { label: string; decision: any }[] {
  const out: { label: string; decision: any }[] = [{ label: "Yes, proceed", decision: "accept" }];
  const amend = p.proposedExecpolicyAmendment;
  if (amend) {
    const raw = Array.isArray(amend) ? amend.join(" ") : (amend.command ?? amend.prefix ?? []).join?.(" ") ?? JSON.stringify(amend);
    const prefix = shellCommand(raw);
    out.push({ label: `Yes, and don't ask again for commands that start with \`${prefix}\``, decision: { acceptWithExecpolicyAmendment: { execpolicy_amendment: amend } } });
  }
  for (const net of p.proposedNetworkPolicyAmendments ?? [])
    out.push({ label: `Yes, and allow network access to ${net.host ?? net.domain ?? JSON.stringify(net)}`, decision: { applyNetworkPolicyAmendment: { network_policy_amendment: net } } });
  out.push({ label: "Yes, and don't ask again this session", decision: "acceptForSession" });
  out.push({ label: "No, and tell Codex what to do differently", decision: "decline" });
  out.push({ label: "No, stop this turn", decision: "cancel" });
  return out;
}


/** Codex runs commands as `/bin/zsh -lc '<cmd>'`; show `<cmd>` like Codex's own UI does. */
export function shellCommand(command: string): string {
  const m = command.match(/^(?:\/\S*\/)?(?:ba|z)?sh -l?c (.*)$/s);
  if (!m) return command;
  const inner = m[1].trim();
  if (inner.startsWith("'") && inner.endsWith("'")) return inner.slice(1, -1).replace(/'\\''/g, "'");
  if (inner.startsWith('"') && inner.endsWith('"')) return inner.slice(1, -1).replace(/\\(["\\$`])/g, "$1");
  return inner;
}

export type RevertTurn = { label: string; userEntryId: string; parentId: string | null; threadId: string; turnId: string };

/** Turns on a pi branch that /revert can go back to before: each user message paired with the Codex turn it started. */
export function revertTurns(branch: any[], turnEntry: string): RevertTurn[] {
  const turns: RevertTurn[] = [];
  // Several user messages before one turn entry means earlier ones never became a Codex turn (aborted early).
  // Label with the one Codex got; go back to before the first, so those vanish too.
  let firstUser: any, lastUser: any;
  for (const e of branch) {
    if (e.type === "message" && e.message?.role === "user") { firstUser ??= e; lastUser = e; }
    if (e.type !== "custom" || e.customType !== turnEntry) continue;
    // Review turns have no user-message boundary in Codex, so it can't revert to before them (Codex's backtrack skips them too).
    if (lastUser && !e.data?.review && e.data?.threadId && e.data?.turnId) {
      const c = lastUser.message.content;
      const t = (typeof c === "string" ? c : c.find((x: any) => x.type === "text")?.text ?? "").replace(/\s+/g, " ").slice(0, 70);
      turns.push({ label: t || "(image)", userEntryId: firstUser.id, parentId: firstUser.parentId, threadId: e.data.threadId, turnId: e.data.turnId });
    }
    firstUser = lastUser = undefined;
  }
  return turns;
}
