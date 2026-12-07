import { describe, expect, it } from "vitest";
import { wheelReporter } from "./wheelReports";

const ev = (deltaY: number, extra: Partial<WheelEvent> = {}) =>
  ({ deltaY, deltaMode: 0, altKey: false, ctrlKey: false, shiftKey: false, ...extra }) as WheelEvent;

describe("wheelReporter", () => {
  it("sends one SGR report per line scrolled", () => {
    const report = wheelReporter();
    expect(report(ev(54), 18, 3, 4)).toBe("\x1b[<65;3;4M".repeat(3));
    expect(report(ev(-18), 18, 1, 1)).toBe("\x1b[<64;1;1M");
  });

  it("carries sub-line trackpad deltas and drops them on reversal", () => {
    const report = wheelReporter();
    expect(report(ev(10), 18, 1, 1)).toBe("");
    expect(report(ev(10), 18, 1, 1)).toBe("\x1b[<65;1;1M");
    expect(report(ev(-10), 18, 1, 1)).toBe("");
  });

  it("keeps modifiers and handles line-mode wheels", () => {
    const report = wheelReporter();
    expect(report(ev(2, { deltaMode: 1, altKey: true }), 18, 1, 1)).toBe("\x1b[<73;1;1M".repeat(2));
  });
});
