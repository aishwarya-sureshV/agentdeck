import { describe, expect, it } from "vitest";
import { projectCardPaths, toggleProjectPath, withProjectPath } from "./projectCards";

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
});
