import type { PrismaClient } from "@prisma/client";

/**
 * Ranqueada do simulador — Elo simples por conta e temporada (decisão do Willen, 2026-12-21):
 * - começa em 1000; K = 40 nas 10 primeiras partidas da temporada, depois 24;
 * - reset PARCIAL na troca de temporada: a 1ª partida da temporada nova parte de
 *   1000 + (rating da última temporada jogada − 1000) / 2; a temporada anterior fica arquivada;
 * - empate = meio ponto; partida sem vencedor por erro do motor (winner null) não mexe no rating;
 * - idempotente por partida (RankedMatchResult.matchId é a chave).
 */

export const RATING_START = 1000;
export const K_PROVISIONAL = 40;
export const K_STABLE = 24;
export const PROVISIONAL_GAMES = 10;
/** sem temporada atual cadastrada, a ranqueada corre numa temporada "aberta" */
export const OPEN_SEASON = "ABERTA";

export function expectedScore(rating: number, opponent: number): number {
  return 1 / (1 + 10 ** ((opponent - rating) / 400));
}

export function kFactor(gamesPlayed: number): number {
  return gamesPlayed < PROVISIONAL_GAMES ? K_PROVISIONAL : K_STABLE;
}

/** variação de rating de um jogador: score 1 vitória, 0.5 empate, 0 derrota */
export function eloDelta(rating: number, opponent: number, score: 0 | 0.5 | 1, gamesPlayed: number): number {
  return Math.round(kFactor(gamesPlayed) * (score - expectedScore(rating, opponent)));
}

/** rating inicial numa temporada nova, puxado para perto de 1000 */
export function seasonStartRating(previous: number | null | undefined): number {
  if (previous == null) return RATING_START;
  return Math.round(RATING_START + (previous - RATING_START) / 2);
}

export interface RankedOutcomeInput {
  matchId: string;
  playerAId?: string | null;
  playerBId?: string | null;
  /** "A" | "B" | "DRAW" (ou null: sem vencedor) — mesmo formato de MatchLogDraft.winner */
  winner: string | null;
}

export type RankedApplyResult =
  | { applied: true; seasonCode: string; deltaA: number; deltaB: number; ratingA: number; ratingB: number }
  | { applied: false; reason: "missing_player" | "same_player" | "no_winner" | "already_applied" };

type RatingRow = { id: string; rating: number; peak: number; games: number; wins: number; losses: number; draws: number };

/**
 * Aplica o resultado de uma partida ranqueada. `seasonCode` = Season atual (ou OPEN_SEASON).
 * Tudo numa transação: grava RankedMatchResult (chave = matchId) e os dois PlayerRating.
 */
export async function applyRankedResult(prisma: PrismaClient, input: RankedOutcomeInput, seasonCode: string): Promise<RankedApplyResult> {
  const { matchId, playerAId, playerBId } = input;
  if (!playerAId || !playerBId) return { applied: false, reason: "missing_player" };
  if (playerAId === playerBId) return { applied: false, reason: "same_player" };
  const winner = input.winner === "A" || input.winner === "B" || input.winner === "DRAW" ? input.winner : null;
  if (!winner) return { applied: false, reason: "no_winner" };

  return prisma.$transaction(async (tx) => {
    if (await tx.rankedMatchResult.findUnique({ where: { matchId } })) return { applied: false as const, reason: "already_applied" as const };

    const ratingFor = async (userId: string): Promise<RatingRow> => {
      const existing = await tx.playerRating.findUnique({ where: { userId_seasonCode: { userId, seasonCode } } });
      if (existing) return existing;
      // reset parcial: parte do rating da última temporada em que a conta jogou
      const previous = await tx.playerRating.findFirst({
        where: { userId, seasonCode: { not: seasonCode } },
        orderBy: { updatedAt: "desc" },
        select: { rating: true },
      });
      const start = seasonStartRating(previous?.rating);
      return tx.playerRating.create({ data: { userId, seasonCode, rating: start, peak: start } });
    };

    const a = await ratingFor(playerAId);
    const b = await ratingFor(playerBId);
    const scoreA: 0 | 0.5 | 1 = winner === "A" ? 1 : winner === "DRAW" ? 0.5 : 0;
    const scoreB: 0 | 0.5 | 1 = winner === "B" ? 1 : winner === "DRAW" ? 0.5 : 0;
    const deltaA = eloDelta(a.rating, b.rating, scoreA, a.games);
    const deltaB = eloDelta(b.rating, a.rating, scoreB, b.games);

    await tx.rankedMatchResult.create({
      data: { matchId, seasonCode, playerAId, playerBId, winner, ratingABefore: a.rating, ratingBBefore: b.rating, deltaA, deltaB },
    });
    const bump = (row: RatingRow, delta: number, score: 0 | 0.5 | 1) => {
      const rating = row.rating + delta;
      return tx.playerRating.update({
        where: { id: row.id },
        data: {
          rating,
          peak: Math.max(row.peak, rating),
          games: row.games + 1,
          wins: row.wins + (score === 1 ? 1 : 0),
          losses: row.losses + (score === 0 ? 1 : 0),
          draws: row.draws + (score === 0.5 ? 1 : 0),
        },
      });
    };
    const ratingA = a.rating + deltaA;
    const ratingB = b.rating + deltaB;
    await bump(a, deltaA, scoreA);
    await bump(b, deltaB, scoreB);
    return { applied: true as const, seasonCode, deltaA, deltaB, ratingA, ratingB };
  });
}
