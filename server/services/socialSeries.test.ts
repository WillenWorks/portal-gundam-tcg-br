import { describe, expect, it, vi } from "vitest";
import {
  deckKeyLabel,
  draftAcademy,
  draftTestReport,
  metaPie,
  NoMaterialError,
  pickPilotManualCard,
  weeklyDeckSlices,
} from "./socialSeries.ts";
import { pieChartSvg } from "./seriesSlides.ts";

const noAi = { apiKeyGemini: "" };

describe("séries do Instagram", () => {
  it("Manual do Piloto: a carta mais usada com 5+ listas que não teve Manual recente", () => {
    const rank = [
      { code: "GD01-001", decks: 40 },
      { code: "GD01-002", decks: 30 },
      { code: "GD01-003", decks: 3 },
    ] as never[];
    expect(pickPilotManualCard(rank, ["gd01-001"])?.code).toBe("GD01-002");
    expect(pickPilotManualCard(rank, ["GD01-001", "GD01-002"])).toBeNull();
  });

  it("pizzas somam 100% com 'Outros'", () => {
    const slices = weeklyDeckSlices([
      { archetype: { name: "A" }, share: 0.5 },
      { archetype: { name: "B" }, share: 0.3 },
    ]);
    expect(slices.map((s) => s.label)).toEqual(["A", "B", "Outros"]);
    expect(slices.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
    const meta = metaPie(Array.from({ length: 8 }, (_, i) => ({ name: `X${i}`, slug: `x${i}`, lists: 1, share: 1 / 8, previousShare: null })));
    expect(meta).toHaveLength(7);
    expect(pieChartSvg(meta)).toContain("<path");
    expect(pieChartSvg([{ label: "Só um", share: 1 }])).toContain("<circle");
  });

  it("nome do deck do simulador", () => {
    expect(deckKeyLabel("preset:zeon-aggro")).toBe("Zeon Aggro");
    expect(deckKeyLabel("Custom-A")).toBe("Lista própria");
    expect(deckKeyLabel("Lista própria")).toBe("Lista própria");
    expect(deckKeyLabel("Char's Zaku Ⅱ (green/purple) [GD04-017]")).toBe("Char's Zaku Ⅱ (green/purple) [GD04-017]");
  });

  it("Relatório de Teste: sem partidas suficientes não sai (a agenda usa o reserva)", async () => {
    const stats = { totalMatches: 5, firstPlayerWinrate: 0.5, firstPlayerMatches: 5, avgTurns: 7, winReasons: {}, deckPerformance: [], matchups: [] };
    await expect(draftTestReport({} as never, noAi, { stats, cards: { totalAnalyzedMatches: 0, cards: [] } })).rejects.toBeInstanceOf(NoMaterialError);
  });

  it("Relatório de Teste: slides de terminal, só decks e cartas com amostra mínima, fatos e fontes para a Mesa", async () => {
    const stats = {
      totalMatches: 120,
      firstPlayerWinrate: 0.55,
      firstPlayerMatches: 110,
      avgTurns: 8.2,
      winReasons: {},
      deckPerformance: [
        { deckKey: "preset:zeon-aggro", matches: 40, wins: 26, winrate: 0.65 },
        { deckKey: "preset:wing", matches: 4, wins: 4, winrate: 1 },
        { deckKey: "Lista própria", matches: 50, wins: 30, winrate: 0.6 },
      ],
      matchups: [],
    };
    const cards = { totalAnalyzedMatches: 100, cards: [{ cardCode: "GD01-001", timesPlayed: 30, wins: 20, losses: 10, playWinrate: 0.667 }, { cardCode: "GD01-002", timesPlayed: 3, wins: 3, losses: 0, playWinrate: 1 }] };
    const draft = await draftTestReport({} as never, noAi, { stats, cards, cardName: (c) => `Nome ${c}`, now: new Date("2026-12-05T15:00:00Z") });
    expect(draft.type).toBe("TEST_REPORT");
    expect(draft.slides).toHaveLength(3);
    expect(draft.slides.join("")).toContain("Zeon Aggro");
    expect(draft.slides.join("")).not.toContain("Wing");
    expect(draft.slides.join("")).not.toContain("GD01-002");
    const meta = draft.metadata as { facts: string[]; sources: Array<{ url: string }> };
    expect(meta.facts.join("\n")).toContain("120");
    expect(meta.facts.join("\n")).toContain("Vitória de quem começa: 55%");
    expect(draft.slides.join("")).not.toContain("Lista própria");
    // com poucas partidas em que se sabe quem começou, o número não sai
    const semMoeda = await draftTestReport({} as never, noAi, { stats: { ...stats, firstPlayerWinrate: null, firstPlayerMatches: 0 }, cards, now: new Date("2026-12-05T15:00:00Z") });
    expect(`${semMoeda.slides.join("")}${semMoeda.content.fullCaption}${(semMoeda.metadata as { facts: string[] }).facts.join("")}`).not.toMatch(/quem começa|null|NaN/i);
    expect(meta.sources.map((s) => s.url)).toContain("/cards/gd01-001");
    expect(draft.content.fullCaption).toMatch(/simulador/i);
  });

  it("Academia: escolhe regra traduzida ainda não usada e cita a fonte", async () => {
    const prisma = {
      socialMediaPost: { findMany: vi.fn(async () => [{ cardCode: null, metadata: JSON.stringify({ rulingId: "r-usada" }) }]) },
      ruling: {
        count: vi.fn(async () => 1),
        findFirst: vi.fn(async () => ({ id: "r1", title: "Bloqueador", questionPt: "Posso bloquear duas vezes?", answerPt: "Não.", examplePlayPt: null, relatedKeyword: "Blocker", cardModel: null })),
      },
    };
    const draft = await draftAcademy(prisma as never, noAi, { random: () => 0 });
    expect((prisma.ruling.count.mock.calls as unknown as Array<[{ where: { id: unknown } }]>)[0][0].where.id).toEqual({ notIn: ["r-usada"] });
    expect(draft.type).toBe("ACADEMY");
    expect(draft.slides).toHaveLength(2);
    expect((draft.metadata as { sources: Array<{ url: string }> }).sources[0].url).toBe("/rules/r1");
  });
});
