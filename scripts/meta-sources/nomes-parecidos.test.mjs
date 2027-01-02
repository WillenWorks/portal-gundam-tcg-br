import { describe, expect, it } from "vitest";
import { similarNames } from "./nomes-parecidos.mjs";

const refOf = (l) => ({ slug: l.label.toLowerCase().replace(/\W+/g, "-"), name: l.label, colors: l.colors });
const vezes = (n, label, colors, main) => Array.from({ length: n }, () => ({ label, colors, main }));
const MF = { a: 4, b: 4, c: 4, d: 4, e: 4, f: 4, g: 4, h: 4, i: 4, j: 4, k: 4, l: 4, m: 2 };

describe("similarNames", () => {
  it("aponta o mesmo deck com dois nomes, do mais parecido para o menos", () => {
    const pairs = similarNames([...vezes(5, "Shining Gundam", ["Red", "White"], MF), ...vezes(3, "MF", ["White", "Red"], { ...MF, m: 0, n: 2 })], refOf);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ a: { name: "Shining Gundam", lists: 5 }, b: { name: "MF", lists: 3 } });
    expect(pairs[0].similarity).toBeCloseTo(0.96);
  });

  it("não aponta deck de outra cor, lista diferente nem nome com poucas listas", () => {
    const base = vezes(5, "Shining Gundam", ["Red", "White"], MF);
    expect(similarNames([...base, ...vezes(5, "Outra cor", ["Red"], MF)], refOf)).toEqual([]);
    expect(similarNames([...base, ...vezes(5, "ZZ Gundam", ["Red", "White"], { a: 4, x: 46 })], refOf)).toEqual([]);
    expect(similarNames([...base, ...vezes(2, "MF", ["Red", "White"], MF)], refOf)).toEqual([]);
  });
});
