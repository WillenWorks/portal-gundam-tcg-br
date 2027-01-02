import { describe, expect, it } from "vitest";
import { getCardDefByCode } from "../content/allCardDefs";
import { buildSt01DeckList } from "../fixtures/st01Deck";
import { META_CORES } from "../fixtures/metaCores";
import { deckArchetypeName } from "./deckArchetype";

const deck = (list: Record<string, number>) => ({ main: Object.entries(list).flatMap(([code, n]) => Array.from({ length: n }, () => getCardDefByCode(code)!)) });

describe("deckArchetypeName", () => {
  it("reconhece a lista campeã de um torneio que não está nas listas do meta", () => {
    // Newtype Challenge, 26/12/2026 e 30/12/2026
    expect(deckArchetypeName(deck({ "GD04-077": 4, "GD06-077": 4, "GD05-010": 3, "ST01-001": 3, "GD04-068": 3, "ST04-001": 4, "GD01-066": 3, "GD05-002": 4, "ST01-010": 3, "ST04-010": 4, "GD05-081": 3, "GD06-082": 2, "GD01-118": 4, "ST01-014": 3, "GD02-129": 3 }))).toMatch(/^Strike Freedom Gundam/);
    expect(deckArchetypeName(deck({ "GD01-008": 4, "GD05-027": 4, "ST03-008": 4, "EB01-032": 4, "GD05-029": 4, "GD06-025": 2, "GD01-018": 2, "GD05-019": 4, "ST01-001": 2, "GD05-020": 2, "GD05-017": 4, "ST01-010": 4, "GD05-085": 4, "GD01-100": 2, "GD05-125": 2, "ST02-016": 2 }))).toMatch(/^Nu Gundam/);
  });

  it("a própria lista de referência cai no arquétipo dela", () => {
    const a = META_CORES.formats.GD06!.archetypes[0];
    expect(deckArchetypeName(deck(a.median))).toBe(a.name);
  });

  it("deck que não parece com nenhum arquétipo e deck ausente ficam sem nome", () => {
    expect(deckArchetypeName(buildSt01DeckList())).toBeNull();
    expect(deckArchetypeName(null)).toBeNull();
    expect(deckArchetypeName({ main: [] })).toBeNull();
  });
});
