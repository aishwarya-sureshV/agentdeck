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

  it("extends the idle deadline without restarting the timer on every frame", () => {
    vi.useFakeTimers();
    const tracker = trackTerminalStatus("stream");
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      tracker.activity("output");
      vi.advanceTimersByTime(1000);
      for (let i = 0; i < 100; i++) tracker.activity("output");
      expect(timers).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(IDLE_AFTER_MS - 1);
      expect(terminalStatusOf("stream")).toBe("working");
      vi.advanceTimersByTime(1);
      expect(terminalStatusOf("stream")).toBeNull();
    } finally {
      timers.mockRestore();
      tracker.dispose();
    }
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
