import {
  createAssistantMessageEventStream,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { AppServer } from "./appServer.ts";
import { displayArgs, threadAction, toolFor, type Anchor } from "./items.ts";
export type { Anchor };

export const PROVIDER = "codex";
export const TURN_ENTRY = "codex-turn";

/** Codex items that pi shows as tool cards. Text, reasoning and plans stream inline instead. */
const INLINE_ITEMS = new Set(["agentMessage", "reasoning", "userMessage", "plan"]);


export type ItemTrack = {
  item: any;
  output: string;
  completed: boolean;
  streamedText: boolean;
  shown?: boolean;
  listeners: Set<() => void>;
};

type Ev =
  | { k: "text"; id: string; delta: string }
  | { k: "think"; id: string; delta: string }
  | { k: "tool"; id: string }
  | { k: "end" };

class Queue {
  private items: Ev[] = [];
  get pending() {
    return this.items.length > 0;
  }
  private waiter?: (e: Ev) => void;
  push(e: Ev) {
    const w = this.waiter;
    if (w) {
      this.waiter = undefined;
      w(e);
    } else this.items.push(e);
  }
  next(signal?: AbortSignal): Promise<Ev> {
    const e = this.items.shift();
    if (e) return Promise.resolve(e);
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        this.waiter = undefined;
        reject(new Error("aborted"));
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiter = (ev) => {
        signal?.removeEventListener("abort", onAbort);
        resolve(ev);
      };
    });
  }
}

export type ActiveTurn = {
  threadId: string;
  ended?: Promise<void>;
  markEnded?: () => void;
  turnId?: string;
  queue: Queue;
  status?: string;
  error?: string;
  usage?: any;
  recorded?: boolean;
  review?: boolean;
};

export function newTurn(threadId: string, turnId?: string): ActiveTurn {
  const t: ActiveTurn = { threadId, turnId, queue: new Queue() };
  t.ended = new Promise((r) => (t.markEnded = r));
  return t;
}

export type Agent = { threadId: string; name: string; status: string; message?: string; model?: string };

export type ApprovalMode = { approvalPolicy: string; sandbox: string };

/**
 * Everything the bridge knows about the pi session that is currently open.
 * Kept on globalThis: pi re-runs extension factories on /new, /resume and /fork,
 * and the app-server process and its loaded threads must outlive that.
 */
const g = globalThis as any;
export const state: ReturnType<typeof initialState> = (g.__piCodexBridge ??= initialState());
function initialState() { return {
  server: new AppServer(),
  ctx: undefined as ExtensionContext | undefined,
  threadId: undefined as string | undefined,
  /** Last turn of each thread this app-server has open: lets a pi branch reuse a thread instead of forking it. */
  lastTurn: new Map<string, string | undefined>(),
  loaded: new Set<string>(),
  active: undefined as ActiveTurn | undefined,
  items: new Map<string, ItemTrack>(),
  diffs: new Map<string, string>(),
  agents: new Map<string, Agent>(),
  plan: undefined as { explanation: string | null; plan: { step: string; status: string }[] } | undefined,
  goal: undefined as any,
  rateLimits: undefined as any,
  tokenUsage: undefined as any,
  mode: { approvalPolicy: "on-request", sandbox: "workspace-write" } as ApprovalMode,
  /** Codex Plan mode (/plan): read-only turns that end in a proposed plan. */
  planMode: false,
  /** Set when a Plan-mode turn produced a plan; pi then offers to implement it, like Codex. */
  planProposed: false,
  /** Set by /review: the next user message starts review/start instead of turn/start. */
  pendingReview: undefined as any,
  /** Set by /codex-threads open: the next prompt continues this thread. */
  pendingThread: undefined as string | undefined,
  /** Model id for the session /threads is opening: pi starts new sessions on its default model. */
  openOnModel: undefined as string | undefined,
  /** Set once you pick a thinking level in pi; until then Codex uses its own config (model_reasoning_effort). */
  effortChosen: false,
  itemListeners: new Set<(id: string) => void>(),
  /** A turn Codex started by itself (goal continuation); the next pi run adopts it. */
  spontaneous: undefined as ActiveTurn | undefined,
  onSpontaneousTurn: (() => {}) as () => void,
  startError: undefined as string | undefined,
  onRequestResolved: ((_id: unknown) => {}) as (id: unknown) => void,
}; }

