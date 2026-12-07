#!/usr/bin/env python3
"""
Live end-to-end test: drives `pi --mode rpc` with the bridge and a real Codex model,
answering Codex's dialogs the way a user would. Uses your Codex subscription (small prompts).

  python3 test/live_rpc.py [model]      # default codex/gpt-6.2-sol
Set PI_CODEX_BRIDGE_LOG to also keep the app-server protocol log.
"""
import json, os, queue, subprocess, sys, tempfile, threading, time

BRIDGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = sys.argv[1] if len(sys.argv) > 1 else "codex/gpt-6.2-sol"
WORK = tempfile.mkdtemp(prefix="pcb-")
LOG = os.environ.get("PI_CODEX_BRIDGE_LOG") or os.path.join(WORK, "bridge.log")
subprocess.run(["git", "init", "-q"], cwd=WORK)
open(os.path.join(WORK, "README.md"), "w").write("# test repo\n")
subprocess.run(["git", "add", "."], cwd=WORK)
subprocess.run(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], cwd=WORK)

proc = subprocess.Popen(
    ["pi", "--mode", "rpc", "-e", BRIDGE, "--model", MODEL],
    cwd=WORK, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    env={**os.environ, "PI_CODEX_BRIDGE_LOG": LOG},
)
events: "queue.Queue[dict]" = queue.Queue()
seen: list = []

def reader():
    buf = b""
    while True:
        chunk = proc.stdout.read1(65536)
        if not chunk:
            break
        buf += chunk
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            if line.strip():
                try:
                    events.put(json.loads(line))
                except Exception:
                    pass

threading.Thread(target=reader, daemon=True).start()
results = []
answers: list = []  # (match_substring, response_dict_factory)

def send(obj):
    proc.stdin.write((json.dumps(obj) + "\n").encode())
    proc.stdin.flush()

def on_ui(ev):
    method, title = ev.get("method"), (ev.get("title") or "") + " " + (ev.get("message") or "")
    if method in ("notify", "setStatus", "setWidget", "setTitle", "set_editor_text"):
        return
    for i, (match, respond) in enumerate(answers):
        if match in title:
            answers.pop(i)
            r = respond(ev)
            send({"type": "extension_ui_response", "id": ev["id"], **r})
            seen.append({"answered": title[:80], "with": r})
            return
    seen.append({"unanswered": title[:120], "options": ev.get("options")})
    send({"type": "extension_ui_response", "id": ev["id"], "cancelled": True})

def pump(until, timeout=180):
    end = time.time() + timeout
    while time.time() < end:
        try:
            ev = events.get(timeout=1)
        except queue.Empty:
            continue
        seen.append(ev)
        if ev.get("type") == "extension_ui_request":
            on_ui(ev)
        if until(ev):
            return ev
    return None

def pick(option_prefix):
    def f(ev):
        for o in ev.get("options") or []:
            if o.startswith(option_prefix):
                return {"value": o}
        return {"cancelled": True}
    return f

def prompt(text, timeout=180, **extra):
    mark = len(seen)
    send({"type": "prompt", "message": text, **extra})
    ok = pump(lambda e: e.get("type") == "agent_settled" or (e.get("type") == "response" and e.get("command") == "prompt" and (e.get("data") or {}).get("disposition") == "handled"), timeout)
    return seen[mark:], ok is not None

def command(obj, timeout=30):
    mark = len(seen)
    cid = f"c{time.time()}"
    send({"id": cid, **obj})
    r = pump(lambda e: e.get("type") == "response" and e.get("id") == cid, timeout)
    return r, seen[mark:]

def log_methods():
    try:
        import re
        return [m.group(1) for l in open(LOG) if " >> " in l for m in [re.search(r'"method":"([^"]+)"', l)] if m]
    except FileNotFoundError:
        return []

def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  — {detail}" if detail and not cond else ""), flush=True)

def tools_in(evs):
    return [e.get("toolName") for e in evs if e.get("type") == "tool_execution_start"]

def last_text(evs):
    for e in reversed(evs):
        m = e.get("message") or {}
        if e.get("type") == "message_end" and m.get("role") == "assistant":
            t = "".join(c.get("text", "") for c in m.get("content", []) if c.get("type") == "text")
            if t:
                return t
    return ""

