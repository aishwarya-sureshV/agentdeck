/**
 * iTerm's "Bold Color": bold text in the default foreground is painted in the
 * profile's bold color. xterm.js has no such option, so this rewrites the
 * output stream: after each SGR (`ESC [ … m`) that leaves text bold with a
 * default foreground, it appends that color; when either stops, it restores
 * the default. Text with an explicit color keeps it.
 */
export function boldColorFilter(hex: string): (chunk: string) => string {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(";");
  const paint = `\x1b[38;2;${rgb}m`;
  let bold = false;
  let fgSet = false;
  let painted = false;
  let held = "";

  const update = (params: string) => {
    const codes = params === "" ? [0] : params.split(/[;:]/).map((p) => Number(p || 0));
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) {
        bold = fgSet = painted = false;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
        fgSet = true;
        painted = false;
      } else if (code === 39) fgSet = painted = false;
      else if (code === 38 || code === 48 || code === 58) {
        if (code === 38) {
          fgSet = true;
          painted = false;
        }
        // Skip the color's own arguments: 5;n or 2;r;g;b.
        i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0;
      }
    }
    const want = bold && !fgSet;
    if (want === painted) return "";
    painted = want;
    return want ? paint : "\x1b[39m";
  };

  return (chunk) => {
    let text = held + chunk;
    // An escape cut off at the chunk's end waits for the rest.
    const cut = text.match(/\x1b(\[[0-9;:?<>=]*)?$/);
    held = cut ? cut[0] : "";
    if (cut) text = text.slice(0, cut.index);
    return text.replace(/\x1b\[([0-9;:]*)m/g, (seq, params: string) => seq + update(params));
  };
}
