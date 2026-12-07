"""Real pi TUI (pty + pyte): tool folding, summary/row clicks, panel colour, tok/s, queued follow-up, /ps.
  pip install pyte; python3 test/tui_verify.py [quick|ps]
"""
import os, pty, select, time, struct, fcntl, termios, tempfile, re, sys
import pyte
COLS, ROWS = 160, 150
W = tempfile.mkdtemp(prefix="pcb-tuiv-")
open(os.path.join(W, "notes.txt"), "w").write("The toll platform charges per axle.\n" * 5)
pid, fd = pty.fork()
if pid == 0:
    os.chdir(W); os.environ.update({"TERM": "xterm-256color", "COLORTERM": "truecolor", "PI_CODEX_BRIDGE_LOG": os.path.join(W, "bridge.log")})
    os.execvp("pi", ["pi", "--model", "codex/gpt-6.2-sol"])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))
scr = pyte.Screen(COLS, ROWS); st = pyte.ByteStream(scr)
results = []
def check(name, cond, detail=""):
    results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (f"  — {detail}" if detail and not cond else ""), flush=True)
def pump(s):
    end = time.time() + s; got = False
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try: d = os.read(fd, 1 << 20)
            except OSError: return got
            if b"\x1b[6n" in d: os.write(fd, b"\x1b[1;1R")
            st.feed(d); got = True
    return got
text = lambda: "\n".join(scr.display)
def settle(quiet=6, limit=150, sample=None):
    end, last = time.time() + limit, time.time()
    while time.time() < end:
        if pump(0.5): last = time.time()
        if sample: sample()
        if time.time() - last > quiet: return
def answer_dialogs():
    t = text()
    if re.search(r"(Allow|Approve|approve|Run this command|Apply)", t.split("\n")[-40:] and "\n".join(t.split("\n")[-40:]) or ""):
        os.write(fd, b"\r")
def prompt(s):
    os.write(fd, b"\x1b[200~" + s.encode() + b"\x1b[201~"); time.sleep(0.3); os.write(fd, b"\r")
SUMMARY = re.compile(r"(Searched for \d|Read \d|Listed \d|Ran \d)")
pump(8)
if "ps" in sys.argv: exec(open(__file__).read().split("# ── 4: background terminal + /ps")[-1]); sys.exit()

# ── 1: a run of tool calls, one edit, then a final answer
prompt("Do these one at a time, each as its own separate shell command: ls, then rg axle notes.txt, then cat notes.txt, then wc -l notes.txt. "
       "Then create hello.txt containing hi. Then reply with exactly one short sentence.")
seen = {"summary_mid": False, "tps": [], "zero": False, "dialogs": 0}
def sample():
    t = text()
    foot = [l for l in t.split("\n") if "tok/s" in l]
    if foot: seen["tps"].append(foot[-1].strip()[-40:])
    if "~0 tok/s" in t: seen["zero"] = True
    tail = "\n".join(t.rstrip().split("\n")[-25:])
    if re.search(r"\b(Allow|Approve|Yes, run|Accept)\b", tail): os.write(fd, b"\r"); seen["dialogs"] += 1; time.sleep(0.5)
settle(quiet=8, sample=sample)
t = text()
open(os.path.join(W, "screen1.txt"), "w").write(t)
lines = t.split("\n")
sumrow = next((i for i, l in enumerate(lines) if SUMMARY.search(l)), None)
check("summary line after the turn", sumrow is not None)
check("summary counts the commands", sumrow is not None and re.search(r"Searched for 1 pattern", lines[sumrow]) and "listed" in lines[sumrow], lines[sumrow] if sumrow is not None else "")
check("edit row stays visible", "hello.txt" in t)
check("folded rows hidden", "Shell(rg" not in t and "Shell(wc" not in t)
check("tok/s shown during turn, never ~0", seen["tps"] and not seen["zero"], f"{seen['tps'][-3:]} zero={seen['zero']}")
check("hello.txt written", os.path.exists(os.path.join(W, "hello.txt")))
# panel bg: any char of the edit row's body with the panel colour

# ── 2: click the summary → group opens
if sumrow is not None:
    x = lines[sumrow].index(SUMMARY.search(lines[sumrow]).group(0)) + 2
    os.write(fd, f"\x1b[<0;{x};{sumrow+1}M\x1b[<0;{x};{sumrow+1}m".encode()); settle(quiet=2, limit=10)
    t2 = text(); open(os.path.join(W, "screen2.txt"), "w").write(t2)
    check("click summary opens the group", "Shell(rg" in t2 and "Shell(wc" in t2)
    l2 = t2.split("\n"); row = next((i for i, l in enumerate(l2) if "Shell(rg" in l), None)
    if row is not None:
        before = t2.count("toll platform")
        os.write(fd, f"\x1b[<0;10;{row+1}M\x1b[<0;10;{row+1}m".encode()); settle(quiet=2, limit=10)
        t3 = text(); open(os.path.join(W, "screen3.txt"), "w").write(t3)
        check("click a row expands its output", t3.count("toll platform") > before, f"{before} -> {t3.count('toll platform')}")
        ys = [y for y, l in enumerate(t3.split("\n")) if "toll platform" in l and "Do these" not in l]
        pbg = {str(scr.buffer[y][x].bg).lower() for y in ys for x in range(2, 60)}
        check("expanded row sits on the panel colour", "1e2127" in pbg, str(pbg))
        # click again: collapses back
        os.write(fd, f"\x1b[<0;10;{row+1}M\x1b[<0;10;{row+1}m".encode()); settle(quiet=2, limit=10)
        check("second click collapses it", text().count("toll platform") == before)

if "quick" in sys.argv: os.kill(pid, 9); print(f"\n{sum(results)}/{len(results)} passed · {W}"); sys.exit()
# ── 3: queued follow-up (Alt+Enter) while working
prompt("Run the shell command: sleep 6. Then reply with just the word FIRSTDONE.")
time.sleep(2.5); pump(0.5)
os.write(fd, b"\x1b[200~Reply with just the word SECONDDONE.\x1b[201~"); time.sleep(0.3); os.write(fd, b"\x1b\r")
settle(quiet=8, sample=sample)
t = text(); open(os.path.join(W, "screen4.txt"), "w").write(t)
a, b = t.rfind("FIRSTDONE"), t.rfind("SECONDDONE")
check("queued message ran after the turn", a != -1 and b > a, f"{a} {b}")

# ── 4: background terminal + /ps
prompt("Run exactly this as one plain shell command, with no nohup, no & and no redirection: for i in $(seq 1 40); do echo tick $i; sleep 1; done. Do not wait for it to finish: as soon as it has printed a tick, reply STARTED and end your turn while it keeps running.")
settle(quiet=6)
prompt("/ps"); settle(quiet=3, limit=15)
t = text(); open(os.path.join(W, "screen5.txt"), "w").write(t)
check("/ps lists the background terminal", "Background terminals" in t and "tick" in t)
os.write(fd, b"\r"); settle(quiet=3, limit=10)
t = text(); open(os.path.join(W, "screen6.txt"), "w").write(t)
check("/ps shows its output", re.search(r"tick \d+", t))
os.write(fd, b"\x1b"); pump(1)
check("pi still running", os.waitpid(pid, os.WNOHANG) == (0, 0))
os.kill(pid, 9)
print(f"\n{sum(results)}/{len(results)} passed · {W}")
