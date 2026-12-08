import { describe, expect, it } from "vitest";
import { isHtmlPath, wholeFileFromLines } from "./HtmlFilePreview";

const line = (kind: string, text: string, newNumber: number | null) => ({ kind, text, newNumber });

describe("HTML diff preview", () => {
  it("matches .html and .htm only", () => {
    expect(isHtmlPath("web/index.HTML")).toBe(true);
    expect(isHtmlPath("a.htm")).toBe(true);
    expect(isHtmlPath("a.html.md")).toBe(false);
  });

  it("rebuilds a new file from its added lines", () => {
    expect(wholeFileFromLines([line("add", "<p>", 1), line("add", "</p>", 2)])).toBe("<p>\n</p>");
  });

  it("skips deleted lines and refuses partial hunks", () => {
    expect(
      wholeFileFromLines([line("context", "a", 1), line("del", "x", null), line("add", "b", 2)]),
    ).toBe("a\nb");
    expect(wholeFileFromLines([line("context", "a", 10), line("add", "b", 11)])).toBeNull();
    expect(wholeFileFromLines([])).toBeNull();
  });
});
