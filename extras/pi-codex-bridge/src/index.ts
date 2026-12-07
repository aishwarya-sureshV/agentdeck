import { readFileSync } from "node:fs";
import { extname, isAbsolute, join } from "node:path";
import { Type } from "typebox";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  PROVIDER,
  TURN_ENTRY,
  branchAnchor,
  ensureThread,
  interrupt,
  isBackground,
  onNotification,
  renderPlan,
  renderStatus,
  state,
  streamCodex,
  track,
} from "./bridge.ts";
import { colorDiff, itemBody, pager, statusDot, text } from "./views.ts";
import { handleServerRequest, resolvedElsewhere } from "./requests.ts";
import { DISPLAY_TOOLS, FALLBACK_TOOL, TOOL_NAMES, displayArgs, itemSummary, revertTurns, toolFor } from "./items.ts";

const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

const MAX_LINES = 2000;
const MAX_BYTES = 50_000;

/** Keep the end of long output, like pi's own tools do. */
export function capOutput(s: string): { text: string; truncated: boolean; totalLines: number } {
  const lines = s.split("\n");
  let kept = lines.slice(-MAX_LINES).join("\n");
  if (kept.length > MAX_BYTES) kept = kept.slice(-MAX_BYTES);
  return { text: kept, truncated: kept.length < s.length, totalLines: lines.length };
}

function toolResult(item: any, output: string, cwd: string) {
  const cap = capOutput(output || item.aggregatedOutput || "");
  output = cap.text;
  if (item.aggregatedOutput) item = { ...item, aggregatedOutput: cap.text };
  const plain = itemBody(item, output, true, { fg: (_c: string, s: string) => s, bold: (s: string) => s }).trim();
  const content: any[] = [{ type: "text", text: [itemSummary(item, output), plain].filter(Boolean).join("\n") }];
  const path = item.type === "imageView" ? item.path : item.type === "imageGeneration" ? (item.savedPath ?? item.path) : undefined;
  if (path && IMAGE_TYPES[extname(path).toLowerCase()]) {
    try {
      const data = readFileSync(isAbsolute(path) ? path : join(cwd, path)).toString("base64");
      content.push({ type: "image", data, mimeType: IMAGE_TYPES[extname(path).toLowerCase()] });
    } catch {}
  }
  const truncation = cap.truncated ? { truncated: true, totalLines: cap.totalLines } : undefined;
  return { content, details: { item, output, truncation }, isError: item.status === "failed" || !!item.error };
}

function registerDisplayTool(pi: ExtensionAPI, name: string, label: string) {
  pi.registerTool({
    name,
    label,
    description: "Shows an action the Codex harness performed. Only the codex provider calls it.",
    parameters: Type.Object({
      itemId: Type.String(),
      type: Type.String(),
      command: Type.Optional(Type.String()),
      path: Type.Optional(Type.String()),
      query: Type.Optional(Type.String()),
      task: Type.Optional(Type.String()),
    }),
    defaultActive: false,
    async execute(_id: string, params: any, signal: AbortSignal | undefined, onUpdate: any, ctx: ExtensionContext) {
      state.ctx = ctx;
      const t = track(params.itemId);
      const progress = () => onUpdate?.({ content: [{ type: "text", text: t.output.slice(-4000) }], details: { item: t.item, output: t.output } });
      await new Promise<void>((resolve) => {
        if (t.completed) return resolve();
        const tick = () => {
          if (t.completed || state.active?.status) {
            t.listeners.delete(tick);
            resolve();
          } else progress();
        };
        t.listeners.add(tick);
        // A turn that ends (interrupt, failure) without completing this item must still release it.
        const endWatch = setInterval(() => {
          if (state.active?.status && !t.completed) {
            clearInterval(endWatch);
            tick();
          }
          if (t.completed) clearInterval(endWatch);
        }, 500);
        signal?.addEventListener(
          "abort",
          () => {
            interrupt();
            clearInterval(endWatch);
            t.listeners.delete(tick);
            resolve();
          },
          { once: true },
        );
      });
      const r = toolResult(t.item, t.output, ctx.cwd);
      if (r.isError) throw new Error(r.content[0].text);
      return r;
    },
    renderCall(args: any, theme: any) {
      const detail = args.command ?? args.path ?? args.query ?? args.task ?? args.type;
      return text(`${theme.fg("toolTitle", theme.bold(label))} ${theme.fg("muted", detail ?? "")}`);
    },
    renderResult(result: any, opts: any, theme: any) {
      const d = result.details ?? {};
      if (!d.item) return text(theme.fg("toolOutput", result.content?.[0]?.text ?? ""));
      return text(itemBody(d.item, d.output ?? "", opts.expanded, theme));
    },
  } as any);
}