/** A Codex background terminal: a command still running after its turn ended (unified exec). */
export const isBackground = (t: ItemTrack) => t.item?.type === "commandExecution" && t.item.processId != null && !t.completed;

/** Forget the last turn's items, keeping background terminals: their output and exit arrive later. */
function clearItems() {
  for (const [id, t] of state.items) if (!isBackground(t)) state.items.delete(id);
}

export function track(id: string): ItemTrack {
  let t = state.items.get(id);
  if (!t) {
    t = { item: { id }, output: "", completed: false, streamedText: false, listeners: new Set() };
    state.items.set(id, t);
  }
  return t;
}

function touch(t: ItemTrack) {
  for (const l of t.listeners) l();
}

/** The current pi ctx, or undefined while pi is between sessions (a ctx captured before newSession/fork/switch throws). */
export function liveCtx(): ExtensionContext | undefined {
  try {
    void state.ctx?.hasUI;
    return state.ctx;
  } catch {
    return undefined;
  }
}
export const liveUi = () => {
  const c = liveCtx();
  return c?.hasUI ? c.ui : undefined;
};

export function branchAnchor(ctx: ExtensionContext): Anchor | undefined {
  const branch = ctx.sessionManager.getBranch() as any[];
  for (let i = branch.length - 1; i >= 0; i--) {
    const e = branch[i];
    if (e.type === "custom" && e.customType === TURN_ENTRY && e.data?.threadId) return e.data as Anchor;
  }
  return undefined;
}

export function threadParams(cwd: string) {
  return { cwd, approvalPolicy: state.mode.approvalPolicy, sandbox: state.mode.sandbox };
}

export async function resumeThread(threadId: string, cwd: string) {
  const res = await state.server.request("thread/resume", { threadId, ...threadParams(cwd) });
  const turns = res?.thread?.turns ?? [];
  state.lastTurn.set(threadId, turns.at(-1)?.id);
  state.loaded.add(threadId);
  return res;
}

/** Make sure the right thread for the current pi branch is loaded, and return its id. */
export async function ensureThread(ctx: ExtensionContext, model: string): Promise<{ threadId: string; fresh: boolean }> {
  const cwd = ctx.cwd;
  await state.server.start(cwd);
  if (state.pendingThread) {
    const threadId = state.pendingThread;
    state.pendingThread = undefined;
    if (!state.loaded.has(threadId)) await resumeThread(threadId, cwd);
    return { threadId, fresh: false };
  }
  const action = threadAction(branchAnchor(ctx), state.lastTurn);
  if (action.kind === "continue") return { threadId: action.threadId, fresh: false };
  if (action.kind === "resume") {
    await resumeThread(action.threadId, cwd);
    return ensureThread(ctx, model);
  }
  const res =
    action.kind === "fork"
      ? await state.server.request("thread/fork", { threadId: action.threadId, lastTurnId: action.turnId, model, ...threadParams(cwd) })
      : await state.server.request("thread/start", { model, ...threadParams(cwd) });
  const threadId = res.thread.id as string;
  state.lastTurn.set(threadId, res.thread.turns?.at(-1)?.id);
  state.loaded.add(threadId);
  const name = ctx.sessionManager.getSessionName();
  if (name) state.server.request("thread/name/set", { threadId, name }).catch(() => {});
  return { threadId, fresh: action.kind === "start" };
}

/** Earlier pi messages from other models, given to a brand-new Codex thread once so it has the context. */
function priorTranscript(context: TranscriptContext): string {
  const lines: string[] = [];
  for (const m of context.messages.slice(0, -1) as any[]) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = typeof m.content === "string" ? m.content : m.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
    if (text.trim()) lines.push(`${m.role === "user" ? "User" : "Assistant"}: ${text.trim()}`);
  }
  return lines.length ? `<previous_conversation>\n${lines.join("\n\n")}\n</previous_conversation>\n\n` : "";
}

function userInput(context: TranscriptContext, preface: string) {
  const last = context.messages.at(-1) as any;
  const parts = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
  const input: any[] = [];
  let text = preface;
  for (const p of parts) {
    if (p.type === "text") text += p.text;
    else if (p.type === "image") input.push({ type: "image", url: `data:${p.mimeType};base64,${p.data}` });
  }
  input.unshift({ type: "text", text, text_elements: [] });
  return input;
}

