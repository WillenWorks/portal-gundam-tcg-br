import { describe, expect, it } from "vitest";
import { articleIsIndexable, decklistIsIndexable, isNotFoundError, playerIsIndexable } from "./seoRules";

describe("seoRules", () => {
  it("só 404/410 confirmam que o item não existe", () => {
    expect(isNotFoundError({ status: 404 })).toBe(true);
    expect(isNotFoundError({ status: 410 })).toBe(true);
    for (const e of [{ status: 429 }, { status: 500 }, { status: 0 }, new TypeError("Failed to fetch"), null, undefined]) {
      expect(isNotFoundError(e)).toBe(false);
    }
  });

  it("artigo: só publicado é indexável", () => {
    expect(articleIsIndexable({ status: "PUBLISHED" })).toBe(true);
    expect(articleIsIndexable({ status: "DRAFT" })).toBe(false);
    expect(articleIsIndexable({ status: "REVIEW" })).toBe(false);
  });

  it("artigo gerado por modelo só entra com a nota do instrutor", () => {
    expect(articleIsIndexable({ status: "PUBLISHED", aiDraft: true })).toBe(false);
    expect(articleIsIndexable({ status: "PUBLISHED", aiDraft: true, instructorNote: "   " })).toBe(false);
    expect(articleIsIndexable({ status: "PUBLISHED", aiDraft: true, instructorNote: "Segure para o turno 4." })).toBe(true);
    expect(articleIsIndexable({ status: "PUBLISHED", aiDraft: false })).toBe(true);
  });

  it("jogador: indexável com 3 ou mais torneios diferentes", () => {
    const r = (...ids: string[]) => ({ results: ids.map((tournamentId) => ({ tournamentId })) });
    expect(playerIsIndexable(r("a", "b", "c"))).toBe(true);
    expect(playerIsIndexable(r("a", "b"))).toBe(false);
    expect(playerIsIndexable(r("a", "a", "b"))).toBe(false);
    expect(playerIsIndexable(r())).toBe(false);
  });
});

describe("decklistIsIndexable", () => {
  it("só lista do top 8 com cartas", () => {
    expect(decklistIsIndexable({ placement: 1, cardCount: 50 })).toBe(true);
    expect(decklistIsIndexable({ placement: 8, cardCount: 50 })).toBe(true);
    expect(decklistIsIndexable({ placement: 9, cardCount: 50 })).toBe(false);
    expect(decklistIsIndexable({ placement: null, cardCount: 50 })).toBe(false);
    expect(decklistIsIndexable({ placement: 1, cardCount: 0 })).toBe(false);
  });
});
