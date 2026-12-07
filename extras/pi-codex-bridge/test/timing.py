#!/usr/bin/env python3
"""
Where does a turn's time go? Times one prompt at each layer: when Codex sent an event (bridge log)
against when pi emitted it (RPC events). Prints a timeline and the bridge's added delay.

  python3 test/timing.py ["prompt"] [model]
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time
from datetime import datetime

BRIDGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROMPT = sys.argv[1] if len(sys.argv) > 1 else "Run: cat notes.txt. Then reply with one sentence about it."
MODEL = sys.argv[2] if len(sys.argv) > 2 else "codex/gpt-6.2-sol"
WORK = tempfile.mkdtemp(prefix="pcb-time-")
LOG = os.path.join(WORK, "bridge.log")
open(os.path.join(WORK, "notes.txt"), "w").write("The toll platform charges per axle.\n" * 5)

p = subprocess.Popen(["pi", "--mode", "rpc", "-e", BRIDGE, "--model", MODEL], cwd=WORK, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                     stderr=subprocess.DEVNULL, env={**os.environ, "PI_CODEX_BRIDGE_LOG": LOG})
q = queue.Queue()
threading.Thread(target=lambda: [q.put((time.time(), l)) for l in p.stdout], daemon=True).start()
send = lambda o: (p.stdin.write((json.dumps(o) + "\n").encode()), p.stdin.flush())

time.sleep(5)  # let pi and the app-server start, like a session that's already open
t0 = time.time()
send({"type": "prompt", "message": PROMPT})
pi_events = []
while True:
    try: at, l = q.get(timeout=120)
    except queue.Empty: break
    try: e = json.loads(l)
    except Exception: continue
    kind = e.get("type")
    if kind == "message_update":
        ev = (e.get("assistantMessageEvent") or {}).get("type")
        kind = f"update:{ev}"
    pi_events.append((at - t0, kind, e))
    if e.get("type") == "agent_settled": break
p.terminate()

codex = []
for line in open(LOG):
    m = re.match(r"(\S+) (<<|>>) (.*)", line)
    if not m: continue
    at = datetime.fromisoformat(m.group(1).replace("Z", "+00:00")).timestamp() - t0
    mm = re.search(r'"method":"([^"]+)"', m.group(3))
    item = re.search(r'"item":\{"type":"([^"]+)"', m.group(3))
    if at >= -0.5 and mm: codex.append((at, m.group(2), mm.group(1) + (f" [{item.group(1)}]" if item else "")))

def first(evs, pred):
    return next((t for t, *rest in evs if pred(*rest)), None)

print("── Codex (app-server) ──")
last = None
for at, d, name in codex:
    if "delta" in name or "startupStatus" in name or "tokenUsage" in name or "rateLimits" in name: continue
    print(f"{at:7.2f}s {d} {name}")
print("── pi (what you see) ──")
seen = set()
for at, kind, e in pi_events:
    key = kind if not kind.startswith("update:") else kind
    if kind.startswith("update:") and key in seen and not kind.endswith("_start"): continue
    seen.add(key)
    extra = e.get("toolName", "")
    print(f"{at:7.2f}s {kind} {extra}")

deltas = [t for t, d, n in codex if d == "<<" and "agentMessage/delta" in n]
pi_text = [t for t, k, _ in pi_events if k == "update:text_delta"]
print("── summary ──")
print(f"prompt → turn/start sent: {first(codex, lambda d, n: n.startswith('turn/start')) or 0:.2f}s")
print(f"prompt → Codex first event: {first(codex, lambda d, n: d == '<<' and 'item/' in n) or 0:.2f}s")
if deltas and pi_text:
    print(f"Codex first text delta {deltas[0]:.2f}s → pi first text {pi_text[0]:.2f}s  (lag {pi_text[0]-deltas[0]:+.2f}s)")
    print(f"Codex last text delta {deltas[-1]:.2f}s → pi last text {pi_text[-1]:.2f}s  (lag {pi_text[-1]-deltas[-1]:+.2f}s)")
    print(f"text deltas: Codex {len(deltas)}, pi {len(pi_text)}")
cmd_done = [t for t, d, n in codex if d == "<<" and n == "item/completed [commandExecution]"]
cont = [t for t, k, _ in pi_events if k == "tool_execution_end"]
if cmd_done and cont:
    print(f"command finished in Codex {cmd_done[0]:.2f}s → pi tool row done {cont[0]:.2f}s  (lag {cont[0]-cmd_done[0]:+.2f}s)")
tc = first(codex, lambda d, n: n == "turn/completed")
settled = first(pi_events, lambda k, e: k == "agent_settled")
if tc and settled: print(f"turn/completed {tc:.2f}s → pi settled {settled:.2f}s  (lag {settled-tc:+.2f}s)")
print(WORK)
