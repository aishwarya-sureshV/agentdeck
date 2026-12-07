#!/usr/bin/env python3
"""
Scripted stand-in for `codex app-server` (CODEX_BIN=test/fake_codex.py) that sends the messages real
Codex can't be made to send on demand: plan updates, questions, MCP forms, permission and patch
approvals, review-less file changes, errors with retry, model reroutes. Records client replies to
$FAKE_CODEX_LOG.
"""
import json, os, sys, threading

LOG = os.environ.get("FAKE_CODEX_LOG", "/tmp/fake_codex.log")
out_lock = threading.Lock()
pending = {}
next_id = [1000]
T, U = "thread-1", "turn-1"

def send(o):
    with out_lock:
        sys.stdout.write(json.dumps(o) + "\n"); sys.stdout.flush()

def log(kind, o):
    with open(LOG, "a") as f: f.write(json.dumps({"kind": kind, **o}) + "\n")

def note(method, params): send({"method": method, "params": params})

def ask(method, params):
    """Server→client request; blocks until the client answers."""
    next_id[0] += 1
    rid = next_id[0]
    ev = threading.Event()
    pending[rid] = {"ev": ev}
    send({"id": rid, "method": method, "params": params})
    ev.wait(120)
    r = pending.pop(rid)
    log("answer", {"method": method, "result": r.get("result"), "error": r.get("error")})
    return r.get("result")

def item(i, done=True):
    note("item/started", {"item": {**i, "status": "inProgress"} if "status" in i else i, "threadId": T, "turnId": U, "startedAtMs": 0})
    if done: note("item/completed", {"item": i, "threadId": T, "turnId": U})

