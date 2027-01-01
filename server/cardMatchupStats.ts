/**
 * Taxa de vitória de uma carta por arquétipo do ADVERSÁRIO (pendência da Fase E do plano admin/hoster:
 * "taxa de vitória por carta não é segmentada por matchup").
 *
 * Só eventos rodados no site (HostedEventParticipant) entram: é ali que cada partida tem o adversário e o
 * arquétipo dele. Torneio reportado (TournamentEntry) traz só o placar total, sem saber contra quem.
 * BYE não conta (não houve adversário). Partida sem arquétipo do adversário cai em "Sem arquétipo".
 */
import { archetypeLabelName } from "./vedaCore.ts";

/** resultado de uma partida, do ponto de vista do deck com a carta */
export type MatchOutcome = "win" | "loss" | "draw";

export interface OpponentMatch {
  outcome: MatchOutcome;
  opponentArchetype: string | null | undefined;
}

export interface OpponentArchetypeRow {
  archetype: string;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  /** % com 1 casa; null abaixo do piso de amostra */
  winRate: number | null;
}

export const NO_ARCHETYPE = "Sem arquétipo";
export const OTHERS = "Outros";
/** abaixo disso a linha mostra o placar, mas não a porcentagem */
export const MATCHUP_MIN_MATCHES = 3;
/** mais que isso de arquétipos vira "Outros" no fim */
export const MATCHUP_MAX_ROWS = 8;

const pct = (wins: number, matches: number) => (matches > 0 ? Number(((wins / matches) * 100).toFixed(1)) : null);

export function tallyByOpponentArchetype(matches: OpponentMatch[]): OpponentArchetypeRow[] {
  const map = new Map<string, { wins: number; losses: number; draws: number }>();
  for (const m of matches) {
    const key = m.opponentArchetype?.trim() || NO_ARCHETYPE;
    const row = map.get(key) ?? { wins: 0, losses: 0, draws: 0 };
    if (m.outcome === "win") row.wins += 1;
    else if (m.outcome === "loss") row.losses += 1;
    else row.draws += 1;
    map.set(key, row);
  }

  const rows = [...map.entries()].map(([archetype, r]) => ({ archetype, ...r, matches: r.wins + r.losses + r.draws }));
  // "Sem arquétipo" sempre no fim; os demais por número de partidas, depois nome
  const named = rows.filter((r) => r.archetype !== NO_ARCHETYPE).sort((a, b) => b.matches - a.matches || a.archetype.localeCompare(b.archetype));
  const unnamed = rows.filter((r) => r.archetype === NO_ARCHETYPE);

  const kept = named.slice(0, MATCHUP_MAX_ROWS);
  const rest = named.slice(MATCHUP_MAX_ROWS);
  if (rest.length) {
    kept.push(
      rest.reduce(
        (acc, r) => ({ ...acc, wins: acc.wins + r.wins, losses: acc.losses + r.losses, draws: acc.draws + r.draws, matches: acc.matches + r.matches }),
        { archetype: OTHERS, wins: 0, losses: 0, draws: 0, matches: 0 },
      ),
    );
  }
  kept.push(...unnamed);

  return kept.map((r) => ({ ...r, winRate: r.matches >= MATCHUP_MIN_MATCHES ? pct(r.wins, r.matches) : null }));
}

type HostedResult = "PLAYER_A_WIN" | "PLAYER_B_WIN" | "DRAW" | "BYE" | string | null;

/**
 * Converte as partidas de um participante (lado A e lado B) em resultados contra adversário.
 * `matchesAsA[].participantB` / `matchesAsB[].participantA` = o adversário daquela partida.
 */
export function opponentMatchesOf(participant: {
  matchesAsA: Array<{ result: HostedResult; participantB?: { archetype: string | null } | null }>;
  matchesAsB: Array<{ result: HostedResult; participantA?: { archetype: string | null } | null }>;
}): OpponentMatch[] {
  const out: OpponentMatch[] = [];
  for (const m of participant.matchesAsA) {
    if (!m.participantB) continue; // BYE / sem adversário
    if (m.result === "PLAYER_A_WIN") out.push({ outcome: "win", opponentArchetype: archetypeLabelName(m.participantB.archetype) });
    else if (m.result === "PLAYER_B_WIN") out.push({ outcome: "loss", opponentArchetype: archetypeLabelName(m.participantB.archetype) });
    else if (m.result === "DRAW") out.push({ outcome: "draw", opponentArchetype: archetypeLabelName(m.participantB.archetype) });
  }
  for (const m of participant.matchesAsB) {
    if (!m.participantA) continue;
    if (m.result === "PLAYER_B_WIN") out.push({ outcome: "win", opponentArchetype: archetypeLabelName(m.participantA.archetype) });
    else if (m.result === "PLAYER_A_WIN") out.push({ outcome: "loss", opponentArchetype: archetypeLabelName(m.participantA.archetype) });
    else if (m.result === "DRAW") out.push({ outcome: "draw", opponentArchetype: archetypeLabelName(m.participantA.archetype) });
  }
  return out;
}
