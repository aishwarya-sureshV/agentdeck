/** The one green the terminal shows; other greens are repainted to it. */
const ACCENT_GREEN = "\x1b[38;2;105;185;76m";

type Accent = "green" | "purple" | null;

/** Green or purple by hue, for saturated, visible colours only. */
function accentOf(r: number, g: number, b: number): Accent {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 60 || max - min < 40) return null;
  const d = max - min;
  const hue =
    max === r ? (60 * ((g - b) / d) + 360) % 360 : max === g ? 60 * ((b - r) / d) + 120 : 60 * ((r - g) / d) + 240;
  if (hue >= 85 && hue <= 165) return "green";
  if (hue >= 255 && hue <= 320) return "purple";
  return null;
}

/** xterm's 256-colour cube and grey ramp, as RGB (16 basic colours excluded). */
function xterm256(n: number): [number, number, number] | null {
  if (n < 16 || n > 255) return null;
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return [v, v, v];
  }
  const c = n - 16;
  const step = (v: number) => (v === 0 ? 0 : 55 + v * 40);
  return [step(Math.floor(c / 36)), step(Math.floor(c / 6) % 6), step(c % 6)];
}

/**
 * Rewrites the output stream after each SGR (`ESC [ … m`):
 * - iTerm's "Bold Color" (when `hex` is given): bold text in the default
 *   foreground is painted in that colour; text with its own colour keeps it.
 * - Green and purple text is made bold, and any green other than the palette's
 *   is repainted #69b94c, so every program (Pi, Claude…) shows one bold green.
 */
export function boldColorFilter(hex?: string): (chunk: string) => string {
  const paint = hex
    ? `\x1b[38;2;${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(";")}m`
    : null;
  let bold = false; // bold as the program asked for it
  let fgSet = false;
  let painted = false;
  let accent: Accent = null;
  let boldAdded = false; // bold this filter added for an accent colour
  let held = "";

  // Redraws reuse the same palette. Cache only parameters, since the
  // resulting paint depends on the previous foreground and weight.
  const palette = new Map<string, number[]>();
  const update = (params: string) => {
    let codes = palette.get(params);
    if (!codes) {
      codes = params.split(/[;:]/).map(Number);
      if (palette.size < 128 && params.length <= 64) palette.set(params, codes);
    }
    let repaint = false;
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) {
        bold = fgSet = painted = boldAdded = false;
        accent = null;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = boldAdded = false;
      else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
        fgSet = true;
        painted = repaint = false;
        const base = code % 10;
        accent = base === 2 ? "green" : base === 5 ? "purple" : null;
      } else if (code === 39) {
        fgSet = painted = repaint = false;
        accent = null;
      } else if (code === 38 || code === 48 || code === 58) {
        const mode = codes[i + 1];
        if (code === 38) {
          fgSet = true;
          painted = repaint = false;
          const rgb =
            mode === 2 ? [codes[i + 2], codes[i + 3], codes[i + 4]] : mode === 5 ? xterm256(codes[i + 2]) : null;
          accent = rgb ? accentOf(rgb[0], rgb[1], rgb[2]) : null;
          repaint = accent === "green";
        }
        // Skip the color's own arguments: 5;n or 2;r;g;b.
        i += mode === 5 ? 2 : mode === 2 ? 4 : 0;
      }
    }
    let out = repaint ? ACCENT_GREEN : "";
    const wantBold = accent !== null && !bold;
    if (wantBold !== boldAdded) {
      boldAdded = wantBold;
      out += wantBold ? "\x1b[1m" : bold ? "" : "\x1b[22m";
    }
    const want = paint !== null && bold && !fgSet;
    if (want !== painted) {
      painted = want;
      out += want ? paint : "\x1b[39m";
    }
    return out;
  };

  const sgr = /\x1b\[([0-9;:]*)m/g;
  return (chunk) => {
    if (!held && !chunk.includes("\x1b")) return chunk;
    let text = held + chunk;
    // An escape cut off at the chunk's end waits for the rest.
    const cut = text.match(/\x1b(\[[0-9;:?<>=]*)?$/);
    held = cut ? cut[0] : "";
    if (cut) text = text.slice(0, cut.index);
    // Copy runs only where a style actually changes.
    let out = "";
    let start = 0;
    for (let match; (match = sgr.exec(text)); ) {
      const extra = update(match[1]);
      if (!extra) continue;
      out += text.slice(start, sgr.lastIndex) + extra;
      start = sgr.lastIndex;
    }
    return start ? out + text.slice(start) : text;
  };
}