f = lambda n: os.path.join(WORK, n)
import base64, zlib, struct
def png(r, g, b, size=32):
    raw = b"".join(b"\x00" + bytes([r, g, b]) * size for _ in range(size))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
try:
    # Plan widget: Codex's plan tool updates the pi widget.
    mark = len(seen)
    evs, ok = prompt("Make a 3-step plan with your plan tool (update_plan) for writing hello.py, execute it (create hello.py printing hi, run it), marking steps complete as you go. Reply DONE.", 240)
    widgets = [e for e in seen[mark:] if e.get("type") == "extension_ui_request" and e.get("method") == "setWidget" and e.get("widgetKey") == "codex-plan"]
    check("plan widget updated", any(w.get("widgetLines") for w in widgets), str([e.get("method") for e in seen[mark:] if e.get("type") == "extension_ui_request"])[:300])
    if widgets: print("   plan widget:", widgets[-1].get("widgetLines"))

    # Plan mode: read-only, proposes a plan, then offers to implement it.
    prompt("/plan", 30)
    answers.append(("Implement this plan?", pick("Yes, implement")))
    mark = len(seen)
    send({"type": "prompt", "message": "Plan how to add a file plan_target.txt containing the word planned. Keep the plan to 2 steps."})
    end = time.time() + 300
    while time.time() < end and not os.path.exists(f("plan_target.txt")):
        pump(lambda e: True, 2)
    pump(lambda e: e.get("type") == "agent_settled", 120)
    check("Plan mode sent collaborationMode plan", '"mode":"plan"' in open(LOG).read())
    check("Implement this plan? offered and answered", any("answered" in s and "Implement this plan" in s["answered"] for s in seen))
    check("plan implemented after yes", os.path.exists(f("plan_target.txt")))

    # Image input reaches Codex.
    img = base64.b64encode(png(220, 20, 20)).decode()
    evs, ok = prompt("What single color fills this image? Reply with one word.", 120, images=[{"type": "image", "data": img, "mimeType": "image/png"}])
    check("image input understood", "red" in last_text(evs).lower(), last_text(evs))

    # Subagents.
    mark = len(seen)
    evs, ok = prompt("Spawn exactly one subagent with your agent-spawning tool and ask it to reply with the word PONG. Wait for it, then reply with what it said.", 300)
    check("subagent tool card shown", "agents" in tools_in(evs), str(tools_in(evs)))
    answers.append(("Subagents", lambda ev: {"value": ev["options"][0]}))
    evs2, _ = prompt("/agents", 60)
    notes = [e for e in evs2 if e.get("method") == "notify"]
    check("/agents opens the subagent transcript", any("answered" in s and "Subagents" in s["answered"] for s in seen), str(notes)[:300])

    # /codex-compact
    prompt("/codex-compact", 60)
    time.sleep(5)
    check("/codex-compact → thread/compact/start", "thread/compact/start" in log_methods())

    # /threads → open a Codex thread as a new pi session with its history.
    answers.append(("Codex threads", lambda ev: {"value": ev["options"][0]}))
    answers.append(("·", pick("Open in a new pi session")))
    before = (command({"type": "get_state"})[0] or {}).get("data", {}).get("sessionFile")
    prompt("/threads", 90)
    end = time.time() + 60
    while time.time() < end and (command({"type": "get_state"})[0] or {}).get("data", {}).get("sessionFile") == before:
        time.sleep(1)
    r, _ = command({"type": "get_messages"})
    msgs = (r or {}).get("data", {}).get("messages", [])
    roles = [m.get("role") for m in msgs]
    check("opened thread shows its history in pi", roles.count("user") >= 2 and "toolResult" in roles, str(roles)[:200])
    evs, ok = prompt("Reply with just the word CONTINUED.")
    check("opened thread continues without a new thread/start", "CONTINUED" in last_text(evs), last_text(evs))
finally:
    unanswered = [s for s in seen if "unanswered" in s]
    if unanswered:
        print("unanswered dialogs:", json.dumps(unanswered, indent=1)[:2000])
    for e in seen:
        if e.get("type") == "message_end" and (e.get("message") or {}).get("stopReason") == "error":
            print("error message:", (e["message"].get("errorMessage") or "")[:300])
    proc.terminate()
    print(f"\n{sum(r[1] for r in results)}/{len(results)} passed · workdir {WORK} · log {LOG}")
