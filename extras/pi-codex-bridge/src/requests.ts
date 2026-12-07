import { liveCtx, liveUi, state } from "./bridge.ts";
import { commandChoices, shellCommand } from "./items.ts";
import { relative, isAbsolute } from "node:path";

type Id = number | string;

/** Dialogs Codex is waiting on, closed when Codex resolves the request itself (turn ended, auto-review). */
const open = new Map<string, AbortController>();

export function resolvedElsewhere(requestId: Id) {
  open.get(String(requestId))?.abort();
  open.delete(String(requestId));
}

function dialog(id: Id) {
  const c = new AbortController();
  open.set(String(id), c);
  return { signal: c.signal, done: () => open.delete(String(id)) };
}

const ui = liveUi;

async function choose(id: Id, title: string, choices: { label: string; decision: any }[]) {
  const u = ui();
  if (!u) return "decline";
  const d = dialog(id);
  const pick = await u.select(title, choices.map((c) => c.label), { signal: d.signal, blockedKind: "permission" } as any);
  d.done();
  if (d.signal.aborted) return undefined;
  return choices.find((c) => c.label === pick)?.decision ?? "cancel";
}

function filePreview(itemId: string): string {
  const item = state.items.get(itemId)?.item;
  const lines: string[] = [];
  for (const c of item?.changes ?? []) {
    const cwd = liveCtx()?.cwd;
    const r = cwd && isAbsolute(c.path) ? relative(cwd, c.path) : c.path;
    const path = r.startsWith("..") ? c.path : r;
    lines.push(`${typeof c.kind === "string" ? c.kind : (c.kind?.type ?? "update")} ${path}`);
    lines.push(...String(c.diff ?? "").split("\n").slice(0, 30));
  }
  return lines.join("\n");
}

export async function handleServerRequest(id: Id, method: string, p: any) {
  const s = state.server;
  try {
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const cwd = liveCtx()?.cwd;
        const where = p.cwd && cwd && p.cwd !== cwd ? `  in ${p.cwd}` : "";
        const title = [`Allow Codex to run:`, `  ${shellCommand(p.command ?? "(command)")}`, where, p.reason ? `Reason: ${p.reason}` : "", p.networkApprovalContext ? `Network: ${JSON.stringify(p.networkApprovalContext)}` : ""]
          .filter(Boolean)
          .join("\n");
        const decision = await choose(id, title, commandChoices(p));
        if (decision !== undefined) s.respond(id, { decision });
        return;
      }
      case "item/fileChange/requestApproval": {
        const title = [`Allow Codex to edit files?`, p.reason ? `Reason: ${p.reason}` : "", p.grantRoot ? `Grants write access to ${p.grantRoot}` : "", filePreview(p.itemId)].filter(Boolean).join("\n");
        const decision = await choose(id, title, [
          { label: "Yes, proceed", decision: "accept" },
          { label: "Yes, and don't ask again for these files this session", decision: "acceptForSession" },
          { label: "No, and tell Codex what to do differently", decision: "decline" },
          { label: "No, stop this turn", decision: "cancel" },
        ]);
        if (decision !== undefined) s.respond(id, { decision });
        return;
      }
      case "item/permissions/requestApproval": {
        const title = `Codex asks for more permissions${p.reason ? `: ${p.reason}` : ""}\n${JSON.stringify(p.permissions ?? {}, null, 2)}`;
        const decision = await choose(id, title, [
          { label: "Allow for this turn", decision: "turn" },
          { label: "Allow for this session", decision: "session" },
          { label: "Deny", decision: "deny" },
        ]);
        if (decision === undefined) return;
        s.respond(id, decision === "deny" ? { permissions: {}, scope: "turn" } : { permissions: p.permissions ?? {}, scope: decision });
        return;
      }
      // Legacy (v1) approval requests.
      case "execCommandApproval":
      case "applyPatchApproval": {
        const what = method === "execCommandApproval" ? `run: ${(p.command ?? []).join?.(" ") ?? p.command}` : "apply a patch";
        const decision = await choose(id, `Allow Codex to ${what}?${p.reason ? `\nReason: ${p.reason}` : ""}`, [
          { label: "Yes, proceed", decision: "approved" },
          { label: "Yes, and don't ask again this session", decision: "approved_for_session" },
          { label: "No", decision: "denied" },
          { label: "No, stop this turn", decision: "abort" },
        ]);
        if (decision !== undefined) s.respond(id, { decision });
        return;
      }
      case "item/tool/requestUserInput": {
        const u = ui();
        const answers: Record<string, { answers: string[] }> = {};
        const d = dialog(id);
        for (const q of p.questions ?? []) {
          if (!u || d.signal.aborted) break;
          const prompt = q.header ? `${q.header}\n${q.question}` : q.question;
          let answer: string | undefined;
          if (q.options?.length && !q.isSecret) {
            const labels = q.options.map((o: any) => (o.description ? `${o.label} — ${o.description}` : o.label));
            if (q.isOther) labels.push("Other…");
            const pick = await u.select(prompt, labels, { signal: d.signal, blockedKind: "question" } as any);
            if (pick === "Other…") answer = await u.input(prompt, "", { signal: d.signal } as any);
            else if (pick) answer = q.options[labels.indexOf(pick)].label;
          } else answer = await u.input(prompt, "", { signal: d.signal } as any);
          if (answer) answers[q.id] = { answers: [answer] };
        }
        d.done();
        if (!d.signal.aborted) s.respond(id, { answers });
        return;
      }
      case "mcpServer/elicitation/request": {
        const u = ui();
        const d = dialog(id);
        if (!u) return s.respond(id, { action: "decline", content: null, _meta: null });
        if (p.mode === "url") {
          const ok = await u.confirm(`${p.serverName} needs you to finish in the browser`, `${p.message}\n\n${p.url}\n\nContinue once done?`, { signal: d.signal } as any);
          d.done();
          if (!d.signal.aborted) s.respond(id, { action: ok ? "accept" : "decline", content: null, _meta: null });
          return;
        }
        const props: Record<string, any> = p.requestedSchema?.properties ?? {};
        const content: Record<string, unknown> = {};
        const ok = await u.confirm(`${p.serverName} asks for input`, p.message ?? "", { signal: d.signal } as any);
        if (ok)
          for (const [key, schema] of Object.entries(props)) {
            if (d.signal.aborted) break;
            const label = schema.title ?? schema.description ?? key;
            if (schema.enum?.length) content[key] = await u.select(label, schema.enum.map(String), { signal: d.signal } as any);
            else if (schema.type === "boolean") content[key] = await u.confirm(label, schema.description ?? "", { signal: d.signal } as any);
            else {
              const v = await u.input(label, schema.default != null ? String(schema.default) : "", { signal: d.signal } as any);
              content[key] = schema.type === "number" || schema.type === "integer" ? Number(v) : v;
            }
          }
        d.done();
        if (!d.signal.aborted) s.respond(id, ok ? { action: "accept", content, _meta: null } : { action: "decline", content: null, _meta: null });
        return;
      }
      default:
        // We register no client-side dynamic tools and do not manage ChatGPT tokens.
        s.respondError(id, -32601, `pi-codex-bridge does not handle ${method}`);
    }
  } catch (e) {
    s.respondError(id, -32603, e instanceof Error ? e.message : String(e));
  }
}
