import { describe, expect, it } from "vitest";
import {
  clampCardHeight,
  projectCardPaths,
  reorderedProjectPaths,
  toggleProjectPath,
  withProjectPath,
} from "./projectCards";

describe("Layout B project cards", () => {
  it("toggles a project open and shut", () => {
    expect(toggleProjectPath(["/a"], "/b")).toEqual(["/a", "/b"]);
    expect(toggleProjectPath(["/a", "/b"], "/a")).toEqual(["/b"]);
  });

  it("adds the current project once", () => {
    const paths = ["/a"];
    expect(withProjectPath(paths, "/a")).toBe(paths);
    expect(withProjectPath(paths, "/b")).toEqual(["/a", "/b"]);
  });

  it("stacks open projects still in the rail, plus the current one", () => {
    const known = ["/a", "/b", "/c"];
    expect(projectCardPaths(["/b", "/gone", "/a", "/b"], "/a", known)).toEqual(["/b", "/a"]);
    expect(projectCardPaths(["/b"], "/c", known)).toEqual(["/b", "/c"]);
  });

  it("reorders the shown cards and keeps hidden ones after them", () => {
    expect(reorderedProjectPaths(["/a", "/x", "/b"], ["/b", "/a"])).toEqual(["/b", "/a", "/x"]);
  });

  it("keeps a dragged card height within bounds", () => {
    expect(clampCardHeight(10)).toBe(120);
    expect(clampCardHeight(300.4)).toBe(300);
    expect(clampCardHeight(5000)).toBe(1200);
  });
});
