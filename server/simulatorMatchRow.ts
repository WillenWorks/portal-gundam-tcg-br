import { Prisma } from "@prisma/client";
import { hydrateMatch } from "../src/modules/simulator/server/hydrateMatch.ts";
import type { StoredMatch } from "../src/modules/simulator/server/matchStore.ts";

/**
 * Partida do simulador ↔ linha de `SimulatorMatch`. Tudo o que o `StoredMatch` leva precisa caber aqui: o que faltar some
 * quando o servidor reinicia no meio da partida (foi assim que uma ranqueada virava casual e não contava no rating).
 */

/** fixo desde a criação: modo, decks e quem começa */
const SETUP_FIELDS = ["mode", "firstPlayer", "format", "createdAt", "deckLists", "sideboardDecks", "skipMulligan", "botCounter", "freeDeck"] as const;
/** muda durante a partida */
const PROGRESS_FIELDS = ["actionHistory", "matchStatus", "bo3Score", "currentGameIndex", "sideboardConfirmed", "sideboardDeadlineAt"] as const;

type SetupField = (typeof SETUP_FIELDS)[number];
type ProgressField = (typeof PROGRESS_FIELDS)[number];
/** campos com coluna própria */
type ColumnField = "id" | "state" | "seats" | "deckKeys" | "version" | "turnDeadlineAt" | "lastSeenAt";
/** erro de compilação aqui = campo novo no `StoredMatch` sem lugar no banco */
type Missing = Exclude<keyof StoredMatch, SetupField | ProgressField | ColumnField>;
const _everyFieldIsStored: [Missing] extends [never] ? true : Missing = true;
void _everyFieldIsStored;

const json = (value: unknown) => value as Prisma.InputJsonValue;

function pick(m: StoredMatch, fields: readonly (keyof StoredMatch)[]): Prisma.InputJsonValue {
  return json(Object.fromEntries(fields.filter((f) => m[f] !== undefined).map((f) => [f, m[f]])));
}

/** colunas que toda jogada atualiza */
export function matchRowUpdate(m: StoredMatch) {
  // "partida acabou" é o status, não o `gameOver` do jogo: numa Bo3 o jogo 1 termina mas a série segue
  // (SIDEBOARDING) — com `finishedAt` a limpeza apagaria a série no meio (server/simulatorMatchCleanup.ts)
  const finished = (m.matchStatus ?? (m.state.gameOver ? "FINISHED" : null)) === "FINISHED";
  return {
    state: json(m.state),
    seats: json(m.seats),
    deckKeys: json(m.deckKeys),
    version: m.version,
    phase: m.state.phase as string,
    turnDeadlineAt: m.turnDeadlineAt != null ? BigInt(m.turnDeadlineAt) : null,
    lastSeenAt: json(m.lastSeenAt),
    gameOver: m.state.gameOver ? json(m.state.gameOver) : Prisma.JsonNull,
    finishedAt: finished ? new Date() : null,
    progress: pick(m, PROGRESS_FIELDS),
    // as listas não mudam durante o jogo (são ~120 cartas): só a Bo3, que troca o sideboard entre jogos, regrava
    ...(m.format === "bo3" ? { setup: pick(m, SETUP_FIELDS) } : {}),
  };
}

export function matchRowCreate(m: StoredMatch) {
  return { id: m.id, ...matchRowUpdate(m), setup: pick(m, SETUP_FIELDS) };
}

export interface MatchRow {
  id: string;
  state: unknown;
  seats: unknown;
  deckKeys: unknown;
  version: number;
  turnDeadlineAt: bigint | null;
  lastSeenAt: unknown;
  setup?: unknown;
  progress?: unknown;
}

const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export function storedMatchFromRow(row: MatchRow): StoredMatch {
  return {
    // linha gravada antes destas colunas: ficam os padrões do `loadMatch`
    ...(asObject(row.setup) as Partial<StoredMatch>),
    ...(asObject(row.progress) as Partial<StoredMatch>),
    id: row.id,
    // valida o blob antes de devolver pro motor (docs/44 Fase 3 §5.1) — um
    // `state` corrompido/adulterado vira erro aqui e `loadMatch` trata como
    // "partida não encontrada" em vez de explodir dentro do `applyPlayerAction`.
    state: hydrateMatch(row.state),
    seats: row.seats as StoredMatch["seats"],
    deckKeys: row.deckKeys as StoredMatch["deckKeys"],
    version: row.version,
    turnDeadlineAt: row.turnDeadlineAt != null ? Number(row.turnDeadlineAt) : null,
    lastSeenAt: row.lastSeenAt as StoredMatch["lastSeenAt"],
  };
}
