#!/usr/bin/env python3
"""Build OUT/replay.html: xterm.js replays the TUI recording up to a frame (?f=<label>)."""
import base64, json, os, shutil, sys

OUT = sys.argv[1]
XTERM = os.path.expanduser("~/Documents/agentdeck/node_modules/@xterm/xterm")
shutil.copy(os.path.join(XTERM, "lib/xterm.js"), os.path.join(OUT, "xterm.js"))
shutil.copy(os.path.join(XTERM, "css/xterm.css"), os.path.join(OUT, "xterm.css"))
rec = base64.b64encode(open(os.path.join(OUT, "rec.bin"), "rb").read()).decode()
meta = json.load(open(os.path.join(OUT, "frames.json")))
html = f"""<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="xterm.css">
<style>body{{margin:0;background:#1e1e2e}} #t{{padding:8px}}</style></head><body><div id="t"></div>
<script src="xterm.js"></script><script>
const meta = {json.dumps(meta)};
const bytes = Uint8Array.from(atob("{rec}"), c => c.charCodeAt(0));
const label = new URLSearchParams(location.search).get("f") || meta.frames.at(-1)[0];
const end = (meta.frames.find(f => f[0] === label) || meta.frames.at(-1))[1];
const term = new Terminal({{cols: meta.cols, rows: meta.rows, fontSize: 13, fontFamily: "Menlo, monospace", allowProposedApi: true}});
term.open(document.getElementById("t"));
term.write(bytes.slice(0, end), () => {{ document.title = "ready " + label; }});
</script></body></html>"""
open(os.path.join(OUT, "replay.html"), "w").write(html)
print(os.path.join(OUT, "replay.html"), [f[0] for f in meta["frames"]])
