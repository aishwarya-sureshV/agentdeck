#!/usr/bin/env python3
"""
Live: every Codex command run while pi is on pi's own `openai-codex` provider (same models, pi's harness).
It must offer to switch to the Codex harness, switch, and then do its job; saying No leaves the model alone.

  python3 test/live_switch.py [other-provider/model]
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time

BRIDGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OTHER = sys.argv[1] if len(sys.argv) > 1 else "openai-codex/gpt-6.2-sol"
WORK = tempfile.mkdtemp(prefix="pcb-sw-")
LOG = os.path.join(WORK, "bridge.log")
subprocess.run(["git", "init", "-q"], cwd=WORK)
p = subprocess.Popen(["pi", "--mode", "rpc", "-e", BRIDGE, "--model", OTHER], cwd=WORK, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                     stderr=subprocess.DEVNULL, env={**os.environ, "PI_CODEX_BRIDGE_LOG": LOG})
q = queue.Queue()
threading.Thread(target=lambda: [q.put(l) for l in p.stdout], daemon=True).start()
send = lambda o: (p.stdin.write((json.dumps(o) + "\n").encode()), p.stdin.flush())
results = []

def check(name, cond, detail=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + (f"  — {detail}" if detail and not cond else ""), flush=True)

def run(text, switch=True, settle=8):
    """Send a command; answer the switch dialog with `switch`, cancel any later dialog. Returns the UI requests seen."""
    send({"type": "prompt", "message": text})
    ui, end, quiet = [], time.time() + 60, time.time() + settle
    while time.time() < min(end, quiet):
        try: e = json.loads(q.get(timeout=0.5))
        except queue.Empty: continue
        except Exception: continue
        if e.get("type") != "extension_ui_request": continue
        ui.append(e)
        quiet = time.time() + settle
        if e["method"] == "confirm":
            send({"type": "extension_ui_response", "id": e["id"], "confirmed": switch if "Codex harness" in e.get("title", "") else False})
        elif e["method"] in ("select", "input", "editor"):
            send({"type": "extension_ui_response", "id": e["id"], "cancelled": True})
    return ui

def model():
    send({"id": "s", "type": "get_state"})
    end = time.time() + 15
    while time.time() < end:
        try: e = json.loads(q.get(timeout=0.5))
        except Exception: continue
        if e.get("type") == "response" and e.get("id") == "s":
            m = (e.get("data") or {}).get("model") or {}
            return f'{m.get("provider")}/{m.get("id")}'

def back_to_other():
    prov, mid = OTHER.split("/", 1)
    send({"id": "m", "type": "set_model", "provider": prov, "modelId": mid})
    time.sleep(1)

sent = lambda: re.findall(r' >> \{"id":\d+,"method":"([^"]+)"', open(LOG).read()) if os.path.exists(LOG) else []
asked = lambda ui: any("Codex harness" in (u.get("title") or "") for u in ui)
said = lambda ui, s: any(s.lower() in ((u.get("message") or "") + " " + (u.get("title") or "")).lower() for u in ui)

time.sleep(4)
check("starts on the other provider", model() == OTHER, model())

ui = run("/goal Reply with the word DONE.", switch=False)
check("No: switch offered", asked(ui))
check("No: model unchanged, nothing sent to Codex", model() == OTHER and "thread/goal/set" not in sent(), f"{model()} {sent()[-3:]}")

# what each command must do once switched (evidence in the UI or the app-server log)
cases = [
    ("/goal Reply with just the word DONE.", lambda ui: "thread/goal/set" in sent()),
    ("/plan", lambda ui: said(ui, "plan mode")),
    ("/review", lambda ui: said(ui, "review")),
    ("/agents", lambda ui: said(ui, "subagent")),
    ("/revert", lambda ui: said(ui, "no codex turns") or said(ui, "revert")),
    ("/codex-compact", lambda ui: said(ui, "nothing to compact") or "thread/compact/start" in sent()),
]
for cmd, did in cases:
    back_to_other()
    ui = run(cmd)
    name = cmd.split()[0]
    check(f"{name}: switch offered", asked(ui), str([u.get("title") or u.get("message") for u in ui])[:200])
    check(f"{name}: now on the Codex harness", (model() or "").startswith("codex/"), model())
    check(f"{name}: command ran after switching", did(ui), str([(u.get("method"), u.get("title"), u.get("message")) for u in ui])[:300])
    if name == "/plan": run("/plan off", settle=2)
    if name == "/goal": run("/goal clear", settle=4)

# /threads lists and manages from any model; opening a thread switches first, then opens it on Codex
back_to_other()
send({"type": "prompt", "message": "/threads"})
ui, end = [], time.time() + 60
while time.time() < end:
    try: e = json.loads(q.get(timeout=0.5))
    except Exception: continue
    if e.get("type") != "extension_ui_request": continue
    ui.append(e)
    if e["method"] == "select":
        o = e["options"]
        v = next((x for x in o if x.startswith("Open")), o[0])
        send({"type": "extension_ui_response", "id": e["id"], "value": v})
    elif e["method"] == "confirm":
        send({"type": "extension_ui_response", "id": e["id"], "confirmed": True})
        break
time.sleep(8)
titles = [u.get("title") for u in ui if u.get("title")]
check("/threads: list shown before any switch", titles and titles[0] == "Codex threads", str([u.get("title") for u in ui])[:200])
check("/threads open: switch offered", asked(ui))
check("/threads open: thread opened on the Codex harness", "thread/resume" in sent() and (model() or "").startswith("codex/"), f"{model()} {sent()[-3:]}")

# commands that work on any model: no switch offered, still answer
for cmd in ("/diff", "/status", "/approvals"):
    back_to_other()
    ui = run(cmd, settle=4)
    check(f"{cmd}: works without switching", not asked(ui) and ui and model() == OTHER, str([u.get("title") or u.get("message") for u in ui])[:200])

check("pi still running", p.poll() is None)
p.terminate()
print(f"\n{sum(results)}/{len(results)} passed · {WORK}")
