import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef } from "react";
import {
  getPtyStatus,
  killPty,
  resizePty,
  spawnPty,
  subscribePty,
  writePty,
} from "../../../platform/tauri/pty";
import { isOscColorQuery, oscColorReply } from "../model/terminalChrome";
import {
  isMacTerminalClearShortcut,
  macTerminalShortcutData,
} from "../model/terminalKeys";
import {
  defaultTerminalTitle,
  scanOscCwd,
  type TerminalMetaPatch,
} from "../model/terminalTab";
import { isLightScheme, SCHEME_CHANGE_EVENT } from "../../settings/model/appearance";
import {
  applyTerminalChrome,
  cellSize,
  fitTerminal,
  resetGridStretch,
  type TerminalFitMode,
} from "../model/terminalLayout";
import { IS_MAC } from "../../../platform/tauri/platform";
import { boldColorFilter } from "../model/boldColor";
import { wheelReporter } from "../model/wheelReports";
import { applyItermProfile, itermProfile, type ItermProfile } from "../model/itermProfile";
import "@xterm/xterm/css/xterm.css";

type Props = {
  id: string;
  cwd: string;
  active: boolean;
  /** Run by the shell as it starts, e.g. `claude --resume <id>`. */
  command?: string;
  /** Output, keystrokes, and bells or notification escapes from the agent. */
  onActivity?: (kind: "output" | "bell" | "input") => void;
  /** Let an app background image show through the theme's background. */
  seeThrough?: boolean;
  onMetaChange?: (patch: TerminalMetaPatch) => void;
};

function cssColor(expr: string, fallback: string): string {
  const probe = document.createElement("span");
  probe.style.color = expr;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color || fallback;
}

