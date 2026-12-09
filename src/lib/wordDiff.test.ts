import { describe, expect, it } from "vitest";
import { wordDiff } from "./wordDiff";

describe("wordDiff", () => {
  it("marca o que saiu e o que entrou, mantendo o resto", () => {
    const parts = wordDiff("eu jogo ele cedo", "Eu jogo ele cedo, no turno 2");
    expect(parts.filter((p) => p.kind === "removed").map((p) => p.text.trim())).toEqual(["eu", "cedo"]);
    expect(parts.filter((p) => p.kind === "added").map((p) => p.text).join("")).toContain("turno 2");
    expect(parts.filter((p) => p.kind !== "added").map((p) => p.text).join("")).toBe("eu jogo ele cedo");
    expect(parts.filter((p) => p.kind !== "removed").map((p) => p.text).join("")).toBe("Eu jogo ele cedo, no turno 2");
  });

  it("textos iguais = tudo igual", () => {
    expect(wordDiff("a b", "a b")).toEqual([{ text: "a b", kind: "same" }]);
  });
});
