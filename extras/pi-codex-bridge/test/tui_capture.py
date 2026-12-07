#!/usr/bin/env python3
"""
Drive pi's real terminal UI (with the bridge) in a pseudo-terminal and record every byte it draws.
The recording is replayed in xterm.js (test/replay.html) to check the bridge's look.

  python3 test/tui_capture.py OUT_DIR [model]
"""
import os, pty, select, subprocess, sys, tempfile, time, struct, fcntl, termios

OUT = sys.argv[1]
MODEL = sys.argv[2] if len(sys.argv) > 2 else "codex/gpt-6.2-sol"
BRIDGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COLS, ROWS = 120, 42
os.makedirs(OUT, exist_ok=True)
work = tempfile.mkdtemp(prefix="pcb-tui-")
subprocess.run(["git", "init", "-q"], cwd=work)
open(os.path.join(work, "app.py"), "w").write("def add(a, b):\n    return a + b\n")
subprocess.run(["git", "add", "."], cwd=work)
subprocess.run(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], cwd=work)

pid, fd = pty.fork()
if pid == 0:
    os.chdir(work)
    os.environ.update({"TERM": "xterm-256color", "COLORTERM": "truecolor", "COLUMNS": str(COLS), "LINES": str(ROWS)})
    os.execvp("pi", ["pi", "-e", BRIDGE, "--model", MODEL])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))

frames = []  # (label, offset into recording)
rec = bytearray()

def drain(seconds):
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try:
                data = os.read(fd, 65536)
            except OSError:
                return
            rec.extend(data)
            # answer terminal queries (cursor position, device attributes) so pi does not wait
            if b"\x1b[6n" in data:
                os.write(fd, b"\x1b[1;1R")
            if b"\x1b[c" in data:
                os.write(fd, b"\x1b[?62;22c")

def idle(max_wait=240, quiet=4.0):
    """Wait until pi has drawn nothing for `quiet` seconds (turn finished)."""
    end = time.time() + max_wait
    last = len(rec)
    still = time.time()
    while time.time() < end:
        drain(0.5)
        if len(rec) != last:
            last = len(rec)
            still = time.time()
        elif time.time() - still > quiet:
            return

def type_line(text):
    # bracketed paste: avoids slash-command autocomplete eating keystrokes
    os.write(fd, b"\x1b[200~" + text.encode() + b"\x1b[201~")
    time.sleep(0.5)
    os.write(fd, b"\x1b")  # close any autocomplete popup
    time.sleep(0.2)
    os.write(fd, b"\r")

def snap(label):
    frames.append((label, len(rec)))

drain(6)
snap("startup")
type_line("Add a subtract function to app.py, then run python3 -c 'import app; print(app.subtract(5,2))' and reply with the result.")
idle()
snap("turn")
os.write(fd, b"\x0f")  # ctrl+o: expand tool cards
drain(2)
snap("expanded")
os.write(fd, b"\x0f")
drain(1)
type_line("/diff")
drain(4)
snap("diff")
os.write(fd, b"q")
drain(1)
type_line("/status")
drain(5)
snap("status")
os.write(fd, b"q")
drain(1)
type_line("/approvals")
drain(3)
snap("approvals")
os.write(fd, b"\x1b[B\x1b[B")  # down to Untrusted
drain(1)
os.write(fd, b"\r")
drain(2)
type_line("Run exactly: echo hi > x.txt   then reply OK.")
end = time.time() + 120
while time.time() < end and b"Allow Codex to run" not in rec[-20000:]:
    drain(1)
drain(1)
snap("approval")
os.write(fd, b"\r")  # Yes, proceed
idle()
snap("after-approval")
os.write(fd, b"\x03")
drain(1)
os.write(fd, b"\x03")
drain(2)

open(os.path.join(OUT, "rec.bin"), "wb").write(bytes(rec))
open(os.path.join(OUT, "frames.json"), "w").write(__import__("json").dumps({"cols": COLS, "rows": ROWS, "frames": frames}))
print("recorded", len(rec), "bytes", frames, "work", work)
