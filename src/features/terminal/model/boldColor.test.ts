import { describe, expect, it } from "vitest";
import { boldColorFilter } from "./boldColor";

const GREEN = "\x1b[38;2;105;185;76m";

describe("boldColorFilter", () => {
  it("keeps repeated colours stateful across split redraws", () => {
    const f = boldColorFilter();
    expect(f("\x1b[32ma\x1b[32mb\x1b[")).toBe("\x1b[32m\x1b[1ma\x1b[32mb");
    expect(f("mplain\x1b[32mc")).toBe("\x1b[mplain\x1b[32m\x1b[1mc");
  });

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

describe("accent colours", () => {
  const f = () => boldColorFilter();
  it("bolds green and purple text, then unbolds", () => {
    expect(f()("\x1b[32mok\x1b[39m x")).toBe("\x1b[32m\x1b[1mok\x1b[39m\x1b[22m x");
    expect(f()("\x1b[35mp\x1b[0m")).toBe("\x1b[35m\x1b[1mp\x1b[0m");
  });
  it("repaints other truecolor greens to #69b94c and bolds them", () => {
    expect(f()("\x1b[38;2;78;186;101mv\x1b[39m")).toBe(
      "\x1b[38;2;78;186;101m\x1b[38;2;105;185;76m\x1b[1mv\x1b[39m\x1b[22m",
    );
  });
  it("keeps a program's own bold when the accent ends", () => {
    expect(f()("\x1b[1;32mb\x1b[39mc")).toBe("\x1b[1;32mb\x1b[39mc");
  });
  it("leaves other colours alone", () => {
    expect(f()("\x1b[31mr\x1b[38;2;200;80;60mo")).toBe("\x1b[31mr\x1b[38;2;200;80;60mo");
  });
});
