import { describe, expect, it } from "vitest";
import { cardPath } from "./cardPath";

describe("cardPath", () => {
  it("usa o código em minúsculas", () => {
    expect(cardPath({ id: "cmurc4abc", code: "GD01-001" })).toBe("/cards/gd01-001");
  });
  it("sem código, fica o id", () => {
    expect(cardPath({ id: "cmurc4abc", code: "" })).toBe("/cards/cmurc4abc");
    expect(cardPath({ id: "cmurc4abc" })).toBe("/cards/cmurc4abc");
  });
});