function isCodex(ctx: ExtensionContext | undefined) {
  return ctx?.model?.provider === PROVIDER;
}

async function loadModels(cwd: string) {
  await state.server.start(cwd);
  const res = await state.server.request("model/list", {}, 20_000);
  const seen = new Set<string>();
  return (res?.data ?? [])
    .filter((m: any) => !m.hidden && !seen.has(m.model ?? m.id) && seen.add(m.model ?? m.id))
    .map((m: any) => ({
      id: m.model ?? m.id,
      name: `${m.displayName ?? m.id} (Codex harness)`,
      reasoning: (m.supportedReasoningEfforts ?? []).length > 0,
      input: (m.inputModalities ?? ["text"]).filter((x: string) => x === "text" || x === "image"),
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 272_000,
      maxTokens: 128_000,
    }));
}

export default async function (pi: ExtensionAPI) {
  state.server.onNotification = (method, params) => onNotification(pi, method, params);
  state.server.onRequest = (id, method, params) =>
    handleServerRequest(id, method, params).catch((err: any) => state.server.respondError(id, -32603, String(err?.message ?? err)));
  state.onRequestResolved = (id) => resolvedElsewhere(id as any);
  state.server.onExit = (reason) => {
    state.loaded.clear();
    state.lastTurn.clear();
    const t = state.active;
    if (t && !t.status) {
      t.status = "failed";
      t.error = reason;
      (t.queue as any).push({ k: "end" });
      t.markEnded?.();
    }
  };
  state.onSpontaneousTurn = () =>
    pi.sendMessage({ customType: "codex-continue", content: "Codex is continuing on its own.", display: false }, { triggerTurn: true, deliverAs: "followUp" });

  let models: any[] = [];
  try {
    models = await loadModels(process.cwd());
  } catch (e) {
    state.startError = e instanceof Error ? e.message : String(e);
  }
  if (models.length)
    pi.registerProvider(PROVIDER, {
      name: "Codex (app-server)",
      baseUrl: "codex://app-server",
      apiKey: "codex",
      api: "codex-app-server",
      models,
      streamSimple: streamCodex,
    } as any);

  for (const name of TOOL_NAMES) {
    const def = Object.values(DISPLAY_TOOLS).find((t) => t.name === name) ?? FALLBACK_TOOL;
    registerDisplayTool(pi, name, def.label);
  }

  pi.registerEntryRenderer("codex-steer", (entry: any, _o: any, theme: any) => text(theme.fg("muted", `↳ steer: ${entry.data?.text ?? ""}`)));
  pi.registerEntryRenderer(TURN_ENTRY, () => ({ render: () => [], invalidate() {} }) as any);
  pi.registerEntryRenderer("codex-mode", () => ({ render: () => [], invalidate() {} }) as any);

  /** Display tools exist only while a Codex model is selected, so other models never see them. */
  const syncTools = (ctx: ExtensionContext, provider = ctx.model?.provider) => {
    const active = new Set(pi.getActiveTools() as string[]);
    const want = provider === PROVIDER;
    let changed = false;
    for (const n of TOOL_NAMES) {
      if (want && !active.has(n)) (active.add(n), (changed = true));
      if (!want && active.has(n)) (active.delete(n), (changed = true));
    }
    if (changed) pi.setActiveTools([...active]);
  };

  pi.on("session_start", async (_e: any, ctx: ExtensionContext) => {
    state.ctx = ctx;
    if (state.openOnModel) {
      const target = ctx.modelRegistry.find(PROVIDER, state.openOnModel);
      state.openOnModel = undefined;
      if (target && !isCodex(ctx)) await pi.setModel(target);
    }
    state.threadId = branchAnchor(ctx)?.threadId;
    state.active = undefined;
    state.plan = undefined;
    state.goal = undefined;
    state.agents.clear();
    state.diffs.clear();
    for (const e of ctx.sessionManager.getEntries() as any[])
      if (e.type === "custom" && e.customType === "codex-mode" && e.data) state.mode = e.data;
    renderPlan();
    renderStatus();
    syncTools(ctx);
    if (state.startError && ctx.hasUI) ctx.ui.notify(`Codex bridge: ${state.startError}`, "warning");
  });
  pi.on("thinking_level_select", async () => {
    state.effortChosen = true;
  });
  pi.on("model_select", async (e: any, ctx: ExtensionContext) => {
    syncTools(ctx, e.model?.provider);
    if (e.model?.provider !== PROVIDER) {
      ctx.ui.setWidget("codex-plan", undefined);
      ctx.ui.setStatus("codex", undefined);
    }
  });
  pi.on("before_agent_start", async (_e: any, ctx: ExtensionContext) => {
    state.ctx = ctx;
    syncTools(ctx);
  });
  pi.on("session_tree", async (_e: any, ctx: ExtensionContext) => {
    state.ctx = ctx;
    state.threadId = branchAnchor(ctx)?.threadId;
  });

  // Mark where each Codex turn ends on the pi branch, so /tree, /fork and /clone find the right thread.
  pi.on("agent_end", async (_e: any, ctx: ExtensionContext) => {
    const t = state.active;
    if (!isCodex(ctx) || !t?.turnId || t.recorded) return;
    t.recorded = true;
    pi.appendEntry(TURN_ENTRY, { threadId: t.threadId, turnId: t.turnId, ...(t.review && { review: true }) });
    // Like Codex: after Plan mode proposes a plan, offer to implement it.
    if (state.planMode && state.planProposed && t.status === "completed" && ctx.hasUI) {
      state.planProposed = false;
      const pick = await ctx.ui.select("Implement this plan?", ["Yes, implement this plan", "No, stay in Plan mode"]);
      if (pick?.startsWith("Yes")) {
        state.planMode = false;
        renderStatus();
        pi.sendUserMessage("Implement the plan.", { deliverAs: "followUp" });
      }
    }
  });

  // Codex compacts by itself; pi's /compact asks Codex to compact now instead of summarizing.
  pi.on("session_before_compact", async (e: any, ctx: ExtensionContext) => {
    if (!isCodex(ctx)) return;
    if (e.reason === "manual" && state.threadId) {
      await state.server.request("thread/compact/start", { threadId: state.threadId }).catch((err) => ctx.ui.notify(String(err), "error"));
      ctx.ui.notify("Codex is compacting the conversation", "info");
    }
    return { cancel: true };
  });

  pi.on("session_info_changed", async (e: any) => {
    if (state.threadId && e.name) state.server.request("thread/name/set", { threadId: state.threadId, name: e.name }).catch(() => {});
  });

  // Typing while Codex works steers the running turn, like Codex's own composer.
  pi.on("input", async (e: any, ctx: ExtensionContext) => {
    const t = state.active;
    if (e.source === "extension" || e.streamingBehavior !== "steer" || !isCodex(ctx) || !t?.turnId || t.status) return { action: "continue" };
    await state.server.request("turn/steer", { threadId: t.threadId, expectedTurnId: t.turnId, input: [{ type: "text", text: e.text, text_elements: [] }] });
    pi.appendEntry("codex-steer", { text: e.text });
    return { action: "handled" };
  });

  pi.on("session_shutdown", async (e: any) => {
    if (e.reason === "quit") state.server.stop();
  });

  registerCommands(pi);
}