function cssHexColor(expr: string, fallback: string): string {
  const color = cssColor(expr, fallback);
  if (/^#[\da-f]{6}$/i.test(color)) return color;
  const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  if (!channels || channels.length < 3 || channels.some(Number.isNaN)) {
    return fallback;
  }
  return `#${channels
    .map((channel) =>
      Math.round(Math.min(255, Math.max(0, channel)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const ANSI_DARK = {
  black: "#1d2428",
  red: "#f87171",
  green: "#69b94c",
  yellow: "#fbbf24",
  blue: "#60a5fa",
  magenta: "#c084fc",
  cyan: "#22d3ee",
  white: "#e8eef2",
  brightBlack: "#64748b",
  brightRed: "#fca5a5",
  brightGreen: "#69b94c",
  brightYellow: "#fde68a",
  brightBlue: "#93c5fd",
  brightMagenta: "#d8b4fe",
  brightCyan: "#67e8f9",
  brightWhite: "#f8fafc",
};

// One-Light-family palette tuned for a near-white canvas.
const ANSI_LIGHT = {
  black: "#383a42",
  red: "#e45649",
  green: "#50a14f",
  yellow: "#c18401",
  blue: "#4078f2",
  magenta: "#a626a4",
  cyan: "#0184bc",
  white: "#fafafa",
  brightBlack: "#7c8591",
  brightRed: "#df6b60",
  brightGreen: "#68b567",
  brightYellow: "#d19a2f",
  brightBlue: "#5c89f5",
  brightMagenta: "#b54bb3",
  brightCyan: "#1f9cc9",
  brightWhite: "#ffffff",
};

function terminalTheme(light: boolean) {
  return {
    background: "#00000000",
    // TUIs get a 1px overview ruler as a gutter (terminalLayout.ts); its border
    // would draw a bright line down the pane's right edge.
    overviewRulerBorder: "#00000000",
    foreground: cssColor("var(--color-content)", light ? "#2e2e2e" : "#e8eef2"),
    cursor: cssColor("var(--color-accent)", light ? "#4078f2" : "#4da3f5"),
    cursorAccent: light ? "#ffffff" : "#000000",
    selectionBackground: light ? "rgba(0,0,0,0.18)" : "rgba(255,255,255,0.18)",
    selectionInactiveBackground: light
      ? "rgba(0,0,0,0.08)"
      : "rgba(255,255,255,0.08)",
    ...(light ? ANSI_LIGHT : ANSI_DARK),
  };
}

/** Pinch zoom per terminal id, so a remount keeps the size. */
const terminalZoom = new Map<string, number>();
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;

function terminalFont(): string {
  const fromCss = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-terminal")
    .trim();
  return fromCss || "ui-monospace, SFMono-Regular, Menlo, Monaco, monospace";
}

/**
 * Teardown still in flight per PTY id. A view that mounts with an id another
 * view (or a StrictMode replay of itself) is still stopping must wait, or the
 * late kill lands on the replacement shell and drops its data handler.
 * Kept on globalThis: a hot reload of this module must still see the old
 * views' teardowns, or it spawns early and the late kill blanks the pane.
 */
const stoppingPtys: Map<string, Promise<void>> = ((
  globalThis as { __agentdeckStoppingPtys?: Map<string, Promise<void>> }
).__agentdeckStoppingPtys ??= new Map());

function oscColors() {
  const light = isLightScheme();
  return {
    fg: cssHexColor(
      "var(--color-content)",
      light ? "#2e2e2e" : "#ebebeb",
    ),
    bg: cssHexColor(
      "var(--color-background-base)",
      light ? "#f7f7f7" : "#171717",
    ),
    cursor: cssHexColor(
      "var(--color-accent)",
      light ? "#4078f2" : "#4da3f5",
    ),
  };
}

/**
 * Open an HTTP(S) terminal link in the default browser, ignoring other schemes
 * and opener failures.
 */
function openTerminalLink(uri: string) {
  if (!/^https?:\/\//i.test(uri)) return;
  void openUrl(uri).catch(() => undefined);
}

export function TerminalView({ id, cwd, active, command, onActivity, seeThrough = false, onMetaChange }: Props) {
  const outerRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const spawned = useRef(false);
  const applySizeRef = useRef<() => void>(() => {});
  const onMetaChangeRef = useRef(onMetaChange);
  onMetaChangeRef.current = onMetaChange;
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;
  const seeThroughRef = useRef(seeThrough);
  seeThroughRef.current = seeThrough;
  const itermRef = useRef<ItermProfile | null>(null);
  const runningProcessRef = useRef<string | null>(null);

  useEffect(() => {
    const outer = outerRef.current;
    const host = hostRef.current;
    if (!outer || !host) return;

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: "bar",
      fontFamily: terminalFont(),
      fontSize: 13,
      lineHeight: 1,
      letterSpacing: 0,
      // About 12 bytes per cell, retained for every open terminal.
      scrollback: 2000,
      allowTransparency: true,
      smoothScrollDuration: 0,
      theme: terminalTheme(isLightScheme()),
      macOptionIsMeta: IS_MAC,
      linkHandler: { activate: (_event, uri) => openTerminalLink(uri) },
    });
    term.loadAddon(new WebLinksAddon((_event, uri) => openTerminalLink(uri)));
    term.open(host);
    termRef.current = term;
    let closed = false;
    // iTerm paints bold default-color text in its bold color; xterm can't,
    // so output is rewritten on its way in (see boldColor.ts).
    let boldFilter: ((chunk: string) => string) | null = null;
    const decoder = new TextDecoder();
    // Pinch zoom, like iTerm's: this conversation's font and cell grow or
    // shrink together and the grid refits. Kept per terminal for remounts.
    let zoom = terminalZoom.get(id) ?? 1;
    let zoomFrame = 0;
    let pinching = false;
    let pinchStart = 1;
    const setZoom = (next: number) => {
      zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      terminalZoom.set(id, zoom);
      if (zoomFrame) return;
      zoomFrame = requestAnimationFrame(() => {
        zoomFrame = 0;
        if (closed) return;
        if (itermRef.current) restyle();
        else term.options.fontSize = 13 * zoom;
        applySizeRef.current();
      });
    };
    // WebKit reports a trackpad pinch as gesture events; Chromium as
    // ctrl + wheel. Either way the page itself must not zoom.
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      pinching = true;
      pinchStart = zoom;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      setZoom(pinchStart * ((event as Event & { scale?: number }).scale ?? 1));
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      pinching = false;
    };
    host.addEventListener("gesturestart", onGestureStart);
    host.addEventListener("gesturechange", onGestureChange);
    host.addEventListener("gestureend", onGestureEnd);
    const restyle = () => {
      const profile = itermRef.current;
      if (!profile) return;
      const bold = applyItermProfile(term, profile, isLightScheme(), terminalFont(), seeThroughRef.current, zoom);
      boldFilter = boldColorFilter(bold || undefined);
    };
    const profileReady = itermProfile().then((profile) => {
      if (closed || !profile) return;
      itermRef.current = profile;
      restyle();
      applySizeRef.current();
    });

    const onCopy = (event: ClipboardEvent) => {
      const text = term.getSelection();
      if (!text) return;
      event.clipboardData?.setData("text/plain", text);
      event.preventDefault();
    };
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      term.paste(text);
    };
    host.addEventListener("copy", onCopy);
    host.addEventListener("paste", onPaste);

    term.attachCustomKeyEventHandler((event) => {
      const shortcutData = IS_MAC ? macTerminalShortcutData(event) : null;
      if (shortcutData) {
        if (event.type === "keydown") {
          event.preventDefault();
          event.stopPropagation();
          term.input(shortcutData);
        }
        return false;
      }
      if (IS_MAC && isMacTerminalClearShortcut(event)) {
        if (event.isComposing) return false;
        if (event.type === "keydown") {
          event.preventDefault();
          term.clear();
        }
        return false;
      }

      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey) return true;
      const key = event.key.toLowerCase();
      if (key === "c") {
        if (term.hasSelection()) return false;
        if (event.metaKey && !event.ctrlKey) return false;
        return true;
      }
      if (key === "v") return false;
      return true;
    });

    let oscBuffer = "";

    let unsubscribe = () => {};
    let didStart = false;
    const start = () => {
      if (closed) return;
      unsubscribe = subscribePty(
        id,
        (data) => {
          if (closed) return;
          const onMeta = onMetaChangeRef.current;
          if (onMeta) {
            const text = new TextDecoder().decode(data);
            const scanned = scanOscCwd(text, oscBuffer);
            oscBuffer = scanned.rest;
            if (scanned.cwd) {
              const patch: TerminalMetaPatch = { cwd: scanned.cwd };
              if (!runningProcessRef.current) {
                patch.title = defaultTerminalTitle(scanned.cwd);
              }
              onMeta(patch);
            }
          }
          term.write(boldFilter ? boldFilter(decoder.decode(data, { stream: true })) : data);
          onActivityRef.current?.("output");
        },
        (code) => {
          if (closed) return;
          const status = code == null ? "" : ` (${code})`;
          term.writeln(`\r\n[process exited${status}]`);
        },
      );
      didStart = true;
      // Start the agent at its real size: a resize right after launch makes
      // TUIs such as Claude Code redraw, leaving a second banner above.
      fitTerminal(term, host, fitMode());
      return spawnPty(id, cwd, term.cols, term.rows, command);
    };

    const starting = (stoppingPtys.get(id) ?? Promise.resolve())
      .then(() => profileReady)
      .then(start)
      .then(() => {
        if (!closed) spawned.current = true;
      })
      .catch((error) => {
        spawned.current = false;
        if (!closed) {
          const message =
            error instanceof Error ? error.message : String(error);
          term.writeln(`\x1b[31m${message}\x1b[0m`);
        }
        throw error;
      });
    void starting.catch(() => undefined);

    const bellSub = term.onBell(() => onActivityRef.current?.("bell"));
    // iTerm-style (OSC 9) and rxvt (OSC 777) notifications mean the agent
    // wants you; OSC 9;4 is a progress bar, not a notification.
    const notify9 = term.parser.registerOscHandler(9, (data) => {
      if (!data.startsWith("4;")) onActivityRef.current?.("bell");
      return true;
    });
    const notify777 = term.parser.registerOscHandler(777, () => {
      onActivityRef.current?.("bell");
      return true;
    });
    const dataSub = term.onData((data) => {
      onActivityRef.current?.("input");
      void starting
        .then(() => (closed ? undefined : writePty(id, data)))
        .catch(() => undefined);
    });

    const replyOsc = (code: 10 | 11 | 12, hex: string) => {
      const reply = oscColorReply(code, hex);
      if (reply) {
        void starting
          .then(() => (closed ? undefined : writePty(id, reply)))
          .catch(() => undefined);
      }
      return true;
    };
    const oscFg = term.parser.registerOscHandler(10, (data) =>
      isOscColorQuery(data) ? replyOsc(10, oscColors().fg) : false,
    );
    const oscBg = term.parser.registerOscHandler(11, (data) =>
      isOscColorQuery(data) ? replyOsc(11, oscColors().bg) : false,
    );
    const oscCursor = term.parser.registerOscHandler(12, (data) =>
      isOscColorQuery(data) ? replyOsc(12, oscColors().cursor) : false,
    );

    const onSchemeChange = () => {
      term.options.theme = terminalTheme(isLightScheme());
      restyle();
    };
    window.addEventListener(SCHEME_CHANGE_EVENT, onSchemeChange);

    const wheelReport = wheelReporter();
    term.attachCustomWheelEventHandler((event) => {
      if (event.ctrlKey) {
        event.preventDefault();
        if (!pinching) setZoom(zoom * Math.exp(-event.deltaY * 0.01));
        return false;
      }
      if (term.element?.classList.contains("enable-mouse-events")) {
        // One report per line scrolled, like iTerm (see wheelReports.ts).
        const sgr =
          (term as unknown as { _core?: { coreMouseService?: { activeEncoding?: string } } })
            ._core?.coreMouseService?.activeEncoding === "SGR";
        const cell = cellSize(term);
        const screen = term.element.querySelector(".xterm-screen");
        if (!sgr || !cell || !screen) return true;
        const rect = screen.getBoundingClientRect();
        const col = Math.min(term.cols, Math.max(1, Math.floor((event.clientX - rect.left) / cell.width) + 1));
        const row = Math.min(term.rows, Math.max(1, Math.floor((event.clientY - rect.top) / cell.height) + 1));
        const reports = wheelReport(event, cell.height, col, row);
        if (reports) term.input(reports, true);
        event.preventDefault();
        return false;
      }
      return term.buffer.active.type !== "alternate";
    });

    let lastCols = 0;
    let lastRows = 0;
    let raf = 0;
    let tuiMode = false;

    const fitMode = (): TerminalFitMode =>
      term.buffer.active.type === "alternate" ? "tui" : "shell";

    const syncAltScreenMode = () => {
      const next = fitMode() === "tui";
      if (next === tuiMode) return;
      tuiMode = next;
      applyTerminalChrome(term, outer, next);
      if (!next) resetGridStretch(term);
      lastCols = 0;
      lastRows = 0;
      schedule();
    };

    const applySize = () => {
      if (closed) return;
      const next = fitTerminal(term, host, fitMode());
      if (!next) return;
      const { cols, rows } = next;
      if (cols === lastCols && rows === lastRows) return;
      lastCols = cols;
      lastRows = rows;
      void starting
        .then(() => (closed ? undefined : resizePty(id, cols, rows)))
        .catch(() => {
          lastCols = 0;
          lastRows = 0;
        });
    };

    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        applySize();
      });
    };

    applySizeRef.current = applySize;
    const renderSub = term.onRender(() => {
      if (!spawned.current) applySize();
    });
    const bufferSub = term.buffer.onBufferChange(syncAltScreenMode);
    syncAltScreenMode();
    const frame = requestAnimationFrame(applySize);
    const observer = new ResizeObserver(schedule);
    observer.observe(host);

    return () => {
      closed = true;
      cancelAnimationFrame(frame);
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      outer.classList.remove("agentdeck-terminal--alt-screen");
      applySizeRef.current = () => {};
      host.removeEventListener("gesturestart", onGestureStart);
      host.removeEventListener("gesturechange", onGestureChange);
      host.removeEventListener("gestureend", onGestureEnd);
      if (zoomFrame) cancelAnimationFrame(zoomFrame);
      host.removeEventListener("copy", onCopy);
      host.removeEventListener("paste", onPaste);
      window.removeEventListener(SCHEME_CHANGE_EVENT, onSchemeChange);
      dataSub.dispose();
      bellSub.dispose();
      notify9.dispose();
      notify777.dispose();
      oscFg.dispose();
      oscBg.dispose();
      oscCursor.dispose();
      renderSub.dispose();
      bufferSub.dispose();
      const stopping = starting
        .catch(() => undefined)
        .then(() => {
          unsubscribe();
          return didStart ? killPty(id) : undefined;
        })
        .finally(() => {
          if (stoppingPtys.get(id) === stopping) stoppingPtys.delete(id);
        });
      stoppingPtys.set(id, stopping);
      term.dispose();
      termRef.current = null;
      spawned.current = false;
    };
  }, [id]);

  // Setting or clearing a background image restyles a live terminal.
  useEffect(() => {
    const term = termRef.current;
    if (term && itermRef.current) {
      applyItermProfile(term, itermRef.current, isLightScheme(), terminalFont(), seeThrough);
    }
  }, [seeThrough]);

  // Identity-stable: the callers pass an inline arrow, so depending on the
  // prop itself would tear down and re-arm the poll — and re-fork `ps` — on
  // every parent render.
  const wantsMeta = !!onMetaChange;

  useEffect(() => {
    if (!wantsMeta) return;
    let lastForeground: string | null = null;
    let inFlight = false;
    const refresh = () => {
      if (!spawned.current) return;
      // Each status read forks `ps`; an off-screen window has no title to paint.
      if (document.hidden) return;
      if (inFlight) return;
      inFlight = true;
      void getPtyStatus(id)
        .then(({ foreground }) => {
          const fg = foreground?.trim() || null;
          runningProcessRef.current = fg;
          if (fg === lastForeground) return;
          lastForeground = fg;
          onMetaChangeRef.current?.(
            fg
              ? { title: fg, foreground: fg }
              : { title: defaultTerminalTitle(cwd), foreground: null },
          );
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    };
    refresh();
    // Each poll forks `ps`. Only the terminal in front polls every second; the
    // rest (hidden tabs, other projects' docks) every 10s for their titles.
    const interval = setInterval(refresh, active ? 1000 : 10_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, cwd, wantsMeta, active]);

  useEffect(() => {
    if (!active) return;
    applySizeRef.current();
    termRef.current?.focus();
  }, [active]);

  return (
    <div
      ref={outerRef}
      // iTerm's default window margins: 5pt at the sides, 2pt top and bottom.
      className="agentdeck-terminal flex h-full w-full min-h-0 min-w-0 flex-col px-[5px] py-[2px]"
      onMouseDown={() => termRef.current?.focus()}
    >
      <div
        ref={hostRef}
        className="agentdeck-terminal-host min-h-0 min-w-0 flex-1 overflow-hidden"
      />
    </div>
  );
}
