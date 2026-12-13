import { describe, expect, it } from "vitest";
import {
  MAX_CATEGORIES,
  MAX_MAYBE_COPIES,
  addCategory,
  applyManualOrder,
  changeMaybe,
  emptyDeckLayout,
  groupByCategory,
  isDeckLayoutEmpty,
  moveCategory,
  moveInOrder,
  newCategoryId,
  pruneDeckLayout,
  removeCategory,
  renameCategory,
  sanitizeDeckLayout,
  setCardCategory,
} from "./deck-layout";

describe("sanitizeDeckLayout", () => {
  it("devolve layout vazio para lixo", () => {
    for (const raw of [null, undefined, 3, "x", [], { maybe: "no" }]) expect(sanitizeDeckLayout(raw)).toEqual(emptyDeckLayout());
  });

  it("junta linhas repetidas do maybeboard, limita cópias e descarta inválidas", () => {
    const layout = sanitizeDeckLayout({
      maybe: [
        { cardId: "a", quantity: 2 },
        { cardId: "a", quantity: 20 },
        { cardId: "", quantity: 1 },
        { cardId: "b", quantity: 0 },
        { cardId: "c", quantity: 1.5 },
        { cardId: "d", quantity: 1 },
      ],
    });
    expect(layout.maybe).toEqual([{ cardId: "a", quantity: MAX_MAYBE_COPIES }, { cardId: "d", quantity: 1 }]);
  });

  it("aceita só atribuições para categorias que existem e limpa nomes", () => {
    const layout = sanitizeDeckLayout({
      categories: [{ id: "c1", name: "  Remoção   leve " }, { id: "c1", name: "duplicada" }, { id: "c2", name: "   " }],
      assign: { p1: "c1", p2: "c9", p3: 7 },
      order: ["p2", "p1", "p2", 5],
    });
    expect(layout.categories).toEqual([{ id: "c1", name: "Remoção leve" }]);
    expect(layout.assign).toEqual({ p1: "c1" });
    expect(layout.order).toEqual(["p2", "p1"]);
  });

  it("limita o número de categorias", () => {
    const categories = Array.from({ length: MAX_CATEGORIES + 5 }, (_, i) => ({ id: `c${i}`, name: `Cat ${i}` }));
    expect(sanitizeDeckLayout({ categories }).categories).toHaveLength(MAX_CATEGORIES);
  });
});

describe("ordem manual", () => {
  const rows = ["a", "b", "c", "d"].map((id) => ({ id }));
  const key = (row: { id: string }) => row.id;

  it("põe primeiro as cartas com posição e mantém as novas no fim, na ordem original", () => {
    expect(applyManualOrder(rows, ["c", "a"], key).map(key)).toEqual(["c", "a", "b", "d"]);
    expect(applyManualOrder(rows, [], key)).toBe(rows);
  });

  it("move uma carta para o lugar de outra", () => {
    expect(moveInOrder(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveInOrder(["a", "b", "c", "d"], "d", "a")).toEqual(["d", "a", "b", "c"]);
    expect(moveInOrder(["a", "b"], "a", "x")).toEqual(["a", "b"]);
  });
});

describe("categorias", () => {
  it("agrupa na ordem das categorias e manda o resto para Sem categoria", () => {
    let layout = addCategory(emptyDeckLayout(), "Finalizadores", "c1");
    layout = addCategory(layout, "Abertura", "c2");
    layout = setCardCategory(layout, "a", "c2");
    layout = setCardCategory(layout, "b", "c1");
    const groups = groupByCategory([{ id: "a" }, { id: "b" }, { id: "c" }], layout, (r) => r.id, "Sem categoria");
    expect(groups.map((g) => [g.name, g.rows.map((r) => r.id)])).toEqual([
      ["Finalizadores", ["b"]],
      ["Abertura", ["a"]],
      ["Sem categoria", ["c"]],
    ]);
  });

  it("renomeia, reordena e remove (as cartas voltam para Sem categoria)", () => {
    let layout = addCategory(addCategory(emptyDeckLayout(), "A", "c1"), "B", "c2");
    layout = setCardCategory(layout, "x", "c1");
    layout = renameCategory(layout, "c1", "  Nova  ");
    expect(layout.categories[0].name).toBe("Nova");
    layout = moveCategory(layout, "c1", 1);
    expect(layout.categories.map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(moveCategory(layout, "c2", -1)).toBe(layout);
    layout = removeCategory(layout, "c1");
    expect(layout.categories.map((c) => c.id)).toEqual(["c2"]);
    expect(layout.assign).toEqual({});
  });

  it("ignora categoria inexistente e nome vazio", () => {
    const layout = emptyDeckLayout();
    expect(setCardCategory(layout, "a", "c9").assign).toEqual({});
    expect(addCategory(layout, "   ", "c1")).toBe(layout);
  });

  it("gera ids únicos", () => {
    expect(newCategoryId([{ id: "c1", name: "A" }, { id: "c2", name: "B" }])).toBe("c3");
    expect(newCategoryId([{ id: "c2", name: "B" }])).toBe("c3");
  });
});

describe("maybeboard", () => {
  it("soma, limita e remove ao chegar a zero", () => {
    let layout = changeMaybe(emptyDeckLayout(), "a", 2);
    expect(layout.maybe).toEqual([{ cardId: "a", quantity: 2 }]);
    layout = changeMaybe(layout, "a", 50);
    expect(layout.maybe[0].quantity).toBe(MAX_MAYBE_COPIES);
    layout = changeMaybe(layout, "a", -MAX_MAYBE_COPIES);
    expect(layout.maybe).toEqual([]);
    expect(isDeckLayoutEmpty(layout)).toBe(true);
  });
});

describe("pruneDeckLayout", () => {
  it("tira ordem e categoria de cartas que saíram do deck, sem mexer no maybeboard", () => {
    let layout = addCategory(emptyDeckLayout(), "A", "c1");
    layout = setCardCategory(setCardCategory(layout, "a", "c1"), "b", "c1");
    layout = changeMaybe({ ...layout, order: ["a", "b"] }, "b", 1);
    const pruned = pruneDeckLayout(layout, ["a"]);
    expect(pruned.order).toEqual(["a"]);
    expect(pruned.assign).toEqual({ a: "c1" });
    expect(pruned.maybe).toEqual([{ cardId: "b", quantity: 1 }]);
    expect(pruneDeckLayout(pruned, ["a"])).toBe(pruned);
  });
});