/**
 * Codex commands need a Codex-harness model. pi's own `openai-codex` provider offers the same models
 * on pi's harness, so offer to switch to the matching one here (same id when there is one) and go on.
 */
async function needCodex(pi: ExtensionAPI, ctx: ExtensionContext): Promise<boolean> {
  if (isCodex(ctx)) return true;
  const all = ctx.modelRegistry.getAll().filter((m) => m.provider === PROVIDER);
  const target = (ctx.model && all.find((m) => m.id === ctx.model!.id)) ?? all[0];
  if (!target) {
    ctx.ui.notify("Codex isn't available. Is the codex CLI installed and signed in? (codex login status)", "error");
    return false;
  }
  const current = ctx.model ? `${ctx.model.name ?? ctx.model.id} on ${ctx.model.provider}` : "no model";
  const ok = await ctx.ui.confirm("Switch to the Codex harness?", `This command runs on Codex's own harness. You're on ${current}, which uses pi's harness. Switch to ${target.name}?`);
  if (!ok) return false;
  if (await pi.setModel(target)) return true;
  ctx.ui.notify(`Couldn't switch to ${target.name}`, "error");
  return false;
}

function registerCommands(pi: ExtensionAPI) {
  // pi's built-in /compact runs before extension commands and refuses short pi transcripts,
  // and a Codex session's pi transcript is always short (Codex holds the real context).
  pi.registerCommand("codex-compact", {
    description: "Codex: compact the conversation now (Codex also compacts on its own when full)",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      if (!(await needCodex(pi, ctx))) return;
      if (!state.threadId) return ctx.ui.notify("Nothing to compact yet", "info");
      await state.server.request("thread/compact/start", { threadId: state.threadId });
      ctx.ui.notify("Codex is compacting the conversation", "info");
    },
  });

  pi.registerCommand("plan", {
    description: "Codex: toggle Plan mode (read-only; Codex proposes a plan before changing anything)",
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      if (!(await needCodex(pi, ctx))) return;
      state.planMode = args.trim() === "off" ? false : args.trim() === "on" ? true : !state.planMode;
      renderStatus();
      ctx.ui.notify(state.planMode ? "Plan mode on — Codex reads and plans, but changes nothing" : "Plan mode off", "info");
    },
  });

  pi.registerCommand("diff", {
    description: "Codex: show this turn's changes (or git diff)",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      const diff = (state.active?.turnId && state.diffs.get(state.active.turnId)) || [...state.diffs.values()].at(-1);
      let body = diff;
      if (!body) {
        const r = await pi.exec("git", ["diff", "HEAD"], { cwd: ctx.cwd } as any).catch(() => undefined);
        body = (r as any)?.stdout;
      }
      if (!body?.trim()) return ctx.ui.notify("No changes", "info");
      const theme = (ctx.ui as any).theme;
      await pager(ctx, "Diff", theme ? colorDiff(body, theme) : body.split("\n"));
    },
  });

  pi.registerCommand("review", {
    description: "Codex: review changes (uncommitted, branch, commit or custom)",
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      if (!(await needCodex(pi, ctx))) return;
      const choice = args.trim()
        ? "Custom review instructions"
        : await ctx.ui.select("Review", ["Review uncommitted changes", "Review against a base branch", "Review a commit", "Custom review instructions"]);
      if (!choice) return;
      let target: any;
      let label: string;
      if (choice.startsWith("Review uncommitted")) {
        target = { type: "uncommittedChanges" };
        label = "uncommitted changes";
      } else if (choice.startsWith("Review against")) {
        const branch = await ctx.ui.input("Base branch", "main");
        if (!branch) return;
        target = { type: "baseBranch", branch };
        label = `changes against ${branch}`;
      } else if (choice.startsWith("Review a commit")) {
        const sha = await ctx.ui.input("Commit SHA", "HEAD");
        if (!sha) return;
        target = { type: "commit", sha, title: null };
        label = `commit ${sha}`;
      } else {
        const instructions = args.trim() || (await ctx.ui.input("What should Codex review?", ""));
        if (!instructions) return;
        target = { type: "custom", instructions };
        label = instructions;
      }
      state.pendingReview = target;
      pi.sendUserMessage(`Review ${label}`);
    },
  });

  pi.registerCommand("goal", {
    description: "Codex: set, show, pause, resume or clear the thread goal",
    getArgumentCompletions: (p: string) => ["pause", "resume", "clear"].filter((x) => x.startsWith(p)).map((value) => ({ value, label: value })),
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      if (!(await needCodex(pi, ctx))) return;
      const { threadId } = await ensureThread(ctx, ctx.model!.id);
      state.threadId = threadId;
      const a = args.trim();
      if (!a) {
        const r = await state.server.request("thread/goal/get", { threadId });
        state.goal = r.goal;
        renderStatus();
        return ctx.ui.notify(r.goal ? `Goal (${r.goal.status}): ${r.goal.objective}\n${r.goal.tokensUsed} tokens · ${r.goal.timeUsedSeconds}s` : "No goal set. /goal <objective> sets one.", "info");
      }
      if (a === "clear") await state.server.request("thread/goal/clear", { threadId });
      else if (a === "pause") await state.server.request("thread/goal/set", { threadId, status: "paused" });
      else if (a === "resume") await state.server.request("thread/goal/set", { threadId, status: "active" });
      else await state.server.request("thread/goal/set", { threadId, objective: a, status: "active" });
      ctx.ui.notify(a === "clear" ? "Goal cleared" : a === "pause" ? "Goal paused" : a === "resume" ? "Goal resumed" : "Goal set — Codex works until it is done", "info");
    },
  });

  pi.registerCommand("agents", {
    description: "Codex: subagents of this thread — open one to read its transcript",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      if (!(await needCodex(pi, ctx))) return;
      const list = [...state.agents.values()];
      if (!list.length) return ctx.ui.notify("No subagents in this thread yet", "info");
      const theme = (ctx.ui as any).theme;
      const labels = list.map((a) => `${theme ? statusDot(a.status, theme) : "●"} ${a.name} · ${a.status}${a.model ? " · " + a.model : ""}`);
      const pick = await ctx.ui.select("Subagents", labels);
      if (!pick) return;
      const agent = list[labels.indexOf(pick)];
      const r = await state.server.request("thread/read", { threadId: agent.threadId, includeTurns: true });
      await pager(ctx, `Agent ${agent.name}`, threadTranscript(r.thread, theme));
    },
  });

  pi.registerCommand("approvals", {
    description: "Codex: choose what Codex may do without asking",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      const presets: Record<string, { approvalPolicy: string; sandbox: string }> = {
        "Read Only — read files; ask before edits and commands": { approvalPolicy: "on-request", sandbox: "read-only" },
        "Auto — edit and run in this folder; ask to go outside it (default)": { approvalPolicy: "on-request", sandbox: "workspace-write" },
        "Untrusted — ask before anything not known to be safe": { approvalPolicy: "untrusted", sandbox: "workspace-write" },
        "Full Access — no sandbox, never ask": { approvalPolicy: "never", sandbox: "danger-full-access" },
      };
      const current = Object.entries(presets).find(([, v]) => v.approvalPolicy === state.mode.approvalPolicy && v.sandbox === state.mode.sandbox)?.[0];
      const pick = await ctx.ui.select(`Approvals (now: ${current?.split(" —")[0] ?? "custom"})`, Object.keys(presets));
      if (!pick) return;
      if (pick.startsWith("Full Access") && !(await ctx.ui.confirm("Full Access", "Codex will run any command and edit any file without asking, outside the sandbox. Continue?"))) return;
      state.mode = presets[pick];
      pi.appendEntry("codex-mode", state.mode);
      ctx.ui.notify(`Approvals: ${pick.split(" —")[0]}`, "info");
    },
  });

  pi.registerCommand("ps", {
    description: "Codex: background terminals still running, with their output",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      const running = [...state.items.values()].filter(isBackground);
      if (!running.length) return ctx.ui.notify("No background terminals", "info");
      const label = (t: (typeof running)[number]) => `${t.item.processId} · ${String(displayArgs(t.item).command ?? "").split("\n")[0]!.slice(0, 80)}`;
      const pick = await ctx.ui.select(`Background terminals (${running.length})`, running.map(label));
      const t = running.find((r) => label(r) === pick);
      if (!t) return;
      const out = (t.output || t.item.aggregatedOutput || "").trimEnd();
      await pager(ctx, label(t), out ? out.split("\n").slice(-500) : ["(no output yet)"]);
    },
  });

  pi.registerCommand("status", {
    description: "Codex: account, limits, model and context usage",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      await state.server.start(ctx.cwd);
      const [acct, limits] = await Promise.all([
        state.server.request("account/read", {}).catch(() => undefined),
        state.server.request("account/rateLimits/read", {}).catch(() => undefined),
      ]);
      const a = acct?.account;
      const lines = [
        `Model       ${ctx.model?.provider}/${ctx.model?.id}`,
        `Account     ${a?.email ?? a?.type ?? "not signed in"}${a?.planType ? ` (${a.planType})` : ""}`,
        `Approvals   ${state.mode.approvalPolicy} · sandbox ${state.mode.sandbox}`,
        `Thread      ${state.threadId ?? "none yet"}`,
      ];
      const u = state.tokenUsage;
      if (u) lines.push(`Context     ${u.last.inputTokens.toLocaleString()} / ${u.modelContextWindow?.toLocaleString() ?? "?"} tokens`, `Session     ${u.total.totalTokens.toLocaleString()} tokens`);
      const rl = limits?.rateLimits ?? limits;
      for (const [k, w] of Object.entries({ "5h limit": rl?.primary, "Weekly": rl?.secondary }) as [string, any][])
        if (w) lines.push(`${k.padEnd(11)} ${Math.round(w.usedPercent)}% used${w.resetsAt ? ` · resets ${new Date(w.resetsAt * 1000).toLocaleString()}` : ""}`);
      if (state.goal) lines.push(`Goal        ${state.goal.status}: ${state.goal.objective}`);
      await pager(ctx, "Codex status", lines);
    },
  });

  pi.registerCommand("threads", {
    description: "Codex: all Codex threads — open, rename, archive, unarchive, delete",
    getArgumentCompletions: (p: string) => (["archived"].filter((x) => x.startsWith(p)).map((value) => ({ value, label: value }))),
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      await state.server.start(ctx.cwd);
      const archived = args.trim() === "archived";
      const r = await state.server.request("thread/list", { archived, limit: 50, sortKey: "updated_at" }).catch(() => state.server.request("thread/list", { archived, limit: 50 }));
      const threads: any[] = (r?.data ?? []).filter((t: any) => !t.parentThreadId);
      if (!threads.length) return ctx.ui.notify(archived ? "No archived threads" : "No Codex threads yet", "info");
      const labels = threads.map((t) => `${(t.name || t.preview || "(empty)").replace(/\s+/g, " ").slice(0, 60)} · ${new Date(t.updatedAt * 1000).toLocaleString()} · ${t.cwd}`);
      const pick = await ctx.ui.select(archived ? "Archived Codex threads" : "Codex threads", labels);
      if (!pick) return;
      const thread = threads[labels.indexOf(pick)];
      const actions = archived ? ["Unarchive", "Delete"] : ["Open in a new pi session", "Rename", "Archive", "Delete"];
      const action = await ctx.ui.select(pick, actions);
      if (!action) return;
      const threadId = thread.id;
      if (action === "Unarchive") await state.server.request("thread/unarchive", { threadId });
      else if (action === "Archive") await state.server.request("thread/archive", { threadId });
      else if (action === "Rename") {
        const name = await ctx.ui.input("New name", thread.name ?? "");
        if (!name) return;
        await state.server.request("thread/name/set", { threadId, name });
      } else if (action === "Delete") {
        if (!(await ctx.ui.confirm("Delete thread", "Delete this Codex thread permanently? This cannot be undone."))) return;
        await state.server.request("thread/delete", { threadId });
      } else {
        // Listing and managing threads works from any model; continuing one needs the Codex harness.
        if (!(await needCodex(pi, ctx))) return;
        return openThread(ctx, threadId);
      }
      ctx.ui.notify(`${action}d`, "info");
    },
  });

  pi.registerCommand("revert", {
    description: "Codex: undo back to before an earlier turn (conversation and Codex's checkpoint)",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      if (!(await needCodex(pi, ctx))) return;
      const turns = revertTurns(ctx.sessionManager.getBranch() as any[], TURN_ENTRY);
      if (!turns.length) return ctx.ui.notify("No Codex turns to revert on this branch", "info");
      const labels = turns.map((t, i) => `${i + 1}. ${t.label}`).reverse();
      const pick = await ctx.ui.select("Revert to before…", labels);
      if (!pick) return;
      const t = turns[turns.length - 1 - labels.indexOf(pick)];
      if (!(await ctx.ui.confirm("Revert", `Undo "${t.label}" and every turn after it? Codex restores its checkpoint for those turns.`))) return;
      await ctx.waitForIdle();
      if (state.lastTurn.get(t.threadId) === undefined) await ensureThread(ctx, ctx.model!.id);
      try {
        await state.server.request("thread/revert", { threadId: t.threadId, beforeTurnId: t.turnId });
      } catch (err: any) {
        return ctx.ui.notify(`Codex couldn't revert: ${err?.message ?? err}`, "error");
      }
      const idx = turns.indexOf(t);
      state.lastTurn.set(t.threadId, idx > 0 ? turns[idx - 1].turnId : undefined);
      if (t.parentId) await ctx.navigateTree(t.parentId, { summarize: false });
      ctx.ui.notify("Reverted", "info");
    },
  });
}

