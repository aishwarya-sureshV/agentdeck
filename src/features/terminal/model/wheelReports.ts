/**
 * xterm.js sends a mouse-mode app one wheel report per WheelEvent, however
 * far the event scrolled, so a fast trackpad swipe reaches Pi as a crawl.
 * iTerm sends one report per line; this does the same for SGR mouse mode.
 */
export function wheelReporter(): (
  ev: Pick<WheelEvent, "deltaY" | "deltaMode" | "altKey" | "ctrlKey" | "shiftKey">,
  cellHeight: number,
  col: number,
  row: number,
) => string {
  let carry = 0;
  return (ev, cellHeight, col, row) => {
    // deltaMode 0 = pixels (trackpads), 1 = lines, 2 = pages.
    const px = ev.deltaMode === 1 ? ev.deltaY * cellHeight : ev.deltaMode === 2 ? ev.deltaY * cellHeight * 24 : ev.deltaY;
    if (Math.sign(px) !== Math.sign(carry)) carry = 0;
    carry += px;
    const lines = Math.trunc(carry / cellHeight);
    if (lines === 0) return "";
    carry -= lines * cellHeight;
    const button =
      (lines < 0 ? 64 : 65) + (ev.shiftKey ? 4 : 0) + (ev.altKey ? 8 : 0) + (ev.ctrlKey ? 16 : 0);
    return `\x1b[<${button};${col};${row}M`.repeat(Math.abs(lines));
  };
}
