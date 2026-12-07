#!/usr/bin/env python3
"""Live: resume a pi session after restarting pi (how AgentDeck reopens sessions), and survive codex app-server dying."""
import json, os, re, subprocess, sys, tempfile, time

BRIDGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = sys.argv[1] if len(sys.argv) > 1 else "codex/gpt-6.2-sol"
WORK = tempfile.mkdtemp(prefix="pcb-res-")
LOG = os.path.join(WORK, "bridge.log")
results = []

def check(name, cond, detail=""):
    results.append(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  — {detail}" if detail and not cond else ""), flush=True)

class Pi:
    def __init__(self, *args):
        self.p = subprocess.Popen(["pi", "--mode", "rpc", "-e", BRIDGE, "--model", MODEL, *args], cwd=WORK,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  env={**os.environ, "PI_CODEX_BRIDGE_LOG": LOG})
    def send(self, o):
        self.p.stdin.write((json.dumps(o) + "\n").encode()); self.p.stdin.flush()
    def until(self, pred, t=180):
        end = time.time() + t
        evs = []
        while time.time() < end:
            l = self.p.stdout.readline()
            if not l: break
            try: e = json.loads(l)
            except Exception: continue
            evs.append(e)
            if pred(e): return e, evs
        return None, evs
    def ask(self, text):
        self.send({"type": "prompt", "message": text})
        _, evs = self.until(lambda e: e.get("type") == "agent_settled", 240)
        for e in reversed(evs):
            m = e.get("message") or {}
            if e.get("type") == "message_end" and m.get("role") == "assistant":
                t = "".join(c.get("text", "") for c in m.get("content", []) if c.get("type") == "text")
                if t or m.get("errorMessage"): return t or ("ERROR " + m.get("errorMessage", ""))
        return ""
    def state(self):
        self.send({"id": "s", "type": "get_state"})
        e, _ = self.until(lambda e: e.get("type") == "response" and e.get("id") == "s", 30)
        return (e or {}).get("data", {})

sent = lambda: [m.group(1) for l in open(LOG) if " >> " in l for m in [re.search(r'"method":"([^"]+)"', l)] if m]

a = Pi()
a.ask("Create r.txt containing the letter r. Reply OK.")
session = a.state().get("sessionFile")
a.p.terminate(); a.p.wait()
check("first session saved", session and os.path.exists(session), str(session))

b = Pi("--session", session)
n_resume = sent().count("thread/resume")
answer = b.ask("Which file did you create earlier in this conversation? Reply with just the file name.")
check("resumed pi session resumes the Codex thread", sent().count("thread/resume") > n_resume, str(sent()[-5:]))
check("resumed thread remembers earlier work", "r.txt" in answer, answer)
check("no new thread on resume", sent().count("thread/start") == 1, str(sent().count("thread/start")))

# Kill the app-server under pi; the next prompt must restart it and resume the thread.
kids = subprocess.run(["pgrep", "-P", str(b.p.pid)], capture_output=True, text=True).stdout.split()
codex = [k for k in kids if "app-server" in subprocess.run(["ps", "-o", "command=", "-p", k], capture_output=True, text=True).stdout]
for k in codex: os.kill(int(k), 9)
time.sleep(1)
inits = sent().count("initialize")
answer = b.ask("Reply with just the word ALIVE2.")
check("app-server crash: restarted", sent().count("initialize") > inits, f"killed {codex}")
check("app-server crash: same thread continues", "ALIVE2" in answer and sent().count("thread/start") == 1, answer)
b.p.terminate()
print(f"\n{sum(results)}/{len(results)} passed · {WORK}")
