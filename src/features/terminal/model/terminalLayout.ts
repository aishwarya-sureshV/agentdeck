import type { Terminal } from "@xterm/xterm";

export type TerminalFitMode = "shell" | "tui";

const DEFAULT_SCROLLBAR_WIDTH = 14;
const MIN_TUI_SCROLLBAR_WIDTH = 1;

type CellSize = { width: number; height: number };

export function terminalScrollbarWidth(
  overviewRuler?: { width?: number },
): number {
  const width = overviewRuler?.width;
  return width === undefined ? DEFAULT_SCROLLBAR_WIDTH : width;
}

export function cellSize(term: Terminal): CellSize | null {
  const dims = (
    term as unknown as {
      _core?: {
        _renderService?: { dimensions?: { css?: { cell?: CellSize } } };
      };
    }
  )._core?._renderService?.dimensions?.css?.cell;
  if (!dims || dims.width < 1 || dims.height < 1) return null;
  return dims;
}

function availableSize(
  host: HTMLElement,
  mode: TerminalFitMode,
  term: Terminal,
): { width: number; height: number } | null {
  const gutter =
    mode === "tui"
      ? MIN_TUI_SCROLLBAR_WIDTH
      : terminalScrollbarWidth(term.options.overviewRuler);
  const width = host.clientWidth - gutter;
  const height = host.clientHeight;
  if (width < 8 || height < 8) return null;
  return { width, height };
}

/** iTerm's cell spacing for a terminal, set when its profile is applied. */
const gridBase = new WeakMap<Terminal, { lineHeight: number; letterSpacing: number }>();

export function setGridBase(
  term: Terminal,
  base: { lineHeight: number; letterSpacing: number },
): void {
  gridBase.set(term, base);
}

export function resetGridStretch(term: Terminal): void {
  const base = gridBase.get(term);
  term.options.letterSpacing = base?.letterSpacing ?? 0;
  term.options.lineHeight = base?.lineHeight ?? 1;
}

export function fitTerminal(
  term: Terminal,
  host: HTMLElement,
  mode: TerminalFitMode,
): { cols: number; rows: number } | null {
  const size = availableSize(host, mode, term);
  if (!size) return null;

  // Cells keep iTerm's size at any pane size, like iTerm: the sliver past
  // the last whole cell stays empty instead of widening letters and rows.
  resetGridStretch(term);
  let cell = cellSize(term);
  if (!cell) return null;

  // Round down: a column past the pane edge is hidden, and full-screen TUIs
  // (Pi, Codex) put their "…" exactly there.
  const cols = Math.max(2, Math.floor(size.width / cell.width));
  const rows = Math.max(1, Math.floor(size.height / cell.height));

  if (term.cols !== cols || term.rows !== rows) {
    term.resize(cols, rows);
    cell = cellSize(term);
    if (!cell) return { cols, rows };
  }

  return { cols: term.cols, rows: term.rows };
}

export function applyTerminalChrome(
  term: Terminal,
  outer: HTMLElement,
  tui: boolean,
): void {
  outer.classList.toggle("agentdeck-terminal--alt-screen", tui);
  term.options.overviewRuler = tui ? { width: MIN_TUI_SCROLLBAR_WIDTH } : {};
}
