/* eslint-disable @typescript-eslint/no-explicit-any -- banco em memória: linhas soltas, como o Prisma devolve */
import { describe, expect, it } from "vitest";
import { applyRankedResult, eloDelta, expectedScore, kFactor, seasonStartRating } from "./rankedRating.ts";

function fakePrisma() {
  const db = { ratings: [] as any[], results: [] as any[] };
  let seq = 0;
  let clock = 0;
  const prisma: any = {
    playerRating: {
      findUnique: async ({ where }: any) =>
        db.ratings.find((r) => r.userId === where.userId_seasonCode.userId && r.seasonCode === where.userId_seasonCode.seasonCode) ?? null,
      findFirst: async ({ where }: any) =>
        db.ratings
          .filter((r) => r.userId === where.userId && r.seasonCode !== where.seasonCode.not)
          .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null,
      create: async ({ data }: any) => {
        const row = { id: `r${++seq}`, games: 0, wins: 0, losses: 0, draws: 0, updatedAt: ++clock, ...data };
        db.ratings.push(row);
        return row;
      },
      update: async ({ where, data }: any) => Object.assign(db.ratings.find((r) => r.id === where.id), data, { updatedAt: ++clock }),
    },
    rankedMatchResult: {
      findUnique: async ({ where }: any) => db.results.find((r) => r.matchId === where.matchId) ?? null,
      create: async ({ data }: any) => db.results.push(data),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  };
  return { prisma, db };
}

describe("Elo", () => {
  it("expectativa e K: 50% entre iguais; K 40 nas 10 primeiras, depois 24", () => {
    expect(expectedScore(1000, 1000)).toBe(0.5);
    expect(kFactor(0)).toBe(40);
    expect(kFactor(9)).toBe(40);
    expect(kFactor(10)).toBe(24);
  });

  it("vencer quem tem rating maior vale mais", () => {
    expect(eloDelta(1000, 1000, 1, 0)).toBe(20);
    expect(eloDelta(1000, 1200, 1, 20)).toBeGreaterThan(eloDelta(1000, 800, 1, 20));
    expect(eloDelta(1000, 1000, 0.5, 20)).toBe(0);
  });

  it("reset parcial puxa metade da distância até 1000", () => {
    expect(seasonStartRating(undefined)).toBe(1000);
    expect(seasonStartRating(1300)).toBe(1150);
    expect(seasonStartRating(800)).toBe(900);
  });
});

describe("applyRankedResult", () => {
  it("cria os ratings na 1ª partida, aplica vitória/derrota e é idempotente por partida", async () => {
    const { prisma, db } = fakePrisma();
    const first = await applyRankedResult(prisma, { matchId: "m1", playerAId: "u1", playerBId: "u2", winner: "A" }, "GD07");
    expect(first).toEqual({ applied: true, seasonCode: "GD07", deltaA: 20, deltaB: -20, ratingA: 1020, ratingB: 980 });
    expect(db.ratings.map((r) => [r.userId, r.rating, r.games, r.wins, r.losses, r.peak])).toEqual([
      ["u1", 1020, 1, 1, 0, 1020],
      ["u2", 980, 1, 0, 1, 1000],
    ]);
    expect(await applyRankedResult(prisma, { matchId: "m1", playerAId: "u1", playerBId: "u2", winner: "A" }, "GD07")).toEqual({
      applied: false,
      reason: "already_applied",
    });
    expect(db.ratings[0].games).toBe(1);
  });

  it("empate conta meio ponto; sem vencedor (erro do motor) ou sem 2 contas não mexe em nada", async () => {
    const { prisma, db } = fakePrisma();
    await applyRankedResult(prisma, { matchId: "m1", playerAId: "u1", playerBId: "u2", winner: "DRAW" }, "GD07");
    expect(db.ratings.map((r) => [r.rating, r.draws])).toEqual([[1000, 1], [1000, 1]]);
    expect(await applyRankedResult(prisma, { matchId: "m2", playerAId: "u1", playerBId: "u2", winner: null }, "GD07")).toMatchObject({ reason: "no_winner" });
    expect(await applyRankedResult(prisma, { matchId: "m3", playerAId: "u1", playerBId: null, winner: "A" }, "GD07")).toMatchObject({ reason: "missing_player" });
    expect(await applyRankedResult(prisma, { matchId: "m4", playerAId: "u1", playerBId: "u1", winner: "A" }, "GD07")).toMatchObject({ reason: "same_player" });
    expect(db.results).toHaveLength(1);
  });

  it("temporada nova parte do reset parcial da última temporada jogada", async () => {
    const { prisma, db } = fakePrisma();
    db.ratings.push({ id: "old", userId: "u1", seasonCode: "GD06", rating: 1300, peak: 1300, games: 40, wins: 30, losses: 10, draws: 0, updatedAt: 0 });
    await applyRankedResult(prisma, { matchId: "m1", playerAId: "u1", playerBId: "u2", winner: "B" }, "GD07");
    const u1 = db.ratings.find((r) => r.userId === "u1" && r.seasonCode === "GD07");
    // parte de 1150 (metade do caminho de 1300 até 1000) e perde para um 1000 com K 40
    expect(u1.rating).toBe(1150 + eloDelta(1150, 1000, 0, 0));
    expect(db.ratings.find((r) => r.id === "old").rating).toBe(1300);
  });
});
