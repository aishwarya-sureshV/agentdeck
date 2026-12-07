import { invoke } from "@tauri-apps/api/core";
import type { ITheme, Terminal } from "@xterm/xterm";
import { cellSize, setGridBase } from "./terminalLayout";

/** xterm theme keys, plus iTerm's bold color (not an xterm key). */
type ProfileTheme = ITheme & { bold?: string };

export type ItermProfile = {
  /** PostScript name, e.g. `JetBrainsMono-Medium`. */
  fontFamily: string;
  fontSize: number;
  /** Family and weight for CSS, e.g. `JetBrains Mono` / 500. */
  cssFamily: string | null;
  fontWeight: number;
  /** iTerm's cell in points, spacing included. */
  cellWidth: number | null;
  cellHeight: number | null;
  lineHeight: number;
  letterSpacing: number;
  brightBold: boolean;
  boldFont: boolean;
  cursorStyle: "block" | "bar" | "underline";
  cursorBlink: boolean;
  optionIsMeta: boolean;
  scrollback: number;
  light: ProfileTheme;
  dark: ProfileTheme;
};

let loading: Promise<ItermProfile | null> | null = null;

/** The default iTerm2 profile, read once per app run; null without iTerm. */
export function itermProfile(): Promise<ItermProfile | null> {
  loading ??= invoke<ItermProfile | null>("iterm_profile").catch(() => null);
  return loading;
}

/** Make xterm's cell the size iTerm's is for this font. */
function matchItermCell(term: Terminal, profile: ItermProfile, zoom: number): void {
  term.options.lineHeight = 1;
  term.options.letterSpacing = 0;
  const cell = cellSize(term);
  const base = {
    lineHeight: profile.lineHeight,
    letterSpacing: 0,
  };
  if (cell && profile.cellHeight && profile.cellWidth) {
    // A hair over, so xterm's own rounding down still lands on iTerm's row.
    // iTerm's zoom scales the font and its cell together.
    base.lineHeight = (profile.cellHeight * zoom + 0.01) / cell.height;
    base.letterSpacing = Math.max(0, profile.cellWidth * zoom - cell.width);
  }
  term.options.lineHeight = base.lineHeight;
  term.options.letterSpacing = base.letterSpacing;
  setGridBase(term, base);
}

/**
 * Give a terminal the iTerm profile's look and keys. Background:
 * an app background image if one is set, else terminal-theme.json's color,
 * else the pane's own. Returns iTerm's bold color, if it has one.
 */
/** Bold sits two steps above the text weight (SemiBold 600 → ExtraBold 800),
 * never lighter than regular bold, so it reads clearly heavier. */
export function boldWeight(weight: number): number {
  return Math.min(900, Math.max(700, weight + 200));
}

export function applyItermProfile(
  term: Terminal,
  profile: ItermProfile,
  light: boolean,
  fallbackFont: string,
  /** A background image is set in the app: it wins over the theme's color. */
  seeThrough = false,
  /** Pinch zoom: 1 is the profile's own size. */
  zoom = 1,
): string | undefined {
  term.options.fontFamily = `"${profile.cssFamily ?? profile.fontFamily}", ${fallbackFont}`;
  term.options.fontSize = profile.fontSize * zoom;
  term.options.fontWeight = profile.fontWeight;
  term.options.fontWeightBold = profile.boldFont ? boldWeight(profile.fontWeight) : profile.fontWeight;
  term.options.drawBoldTextInBrightColors = profile.brightBold;
  term.options.cursorStyle = profile.cursorStyle;
  term.options.cursorBlink = profile.cursorBlink;
  term.options.macOptionIsMeta = profile.optionIsMeta;
  term.options.scrollback = profile.scrollback;
  matchItermCell(term, profile, zoom);
  const { bold, ...colors } = light ? profile.light : profile.dark;
  // terminal-theme.json's background is the default; an app background
  // image overrides it, and with neither the pane shows through.
  term.options.theme = {
    ...term.options.theme,
    background: "#00000000",
    ...colors,
    ...(seeThrough ? { background: "#00000000" } : {}),
  };
  return bold;
}
