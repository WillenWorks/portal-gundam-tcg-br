import { describe, expect, it } from "vitest";
import type { CardDef } from "../types";
import { handCurve, keepHand } from "./mulligan";

const TYPES = { U: "UNIT", C: "COMMAND", P: "PILOT", B: "BASE" } as const;
const c = (t: keyof typeof TYPES, level: number, cost: number): CardDef => ({ code: `T-${t}${level}${cost}`, nameEn: "t", cardType: TYPES[t], color: "blue", level, cost });

describe("mulligan pela progressão de turnos", () => {
  it("mão de mid/late com uma Unit só no early, indo em 1º: mulligan", () => {
    const hand = [c("U", 2, 2), c("U", 5, 4), c("U", 6, 5), c("U", 5, 4), c("C", 4, 2)];
    expect(keepHand(hand, false)).toBe(false);
  });

  it("mão agressiva de Units pequenas: fica", () => {
    const hand = [c("U", 1, 1), c("U", 2, 2), c("U", 2, 1), c("U", 3, 2), c("C", 2, 1)];
    expect(keepHand(hand, false)).toBe(true);
    expect(keepHand(hand, true)).toBe(true);
  });

  it("curva 2-3-4 com Piloto e Command: fica", () => {
    expect(keepHand([c("U", 2, 1), c("U", 3, 2), c("U", 4, 3), c("P", 3, 1), c("C", 4, 2)], false)).toBe(true);
  });

  it("mão sem nada até o turno 4: mulligan nos dois assentos", () => {
    const hand = [c("U", 5, 4), c("U", 6, 5), c("U", 7, 5), c("C", 5, 2), c("B", 5, 3)];
    expect(keepHand(hand, false)).toBe(false);
    expect(keepHand(hand, true)).toBe(false);
  });

  it("o EX de quem vai em 2º adianta a curva: a nota nunca é menor que indo em 1º", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const kinds = ["U", "U", "U", "C", "P", "B"] as const;
    for (let i = 0; i < 200; i++) {
      const hand = Array.from({ length: 5 }, () => {
        const level = 1 + Math.floor(rnd() * 7);
        return c(kinds[Math.floor(rnd() * kinds.length)], level, Math.max(1, level - Math.floor(rnd() * 3)));
      });
      expect(handCurve(hand, true).score).toBeGreaterThanOrEqual(handCurve(hand, false).score);
    }
  });

  it("Piloto sem Unit para parear não conta", () => {
    expect(handCurve([c("P", 1, 1), c("P", 1, 1), c("P", 1, 1), c("P", 1, 1), c("P", 1, 1)], false).score).toBe(0);
  });
});
