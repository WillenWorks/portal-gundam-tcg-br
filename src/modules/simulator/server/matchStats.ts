import type { PrismaClient } from "@prisma/client";

/**
 * Interface permissiva/defensiva para clientes Prisma com acesso a simulatorMatchLog,
 * prevenindo falhas de tipagem estrita em ambientes de build (Vercel/CI) onde
 * o PrismaClient possa ser gerado em etapas assíncronas.
 */
export type PrismaWithSimulatorLogs = (PrismaClient & {
  simulatorMatchLog: {
    findMany: (args: any) => Promise<any[]>;
    count?: (args?: any) => Promise<number>;
  };
}) | any;

export interface SimulatorMetaStats {
  totalMatches: number;
  /** vitórias de quem jogou primeiro; `null` se nenhuma partida do recorte tem essa informação */
  firstPlayerWinrate: number | null;
  /** partidas que entraram em `firstPlayerWinrate` (com vencedor e com quem começou gravado) */
  firstPlayerMatches: number;
  avgTurns: number;
  winReasons: Record<string, number>;
  deckPerformance: Array<{
    /** arquétipo do meta, deck pronto do site ou `CUSTOM_DECK` — nunca o nome ou o id do deck de alguém */
    deckKey: string;
    matches: number;
    wins: number;
    winrate: number;
  }>;
  matchups: Array<{
    deckA: string;
    deckB: string;
    matches: number;
    winsA: number;
    winsB: number;
    winrateA: number;
  }>;
}

export interface SimulatorCardPlayStat {
  cardCode: string;
  timesPlayed: number;
  wins: number;
  losses: number;
  playWinrate: number;
}

export interface SimulatorCardStats {
  totalAnalyzedMatches: number;
  cards: SimulatorCardPlayStat[];
}

export interface MetaStatsFilter {
  mode?: "casual" | "ranked" | "training" | "all";
  minTurns?: number;
  since?: Date;
}

/** decks que não parecem com nenhum arquétipo de torneio entram todos aqui */
export const CUSTOM_DECK = "Lista própria";
/** chave dos decks prontos do site (ST01, GD01-NEWTYPE, META-GD02-QUBELEY, TEST-SHUFFLE-ALLIANCE) */
const PRESET_KEY = /^(?:(?:ST|GD|EB)\d{2}(?:-[A-Z0-9]+)*|(?:META|TEST)(?:-[A-Z0-9]+)+)$/;

/** rótulo público do deck: o nome que o jogador deu e o id do deck salvo não saem daqui */
export function deckStatKey(archetype: string | null | undefined, deckKey: string | null | undefined): string {
  if (archetype) return archetype;
  return deckKey && PRESET_KEY.test(deckKey) ? deckKey : CUSTOM_DECK;
}

/**
 * Computa estatísticas agregadas de metagame a partir de SimulatorMatchLog.
 */