const EFFORT: Record<string, string> = { minimal: "minimal", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "xhigh" };

async function startTurn(model: Model<any>, context: TranscriptContext, options?: SimpleStreamOptions): Promise<ActiveTurn> {
  const ctx = liveCtx();
  if (!ctx) throw new Error("pi-codex-bridge has no session context yet");
  // An interrupted turn must finish before the thread takes a new one.
  const prev = state.active;
  if (prev && !prev.status) await Promise.race([prev.ended, new Promise((r) => setTimeout(r, 10_000))]);
  const { threadId, fresh } = await ensureThread(ctx, model.id);
  state.threadId = threadId;
  const turn = newTurn(threadId);
  state.active = turn;
  clearItems();
  if (state.pendingReview) {
    const target = state.pendingReview;
    state.pendingReview = undefined;
    const res = await state.server.request("review/start", { threadId, target, delivery: "inline" });
    turn.turnId = res.turn.id;
    turn.review = true;
    state.lastTurn.set(threadId, turn.turnId);
    return turn;
  }
  // pi always passes its default thinking level; sending it would override ~/.codex/config.toml on every turn.
  const effort = state.effortChosen && options?.reasoning ? EFFORT[options.reasoning] : undefined;
  const plan = state.planMode;
  state.planProposed = false;
  const res = await state.server.request("turn/start", {
    threadId,
    input: userInput(context, fresh ? priorTranscript(context) : ""),
    model: model.id,
    effort,
    // Codex's own default: stream reasoning summaries, so the thinking line shows what it's doing instead of going quiet.
    summary: "auto",
    approvalPolicy: plan ? "never" : state.mode.approvalPolicy,
    sandboxPolicy: plan ? { type: "readOnly", networkAccess: false } : sandboxPolicy(state.mode.sandbox, ctx.cwd),
    collaborationMode: { mode: plan ? "plan" : "default", settings: { model: model.id, reasoning_effort: effort ?? null, developer_instructions: null } },
  });
  turn.turnId = res.turn.id;
  // The thread's newest turn is this one from now on, finished or not.
  state.lastTurn.set(threadId, turn.turnId);
  return turn;
}

