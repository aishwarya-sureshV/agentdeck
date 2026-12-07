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
    started = [text.startswith("/")]  # a plain prompt only ends with the agent_settled of its own run
    def done(e):
        if e.get("type") == "agent_start": started[0] = True
        return (started[0] and e.get("type") == "agent_settled") or (text.startswith("/") and e.get("type") == "response" and e.get("command") == "prompt" and (e.get("data") or {}).get("disposition") == "handled")
    ok = pump(done, timeout)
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
try:
    # 1. Untrusted mode: Codex must ask before running a command; approving runs it.
    answers.append(("Approvals", pick("Untrusted")))
    _, ok = prompt("/approvals")
    answers.append(("Allow Codex to run", pick("Yes, proceed")))
    evs, ok = prompt("Run exactly this shell command: echo hi > a.txt   Then reply OK.")
    check("approval asked and accepted runs the command", os.path.exists(f("a.txt")), str([s for s in seen if "answered" in s or "unanswered" in s][-3:]))
    check("command shows as a shell tool card", "shell" in tools_in(evs), str(tools_in(evs)))

    # 2. Declining stops the command.
    answers.append(("Allow Codex", pick("No, and tell Codex")))
    evs, ok = prompt("Run exactly this shell command: touch b.txt   If you are not allowed, reply DENIED.")
    check("declined command does not run", not os.path.exists(f("b.txt")))
    check("turn still ends normally after decline", ok)

    # back to the default
    answers.append(("Approvals", pick("Auto")))
    prompt("/approvals")

    # 3. Same pi branch continues the same Codex thread.
    starts_before = log_methods().count("thread/start")
    evs, ok = prompt("Which file did you create earlier in this conversation? Reply with just the file name.")
    check("follow-up continues the same thread", log_methods().count("thread/start") == starts_before and "a.txt" in last_text(evs), last_text(evs))

    # 4. Steering a running turn.
    mark = len(seen)
    send({"type": "prompt", "message": "Run: sleep 6 && echo slept   Then reply with the command output."})
    pump(lambda e: e.get("type") == "tool_execution_start", 120)
    send({"type": "prompt", "message": "Also add the word STEERED at the end of your reply.", "streamingBehavior": "steer"})
    pump(lambda e: e.get("type") == "agent_settled", 180)
    check("steer goes to turn/steer", "turn/steer" in log_methods())
    check("steered instruction followed", "STEERED" in last_text(seen[mark:]), last_text(seen[mark:]))

    # 5. Abort interrupts the Codex turn; the next prompt still works.
    send({"type": "prompt", "message": "Run: sleep 40 && echo late"})
    pump(lambda e: e.get("type") == "tool_execution_start", 120)
    time.sleep(1)
    send({"type": "abort"})
    pump(lambda e: e.get("type") == "agent_settled", 60)
    check("abort sends turn/interrupt", "turn/interrupt" in log_methods())
    forks = log_methods().count("thread/fork")
    evs, ok = prompt("Reply with just the word ALIVE.")
    check("prompt after abort stays on the same thread", log_methods().count("thread/fork") == forks)
    check("prompt after abort works", "ALIVE" in last_text(evs), last_text(evs))

    # 6. Fork from an earlier message: Codex forks the thread at that turn.
    r, _ = command({"type": "get_fork_messages"})
    msgs = (r or {}).get("data", {}).get("messages", [])
    target = next((m for m in msgs if "Which file" in m.get("text", "")), None)
    if target:
        command({"type": "fork", "entryId": target["entryId"]}, 60)
        evs, ok = prompt("Reply with just the word FORKED.")
        check("pi fork → thread/fork", "thread/fork" in log_methods(), str(log_methods()[-6:]))
        check("forked branch answers", "FORKED" in last_text(evs), last_text(evs))
    else:
        check("fork target found", False, str(msgs)[:200])

    # 7. /diff /status /agents produce output (RPC shows them as notifications).
    open(f("README.md"), "a").write("change\n")
    for cmd in ("/diff", "/status", "/agents"):
        evs, _ = prompt(cmd, 60)
        notes = [e for e in evs if e.get("type") == "extension_ui_request" and e.get("method") == "notify"]
        check(f"{cmd} responds", notes, str(evs[-3:])[:200])

    # 8. /review uncommitted changes → review/start and review cards.
    answers.append(("Review", pick("Review uncommitted")))
    evs, ok = prompt("/review", 30)
    ok = pump(lambda e: e.get("type") == "agent_settled", 300) is not None
    check("/review starts a Codex review", "review/start" in log_methods())
    check("/review finishes", ok)

    # 9. /goal: Codex works on its own until done.
    mark = len(seen)
    evs, ok = prompt("/goal Create goal.txt containing the word done, then consider the goal complete.", 60)
    pump(lambda e: os.path.exists(f("goal.txt")) and e.get("type") == "agent_settled", 240)
    check("goal turn Codex started by itself shows in pi", any(e.get("type") == "tool_execution_start" for e in seen[mark:]))
    check("/goal sets a thread goal", "thread/goal/set" in log_methods())
    check("goal work happened", os.path.exists(f("goal.txt")))
    prompt("/goal clear", 30)

    # 10. /compact asks Codex to compact.
    prompt("/codex-compact", 60)
    time.sleep(5)
    check("/codex-compact → thread/compact/start", "thread/compact/start" in log_methods())

    # 11. /threads: rename the current thread.
    answers.append(("Codex threads", lambda ev: {"value": ev["options"][0]}))
    answers.append(("·", pick("Rename")))
    answers.append(("New name", lambda ev: {"value": "bridge-test-renamed"}))
    prompt("/threads", 60)
    pump(lambda e: e.get("method") == "notify" and "renamed" in str(e.get("message", "")).lower(), 30)
    check("/threads rename → thread/name/set", "thread/name/set" in log_methods())

    # 12. /revert the last turn.
    answers.append(("Revert to before", lambda ev: {"value": ev["options"][0]}))
    answers.append(("Revert", lambda ev: {"confirmed": True}))
    prompt("/revert", 120)
    # the command's dialogs answer before it finishes; wait for its result like a user would
    pump(lambda e: e.get("method") == "notify" and "revert" in str(e.get("message", "")).lower(), 60)
    check("/revert → thread/revert", "thread/revert" in log_methods(), str([s for s in seen if "unanswered" in s][-2:]))
    check("/revert skips the /review turn and succeeds", "persisted start boundary" not in open(LOG).read())
    evs, ok = prompt("Reply with just the word AFTER-REVERT.")
    check("prompt after revert works", "AFTER-REVERT" in last_text(evs), f"{ok} {last_text(evs)!r} " + str([(e.get('type'), e.get('method'), e.get('command'), (e.get('data') or {}).get('disposition') if isinstance(e.get('data'), dict) else None, e.get('error'), str(e.get('message',''))[:80]) for e in evs][:25]))
finally:
    unanswered = [s for s in seen if "unanswered" in s]
    if unanswered:
        print("unanswered dialogs:", json.dumps(unanswered, indent=1)[:2000])
    errors = [e for e in seen if e.get("type") == "message_end" and (e.get("message") or {}).get("stopReason") == "error"]
    for e in errors:
        print("error message:", (e["message"].get("errorMessage") or "")[:300])
    proc.terminate()
    print(f"\n{sum(r[1] for r in results)}/{len(results)} passed · workdir {WORK} · log {LOG}")
