import { afterEach, describe, expect, it, vi } from "vitest";
import { IDLE_AFTER_MS, terminalStatusOf, trackTerminalStatus } from "./terminalStatus";

describe("trackTerminalStatus", () => {
  afterEach(() => vi.useRealTimers());

  it("is working while output flows, idle after a quiet spell", () => {
    vi.useFakeTimers();
    const tracker = trackTerminalStatus("s1");
    tracker.activity("output");
    expect(terminalStatusOf("s1")).toBe("working");
    vi.advanceTimersByTime(IDLE_AFTER_MS + 1);
    expect(terminalStatusOf("s1")).toBe(null);
    tracker.dispose();
  });

  it("needs you after a bell, even while output continues, until you type", () => {
    vi.useFakeTimers();
    const tracker = trackTerminalStatus("s2");
    tracker.activity("bell");
    tracker.activity("output");
    vi.advanceTimersByTime(IDLE_AFTER_MS + 1);
    expect(terminalStatusOf("s2")).toBe("needs-you");
    tracker.activity("input");
    expect(terminalStatusOf("s2")).toBe(null);
    tracker.dispose();
  });
});
