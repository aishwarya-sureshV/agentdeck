import { Text, truncateToWidth } from "@earendil-works/pi-tui";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isAbsolute, relative } from "node:path";

/** Project-relative when inside the project, absolute otherwise. */
const rel = (p: string) => {
  if (!isAbsolute(p)) return p;
  const r = relative(process.cwd(), p);
  return !r || r.startsWith("..") ? p : r;
};

type Theme = any;

export function colorDiff(diff: string, theme: Theme): string[] {
  return diff.split("\n").map((l) => {
    if (l.startsWith("+++") || l.startsWith("---") || l.startsWith("diff ")) return theme.bold(l);
    if (l.startsWith("@@")) return theme.fg("accent", l);
    if (l.startsWith("+")) return theme.fg("success", l);
    if (l.startsWith("-")) return theme.fg("error", l);
    return theme.fg("dim", l);
  });
}

/** One codex item as tool-card text. `expanded` follows pi's tool expand toggle. */
export function itemBody(item: any, output: string, expanded: boolean, theme: Theme): string {
  const tail = (s: string, n: number) => {
    const lines = s.replace(/\s+$/, "").split("\n");
    return expanded || lines.length <= n ? lines : [theme.fg("dim", `… ${lines.length - n} more lines`), ...lines.slice(-n)];
  };
  switch (item.type) {
    case "commandExecution": {
      const out = output || item.aggregatedOutput || "";
      const lines = out ? tail(out, 8).map((l) => theme.fg("dim", l)) : [];
      if (item.exitCode != null && item.exitCode !== 0) lines.push(theme.fg("error", `exit ${item.exitCode}`));
      if (item.status === "declined") lines.push(theme.fg("warning", "declined"));
      return lines.join("\n");
    }
    case "fileChange": {
      const parts: string[] = [];
      for (const c of item.changes ?? []) {
        const kind = typeof c.kind === "string" ? c.kind : (c.kind?.type ?? "update");
        parts.push(theme.bold(`${kind} ${rel(c.path)}`));
        if (c.diff) parts.push(...(expanded ? colorDiff(c.diff, theme) : colorDiff(c.diff, theme).slice(0, 12)));
      }
      if (item.status === "declined") parts.push(theme.fg("warning", "declined"));
      return parts.join("\n");
    }
    case "mcpToolCall": {
      if (item.error) return theme.fg("error", item.error.message ?? JSON.stringify(item.error));
      const text = (item.result?.content ?? []).map((c: any) => c.text ?? `[${c.type}]`).join("\n");
      return tail(text || output, 8).join("\n");
    }
    case "dynamicToolCall":
      return tail((item.contentItems ?? []).map((c: any) => c.text ?? `[${c.type}]`).join("\n"), 8).join("\n");
    case "collabAgentToolCall": {
      const lines: string[] = [];
      for (const id of item.receiverThreadIds ?? []) {
        const s = item.agentsStates?.[id];
        lines.push(`${statusDot(s?.status, theme)} ${id.slice(0, 8)} ${theme.fg("dim", s?.status ?? "")}${s?.message ? " — " + s.message : ""}`);
      }
      if (item.prompt) lines.push(theme.fg("dim", item.prompt));
      return lines.join("\n");
    }
    case "subAgentActivity":
      return theme.fg("dim", `${item.agentPath}${item.model ? " · " + item.model : ""}`);
    case "webSearch":
      return theme.fg("dim", item.query ?? JSON.stringify(item.action ?? ""));
    case "enteredReviewMode":
      return theme.fg("accent", "Review started");
    case "exitedReviewMode":
      return item.review ?? "";
    case "contextCompaction":
      return theme.fg("dim", "Context compacted");
    default:
      return output ? tail(output, 8).join("\n") : "";
  }
}

export function statusDot(status: string | undefined, theme: Theme) {
  if (status === "completed") return theme.fg("success", "●");
  if (status === "errored" || status === "notFound") return theme.fg("error", "●");
  if (status === "running" || status === "pendingInit") return theme.fg("warning", "●");
  return theme.fg("dim", "●");
}

/** Full-screen, scrollable text viewer (used for /diff and subagent transcripts). */
export async function pager(ctx: ExtensionContext, title: string, lines: string[]) {
  if (!ctx.hasUI) return;
  if (ctx.mode !== "tui") {
    ctx.ui.notify(lines.slice(0, 40).join("\n"), "info");
    return;
  }
  await ctx.ui.custom<void>((tui: any, theme: Theme, keys: any, done: () => void) => {
    let top = 0;
    const height = () => Math.max(5, (tui.terminal?.rows ?? tui.rows ?? 30) - 4);
    return {
      render(width: number) {
        const h = height();
        const view = lines.slice(top, top + h).map((l) => truncateToWidth(l, width));
        const header = theme.bold(` ${title} `) + theme.fg("dim", ` ${Math.min(lines.length, top + 1)}-${Math.min(lines.length, top + h)}/${lines.length}  ↑↓ PgUp/PgDn  q/Esc close`);
        return [truncateToWidth(header, width), ...view];
      },
      handleInput(data: string) {
        const h = height();
        if (data === "q" || keys.matches(data, "tui.select.cancel")) return done();
        if (data === "\x1b[A" || data === "k") top = Math.max(0, top - 1);
        else if (data === "\x1b[B" || data === "j") top = Math.min(Math.max(0, lines.length - h), top + 1);
        else if (data === "\x1b[5~" || data === "b") top = Math.max(0, top - h);
        else if (data === "\x1b[6~" || data === " ") top = Math.min(Math.max(0, lines.length - h), top + h);
        tui.requestRender?.();
      },
      invalidate() {},
    };
  });
}

export const text = (s: string) => new Text(s, 0, 0);