function threadTranscript(thread: any, theme: any): string[] {
  const out: string[] = [];
  const fg = (c: string, s: string) => (theme ? theme.fg(c, s) : s);
  for (const turn of thread?.turns ?? [])
    for (const item of turn.items ?? []) {
      if (item.type === "userMessage") out.push(fg("accent", "› " + item.content.map((c: any) => c.text ?? `[${c.type}]`).join(" ")), "");
      else if (item.type === "agentMessage") out.push(...item.text.split("\n"), "");
      else if (item.type === "reasoning") continue;
      else {
        const tool = toolFor(item.type);
        out.push(fg("toolTitle", `● ${tool.label}`) + " " + fg("muted", itemSummary(item, item.aggregatedOutput ?? "")));
        const body = itemBody(item, item.aggregatedOutput ?? "", false, theme ?? { fg: (_: string, s: string) => s, bold: (s: string) => s });
        if (body) out.push(...body.split("\n").map((l) => "  " + l));
        out.push("");
      }
    }
  return out;
}

/** Open a Codex thread (started in Codex or elsewhere) as a new pi session with its history shown. */
async function openThread(ctx: ExtensionCommandContext, threadId: string) {
  const r = await state.server.request("thread/resume", { threadId, cwd: ctx.cwd });
  state.loaded.add(threadId);
  const turns = r.thread.turns ?? [];
  state.lastTurn.set(threadId, turns.at(-1)?.id);
  // Read everything from ctx now: inside setup pi has already retired this ctx, and touching it fails the switch.
  const model = ctx.model;
  const cwd = ctx.cwd;
  // pi starts the new session on its default model; session_start there puts it back on this Codex model.
  state.openOnModel = model?.provider === PROVIDER ? model.id : undefined;
  await ctx.newSession({
    setup: async (sm: any) => {
      for (const turn of turns) {
        for (const item of turn.items ?? []) {
          if (item.type === "userMessage") {
            const text = item.content.map((c: any) => c.text ?? "").join("\n");
            sm.appendMessage({ role: "user", content: [{ type: "text", text }], timestamp: turn.startedAt ? turn.startedAt * 1000 : Date.now() });
          } else if (item.type === "agentMessage") {
            sm.appendMessage(assistant(model, [{ type: "text", text: item.text }]));
          } else if (!["reasoning", "plan", "hookPrompt"].includes(item.type)) {
            const tool = toolFor(item.type);
            const args = { itemId: item.id, type: item.type, ...displayArgs(item) };
            sm.appendMessage(assistant(model, [{ type: "toolCall", id: item.id, name: tool.name, arguments: args }], "toolUse"));
            const res = toolResult(item, item.aggregatedOutput ?? "", cwd);
            sm.appendMessage({ role: "toolResult", toolCallId: item.id, toolName: tool.name, content: res.content, details: res.details, isError: res.isError, timestamp: Date.now() });
          }
        }
        sm.appendCustomEntry(TURN_ENTRY, { threadId, turnId: turn.id });
      }
      if (r.thread.name) sm.appendSessionInfo(r.thread.name);
    },
  });
}

function assistant(model: any, content: any[], stopReason = "stop") {
  return {
    role: "assistant",
    content,
    api: "codex-app-server",
    provider: PROVIDER,
    model: model?.provider === PROVIDER ? model.id : "codex",
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason,
    timestamp: Date.now(),
  };
}

