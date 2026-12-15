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
        _renderService?: { dimensions?: { css?: { cell?: CellSize }; device?: { cell?: CellSize } } };
      };
    }
  )._core?._renderService?.dimensions;
  // xterm rounds its canvas to CSS pixels and divides by the current grid.
  // Fitting with that rounded cell can alternate between two row counts.
  const pixels = dims?.device?.cell;
  const scale = term.element?.ownerDocument.defaultView?.devicePixelRatio;
  const cell = pixels && scale
    ? { width: pixels.width / scale, height: pixels.height / scale }
    : dims?.css?.cell;
  if (!cell || cell.width < 1 || cell.height < 1) return null;
  return cell;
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

export function fitTerminal(
  term: Terminal,
  host: HTMLElement,
  mode: TerminalFitMode,
): { cols: number; rows: number } | null {
  const size = availableSize(host, mode, term);
  if (!size) return null;

  // Cells keep iTerm's size at any pane size, like iTerm: the sliver past
  // the last whole cell stays empty instead of widening letters and rows.
  const cell = cellSize(term);
  if (!cell) return null;

  // Round down: a column past the pane edge is hidden, and full-screen TUIs
  // (Pi, Codex) put their "…" exactly there.
  const cols = Math.max(2, Math.floor(size.width / cell.width));
  const rows = Math.max(1, Math.floor(size.height / cell.height));

  if (term.cols !== cols || term.rows !== rows) {
    term.resize(cols, rows);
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
