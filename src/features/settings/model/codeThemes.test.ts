import { describe, expect, it } from "vitest";
import { codeThemeCss } from "./codeThemes";

describe("codeThemeCss", () => {
  it("sets nothing for IntelliJ, the stylesheet's own colors", () => {
    expect(codeThemeCss("intellij")).toBe("");
  });

  it("overrides both schemes for another theme", () => {
    const css = codeThemeCss("dusk-star");
    expect(css).toContain("html:not(.theme-light) { --syntax-keyword: #ff4d82 !important;");
    expect(css).toContain("html.theme-light { --syntax-keyword: #c81e5a !important;");
  });
});