def run_turn(text):
    note("turn/started", {"threadId": T, "turn": {"id": U, "items": [], "status": "inProgress"}})
    note("turn/plan/updated", {"threadId": T, "turnId": U, "explanation": "Fake plan", "plan": [
        {"step": "Read the code", "status": "completed"}, {"step": "Change it", "status": "inProgress"}, {"step": "Test it", "status": "pending"}]})
    note("item/agentMessage/delta", {"threadId": T, "turnId": U, "itemId": "m1", "delta": "Working on it."})
    note("item/completed", {"item": {"type": "agentMessage", "id": "m1", "text": "Working on it."}, "threadId": T, "turnId": U})
    note("model/rerouted", {"threadId": T, "turnId": U, "fromModel": "fake-a", "toModel": "fake-b", "reason": "highRiskCyberActivity"})
    note("error", {"threadId": T, "turnId": U, "willRetry": True, "error": {"message": "stream disconnected, retrying"}})

    # question from Codex
    ans = ask("item/tool/requestUserInput", {"threadId": T, "turnId": U, "itemId": "q1", "isBlocking": True, "autoResolutionMs": None, "questions": [
        {"id": "color", "header": "Pick", "question": "Which color?", "isOther": True, "isSecret": False, "options": [{"label": "Red", "description": "warm"}, {"label": "Blue", "description": "cool"}]},
        {"id": "name", "header": "Name", "question": "Project name?", "isOther": False, "isSecret": False, "options": None}]})

    # file change needing approval
    fc = {"type": "fileChange", "id": "fc1", "status": "inProgress", "changes": [{"path": "/tmp/x/app.py", "kind": {"type": "update"}, "diff": "@@ -1 +1 @@\n-a\n+b"}]}
    note("item/started", {"item": fc, "threadId": T, "turnId": U, "startedAtMs": 0})
    d = ask("item/fileChange/requestApproval", {"threadId": T, "turnId": U, "itemId": "fc1", "startedAtMs": 0, "reason": "update app"})
    fc["status"] = "completed" if (d or {}).get("decision") in ("accept", "acceptForSession") else "declined"
    note("item/completed", {"item": fc, "threadId": T, "turnId": U})

    # permissions request
    ask("item/permissions/requestApproval", {"threadId": T, "turnId": U, "itemId": "p1", "reason": "needs network", "permissions": {"network": {"enabled": True}}})

    # MCP form elicitation
    ask("mcpServer/elicitation/request", {"threadId": T, "turnId": U, "serverName": "fakeserver", "environmentId": None, "mode": "form", "_meta": None, "message": "Fill in",
        "requestedSchema": {"type": "object", "properties": {"repo": {"type": "string", "title": "Repository"}, "private": {"type": "boolean", "title": "Private?"}}}})

    # a request we don't support must get an error, not a hang
    ask("item/tool/call", {"threadId": T, "turnId": U, "callId": "c1", "tool": "x", "arguments": {}})

    # a request Codex resolves on its own (dialog must close)
    next_id[0] += 1
    rid = next_id[0]
    send({"id": rid, "method": "item/commandExecution/requestApproval", "params": {"threadId": T, "turnId": U, "itemId": "cmd9", "command": "/bin/zsh -lc 'rm -rf build'", "startedAtMs": 0}})
    threading.Timer(1.5, lambda: note("serverRequest/resolved", {"threadId": T, "requestId": rid})).start()

    item({"type": "mcpToolCall", "id": "mcp1", "server": "gh", "tool": "search", "status": "completed", "arguments": {}, "result": {"content": [{"type": "text", "text": "3 results"}]}, "error": None})
    item({"type": "webSearch", "id": "ws1", "query": "pi tui docs"})
    item({"type": "collabAgentToolCall", "id": "ca1", "tool": "spawnAgent", "status": "completed", "senderThreadId": T, "receiverThreadIds": ["child-1"], "prompt": "count files",
          "agentsStates": {"child-1": {"status": "completed", "message": "42 files"}}})
    import time; time.sleep(2)
    note("thread/tokenUsage/updated", {"threadId": T, "turnId": U, "tokenUsage": {"total": {"totalTokens": 900, "inputTokens": 800, "cachedInputTokens": 100, "cacheWriteInputTokens": 0, "outputTokens": 100, "reasoningOutputTokens": 0},
        "last": {"totalTokens": 900, "inputTokens": 800, "cachedInputTokens": 100, "cacheWriteInputTokens": 0, "outputTokens": 100, "reasoningOutputTokens": 0}, "modelContextWindow": 10000}})
    note("item/completed", {"item": {"type": "agentMessage", "id": "m2", "text": f"FAKE-DONE {json.dumps(ans)}"}, "threadId": T, "turnId": U})
    note("turn/completed", {"threadId": T, "turn": {"id": U, "items": [], "status": "completed", "error": None}})

for line in sys.stdin:
    try: msg = json.loads(line)
    except Exception: continue
    if "method" not in msg:
        p = pending.get(msg.get("id"))
        if p:
            p["result"], p["error"] = msg.get("result"), msg.get("error")
            p["ev"].set()
        continue
    m, i = msg["method"], msg.get("id")
    log("request", {"method": m, "params": msg.get("params")})
    if i is None: continue
    if m == "initialize": send({"id": i, "result": {"userAgent": "fake"}})
    elif m == "model/list": send({"id": i, "result": {"data": [{"id": "fake-model", "model": "fake-model", "displayName": "Fake", "hidden": False, "supportedReasoningEfforts": [], "inputModalities": ["text"]}], "nextCursor": None}})
    elif m in ("thread/start", "thread/resume", "thread/fork"): send({"id": i, "result": {"thread": {"id": T, "turns": []}}})
    elif m == "turn/start":
        send({"id": i, "result": {"turn": {"id": U, "items": [], "status": "inProgress"}}})
        threading.Thread(target=run_turn, args=(msg["params"]["input"][0]["text"],), daemon=True).start()
    elif m == "thread/revert": send({"id": i, "error": {"code": -32600, "message": "turn turn-1 does not have a persisted start boundary"}})
    else: send({"id": i, "result": {}})
