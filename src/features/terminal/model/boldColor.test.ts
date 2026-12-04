import { describe, expect, it } from "vitest";
import { boldColorFilter } from "./boldColor";

const GREEN = "\x1b[38;2;105;185;76m";

describe("boldColorFilter", () => {
  it("paints bold default-color text and restores it after", () => {
    const f = boldColorFilter("#69b94c");
    expect(f("\x1b[1mBash\x1b[22m x")).toBe(`\x1b[1m${GREEN}Bash\x1b[22m\x1b[39m x`);
  });

  it("leaves bold text with its own color alone", () => {
    const f = boldColorFilter("#69b94c");
    expect(f("\x1b[1;31mred\x1b[0m")).toBe("\x1b[1;31mred\x1b[0m");
    expect(f("\x1b[1;38;2;1;2;3mrgb\x1b[0m")).toBe("\x1b[1;38;2;1;2;3mrgb\x1b[0m");
  });

  it("repaints when an app resets to the default color while bold", () => {
    const f = boldColorFilter("#69b94c");
    expect(f("\x1b[1;32ma\x1b[39mb")).toBe(`\x1b[1;32ma\x1b[39m${GREEN}b`);
  });

  it("holds an escape split across chunks", () => {
    const f = boldColorFilter("#69b94c");
    expect(f("x\x1b[")).toBe("x");
    expect(f("1my")).toBe(`\x1b[1m${GREEN}y`);
  });
});
