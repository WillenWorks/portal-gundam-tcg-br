import { describe, expect, it } from "vitest";
import { articleIsIndexable, decklistIsIndexable, isNotFoundError, playerIsIndexable, tournamentIdsCitedIn, tournamentIsIndexable } from "./seoRules";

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

  it("jogador: perfil fica fora do Google, com qualquer número de torneios", () => {
    const r = (...ids: string[]) => ({ results: ids.map((tournamentId) => ({ tournamentId })) });
    expect(playerIsIndexable(r("a", "b", "c", "d", "e"))).toBe(false);
    expect(playerIsIndexable(r())).toBe(false);
  });

  it("torneio: só com resultado e citado por artigo", () => {
    expect(tournamentIsIndexable({ entryCount: 53, citedByArticle: true })).toBe(true);
    expect(tournamentIsIndexable({ entryCount: 53, citedByArticle: false })).toBe(false);
    expect(tournamentIsIndexable({ entryCount: 0, citedByArticle: true })).toBe(false);
  });

  it("acha os torneios citados num texto, sem repetir", () => {
    const md = "Veja [o top 8](/torneios/cmxoa1) e [a lista campeã](https://anaheimhub.com/torneios/cmxoa1/lista/e9), além de /torneios/tB_2-x.";
    expect(tournamentIdsCitedIn(md)).toEqual(["cmxoa1", "tB_2-x"]);
    expect(tournamentIdsCitedIn("sem link /torneios")).toEqual([]);
    expect(tournamentIdsCitedIn(null)).toEqual([]);
  });
});

describe("decklistIsIndexable", () => {
  it("só lista do top 8 com cartas, de torneio indexável", () => {
    const l = (placement: number | null, cardCount = 50, tournamentIndexable = true) => decklistIsIndexable({ placement, cardCount, tournamentIndexable });
    expect(l(1)).toBe(true);
    expect(l(8)).toBe(true);
    expect(l(9)).toBe(false);
    expect(l(null)).toBe(false);
    expect(l(1, 0)).toBe(false);
    expect(l(1, 50, false)).toBe(false);
  });
});
