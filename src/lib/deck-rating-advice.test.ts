import { describe, expect, it } from "vitest";
import { hypergeometricAtLeast, ratingCurveAdvice, type RatingCard } from "./deck-rating-advice";

const unit = (code: string, count: number, level: number): RatingCard => ({ code, count, level, cardType: "UNIT" });

/** deck de 50 equilibrado: 12 linhas baratas e médias com 4 cópias + 1 carta cara com 2 */
function balanced(): RatingCard[] {
  const cards: RatingCard[] = [];
  for (let i = 0; i < 12; i++) cards.push(unit(`GD01-${String(i + 1).padStart(3, "0")}`, 4, i < 6 ? 2 : 4));
  cards.push(unit("GD01-099", 2, 7));
  return cards;
}

describe("hypergeometricAtLeast", () => {
  it("bate com as contas do post (mão de 5 de 50)", () => {
    expect(hypergeometricAtLeast(50, 4, 5, 1)).toBeCloseTo(0.353, 3);
    expect(hypergeometricAtLeast(50, 2, 5, 1)).toBeCloseTo(0.192, 3);
    expect(hypergeometricAtLeast(50, 12, 5, 2)).toBeCloseTo(0.345, 3);
  });
});

describe("ratingCurveAdvice", () => {
  it("deck equilibrado não recebe alerta", () => {
    expect(ratingCurveAdvice(balanced())).toEqual({ warnings: [], recommendations: [] });
  });

  it("conta o limite por código, somando artes da mesma carta", () => {
    const { warnings } = ratingCurveAdvice([...balanced(), { code: "gd01-001", count: 1, level: 2, cardType: "UNIT", name: "Gundam" }]);
    expect(warnings[0]).toMatch(/GD01-001\) com 5/);
  });

  it("curva pesada: alerta com a chance de mão travada e recomendação de 2 ou 3 cópias", () => {
    const cards = [unit("A-1", 4, 6), unit("A-2", 4, 7), unit("A-3", 4, 7), unit("A-4", 2, 8), ...Array.from({ length: 9 }, (_, i) => unit(`B-${i}`, 4, 3))];
    const advice = ratingCurveAdvice(cards);
    expect(advice.warnings.join(" ")).toMatch(/14 cartas de nível 6\+/);
    expect(advice.warnings.join(" ")).toMatch(/2 ou mais delas em \d+%/);
    expect(advice.recommendations.join(" ")).toMatch(/2 ou 3 cópias/);
    expect(advice.recommendations.join(" ")).toMatch(/3 Unidades de nível 6\+ estão com 4 cópias/);
  });

  it("unidades baratas espalhadas e muitas cópias únicas viram recomendação", () => {
    const cards = [unit("C-1", 1, 2), unit("C-2", 2, 3), unit("C-3", 1, 1), unit("C-4", 1, 4), ...Array.from({ length: 11 }, (_, i) => unit(`D-${i}`, 4, 4)), unit("E-1", 1, 5)];
    const text = ratingCurveAdvice(cards).recommendations.join(" ");
    expect(text).toMatch(/3 Unidades de nível 1–3 estão com 1 ou 2 cópias/);
    expect(text).toMatch(/presa nos escudos/);
  });
});
