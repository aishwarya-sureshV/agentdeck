#!/usr/bin/env python3
"""Real pi + real bridge against test/fake_codex.py: paths real Codex can't be made to take on demand."""
import json, os, subprocess, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__))
work = tempfile.mkdtemp(prefix="pcb-fake-")
flog = os.path.join(work, "fake.log")
binp = os.path.join(work, "codex")
open(binp, "w").write(f"#!/bin/sh\nexec python3 {HERE}/fake_codex.py\n"); os.chmod(binp, 0o755)
p = subprocess.Popen(["pi", "--mode", "rpc", "-e", os.path.dirname(HERE), "--model", "codex/fake-model"], cwd=work,
                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                     env={**os.environ, "CODEX_BIN": binp, "FAKE_CODEX_LOG": flog})
send = lambda o: (p.stdin.write((json.dumps(o) + "\n").encode()), p.stdin.flush())
replies = {"Which color?": {"value": "Blue — cool"}, "Project name?": {"value": "proj"}, "Allow Codex to edit files": {"value": "Yes, proceed"},
           "more permissions": {"value": "Allow for this turn"}, "fakeserver asks": {"confirmed": True}, "Repository": {"value": "me/repo"}, "Private?": {"confirmed": True}}
ui, tools, final, results = [], [], None, []
send({"type": "prompt", "message": "go"})
end = time.time() + 60
while time.time() < end:
    l = p.stdout.readline()
    if not l: break
    try: e = json.loads(l)
    except Exception: continue
    if e.get("type") == "extension_ui_request":
        title = (e.get("title") or "") + " " + (e.get("message") or "")
        ui.append(e)
        r = next((v for k, v in replies.items() if k in title), None)
        if e["method"] in ("select", "confirm", "input") and r: send({"type": "extension_ui_response", "id": e["id"], **r})
    if e.get("type") == "tool_execution_end": tools.append(e.get("toolName"))
    if e.get("type") == "message_end" and (e.get("message") or {}).get("role") == "assistant": final = e["message"]
    if e.get("type") == "agent_settled": break
# /revert when Codex refuses: the error is shown and pi's conversation is left as it was
def read_until(pred, t=30):
    end = time.time() + t
    while time.time() < end:
        l = p.stdout.readline()
        if not l: return None
        try: e = json.loads(l)
        except Exception: continue
        if e.get("type") == "extension_ui_request":
            ui.append(e)
            if e["method"] == "select": send({"type": "extension_ui_response", "id": e["id"], "value": e["options"][0]})
            if e["method"] == "confirm": send({"type": "extension_ui_response", "id": e["id"], "confirmed": True})
        if pred(e): return e
def n_messages():
    send({"id": "m", "type": "get_messages"})
    return len(read_until(lambda e: e.get("type") == "response" and e.get("id") == "m")["data"]["messages"])
before = n_messages()
send({"type": "prompt", "message": "/revert"})
note = read_until(lambda e: e.get("method") == "notify" and "revert" in (e.get("message") or "").lower())
after = n_messages()
p.terminate()
answers = {json.loads(l)["method"]: json.loads(l) for l in open(flog) if '"answer"' in l}
def check(name, cond):
    results.append(cond); print(("PASS " if cond else "FAIL ") + name)
check("plan widget", any(e.get("method") == "setWidget" and (e.get("widgetLines") or [""])[0] == "Fake plan" for e in ui))
check("reroute notice", any("switched model" in (e.get("message") or "") for e in ui))
check("retry status set then cleared", any("retrying" in str(e.get("statusText")) for e in ui) and any(e.get("method") == "setStatus" and e.get("statusKey") == "codex-retry" and not e.get("statusText") for e in ui))
check("question answers", answers["item/tool/requestUserInput"]["result"] == {"answers": {"color": {"answers": ["Blue"]}, "name": {"answers": ["proj"]}}})
check("file approval", answers["item/fileChange/requestApproval"]["result"] == {"decision": "accept"})
check("permissions grant", answers["item/permissions/requestApproval"]["result"]["scope"] == "turn")
check("MCP form", answers["mcpServer/elicitation/request"]["result"]["content"] == {"repo": "me/repo", "private": True})
check("unsupported request → error", answers["item/tool/call"]["error"]["code"] == -32601)
check("tool rows", tools == ["apply_patch", "mcp", "web_search", "agents"])
check("turn finishes with usage", final and final["stopReason"] == "stop" and final["usage"]["totalTokens"] == 900)
check("revert refused → error shown", note and note.get("notifyType") == "error" and "persisted start boundary" in note["message"])
check("revert refused → conversation untouched", before == after and before > 0)
print(f"\n{sum(results)}/{len(results)} passed")