export function sandboxPolicy(mode: string, cwd: string) {
  if (mode === "danger-full-access") return { type: "dangerFullAccess" };
  if (mode === "read-only") return { type: "readOnly", networkAccess: false };
  return { type: "workspaceWrite", writableRoots: [cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false };
}

export function interrupt(turn = state.active) {
  if (turn?.turnId && !turn.status)
    state.server.request("turn/interrupt", { threadId: turn.threadId, turnId: turn.turnId }).catch(() => {});
}

/** Route one app-server notification. Returns true when it was for the open thread. */
export function onNotification(pi: ExtensionAPI, method: string, p: any) {
  const ui = liveUi();
  const turn = state.active;
  const mine = !p?.threadId || p.threadId === state.threadId;

  if (method === "item/started" || method === "item/completed") {
    const item = p.item;
    if (mine) ui?.setStatus("codex-retry", undefined);
    if (item.type === "collabAgentToolCall" || item.type === "subAgentActivity") noteAgents(item);
    if (!mine) return;
    const t = track(item.id);
    t.item = { ...t.item, ...item };
    if (method === "item/completed") {
      t.completed = true;
      if (!t.streamedText && turn) {
        if (item.type === "agentMessage" && item.text) turn.queue.push({ k: "text", id: item.id, delta: item.text });
        if (item.type === "reasoning") {
          const text = [...(item.summary ?? []), ...(item.content ?? [])].join("\n\n");
          if (text) turn.queue.push({ k: "think", id: item.id, delta: text });
        }
      }
      if (item.type === "plan" && item.text && turn) {
        turn.queue.push({ k: "text", id: item.id, delta: item.text });
        if (state.planMode) state.planProposed = true;
      }
      // A web search starts with an empty query; show its row once Codex knows what it searched.
      if (item.type === "webSearch" && !t.shown && turn) {
        t.shown = true;
        turn.queue.push({ k: "tool", id: item.id });
      }
    } else if (item.type === "webSearch" && !item.query) {
      // row comes on completion
    } else if (!INLINE_ITEMS.has(item.type) && turn) {
      t.shown = true;
      turn.queue.push({ k: "tool", id: item.id });
    }
    // Tell other extensions (open-tui folds tool rows) that Codex has started its final answer.
    if (method === "item/started" && item.type === "agentMessage" && item.phase === "final_answer") {
      try {
        pi.events.emit("codex:final-answer", { threadId: p.threadId, turnId: p.turnId });
      } catch {}
    }
    touch(t);
    for (const l of state.itemListeners) l(item.id);
    return;
  }
  if (method === "serverRequest/resolved") return state.onRequestResolved(p?.requestId);
  if (!mine) return;
  switch (method) {
    case "item/agentMessage/delta":
      track(p.itemId).streamedText = true;
      return turn?.queue.push({ k: "text", id: p.itemId, delta: p.delta });
    case "item/reasoning/summaryTextDelta":
    case "item/reasoning/textDelta":
      track(p.itemId).streamedText = true;
      return turn?.queue.push({ k: "think", id: p.itemId, delta: p.delta });
    case "item/reasoning/summaryPartAdded":
      return turn?.queue.push({ k: "think", id: p.itemId, delta: "\n\n" });
    case "item/commandExecution/outputDelta":
    case "item/fileChange/outputDelta": {
      const t = track(p.itemId);
      t.output += p.delta;
      return touch(t);
    }
    case "item/commandExecution/terminalInteraction": {
      const t = track(p.itemId);
      t.output += `\n⌨ ${p.stdin ?? ""}\n`;
      return touch(t);
    }
    case "item/fileChange/patchUpdated": {
      const t = track(p.itemId);
      t.item = { ...t.item, changes: p.changes };
      return touch(t);
    }
    case "item/mcpToolCall/progress": {
      const t = track(p.itemId);
      t.output += `${p.message ?? ""}\n`;
      return touch(t);
    }
    case "turn/started":
      if (turn && !turn.turnId) turn.turnId = p.turn?.id;
      else if ((!turn || turn.status) && p.turn?.id && p.turn.id !== turn?.turnId && p.threadId === state.threadId) {
        const t = newTurn(p.threadId, p.turn.id);
        state.lastTurn.set(p.threadId, p.turn.id);
        state.active = t;
        state.spontaneous = t;
        clearItems();
        state.onSpontaneousTurn();
      }
      return;
    case "turn/completed":
      ui?.setStatus("codex-retry", undefined);
      state.lastTurn.set(p.threadId, p.turn.id);
      if (turn && (turn.turnId === p.turn.id || !turn.turnId)) {
        turn.turnId = p.turn.id;
        turn.status = p.turn.status;
        turn.error = p.turn.error?.message ?? turn.error;
        turn.queue.push({ k: "end" });
        turn.markEnded?.();
      }
      return;
    case "turn/diff/updated":
      state.diffs.set(p.turnId, p.diff);
      return;
    case "turn/plan/updated":
      state.plan = { explanation: p.explanation, plan: p.plan };
      return renderPlan();
    case "thread/tokenUsage/updated":
      state.tokenUsage = p.tokenUsage;
      if (turn) turn.usage = p.tokenUsage;
      return renderStatus();
    case "account/rateLimits/updated":
      state.rateLimits = p;
      return renderStatus();
    case "thread/goal/updated":
      state.goal = p.goal;
      return renderStatus();
    case "thread/goal/cleared":
      state.goal = undefined;
      return renderStatus();
    case "thread/name/updated":
      if (p.name && liveCtx() && p.name !== liveCtx()!.sessionManager.getSessionName())
        try {
          pi.setSessionName(p.name);
        } catch {} // pi between sessions; the new session syncs its name on start
      return;
    case "thread/compacted":
      return ui?.notify("Codex compacted the conversation", "info");
    case "model/rerouted":
      return ui?.notify(`Codex switched model ${p.fromModel} → ${p.toModel} (${typeof p.reason === "string" ? p.reason : JSON.stringify(p.reason)})`, "warning");
    case "hook/started":
      return ui?.setStatus("codex-hook", `hook: ${p.run?.name ?? p.run?.event ?? "running"}…`);
    case "hook/completed":
      return ui?.setStatus("codex-hook", undefined);
    case "error":
      if (p.willRetry) return ui?.setStatus("codex-retry", `retrying: ${p.error?.message ?? ""}`);
      if (turn) turn.error = p.error?.message;
      return;
    case "warning":
    case "configWarning":
    case "deprecationNotice":
      return; // about this client's use of the API, not for the user (it's in the debug log)
    case "guardianWarning":
      return ui?.notify(p.message ?? p.summary ?? JSON.stringify(p), "warning");
  }
}

function noteAgents(item: any) {
  if (item.type === "subAgentActivity") {
    const a: Agent = state.agents.get(item.agentThreadId) ?? { threadId: item.agentThreadId, name: item.agentPath, status: "running" };
    a.model = item.model ?? a.model;
    state.agents.set(a.threadId, a);
    return;
  }
  for (const id of item.receiverThreadIds ?? []) {
    const a: Agent = state.agents.get(id) ?? { threadId: id, name: item.agentsStates?.[id]?.nickname ?? id.slice(0, 8), status: "pendingInit" };
    const s = item.agentsStates?.[id];
    if (s) {
      a.status = s.status ?? a.status;
      a.message = s.message ?? a.message;
    }
    state.agents.set(id, a);
  }
}

export function renderPlan() {
  const ui = liveUi();
  if (!ui) return;
  if (!state.plan?.plan.length) return ui.setWidget("codex-plan", undefined);
  const mark: Record<string, string> = { completed: "✔", inProgress: "◐", pending: "○" };
  const lines = state.plan.plan.map((s) => `${mark[s.status] ?? "○"} ${s.step}`);
  if (state.plan.explanation) lines.unshift(state.plan.explanation);
  ui.setWidget("codex-plan", lines);
}

export function renderStatus() {
  const ui = liveUi();
  if (!ui) return;
  const parts: string[] = [];
  const u = state.tokenUsage;
  if (u?.modelContextWindow) parts.push(`ctx ${Math.round((u.last.inputTokens / u.modelContextWindow) * 100)}%`);
  const primary = state.rateLimits?.rateLimits?.primary ?? state.rateLimits?.primary;
  if (primary?.usedPercent != null) parts.push(`limit ${Math.round(primary.usedPercent)}%`);
  if (state.goal) parts.push(`goal: ${state.goal.status}`);
  if (state.planMode) parts.push("plan mode");
  ui.setStatus("codex", parts.length ? `codex · ${parts.join(" · ")}` : undefined);
}

function emptyMessage(model: Model<any>): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: "pending" as any,
    timestamp: Date.now(),
  };
}