export async function computeSimulatorMetaStats(
  prisma: PrismaWithSimulatorLogs,
  filter: MetaStatsFilter = {},
): Promise<SimulatorMetaStats> {
  const where: {
    mode?: string;
    turns?: { gte: number };
    createdAt?: { gte: Date };
  } = {};

  if (filter.mode && filter.mode !== "all") {
    where.mode = filter.mode;
  }
  if (filter.minTurns != null) {
    where.turns = { gte: filter.minTurns };
  }
  if (filter.since) {
    where.createdAt = { gte: filter.since };
  }

  const logs = await prisma.simulatorMatchLog.findMany({
    where,
    select: {
      id: true,
      deckKeyA: true,
      deckKeyB: true,
      archetypeA: true,
      archetypeB: true,
      firstPlayer: true,
      winner: true,
      winReason: true,
      turns: true,
      durationMs: true,
    },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });

  if (logs.length === 0) {
    return {
      totalMatches: 0,
      firstPlayerWinrate: null,
      firstPlayerMatches: 0,
      avgTurns: 0,
      winReasons: {},
      deckPerformance: [],
      matchups: [],
    };
  }

  let firstPlayerWins = 0;
  let firstPlayerMatches = 0;
  let turnsSum = 0;
  const winReasons: Record<string, number> = {};
  const deckWins: Record<string, { matches: number; wins: number }> = {};
  const matchupMap = new Map<string, { deckA: string; deckB: string; matches: number; winsA: number; winsB: number }>();

  for (const log of logs) {
    turnsSum += log.turns;
    winReasons[log.winReason] = (winReasons[log.winReason] ?? 0) + 1;

    // o assento A é só quem entrou primeiro na fila; quem começa sai na moeda
    if (log.firstPlayer && (log.winner === "A" || log.winner === "B")) {
      firstPlayerMatches += 1;
      if (log.winner === log.firstPlayer) firstPlayerWins += 1;
    }

    const keyA = deckStatKey(log.archetypeA, log.deckKeyA);
    const keyB = deckStatKey(log.archetypeB, log.deckKeyB);

    // Estatísticas por deck
    if (!deckWins[keyA]) deckWins[keyA] = { matches: 0, wins: 0 };
    if (!deckWins[keyB]) deckWins[keyB] = { matches: 0, wins: 0 };

    deckWins[keyA].matches += 1;
    deckWins[keyB].matches += 1;

    if (log.winner === "A") deckWins[keyA].wins += 1;
    else if (log.winner === "B") deckWins[keyB].wins += 1;

    // Estatísticas de confronto A x B ordenados alfabeticamente
    const [normA, normB, inverted] = keyA <= keyB ? [keyA, keyB, false] : [keyB, keyA, true];
    const matchupKey = `${normA} vs ${normB}`;
    let mEntry = matchupMap.get(matchupKey);
    if (!mEntry) {
      mEntry = { deckA: normA, deckB: normB, matches: 0, winsA: 0, winsB: 0 };
      matchupMap.set(matchupKey, mEntry);
    }
    mEntry.matches += 1;
    if (log.winner === "A") {
      if (!inverted) mEntry.winsA += 1;
      else mEntry.winsB += 1;
    } else if (log.winner === "B") {
      if (!inverted) mEntry.winsB += 1;
      else mEntry.winsA += 1;
    }
  }

  const deckPerformance = Object.entries(deckWins).map(([deckKey, stat]) => ({
    deckKey,
    matches: stat.matches,
    wins: stat.wins,
    winrate: stat.matches > 0 ? Number((stat.wins / stat.matches).toFixed(3)) : 0,
  }));

  const matchups = Array.from(matchupMap.values()).map((m) => ({
    ...m,
    winrateA: m.matches > 0 ? Number((m.winsA / m.matches).toFixed(3)) : 0,
  }));

  return {
    totalMatches: logs.length,
    firstPlayerWinrate: firstPlayerMatches > 0 ? Number((firstPlayerWins / firstPlayerMatches).toFixed(3)) : null,
    firstPlayerMatches,
    avgTurns: Number((turnsSum / logs.length).toFixed(1)),
    winReasons,
    deckPerformance: deckPerformance.sort((a, b) => b.matches - a.matches),
    matchups: matchups.sort((a, b) => b.matches - a.matches),
  };
}

/**
 * Computa estatísticas de cartas jogadas e taxas de vitória associadas.
 */
export async function computeSimulatorCardStats(
  prisma: PrismaWithSimulatorLogs,
  limitMatches = 1000,
): Promise<SimulatorCardStats> {
  const logs = await prisma.simulatorMatchLog.findMany({
    where: {
      turns: { gte: 3 }, // Desconsidera abandono relâmpago
    },
    select: {
      id: true,
      winner: true,
      cardsPlayed: true,
    },
    orderBy: { createdAt: "desc" },
    take: limitMatches,
  });

  const cardStatsMap = new Map<string, { timesPlayed: number; wins: number; losses: number }>();

  let analyzed = 0;
  for (const log of logs) {
    // códigos gravados no fim da partida (`cardsPlayedIn`); partida de antes disso só tem o id da peça, que não diz a carta
    const played = log.cardsPlayed as Partial<Record<"A" | "B", string[]>> | null | undefined;
    if (!played || (log.winner !== "A" && log.winner !== "B")) continue;
    analyzed += 1;

    // Consolida vitórias/derrotas
    for (const seat of ["A", "B"] as const) {
      const isWinner = log.winner === seat;
      for (const card of new Set(played[seat] ?? [])) {
        let entry = cardStatsMap.get(card);
        if (!entry) {
          entry = { timesPlayed: 0, wins: 0, losses: 0 };
          cardStatsMap.set(card, entry);
        }
        entry.timesPlayed += 1;
        if (isWinner) entry.wins += 1;
        else entry.losses += 1;
      }
    }
  }

  const cards: SimulatorCardPlayStat[] = Array.from(cardStatsMap.entries())
    .map(([cardCode, stat]) => ({
      cardCode,
      timesPlayed: stat.timesPlayed,
      wins: stat.wins,
      losses: stat.losses,
      playWinrate: stat.timesPlayed > 0 ? Number((stat.wins / stat.timesPlayed).toFixed(3)) : 0,
    }))
    .sort((a, b) => b.timesPlayed - a.timesPlayed);

  return {
    totalAnalyzedMatches: analyzed,
    cards,
  };
}
