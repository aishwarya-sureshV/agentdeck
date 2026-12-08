import { describe, expect, it } from "vitest";
import { capMap } from "./capMap";

describe("capMap", () => {
  it("drops the oldest entries past the cap and reports them", () => {
    const map = new Map([["a", 1], ["b", 2], ["c", 3]]);
    const evicted: number[] = [];
    capMap(map, 2, (v) => evicted.push(v));
    expect([...map.keys()]).toEqual(["b", "c"]);
    expect(evicted).toEqual([1]);
  });
});