/**
 * pi provider stream. One call covers one stretch of a Codex turn: it streams text and reasoning,
 * and stops with a `codex_item` tool call whenever Codex starts a command, edit, MCP call, subagent…
 * pi then "runs" that tool (which just waits for Codex to finish the item) and calls back here,
 * and the stream carries on with the same Codex turn.
 */
const FRAME_MS = 16;
const PACE_FRAMES = 6;
const PACE_MIN_CHARS = 2;

export function streamCodex(model: Model<any>, context: TranscriptContext, options?: SimpleStreamOptions): AssistantMessageEventStream {
  const s = createAssistantMessageEventStream();
  const out = emptyMessage(model);
  (async () => {
    let turn: ActiveTurn | undefined;
    try {
      const last = context.messages.at(-1) as any;
      if (state.spontaneous) {
        turn = state.spontaneous;
        state.spontaneous = undefined;
      } else if (last?.role === "toolResult" && state.active && !state.active.status) turn = state.active;
      else if (last?.role === "toolResult" && state.active?.status && state.active.queue.pending) turn = state.active;
      else turn = await startTurn(model, context, options);
      const onAbort = () => interrupt(turn);
      options?.signal?.addEventListener("abort", onAbort, { once: true });
      s.push({ type: "start", partial: out });
      let open: { kind: "text" | "thinking"; id: string; index: number } | undefined;
      const close = () => {
        if (!open) return;
        const b: any = out.content[open.index];
        if (open.kind === "text") s.push({ type: "text_end", contentIndex: open.index, content: b.text, partial: out });
        else s.push({ type: "thinking_end", contentIndex: open.index, content: b.thinking, partial: out });
        open = undefined;
      };
      // Codex sends its answer in tiny uneven bursts; release text on a steady frame tick instead, so it
      // scrolls smoothly. Each frame lets out a share of the backlog (~100ms to drain), and anything that
      // isn't text (a tool, the end) flushes it at once, so nothing waits.
      let backlog = "";
      let nextEv: Promise<Ev> | undefined;
      const emitText = (delta: string) => {
        const b: any = out.content[open!.index];
        b.text += delta;
        s.push({ type: "text_delta", contentIndex: open!.index, delta, partial: out });
      };
      const flush = () => {
        if (backlog && open?.kind === "text") emitText(backlog);
        backlog = "";
      };
      for (;;) {
        nextEv ??= turn.queue.next(options?.signal);
        const ev = backlog ? await Promise.race([nextEv, new Promise<undefined>((r) => setTimeout(r, FRAME_MS))]) : await nextEv;
        if (!ev) {
          const n = Math.min(backlog.length, Math.max(PACE_MIN_CHARS, Math.ceil(backlog.length / PACE_FRAMES)));
          // never split a surrogate pair
          const cut = n < backlog.length && /[\uD800-\uDBFF]/.test(backlog[n - 1]) ? n + 1 : n;
          emitText(backlog.slice(0, cut));
          backlog = backlog.slice(cut);
          continue;
        }
        nextEv = undefined;
        if (ev.k === "text" && open?.kind === "text" && open.id === ev.id) {
          backlog += ev.delta;
          continue;
        }
        flush();
        if (ev.k === "text" || ev.k === "think") {
          const kind = ev.k === "text" ? "text" : "thinking";
          if (!open || open.kind !== kind || open.id !== ev.id) {
            close();
            out.content.push(kind === "text" ? { type: "text", text: "" } : ({ type: "thinking", thinking: "" } as any));
            open = { kind, id: ev.id, index: out.content.length - 1 };
            s.push({ type: kind === "text" ? "text_start" : "thinking_start", contentIndex: open.index, partial: out });
          }
          if (kind === "text") {
            backlog += ev.delta;
            continue;
          }
          const b: any = out.content[open.index];
          b.thinking += ev.delta;
          s.push({ type: "thinking_delta", contentIndex: open.index, delta: ev.delta, partial: out });
          continue;
        }
        close();
        if (ev.k === "tool") {
          const item = state.items.get(ev.id)?.item ?? { id: ev.id };
          const call = { type: "toolCall" as const, id: ev.id, name: toolFor(item.type).name, arguments: { itemId: ev.id, type: item.type ?? "item", ...displayArgs(item) } };
          out.content.push(call);
          const index = out.content.length - 1;
          s.push({ type: "toolcall_start", contentIndex: index, partial: out });
          s.push({ type: "toolcall_end", contentIndex: index, toolCall: call, partial: out });
          out.stopReason = "toolUse";
          break;
        }
        // end of the Codex turn
        const last = turn.usage?.last;
        if (last) {
          out.usage.cacheRead = last.cachedInputTokens ?? 0;
          out.usage.input = Math.max(0, (last.inputTokens ?? 0) - out.usage.cacheRead);
          out.usage.output = last.outputTokens ?? 0;
          out.usage.totalTokens = last.totalTokens ?? out.usage.input + out.usage.cacheRead + out.usage.output;
        }
        if (turn.status === "interrupted") {
          out.stopReason = "aborted";
          out.errorMessage = "Interrupted";
        } else if (turn.status === "failed") {
          out.stopReason = "error";
          out.errorMessage = turn.error ?? "Codex turn failed";
        } else out.stopReason = "stop";
        break;
      }
      options?.signal?.removeEventListener("abort", onAbort);
      if (out.stopReason === "error" || out.stopReason === "aborted") s.push({ type: "error", reason: out.stopReason, error: out });
      else s.push({ type: "done", reason: out.stopReason as any, message: out });
    } catch (e) {
      if (options?.signal?.aborted) interrupt(turn);
      out.stopReason = options?.signal?.aborted ? "aborted" : "error";
      out.errorMessage = e instanceof Error ? e.message : String(e);
      s.push({ type: "error", reason: out.stopReason, error: out });
    }
    s.end();
  })();
  return s;
}
