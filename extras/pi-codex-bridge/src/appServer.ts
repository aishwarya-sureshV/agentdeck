import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

/** PI_CODEX_BRIDGE_LOG=/path/file logs every app-server message, for debugging. */
const LOG = process.env.PI_CODEX_BRIDGE_LOG;
const log = (dir: string, s: string) => LOG && appendFileSync(LOG, `${new Date().toISOString()} ${dir} ${s.slice(0, 2000)}\n`);

type Id = number | string;
type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer?: NodeJS.Timeout };

export type NotificationHandler = (method: string, params: any) => void;
export type RequestHandler = (id: Id, method: string, params: any) => unknown;

/**
 * NDJSON JSON-RPC client for `codex app-server` over stdio.
 * One process serves every thread of this pi process.
 */
export class AppServer {
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<Id, Pending>();
  private starting?: Promise<void>;
  onNotification: NotificationHandler = () => {};
  onRequest: RequestHandler = () => {};
  onExit: (reason: string) => void = () => {};
  stderrTail = "";

  constructor(private bin = process.env.CODEX_BIN || "codex") {}

  get running() {
    return !!this.child && this.child.exitCode === null;
  }

  start(cwd: string): Promise<void> {
    if (this.running && this.starting) return this.starting;
    this.starting = this.spawn(cwd);
    return this.starting;
  }

  private async spawn(cwd: string) {
    const child = spawn(this.bin, ["app-server"], { cwd, stdio: ["pipe", "pipe", "pipe"], env: process.env });
    this.child = child;
    child.stderr.on("data", (b: Buffer) => {
      this.stderrTail = (this.stderrTail + b.toString()).slice(-4000);
    });
    createInterface({ input: child.stdout }).on("line", (line) => this.onLine(line));
    const exited = new Promise<never>((_, reject) => {
      child.once("error", (e) => reject(new Error(`Cannot start codex: ${e.message}`)));
      child.once("exit", (code) => {
        const reason = `codex app-server exited (${code ?? "signal"}) ${this.stderrTail.trim().split("\n").pop() ?? ""}`;
        for (const p of this.pending.values()) p.reject(new Error(reason));
        this.pending.clear();
        this.child = undefined;
        this.starting = undefined;
        this.onExit(reason);
        reject(new Error(reason));
      });
    });
    exited.catch(() => {});
    await Promise.race([
      this.request("initialize", {
        clientInfo: { name: "pi-codex-bridge", title: "pi codex bridge", version: "0.1.0" },
        capabilities: { experimentalApi: true },
      }),
      exited,
    ]);
    this.notify("initialized");
  }

  stop() {
    this.child?.kill();
  }

  request<T = any>(method: string, params?: unknown, timeoutMs = 0): Promise<T> {
    if (!this.child) return Promise.reject(new Error("codex app-server is not running"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const p: Pending = { resolve, reject };
      if (timeoutMs > 0)
        p.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`${method} timed out`));
        }, timeoutMs);
      this.pending.set(id, p);
      this.write({ id, method, params });
    });
  }

  notify(method: string, params?: unknown) {
    this.write(params === undefined ? { method } : { method, params });
  }

  respond(id: Id, result: unknown) {
    this.write({ id, result });
  }

  respondError(id: Id, code: number, message: string) {
    this.write({ id, error: { code, message } });
  }

  private write(msg: object) {
    const line = JSON.stringify(msg);
    log(">>", line);
    this.child?.stdin.write(line + "\n");
  }

  private onLine(line: string) {
    if (!line.trim()) return;
    log("<<", line);
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    // A handler bug must never take pi down with it: log, and answer a request so Codex doesn't wait forever.
    try {
      if (msg.method && msg.id !== undefined) {
        if (msg.method === "currentTime/read") return this.respond(msg.id, { currentTimeAt: Math.floor(Date.now() / 1000) });
        return this.onRequest(msg.id, msg.method, msg.params);
      }
      if (msg.method) return this.onNotification(msg.method, msg.params);
    } catch (err: any) {
      log("!!", `${msg.method}: ${err?.stack ?? err}`);
      if (msg.id !== undefined) this.respondError(msg.id, -32603, String(err?.message ?? err));
      return;
    }
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (p.timer) clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
    else p.resolve(msg.result);
  }
}
