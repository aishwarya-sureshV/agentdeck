import { describe, expect, it } from "vitest";
import { fitTerminal, terminalScrollbarWidth } from "./terminalLayout";

describe("terminalScrollbarWidth", () => {
  it("defaults to 14px when overview ruler width is unset", () => {
    expect(terminalScrollbarWidth(undefined)).toBe(14);
    expect(terminalScrollbarWidth({})).toBe(14);
  });

  it("honors an explicit overview ruler width", () => {
    expect(terminalScrollbarWidth({ width: 1 })).toBe(1);
    expect(terminalScrollbarWidth({ width: 0 })).toBe(0);
  });
});

describe("fitTerminal", () => {
  // A stand-in for xterm: 7.8 × 18 cells, grown by letter/line spacing.
  const fakeTerm = () => {
    const options = { letterSpacing: 0, lineHeight: 1 };
    const term = {
      cols: 80,
      rows: 24,
      options,
      _core: {
        _renderService: {
          dimensions: {
            css: {
              get cell() {
                return { width: 7.8 + options.letterSpacing, height: 18 * options.lineHeight };
              },
            },
          },
        },
      },
      resize(cols: number, rows: number) {
        term.cols = cols;
        term.rows = rows;
      },
    };
    return term;
  };
  const host = { clientWidth: 401, clientHeight: 300 } as HTMLElement;

  it("never puts a column past the pane edge, even for full-screen TUIs", () => {
    for (const mode of ["shell", "tui"] as const) {
      const term = fakeTerm();
      fitTerminal(term as never, host, mode);
      const gutter = mode === "tui" ? 1 : 14;
      expect(term.cols * 7.8).toBeLessThanOrEqual(401 - gutter);
      expect(term.rows * 18).toBeLessThanOrEqual(300);
    }
  });

  it("keeps its columns through repeated TUI resizes", () => {
    const term = fakeTerm();
    for (const width of [401, 300, 200, 401, 250, 401]) {
      fitTerminal(term as never, { clientWidth: width, clientHeight: 300 } as HTMLElement, "tui");
    }
    expect(term.cols).toBe(Math.floor(400 / 7.8));
  });
});
