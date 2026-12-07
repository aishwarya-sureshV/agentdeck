import { describe, expect, it } from "vitest";
import { boldWeight } from "./itermProfile";

describe("boldWeight", () => {
  it("sits two steps above the text weight, between 700 and 900", () => {
    expect(boldWeight(600)).toBe(800); // SemiBold text → ExtraBold
    expect(boldWeight(400)).toBe(700); // Regular text → Bold
    expect(boldWeight(800)).toBe(900);
  });
});
