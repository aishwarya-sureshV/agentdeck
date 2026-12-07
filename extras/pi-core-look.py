#!/usr/bin/env python3
"""Pi core look tweaks (bundle edits): bold #69b94c green and #cba6f7 purple,
markdown **bold** in that green (like Claude),
a bullet before each assistant reply, and no padding rows around sent messages.

Usage: python3 pi-core-look.py [path/to/pi-coding-agent]   (default: global npm install)
Safe to run twice. Updating Pi undoes it; run it again afterwards.
"""
import glob, os, subprocess, sys

FG = 'return this.dimTokens.has(color)?`${ansi}\\x1B[2m${text}\\x1B[22;39m`:`${ansi}${text}\\x1B[39m`}bg(color,text){'
BOLD = 'if(/38;2;(105;185;76|203;166;247)m/.test(ansi))return`${ansi}\\x1B[1m${text}\\x1B[22;39m`;'
MD = '()=>new Markdown(text,this.outputPad,0,this.markdownTheme,void 0,{transform:createMarkdownTransform("assistant",()=>this.isStreaming,this.markdownTransformers,this.messageId,this.timestamp)})'
BULLET = ('()=>(m=>{const r=m.render.bind(m),p=" ".repeat(this.outputPad);'
          'm.render=w=>{let f=!0;return r(Math.max(1,w-2)).map(l=>{const b=l.startsWith(p)?l.slice(p.length):l;'
          'if(f&&b.replace(/\\x1b\\[[0-9;]*m/g,"").trim()){f=!1;return p+theme.fg("text","\\u25CF")+" "+b}return p+"  "+b})};return m})('
          + MD[4:] + ')')
MDBOLD = 'listBullet:text=>theme.fg("mdListBullet",text),bold:text=>theme.bold(text),'
USER = '.text,this.outputPad,1,this.markdownTheme,{color:content=>theme.fg("userMessageText"'
EDITS = [  # (name, original, replacement)
    ("bold green/purple", FG, BOLD + FG),
    ("assistant bullet", MD, BULLET),
    ("sent message padding", USER, USER.replace("outputPad,1,", "outputPad,0,")),
    ("green bold text", MDBOLD, MDBOLD.replace("bold:text=>theme.bold(text)", 'bold:text=>theme.fg("success",theme.bold(text))')),
]

root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    subprocess.check_output(["npm", "root", "-g"], text=True).strip(), "@earendil-works/pi-coding-agent")
chunks = glob.glob(os.path.join(root, "dist/bundle/chunks/*.js"))
if not chunks:
    sys.exit(f"no Pi bundle under {root}")
texts = {p: open(p, encoding="utf-8").read() for p in chunks}
for name, old, new in EDITS:
    if any(new in t for t in texts.values()):
        print(f"already applied: {name}")
        continue
    hits = [p for p, t in texts.items() if t.count(old) == 1]
    if len(hits) != 1:
        sys.exit(f"cannot apply {name}: Pi's code changed (matched {len(hits)} files)")
    texts[hits[0]] = texts[hits[0]].replace(old, new)
    open(hits[0], "w", encoding="utf-8").write(texts[hits[0]])
    print(f"applied: {name} -> {os.path.basename(hits[0])}")
