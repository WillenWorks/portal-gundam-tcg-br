import { PLAYER_IDS, type GameEvent, type GameState, type Phase, type PlayerId } from "../engine/types";
import { createGame, type DeckList } from "../engine/setup";
import { advanceToMainPhase } from "../engine/phases";
import { applyPlayerAction, playerHasActionStepPlay, type PlayerAction } from "../engine/actions";
import { applyEvents } from "../engine/events";
import { eventsSinceFor, viewStateFor, type ViewGameState } from "../engine/viewState";
import { legalMenuFor, type LegalMenu } from "../engine/legalMenu";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";
import { buildBattleLog, type BattleLogEntry } from "../ui/battleLog";
import type { HeuristicLevel } from "../engine/bot";
import type { ZeroCounterSummary } from "../engine/bot/zeroCounter";
import { hasOwnDeploy, resolvingCommandIn, type EffectSource, type PendingAttack } from "../scene/choreography";
import { mulliganRedrawMs, openingIntroMs, scaleScene, sceneDurationMs, setupFinishMs, slowestPace, slowestSpeed, type ScenePace } from "../scene/sceneTiming";
import { mulliganRedraws } from "../scene/openingScene";
import {
  applySideboardSwap,
  type DeckListWithSideboard,
  type SideboardSwapRequest,
} from "../engine/sideboard";

/**
 * Match store em memória (docs/18, passo 4 — decisão original do Willen: em
 * memória, sem persistência; ampliada em 2026-08-30 pra fila de matchmaking
 * automática, timer de turno e W.O. por abandono, aberta a qualquer usuário
 * logado — ver "Simulador Beta, matchmaking e timer de turno" no docs/18).
 * Cada `MatchRecord` guarda o `GameState` REAL — nunca sai daqui inteiro; só
 * `viewStateFor`/`viewStatesForBothPlayers` (engine/viewState.ts) saem pra
 * rede, um por jogador, já redigido. As rotas HTTP (`server/index.ts`) só
 * chamam as funções deste módulo — nenhuma delas toca `GameState` direto.
 *
 * Transporte de rede (docs/39, Frente 5): Socket.io é o ÚNICO caminho —
 * `subscribeAllMatches` é o emissor global que a camada de socket
 * (`server/simulatorSocket.ts`/`simulatorSocket4p.ts`) assina 1× no boot pra
 * fazer o broadcast `match:view_update`. O fallback SSE por-partida
 * (`subscribe`) que existia aqui foi removido na branch
 * `feature/arena4p-state-resilience` (cutover Wave 5/docs/47) — o
 * socket.io-client já reconecta sozinho com backoff, sem precisar de um
 * transporte alternativo em paralelo.
 *
 * Persistência (docs/23, Sprint jogo remoto): o `Map` continua sendo o cache
 * de trabalho, mas há write-through fire-and-forget pra um backup no Supabase
 * (`MatchPersistence` injetável via `setMatchPersistence`; `null` = no-op nos
 * testes de motor). `loadMatch` re-hidrata do banco sob demanda e re-arma o
 * timer. A fila de matchmaking segue efêmera (perder no restart é aceitável).
 */

export interface MatchSeat {
  userId: string;
  displayName: string;
  /**
   * docs/19, Sessão 2, tarefa 4: quando ligado, o servidor passa
   * automaticamente o Action Step (de combate ou de fim de turno) por este
   * assento se ele não tiver nenhuma jogada 【Action】 real disponível — sem
   * esperar o timer do Action Step (`ACTION_STEP_DECISION_MS`). Default
   * `false` (o jogador confirma cada passe).
   */
  autoPassActionStep?: boolean;
  /**
   * docs/44 Fase 2 §4.2 — assento controlado pelo bot heurístico (modo treino
   * solo contra a IA). Ausente = jogador humano. Quando a vez cai neste assento,
   * o `matchStore` enfileira um turno do bot (`setBotTurnSink`) em vez de rodar
   * a policy inline; o worker (`services/sim-bot/`) processa e aplica as ações
   * de volta pela API autoritativa.
   */
  bot?: {
    policy: "heuristic" | "mcts" | "zero_system";
    level: HeuristicLevel | "dificil" | "zero_system";
    persona?: "amuro" | "char" | "heero" | "adaptive";
  };
  /** spec simulador-cadencia-de-mesa — ritmo da cena escolhido por este jogador (ausente = cinemático) */
  scenePace?: ScenePace;
  /** P6 — velocidade de animação deste jogador (menu; ausente = 1×): o servidor espera a tela mais lenta */
  sceneSpeed?: number;
}

/**
 * 5min por decisão de Main Phase / decisão interativa (Burst, Mulligan, ordem
 * de gatilhos, resolução de habilidade) — decisão do Willen em 2026-09-04
 * (era 90s; jogo real mostrou que 90s é curto demais pra escolher recursos
 * pra pagar custo + alvo + confirmar). Estourou, o servidor age sozinho (ver
 * `onTurnTimeout`). Ver `ACTION_STEP_DECISION_MS` pro Action Step, que usa um
 * prazo mais curto de propósito.
 */
const TURN_DECISION_MS = 300_000;

/**
 * 30s por decisão de Action Step (de combate OU de fim de turno) — decisão do
 * Willen em 2026-09-04. Janela deliberadamente mais curta que
 * `TURN_DECISION_MS`: a única escolha ali é "jogar um Command 【Action】 ou
 * passar", decisão rápida e de baixo custo cognitivo — não precisa dos
 * mesmos 5min da Main Phase.
 */
const ACTION_STEP_DECISION_MS = 30_000;

/** Prazo da decisão ATUAL, conforme o passo (ver `decisionOwner` — mesma prioridade: decisão interativa > combate > Action Step de fim de turno > Main Phase). */
function decisionDurationMs(state: GameState): number {
  for (const p of ["A", "B"] as PlayerId[]) {
    if (state.pendingDecision[p]) return TURN_DECISION_MS;
  }
  if (state.combat?.step === "action") return ACTION_STEP_DECISION_MS;
  if (state.combat) return TURN_DECISION_MS;
  if (state.endPhaseAction) return ACTION_STEP_DECISION_MS;
  return TURN_DECISION_MS;
}

/** 3min sem nenhum sinal de vida do assento oposto — decisão do Willen em 2026-08-30. Não é automático: só destrava o botão de W.O. pro oponente (ver `claimAbandonWin`). */
const ABANDON_THRESHOLD_MS = 180_000;

/**
 * 10min sem NENHUM sinal de vida (ping OU ação) do assento que precisa decidir:
 * o servidor ENCERRA a partida por abandono (vitória do oponente) em vez de
 * seguir jogando a ação-padrão sozinho, turno após turno — era isso que fazia
 * "o jogo rodar ininterrupto mesmo com muito tempo AFK" (P4). Mais folgado que
 * `ABANDON_THRESHOLD_MS` (o W.O. manual) porque aqui é automático e definitivo;
 * enquanto a aba do jogador estiver aberta ela manda ping e isso não dispara.
 * PRECISA continuar bem maior que `TURN_DECISION_MS` (2026-09-04: o turno foi
 * pra 300s) — com os dois iguais, um jogador que pensa a decisão inteira com a
 * aba em background (sem ping, ver `PRESENCE_PING_MS`/`visibilitychange` no
 * cliente) seria forfeitado no exato estouro do próprio prazo normal, em vez
 * de só ter a ação-padrão aplicada.
 */
const AUTO_FORFEIT_MS = 600_000;

export type MatchFormat = "bo1" | "bo3";
export type MatchStatus = "WAITING_PLAYERS" | "READY_TO_START" | "PLAYING" | "SIDEBOARDING" | "FINISHED";

export interface MatchRecord {
  id: string;
  state: GameState;
  seats: Partial<Record<PlayerId, MatchSeat>>;
  /** deck (chave "ST01"/"ST02"...) escolhido por cada lado na fila — só rótulo de exibição, o `GameState` já nasceu com as cartas certas. */
  deckKeys: Partial<Record<PlayerId, string>>;
  createdAt: number;
  updatedAt: number;
  /** incrementa a cada `applyAction` — conveniência pra cliente detectar "cheguei atrasado" numa reconexão do socket */
  version: number;
  /** `eventLog.length` da última transmissão (`notify`) — só em memória; sem ele a próxima visão vai sem `eventsSince` */
  broadcastEventSeq?: number;
  /** timestamp (epoch ms) até quando a decisão atual pode ser tomada antes do servidor agir sozinho — `null` quando não há decisão pendente (partida ainda não tem os 2 assentos ocupados, ou já terminou). */
  turnDeadlineAt: number | null;
  /** último sinal de vida (ping do cliente OU qualquer ação real) de cada assento — base do W.O. por abandono. */
  lastSeenAt: Partial<Record<PlayerId, number>>;
  /**
   * Última `PlayerAction` aplicada com sucesso nesta partida (docs/44 Fase 3
   * §5.1 — vai no bug report como `lastAction`). Só em memória: não entra no
   * `StoredMatch`, então uma partida re-hidratada do banco volta sem ela
   * (`undefined` → `null` no report).
   */
  lastAction?: PlayerAction;
  /** Histórico sequencial de ações aplicadas nesta partida (para replay determinístico no treino do bot). */
  actionHistory: PlayerAction[];
  /** Modo da partida: casual (default), ranked ou training. */
  mode: "casual" | "ranked" | "training";
  /** quem começou o jogo atual (o assento A é só o 1º da fila; a moeda decide quem joga primeiro) */
  firstPlayer?: PlayerId;
  /** Formato da partida: Bo1 (default) ou Bo3 competitivo com Sideboard */
  format: MatchFormat;
  /** Status do ciclo de vida da partida */
  matchStatus: MatchStatus;
  /** Placar acumulado de jogos no Bo3 (ex: { A: 1, B: 0 }) */
  bo3Score: { A: number; B: number };
  /** Índice do jogo atual no Bo3 (1, 2 ou 3) */
  currentGameIndex: number;
  /** Decks completos com sideboard tático de cada jogador */
  sideboardDecks?: Partial<Record<PlayerId, DeckListWithSideboard>>;
  /** Confirmação de troca de sideboard de cada assento entre jogos Bo3 */
  sideboardConfirmed?: Partial<Record<PlayerId, boolean>>;
  /** Prazo limite (epoch ms) da fase de sideboard (180s) */
  sideboardDeadlineAt?: number | null;
  /** Listas de deck originais ou pós-sideboard usadas na partida. */
  deckLists?: Partial<Record<PlayerId, DeckList>>;
  /** Flag para pular mulligan em testes */
  skipMulligan?: boolean;
  /** Timestamp em que o log final da partida foi gerado (evita duplicação). */
  loggedAt?: number;
  /** Counter do Zero System (spec bot-zero-system-forte): o deck do bot foi escolhido contra o do jogador. */
  botCounter?: ZeroCounterSummary;
  /**
   * Partida livre de teste (treino contra o bot): os decks não precisam ter 50+10 cartas.
   * Não vai pro log de partidas (`matchLogSink`), que alimenta estatística e treino do bot.
   */
  freeDeck?: boolean;
  /**
   * spec simulador-cadencia-de-mesa — quando a cena das últimas transmissões termina na tela (epoch ms). O bot só
   * pensa depois dela e o prazo de decisão começa a contar nela. Só em memória (`null`/ausente = nada a esperar).
   */
  sceneEndsAt?: number | null;
  /** onde a próxima cena começa: o que a última conta de cena deixou na mesa */
  sceneCursor?: SceneCursor;
  /** a abertura (moeda, decks, embaralhar, mão inicial) já entrou na conta deste jogo */
  sceneOpeningCounted?: boolean;
}

interface SceneCursor {
  /** `eventLog.length` já contado */
  seq: number;
  phase: Phase;
  resourceIds: string[];
  pendingAttack: PendingAttack | null;
  resolvingCommand: EffectSource | null;
  fromSetup: boolean;
}

/** carta da lista do bot mostrada no fim da partida (agrupada por código) */
export interface BotDeckEntry {
  code: string;
  name: string;
  cardType: string;
  count: number;
}

export interface MatchLogDraft {
  matchId: string;
  mode: "casual" | "ranked" | "training";
  deckKeyA?: string;
  deckKeyB?: string;
  deckA?: DeckList;
  deckB?: DeckList;
  playerAId?: string;
  playerBId?: string;
  /** quem começou; ausente = partida re-hidratada de antes deste campo */
  firstPlayer?: PlayerId;
  /** códigos das cartas que cada lado jogou (Unit, Piloto, Base ou Command), sem repetir */
  cardsPlayed: Record<PlayerId, string[]>;
  winner: string | null;
  winReason: string;
  turns: number;
  durationMs?: number;
  seed: number;
  engineVersion?: string;
  actions: PlayerAction[];
  createdAt: number;
}

export type MatchLogSink = (log: MatchLogDraft) => void | Promise<void>;
let matchLogSink: MatchLogSink | null = null;

/** Registra o sink de persistência analítica para partidas finalizadas. */
export function setMatchLogSink(sink: MatchLogSink | null): void {
  matchLogSink = sink;
}

export class MatchError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Visão que sai pra rede: `ViewGameState` (regra de jogo, já redigida por
 * `viewStateFor`) mais os metadados de partida que não são regra de jogo
 * nenhuma — por isso ficam aqui, não em `engine/viewState.ts` (o motor
 * continua sem saber que existe rede/matchmaking/timer). `turnDeadlineAt` e
 * `lastSeenAt` não são segredo de ninguém — os 2 lados recebem os mesmos
 * valores, dá pra mostrar o relógio e a presença do oponente sem vazar
 * nenhuma informação de jogo oculta.
 */
export interface MatchView {
  view: ViewGameState;
  matchId: string;
  seat: PlayerId;
  deckKeys: Partial<Record<PlayerId, string>>;
  turnDeadlineAt: number | null;
  lastSeenAt: Partial<Record<PlayerId, number>>;
  version: number;
  /**
   * `Date.now()` do servidor no instante em que esta visão foi montada — o
   * cliente calcula `clockOffset = serverNow - Date.now()` local e usa isso pra
   * o countdown do timer / "oponente inativo há Xs" não sofrerem com skew de
   * relógio entre as duas máquinas.
   */
  serverNow: number;
  /** valor de `autoPassActionStep` do assento deste viewer (docs/19, Sessão 2) — pra UI renderizar o toggle. */
  autoPassActionStep: boolean;
  /** casual | ranked | training — a tela mostra o rating no fim da ranqueada */
  mode: MatchRecord["mode"];
  format: MatchFormat;
  matchStatus: MatchStatus;
  bo3Score: { A: number; B: number };
  currentGameIndex: number;
  sideboardConfirmed?: Partial<Record<PlayerId, boolean>>;
  sideboardDeadlineAt?: number | null;
  sideboardDeck?: DeckListWithSideboard;
  /** resumo do counter do Zero System — sem a lista (ela só sai com a partida encerrada) */
  botCounter?: ZeroCounterSummary;
  /** lista do deck do bot quando houve counter — SÓ com `gameOver` (não vira informação durante o jogo) */
  botDeckList?: BotDeckEntry[];
  /** partida livre de teste (decks sem conferência de 50+10 cartas) */
  freeDeck?: boolean;
  /** jogadas legais DESTE assento agrupadas por carta (`legalMenuFor`) — a tela desenha botões/alvos a partir daqui */
  legalMenu: LegalMenu;
  /** posição absoluta do estado desta visão no log do motor (`eventLog.length`) */
  eventSeq: number;
  /**
   * Só na transmissão (`notify`): os eventos desde a transmissão anterior, redigidos para este assento — a tela
   * anima a partir deles (spec simulador-animacao-pelo-log). Ausente = aplicar a visão sem animar.
   */
  eventsSince?: GameEvent[];
  /** `eventSeq` da visão que `eventsSince` continua — a tela confere com a última que aplicou */
  eventsFromSeq?: number;
  /** spec simulador-cadencia-de-mesa — fim da cena em andamento (relógio do servidor); a mesa fica travada até lá */
  sceneEndsAt: number | null;
  /** ritmo da cena deste assento (o servidor usa o mais lento dos dois jogadores) */
  scenePace: ScenePace;
  /** velocidade de animação deste assento como o servidor guardou */
  sceneSpeed: number;
}

/** `eventsFrom`: só a transmissão passa — o `eventSeq` da transmissão anterior (ver `notify`) */
export function matchViewFor(match: MatchRecord, seat: PlayerId, eventsFrom?: number): MatchView {
  const eventsSince = eventsSinceFor(match.state, eventsFrom, seat);
  return {
    view: viewStateFor(match.state, seat),
    matchId: match.id,
    seat,
    deckKeys: publicDeckKeys(match),
    turnDeadlineAt: match.turnDeadlineAt,
    lastSeenAt: match.lastSeenAt,
    version: match.version,
    serverNow: Date.now(),
    autoPassActionStep: match.seats[seat]?.autoPassActionStep ?? false,
    mode: match.mode ?? "casual",
    format: match.format ?? "bo1",
    matchStatus: match.matchStatus ?? (match.state.gameOver ? "FINISHED" : (match.seats.A && match.seats.B ? "PLAYING" : "WAITING_PLAYERS")),
    bo3Score: match.bo3Score ?? { A: 0, B: 0 },
    currentGameIndex: match.currentGameIndex ?? 1,
    sideboardConfirmed: match.sideboardConfirmed,
    sideboardDeadlineAt: match.sideboardDeadlineAt,
    sideboardDeck: match.sideboardDecks?.[seat],
    botCounter: match.botCounter,
    botDeckList: match.botCounter && match.state.gameOver ? botDeckEntries(match) : undefined,
    freeDeck: match.freeDeck || undefined,
    legalMenu: legalMenuFor(match.state, seat, ALL_EFFECT_SPECS, { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver }),
    eventSeq: match.state.eventLog.length,
    ...(eventsSince ? { eventsSince, eventsFromSeq: eventsFrom } : {}),
    sceneEndsAt: match.sceneEndsAt ?? null,
    scenePace: match.seats[seat]?.scenePace ?? "cinematic",
    sceneSpeed: match.seats[seat]?.sceneSpeed ?? 1,
  };
}

/** rótulo do deck do bot enquanto o counter do Zero System está escondido */
export const HIDDEN_COUNTER_DECK_KEY = "ZERO-SYSTEM";

/**
 * `deckKeys` que pode sair pra rede. Com counter do Zero System, a chave do deck do
 * bot É o id do deck escolhido (receita pública) — só aparece com a partida encerrada.
 */
export function publicDeckKeys(match: MatchRecord): MatchRecord["deckKeys"] {
  if (!match.botCounter || match.state.gameOver) return match.deckKeys;
  const botSeat = match.seats.A?.bot ? "A" : match.seats.B?.bot ? "B" : null;
  return botSeat ? { ...match.deckKeys, [botSeat]: HIDDEN_COUNTER_DECK_KEY } : match.deckKeys;
}

function botDeckEntries(match: MatchRecord): BotDeckEntry[] | undefined {
  const botSeat = match.seats.A?.bot ? "A" : match.seats.B?.bot ? "B" : null;
  const list = botSeat ? match.deckLists?.[botSeat] : undefined;
  if (!list) return undefined;
  const byCode = new Map<string, BotDeckEntry>();
  for (const card of list.main) {
    const entry = byCode.get(card.code);
    if (entry) entry.count++;
    else byCode.set(card.code, { code: card.code, name: card.nameEn, cardType: card.cardType, count: 1 });
  }
  return [...byCode.values()];
}

function matchViewsForBothPlayers(match: MatchRecord, eventsFrom?: number): Record<PlayerId, MatchView> {
  return { A: matchViewFor(match, "A", eventsFrom), B: matchViewFor(match, "B", eventsFrom) };
}

/**
 * Assinante GLOBAL (todas as partidas de uma vez). É o "hook/emitter" que a
 * camada Socket.io (`server/simulatorSocket.ts`/`simulatorSocket4p.ts`, Frente
 * 5 / docs/39) usa pra transmitir `match:view_update` na sala `match:{id}`
 * sempre que o motor autoritativo muda — recebe as duas visões JÁ redigidas
 * (uma por assento), sem nunca tocar o `GameState` real. Único mecanismo de
 * broadcast do módulo desde a remoção do fallback SSE por-partida
 * (`feature/arena4p-state-resilience`, cutover Wave 5/docs/47).
 */
type GlobalMatchListener = (matchId: string, views: Record<PlayerId, MatchView>, match: MatchRecord) => void;

const matches = new Map<string, MatchRecord>();
const globalMatchListeners = new Set<GlobalMatchListener>();
// `ReturnType<typeof setTimeout>` (não `NodeJS.Timeout`) porque este arquivo mora em `src/`
// (tipado pra browser, sem @types/node) mesmo só rodando no server em runtime.
const turnTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
const sideboardTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

// ---------------------------------------------------------------------------
// Persistência (docs/23) — o `Map` acima é o cache de trabalho; esta camada é o
// write-through pra a partida sobreviver a restart/deploy/idle do Render. É
// INJETADA (`setMatchPersistence`) pelo `server/index.ts` no boot; `null` por
// padrão (testes de motor não têm banco → tudo vira no-op).
// ---------------------------------------------------------------------------

/** Forma serializável de uma partida pro banco (o `state` é o `GameState` real, server-side). */
export interface StoredMatch {
  id: string;
  state: GameState;
  seats: MatchRecord["seats"];
  deckKeys: MatchRecord["deckKeys"];
  version: number;
  turnDeadlineAt: number | null;
  lastSeenAt: MatchRecord["lastSeenAt"];
  createdAt?: number;
  actionHistory?: PlayerAction[];
  mode?: "casual" | "ranked" | "training";
  firstPlayer?: PlayerId;
  format?: MatchFormat;
  matchStatus?: MatchStatus;
  bo3Score?: { A: number; B: number };
  currentGameIndex?: number;
  sideboardDecks?: Partial<Record<PlayerId, DeckListWithSideboard>>;
  sideboardConfirmed?: Partial<Record<PlayerId, boolean>>;
  sideboardDeadlineAt?: number | null;
  deckLists?: Partial<Record<PlayerId, DeckList>>;
  skipMulligan?: boolean;
  botCounter?: ZeroCounterSummary;
  freeDeck?: boolean;
}

export interface MatchPersistence {
  upsert(m: StoredMatch): Promise<void>;
  load(id: string): Promise<StoredMatch | null>;
  remove(id: string): Promise<void>;
}

let persistence: MatchPersistence | null = null;

/** Chamado 1× no boot do servidor. `null` desliga a persistência (default = testes). */
export function setMatchPersistence(p: MatchPersistence | null): void {
  persistence = p;
}

function toStored(match: MatchRecord): StoredMatch {
  return {
    id: match.id,
    state: match.state,
    seats: match.seats,
    deckKeys: match.deckKeys,
    version: match.version,
    turnDeadlineAt: match.turnDeadlineAt,
    lastSeenAt: match.lastSeenAt,
    createdAt: match.createdAt,
    actionHistory: match.actionHistory,
    mode: match.mode,
    firstPlayer: match.firstPlayer,
    format: match.format,
    matchStatus: match.matchStatus,
    bo3Score: match.bo3Score,
    currentGameIndex: match.currentGameIndex,
    sideboardDecks: match.sideboardDecks,
    sideboardConfirmed: match.sideboardConfirmed,
    sideboardDeadlineAt: match.sideboardDeadlineAt,
    deckLists: match.deckLists,
    skipMulligan: match.skipMulligan,
    botCounter: match.botCounter,
    freeDeck: match.freeDeck,
  };
}

/** Persiste a partida (fire-and-forget — NUNCA bloqueia o motor; erro só loga). */
function persist(match: MatchRecord): void {
  if (!persistence) return;
  void persistence.upsert(toStored(match)).catch((err) => {
    console.warn(`[SIMULADOR] falha ao persistir a partida ${match.id}:`, err instanceof Error ? err.message : err);
  });
}

/**
 * Carrega a partida — do `Map` se estiver quente, senão do banco (re-hidrata o
 * `Map` + re-arma o timer com prazo fresco). Retorna `undefined` se não existe
 * em lugar nenhum. As rotas que podem pegar uma partida "fria" (actions,
 * ping, resign, …) chamam `await loadMatch(id)` antes das funções síncronas.
 */
export async function loadMatch(matchId: string): Promise<MatchRecord | undefined> {
  const hot = matches.get(matchId);
  if (hot) return hot;
  if (!persistence) return undefined;

  let stored: StoredMatch | null;
  try {
    stored = await persistence.load(matchId);
  } catch (err) {
    console.warn("[SIMULADOR] falha ao carregar a partida:", matchId, err instanceof Error ? err.message : err);
    return undefined;
  }
  if (!stored) return undefined;
  if (matches.has(matchId)) return matches.get(matchId); // corrida: outro request re-hidratou

  const now = Date.now();
  const match: MatchRecord = {
    id: stored.id,
    state: stored.state,
    seats: stored.seats,
    deckKeys: stored.deckKeys,
    createdAt: stored.createdAt ?? now,
    updatedAt: now,
    version: stored.version,
    turnDeadlineAt: null,
    lastSeenAt: stored.lastSeenAt,
    actionHistory: stored.actionHistory ?? [],
    mode: stored.mode ?? "casual",
    firstPlayer: stored.firstPlayer,
    format: stored.format ?? "bo1",
    matchStatus: stored.matchStatus ?? (stored.state.gameOver ? "FINISHED" : (stored.seats.A && stored.seats.B ? "PLAYING" : "WAITING_PLAYERS")),
    bo3Score: stored.bo3Score ?? { A: 0, B: 0 },
    currentGameIndex: stored.currentGameIndex ?? 1,
    sideboardDecks: stored.sideboardDecks,
    sideboardConfirmed: stored.sideboardConfirmed,
    sideboardDeadlineAt: stored.sideboardDeadlineAt,
    deckLists: stored.deckLists,
    skipMulligan: stored.skipMulligan,
    botCounter: stored.botCounter,
    freeDeck: stored.freeDeck,
  };
  matches.set(match.id, match);
  if (match.matchStatus === "SIDEBOARDING") {
    armSideboardTimer(match);
  } else {
    armTurnTimer(match); // prazo fresco pós-restart (justo com o jogador)
  }
  return match;
}

export interface CreateMatchOptions {
  deckA: DeckList;
  deckB: DeckList;
  /** default: aleatório — só passe um valor fixo em teste, pra determinismo */
  seed?: number;
  firstPlayer?: PlayerId;
  /**
   * só teste: pula o Mulligan interativo e já avança pra Main Phase (o
   * comportamento antigo). Os testes de `matchStore` que aplicam ação logo
   * após `createMatch` usam isto pra não ter que resolver 2 mulligans antes.
   */
  skipMulligan?: boolean;
  mode?: "casual" | "ranked" | "training";
  format?: MatchFormat;
  sideboardDeckA?: DeckListWithSideboard;
  sideboardDeckB?: DeckListWithSideboard;
  /** partida livre de teste: não exige 50 cartas no main nem 10 no resource deck */
  freeDeck?: boolean;
}

/**
 * Cria a partida. Por padrão ela nasce com o Mulligan interativo pendente pro
 * 1º jogador (Comprehensive Rules 6-2) — o motor avança sozinho pra Main Phase
 * quando os dois jogadores resolvem o mulligan (`applyPlayerAction`
 * `resolveMulligan`). `skipMulligan` (teste) volta ao setup direto.
 */
export function createMatch(opts: CreateMatchOptions): MatchRecord {
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const firstPlayer = opts.firstPlayer ?? "A";
  const validateDeckSize = !opts.freeDeck;
  const state = opts.skipMulligan
    ? advanceToMainPhase(createGame(opts.deckA, opts.deckB, { seed, firstPlayer, validateDeckSize }))
    : createGame(opts.deckA, opts.deckB, { seed, firstPlayer, interactiveMulligan: true, validateDeckSize });

  const now = Date.now();
  const format = opts.format ?? "bo1";
  const sideboardDecks: Partial<Record<PlayerId, DeckListWithSideboard>> = {};
  if (opts.sideboardDeckA) sideboardDecks.A = opts.sideboardDeckA;
  if (opts.sideboardDeckB) sideboardDecks.B = opts.sideboardDeckB;

  const match: MatchRecord = {
    id: crypto.randomUUID(),
    state,
    seats: {},
    deckKeys: {},
    createdAt: now,
    updatedAt: now,
    version: 1,
    turnDeadlineAt: null,
    lastSeenAt: {},
    actionHistory: [],
    mode: opts.mode ?? "casual",
    firstPlayer,
    format,
    matchStatus: "WAITING_PLAYERS",
    bo3Score: { A: 0, B: 0 },
    currentGameIndex: 1,
    sideboardDecks,
    sideboardConfirmed: { A: false, B: false },
    sideboardDeadlineAt: null,
    deckLists: { A: opts.deckA, B: opts.deckB },
    skipMulligan: opts.skipMulligan,
    freeDeck: opts.freeDeck || undefined,
  };
  matches.set(match.id, match);
  return match;
}

/**
 * "GC" oportunista do store em memória (docs/19, Sessão 4 — evitar acúmulo
 * indefinido): partida terminada some 10min depois da última atualização
 * (tempo de sobra pros 2 lados verem o resultado); partida que nunca teve os
 * 2 assentos ocupados some depois de 15min. Chamado das rotas de escrita
 * (`applyAction`, `joinQueue`, `onTurnTimeout`) — sem `setInterval` de fundo,
 * pra não vazar timer nem interferir em teste.
 */
const FINISHED_MATCH_TTL_MS = 10 * 60_000;
const UNSEATED_MATCH_TTL_MS = 15 * 60_000;

function sweepStaleMatches(): void {
  const now = Date.now();
  for (const [id, m] of matches) {
    const finishedStale = !!m.state.gameOver && now - m.updatedAt > FINISHED_MATCH_TTL_MS;
    const neverSeated = !m.seats.A && !m.seats.B && now - m.createdAt > UNSEATED_MATCH_TTL_MS;
    if (finishedStale || neverSeated) deleteMatch(id);
  }
}

export function getMatch(matchId: string): MatchRecord | undefined {
  return matches.get(matchId);
}

export function listMatches(): MatchRecord[] {
  return [...matches.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function requireMatch(matchId: string): MatchRecord {
  const match = matches.get(matchId);
  if (!match) throw new MatchError("Partida não encontrada — pode já ter terminado e sido liberada.", 404);
  return match;
}

/** Qual assento (A/B) esse usuário ocupa nesta partida, se algum. */
export function seatFor(match: MatchRecord, userId: string): PlayerId | undefined {
  for (const seat of ["A", "B"] as PlayerId[]) {
    if (match.seats[seat]?.userId === userId) return seat;
  }
  return undefined;
}

/**
 * Um usuário entra num assento (A ou B) — nunca troca depois de ocupado.
 * Rejeita se o assento já tem OUTRO usuário, e rejeita o mesmo usuário
 * ocupar os 2 assentos (isso destruiria o próprio propósito do teste: 2
 * contas reais, 2 sessões reais, ver docs/18). Usada tanto pelo pareamento
 * automático da fila (`joinQueue`) quanto por uma reconexão de aba.
 */
export function joinMatch(matchId: string, seat: PlayerId, player: MatchSeat): MatchRecord {
  const match = requireMatch(matchId);

  const currentOccupant = match.seats[seat];
  if (currentOccupant && currentOccupant.userId !== player.userId) {
    throw new MatchError(`Assento ${seat} já está ocupado por outro jogador.`, 409);
  }

  const otherSeat: PlayerId = seat === "A" ? "B" : "A";
  if (match.seats[otherSeat]?.userId === player.userId) {
    throw new MatchError("Você já está nesta partida por outro acesso. Uma partida remota precisa de dois jogadores diferentes.", 409);
  }

  match.seats[seat] = player;
  match.lastSeenAt[seat] = Date.now();
  match.updatedAt = Date.now();
  if (match.seats.A && match.seats.B && match.matchStatus === "WAITING_PLAYERS") {
    match.matchStatus = "PLAYING";
  }
  armTurnTimer(match);
  persist(match);
  notify(match);
  return match;
}

/** Aplica a ação do usuário (identificado por `userId`, não por `PlayerId` — o assento é resolvido aqui). */
export function applyAction(matchId: string, userId: string, action: PlayerAction): MatchRecord {
  sweepStaleMatches();
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida (precisa entrar num assento primeiro).", 403);
  if (match.matchStatus === "SIDEBOARDING") throw new MatchError("A partida está em fase de sideboard entre jogos.", 409);
  if (match.state.gameOver) throw new MatchError("A partida já terminou.", 409);

  let nextState: GameState;
  try {
    nextState = applyPlayerAction(match.state, seat, action, ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
  } catch (err) {
    throw new MatchError(err instanceof Error ? err.message : "Ação inválida.", 400);
  }

  match.state = nextState;
  match.lastAction = action;
  match.actionHistory.push(action);
  match.lastSeenAt[seat] = Date.now();
  match.updatedAt = Date.now();
  match.version += 1;

  if (nextState.gameOver) {
    handleGameOverTransition(match, nextState.gameOver.winner, nextState.gameOver.reason);
  } else {
    armTurnTimer(match);
  }

  persist(match);
  notify(match);
  return match;
}

/** Atualiza o "último sinal de vida" de um assento sem mudar nada do jogo — chamada pelo ping periódico do cliente (ver server/index.ts). Notifica os assinantes (Socket.io) pra que o OUTRO lado veja a presença atualizada mesmo sem nenhuma ação de jogo acontecer. */
export function touchPresence(matchId: string, userId: string): MatchRecord {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);
  match.lastSeenAt[seat] = Date.now();
  notify(match);
  return match;
}

/**
 * Liga/desliga o auto-pass de Action Step pro assento desse usuário (docs/19,
 * Sessão 2). Reavalia na hora — se o jogador já está num Action Step sem
 * jogada e acabou de ligar a opção, o `armTurnTimer` abaixo já passa por ele.
 */
export function setAutoPass(matchId: string, userId: string, value: boolean): MatchRecord {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);
  match.seats[seat] = { ...match.seats[seat]!, autoPassActionStep: value };
  match.updatedAt = Date.now();
  armTurnTimer(match);
  persist(match);
  notify(match);
  return match;
}

/** Ritmo da cena e velocidade de animação deste jogador (menu). Vale a partir da próxima cena; não muda o jogo. */
export function setScenePace(matchId: string, userId: string, pace: ScenePace, speed?: number): MatchRecord {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);
  const sceneSpeed = typeof speed === "number" && speed > 0 ? speed : match.seats[seat]!.sceneSpeed;
  match.seats[seat] = { ...match.seats[seat]!, scenePace: pace, sceneSpeed };
  match.updatedAt = Date.now();
  persist(match);
  return match;
}

// ---------------------------------------------------------------------------
// Bug report in-game (docs/44 Fase 3 §5.1) — "Reportar situação" no HUD. O
// `reportSituation` congela o `GameState` completo (repro), o `buildBattleLog`
// da visão daquele assento e as cartas em jogo, e entrega isso a um SINK
// injetável (`setBugReportSink`, feito no boot do servidor — grava um
// `SimulatorBugReport` + dispara o `repository_dispatch`). `null` (default nos
// testes de motor) = só loga um `console.warn` estruturado e devolve o
// `shortCode` gerado, sem persistir.
// ---------------------------------------------------------------------------

/** Payload cru de um bug report, montado por `reportSituation` e entregue ao sink. */
export interface BugReportDraft {
  /** "BUG-XXXXXX" (Crockford base32, sem I/L/O/U) — o candidato gerado aqui. */
  shortCode: string;
  matchId: string;
  reporterId: string;
  seat: PlayerId;
  note?: string;
  engineVersion: string;
  /** `GameState` REAL (server-side, não redigido) — repro completo. */
  gameState: GameState;
  battleLog: BattleLogEntry[];
  lastAction: PlayerAction | null;
  /** codes únicos em battleArea + baseSection dos dois lados, ordenados. */
  cardsInvolved: string[];
  createdAt: number;
}

/**
 * Persiste o bug report. Recebe o `shortCode` candidato em `draft.shortCode` e
 * DEVOLVE o `shortCode` de fato gravado — o sink pode ter que regerar em caso
 * de colisão com o índice único.
 */
export type BugReportSink = (draft: BugReportDraft) => Promise<{ shortCode: string }>;

let bugReportSink: BugReportSink | null = null;

/** Chamado 1× no boot do servidor. `null` desliga a persistência (default = testes de motor). */
export function setBugReportSink(sink: BugReportSink | null): void {
  bugReportSink = sink;
}

/** Crockford base32 — dígitos + A-Z sem I, L, O, U (ambíguos quando alguém lê/digita o código). */
const BUG_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** `BUG-` + 6 chars base32 aleatórios (ex.: "BUG-A1B2C3"). */
export function generateBugShortCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let code = "";
  for (const byte of bytes) {
    code += BUG_CODE_ALPHABET[byte & 31];
  }
  return `BUG-${code}`;
}

export function collectCardsInvolved(state: GameState): string[] {
  const codes = new Set<string>();
  for (const player of ["A", "B"] as PlayerId[]) {
    for (const zone of [state.players[player].battleArea, state.players[player].baseSection]) {
      for (const card of zone) codes.add(card.def.code);
    }
  }
  return [...codes].sort();
}

/**
 * Captura um bug report da partida (docs/44 Fase 3 §5.1). Só um dos assentos
 * pode reportar (espectador/estranho → 403). Congela o estado + battleLog +
 * cartas em jogo e entrega ao sink; devolve o `shortCode` que o jogador
 * acompanha. Sem sink injetado, só loga e devolve o código gerado.
 */
export async function reportSituation(matchId: string, userId: string, note?: string): Promise<{ shortCode: string }> {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);

  const trimmedNote = note?.trim();
  const draft: BugReportDraft = {
    shortCode: generateBugShortCode(),
    matchId,
    reporterId: userId,
    seat,
    note: trimmedNote ? trimmedNote : undefined,
    engineVersion: match.state.engineVersion ?? "dev",
    gameState: match.state,
    battleLog: buildBattleLog(viewStateFor(match.state, seat)),
    lastAction: match.lastAction ?? null,
    cardsInvolved: collectCardsInvolved(match.state),
    createdAt: Date.now(),
  };

  console.warn(
    `[SIMULADOR][BUG-REPORT ${draft.shortCode}] match=${matchId} seat=${seat} turn=${match.state.turnNumber} ` +
      `engine=${draft.engineVersion} note=${JSON.stringify(draft.note ?? "")}`,
  );

  if (!bugReportSink) return { shortCode: draft.shortCode };
  return bugReportSink(draft);
}

// ---------------------------------------------------------------------------
// Turno do bot (docs/44 Fase 2 §10.2) — modo treino solo. Quando a vez fica
// com um assento marcado como `bot`, o `matchStore` NÃO roda a policy inline:
// entrega um pedido a um SINK injetável (`setBotTurnSink`, ligado no boot do
// servidor — grava um `SimulatorBotTurn` `pending`). O worker dedicado
// (`services/sim-bot/`) faz polling, roda a heurística e aplica cada ação de
// volta pela API autoritativa (`POST /matches/:id/actions`). `null` (default nos
// testes de motor) = no-op.
// ---------------------------------------------------------------------------

export interface BotTurnRequest {
  matchId: string;
  seat: PlayerId;
  level: HeuristicLevel | "dificil" | "zero_system";
}

export type BotTurnSink = (req: BotTurnRequest) => void;

let botTurnSink: BotTurnSink | null = null;

/** Chamado 1× no boot do servidor. `null` desliga o enfileiramento (default = testes de motor). */
export function setBotTurnSink(sink: BotTurnSink | null): void {
  botTurnSink = sink;
}

/** Qual assento (se algum) desta partida é controlado pelo bot. */
export function botSeatFor(match: MatchRecord): PlayerId | undefined {
  for (const seat of ["A", "B"] as PlayerId[]) {
    if (match.seats[seat]?.bot) return seat;
  }
  return undefined;
}

/**
 * Se a vez está com o assento do bot (e não é fim de jogo nem decisão do
 * humano), entrega um pedido ao sink. Idempotência real fica no sink (ele só
 * insere um `SimulatorBotTurn` se já não houver um `pending`/`processing` pra
 * essa partida) — aqui a gente só evita chamar quando obviamente não é a vez
 * do bot. Chamado de `armTurnTimer`, o único ponto por onde toda mutação de
 * `match.state` passa.
 */
function maybeEnqueueBotTurn(match: MatchRecord): void {
  if (!botTurnSink) return;
  if (match.state.gameOver) return;
  const botSeat = botSeatFor(match);
  if (!botSeat) return;
  const bot = match.seats[botSeat]?.bot;
  if (!bot) return;
  if (decisionOwner(match.state) !== botSeat) return;
  try {
    botTurnSink({ matchId: match.id, seat: botSeat, level: bot.level });
  } catch (err) {
    console.warn(`[SIMULADOR] botTurnSink falhou pra ${match.id}:`, err instanceof Error ? err.message : err);
  }
}

/** Partida ainda não terminada onde esse usuário já ocupa um assento, se alguma — usado pra "reconectar" direto em vez de enfileirar de novo. */
export function activeMatchForUser(userId: string): { match: MatchRecord; seat: PlayerId } | undefined {
  for (const match of matches.values()) {
    if (match.state.gameOver) continue;
    const seat = seatFor(match, userId);
    if (seat) return { match, seat };
  }
  return undefined;
}

/**
 * W.O. por abandono (decisão do Willen: nunca automático — só destrava um
 * botão pro oponente clicar). Só aceita se o assento oposto está sem
 * nenhum sinal de vida (ping ou ação) há pelo menos `ABANDON_THRESHOLD_MS`.
 */
export function claimAbandonWin(matchId: string, userId: string): MatchRecord {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);
  if (match.state.gameOver) throw new MatchError("A partida já terminou.", 409);

  const opponentSeat: PlayerId = seat === "A" ? "B" : "A";
  if (!match.seats[opponentSeat]) throw new MatchError("O oponente nunca chegou a entrar nesta partida.", 409);

  const opponentLastSeen = match.lastSeenAt[opponentSeat];
  const idleMs = opponentLastSeen ? Date.now() - opponentLastSeen : Number.POSITIVE_INFINITY;
  if (idleMs < ABANDON_THRESHOLD_MS) {
    const remainingSeconds = Math.ceil((ABANDON_THRESHOLD_MS - idleMs) / 1000);
    throw new MatchError(`Ainda não dá pra declarar W.O. — faltam ${remainingSeconds}s de inatividade do oponente.`, 409);
  }

  match.state = applyEvents(match.state, [{ type: "GAME_OVER", winner: seat, reason: "abandonment" }]);
  match.updatedAt = Date.now();
  match.version += 1;
  handleGameOverTransition(match, seat, "abandonment");
  persist(match);
  notify(match);
  return match;
}

/**
 * Desistência imediata ("Sair da partida"): o próprio jogador encerra o duelo
 * e concede a vitória ao oponente por abandono. Diferente de `claimAbandonWin`
 * (que exige 3min de inatividade do OUTRO lado) — aqui não há espera nem
 * checagem de turno/prioridade. Se a partida já acabou, é no-op (sair vira só
 * navegação). Se o oponente nunca entrou, não há pra quem conceder — a partida
 * é descartada (nunca começou de verdade) e o chamador só navega embora.
 */
export function resignMatch(matchId: string, userId: string): MatchRecord {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);
  if (match.state.gameOver && match.matchStatus === "FINISHED") return match;

  const opponentSeat: PlayerId = seat === "A" ? "B" : "A";
  clearSideboardTimer(matchId);
  clearTurnTimer(matchId);
  match.turnDeadlineAt = null;
  match.sideboardDeadlineAt = null;

  if (!match.seats[opponentSeat]) {
    // Sem oponente pra conceder a vitória — a partida nunca começou de verdade.
    // Descarta em vez de deixar um zumbi que `activeMatchForUser` reconecta pra
    // sempre (era isso que fazia "entrar no simulador" cair na partida velha).
    // Ainda seta GAME_OVER no `state` antes de descartar pra o registro devolvido
    // ficar consistente com as irmãs (`claimAbandonWin`/`onTurnTimeout`): quem
    // consome o retorno nunca vê um tabuleiro "vivo" de uma partida que já não existe.
    match.state = applyEvents(match.state, [{ type: "GAME_OVER", winner: opponentSeat, reason: "resignation" }]);
    match.matchStatus = "FINISHED";
    logGameOverOnce(match);
    deleteMatch(matchId);
    return match;
  }

  match.state = applyEvents(match.state, [{ type: "GAME_OVER", winner: opponentSeat, reason: "resignation" }]);
  match.matchStatus = "FINISHED";
  if (match.format === "bo3") {
    match.bo3Score[opponentSeat] = 2;
  }
  match.updatedAt = Date.now();
  match.version += 1;
  persist(match);
  notify(match);
  return match;
}

// ---------------------------------------------------------------------------
// Fila de matchmaking ("Simulador Beta") — decisão do Willen em 2026-08-30:
// 1 botão só, sem escolher adversário/assento manualmente; cada jogador
// escolhe o próprio deck (ST01/ST02, qualquer combinação, incluindo o mesmo
// deck dos 2 lados); ao ter 2 na fila, pareia os 2 primeiros (FIFO) e cria a
// partida sozinho. Aberta a qualquer usuário logado (não mais só
// admin/hoster).
// ---------------------------------------------------------------------------

export interface QueueJoinInput {
  userId: string;
  displayName: string;
  /** rótulo do deck escolhido (ex. "ST01") — só exibição, ver `MatchRecord.deckKeys` */
  deckKey: string;
  deckList: DeckList;
  mode?: "casual" | "ranked" | "training";
}

export interface QueueStatus {
  queued: boolean;
  matched: boolean;
  matchId?: string;
  seat?: PlayerId;
}

interface QueueEntry extends QueueJoinInput {
  queuedAt: number;
}

const queue: QueueEntry[] = [];
/** resultado de pareamento à espera do jogador que não foi quem disparou o match nesta chamada (ver `joinQueue`) — lido via polling em `queueStatusFor`. */
const pendingMatches = new Map<string, QueueStatus>();

const queueMode = (entry: QueueEntry) => entry.mode ?? "casual";

/** primeiro par da fila com o mesmo modo e contas diferentes (tira os dois da fila); `null` se não houver */
function nextQueuePair(): [QueueEntry, QueueEntry] | null {
  for (let i = 0; i < queue.length; i += 1) {
    for (let j = i + 1; j < queue.length; j += 1) {
      // a mesma conta não entra 2x (joinQueue atualiza a entrada), mas por garantia não forma partida consigo mesma
      if (queueMode(queue[i]) !== queueMode(queue[j]) || queue[i].userId === queue[j].userId) continue;
      const second = queue.splice(j, 1)[0];
      const first = queue.splice(i, 1)[0];
      return [first, second];
    }
  }
  return null;
}

/** Idempotente: chamar de novo com o mesmo usuário só atualiza o deck escolhido, nunca duplica a entrada. Se o usuário já está numa partida ativa (reconexão), devolve ela direto em vez de enfileirar de novo. */
export function joinQueue(input: QueueJoinInput): QueueStatus {
  sweepStaleMatches();
  const alreadyPlaying = activeMatchForUser(input.userId);
  if (alreadyPlaying) {
    return { queued: false, matched: true, matchId: alreadyPlaying.match.id, seat: alreadyPlaying.seat };
  }

  pendingMatches.delete(input.userId);

  const existing = queue.find((entry) => entry.userId === input.userId);
  if (existing) {
    existing.deckKey = input.deckKey;
    existing.deckList = input.deckList;
    if (input.mode) existing.mode = input.mode;
  } else {
    queue.push({ ...input, queuedAt: Date.now() });
  }

  // Pareia só dentro do mesmo modo (casual com casual, ranqueada com ranqueada), na ordem de chegada.
  for (;;) {
    const pair = nextQueuePair();
    if (!pair) break;
    const [first, second] = pair;

    const match = createMatch({
      deckA: first.deckList,
      deckB: second.deckList,
      firstPlayer: Math.random() < 0.5 ? "A" : "B",
      mode: first.mode ?? "casual",
    });
    match.deckKeys = { A: first.deckKey, B: second.deckKey };
    joinMatch(match.id, "A", { userId: first.userId, displayName: first.displayName });
    joinMatch(match.id, "B", { userId: second.userId, displayName: second.displayName });

    pendingMatches.set(first.userId, { queued: false, matched: true, matchId: match.id, seat: "A" });
    pendingMatches.set(second.userId, { queued: false, matched: true, matchId: match.id, seat: "B" });
  }

  return queueStatusFor(input.userId);
}

export function queueStatusFor(userId: string): QueueStatus {
  const pending = pendingMatches.get(userId);
  if (pending?.matchId) {
    // O `pendingMatches` é só o sinal one-shot "você foi pareado, vá pra essa
    // partida" (lido no polling). Ele NÃO é limpo quando a partida termina ou
    // é descartada, então precisa validar aqui: se a partida sumiu ou já
    // acabou (fim de jogo / abandono), o pareamento está consumido — descarta
    // e cai no fluxo normal, senão o jogador reentra sempre na partida velha.
    const match = matches.get(pending.matchId);
    if (match && !match.state.gameOver) return pending;
    pendingMatches.delete(userId);
  }
  const alreadyPlaying = activeMatchForUser(userId);
  if (alreadyPlaying) return { queued: false, matched: true, matchId: alreadyPlaying.match.id, seat: alreadyPlaying.seat };
  return { queued: queue.some((entry) => entry.userId === userId), matched: false };
}

/**
 * Posição 1-based na fila (0 = não está na fila) + há quanto tempo espera, em
 * segundos. Só exibição — usado pela camada Socket.io pra montar
 * `queue:status { position, waitTimeSec }` (docs/39 §2.2).
 */
export function queuePositionFor(userId: string): { position: number; waitTimeSec: number } {
  const entry = queue.find((e) => e.userId === userId);
  if (!entry) return { position: 0, waitTimeSec: 0 };
  // posição dentro da fila do mesmo modo (casual e ranqueada não se misturam)
  const sameMode = queue.filter((e) => queueMode(e) === queueMode(entry));
  return { position: sameMode.indexOf(entry) + 1, waitTimeSec: Math.floor((Date.now() - entry.queuedAt) / 1000) };
}

export function leaveQueue(userId: string): void {
  const index = queue.findIndex((entry) => entry.userId === userId);
  if (index !== -1) queue.splice(index, 1);
  pendingMatches.delete(userId);
}

// ---------------------------------------------------------------------------
// Timer de turno — 1 setTimeout por partida, sempre reagendado a cada ação
// real (nunca 2 timers vivos pra mesma partida ao mesmo tempo).
// ---------------------------------------------------------------------------

/** Quem precisa agir agora, se algum — `null` quando o passo é transitório (resolvido sozinho por `applyPlayerAction`) ou não há decisão pendente. */
/** exportado só pra teste — quem precisa agir agora (`null` se o passo é transitório). */
export function decisionOwner(state: GameState): PlayerId | null {
  if (state.gameOver) return null;
  // Decisão interativa pendente (docs/19, Sessão 2) tem prioridade sobre
  // qualquer passo — é a vez DAQUELE jogador resolver (Burst / ordem de gatilhos).
  for (const p of ["A", "B"] as PlayerId[]) {
    if (state.pendingDecision[p]) return p;
  }
  if (state.combat) {
    if (state.combat.step === "block") return state.combat.defendingPlayer;
    if (state.combat.step === "action") return state.combat.actionPriority;
    return null; // attack/damage/battleEnd são passos automáticos, nunca ficam "parados" esperando decisão
  }
  // Action Step da End Phase (mesma mecânica do Action Step de combate, ver
  // phases.ts/beginEndPhaseActionStep) — quem tem `endPhaseAction.priority`
  // precisa agir (jogar Command 【Action】 ou passar) antes do turno realmente terminar.
  if (state.endPhaseAction) return state.endPhaseAction.priority;
  if (state.phase === "main") return state.activePlayer;
  return null;
}

type AbilityQueueItem = Extract<NonNullable<GameState["pendingDecision"]["A"]>, { kind: "abilityResolution" }>["queue"][number];

/** a escolha mínima que o `resolveAbility` aceita pras decisões mandatórias (mesmas regras de validação de lá) */
function defaultChoiceIds(q: AbilityQueueItem): string[] {
  if (q.handDiscard) return q.handDiscard.legalHandIds.slice(0, q.handDiscard.n);
  if (q.deckReorder) return q.deckReorder.topCards.slice(0, q.deckReorder.slots.length).map((c) => c.instanceId);
  // (enumChoice sempre vem com opções — `spawnTokenChoice`/`moveTopCardToChosenPosition` montam a lista)
  if (q.enumChoice) return q.enumChoice.options.slice(0, 1).map((o) => o.value);
  return [];
}

/** A ação que o timer executa sozinho quando estoura, pro passo atual — sempre a opção "não fazer nada de especial" de cada passo. */
/** exportado só pra teste — a ação-padrão que o timer executa pro passo atual. */
export function defaultActionFor(state: GameState): PlayerAction {
  // Decisão interativa pendente: a opção "não fazer nada de especial" é
  // recusar o Burst / manter a ordem de gatilhos como está.
  for (const p of ["A", "B"] as PlayerId[]) {
    const pending = state.pendingDecision[p];
    if (pending?.kind === "burst") return { kind: "resolveBurstDecision", activate: false };
    if (pending?.kind === "triggerOrder") {
      return { kind: "resolveTriggerOrder", orderedSpecIds: pending.triggers.map((t) => t.specId) };
    }
    if (pending?.kind === "abilityResolution") {
      // AFK durante a resolução de habilidade (When Paired / Attack / …): pula os
      // optativos e resolve os mandatórios sem alvo (o motor trata `targetIds: []`
      // como "nada acontece"). Descarte / reordenação / escolha de opção não têm o
      // caminho "nada acontece" — o `resolveAbility` exige a escolha exata.
      return {
        kind: "resolveAbility",
        resolutions: pending.queue.map((q) => ({ specId: q.specId, activate: !q.optional, targetIds: defaultChoiceIds(q) })),
      };
    }
    if (pending?.kind === "mulligan") {
      // AFK no Mulligan de início de partida: fica com a mão comprada.
      return { kind: "resolveMulligan", keep: true };
    }
    if (pending?.kind === "zoneOverflow") {
      // AFK com Battle Area acima do limite (V2, docs/27): manda a 1ª da
      // lista pro trash — qualquer escolha é legal, só precisa de alguma.
      return { kind: "resolveZoneOverflow", instanceId: pending.legalTargets[0] };
    }
  }
  if (state.combat?.step === "block") return { kind: "skipBlock" };
  if (state.combat?.step === "action") return { kind: "passAction" };
  if (state.endPhaseAction) return { kind: "passEndPhaseAction" };
  return { kind: "finishTurn" };
}

function clearTurnTimer(matchId: string): void {
  const handle = turnTimeouts.get(matchId);
  if (handle) {
    clearTimeout(handle);
    turnTimeouts.delete(matchId);
  }
}

/**
 * Auto-pass inteligente do Action Step (docs/19, Sessão 2, tarefa 4): se o
 * jogador com prioridade num Action Step (combate OU fim de turno) ligou
 * `autoPassActionStep` e não tem nenhuma jogada 【Action】 real, passa na
 * hora — sem cobrar o timer do Action Step. O bot segue a MESMA regra
 * (sempre com auto-pass ligado): só é passado aqui quando não tem jogada;
 * se tiver, a vez fica com ele e a policy decide jogar ou passar
 * (`maybeEnqueueBotTurn`), como um jogador real. Loop limitado: cada passe ou vira a
 * prioridade uma vez ou encerra o step, então converge em poucas iterações
 * (e para assim que o outro lado não tem auto-pass ligado, ou surge uma
 * decisão de Burst, ou o step termina).
 */
function settleAutoPasses(match: MatchRecord): void {
  for (let i = 0; i < 6; i++) {
    if (match.state.gameOver) return;
    const owner = decisionOwner(match.state);
    if (!owner) return;

    const inCombatActionStep = match.state.combat?.step === "action";
    const inEndPhaseActionStep = match.state.endPhaseAction != null;
    if (!inCombatActionStep && !inEndPhaseActionStep) return;
    const isBot = Boolean(match.seats[owner]?.bot);
    if (!isBot && !match.seats[owner]?.autoPassActionStep) return;
    if (playerHasActionStepPlay(match.state, owner, ALL_EFFECT_SPECS)) return;

    const pass: PlayerAction = inCombatActionStep ? { kind: "passAction" } : { kind: "passEndPhaseAction" };
    try {
      match.state = applyPlayerAction(match.state, owner, pass, ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
      match.actionHistory.push(pass);
      match.version += 1;
      match.updatedAt = Date.now();
    } catch {
      return;
    }
  }
}

/** Cancela e reagenda o timer de turno pro estado atual da partida — chamar depois de QUALQUER mutação de `match.state`. */
function armTurnTimer(match: MatchRecord): void {
  settleAutoPasses(match);
  refreshScene(match);
  maybeEnqueueBotTurn(match);
  clearTurnTimer(match.id);

  if (match.state.gameOver || match.matchStatus === "SIDEBOARDING" || !match.seats.A || !match.seats.B || !decisionOwner(match.state)) {
    match.turnDeadlineAt = null;
    return;
  }

  // o prazo começa quando a cena termina na tela: ninguém perde tempo de decisão assistindo
  const durationMs = decisionDurationMs(match.state) + sceneWaitMs(match);
  const deadline = Date.now() + durationMs;
  match.turnDeadlineAt = deadline;
  const handle = setTimeout(() => onTurnTimeout(match.id, deadline), durationMs);
  turnTimeouts.set(match.id, handle);
}

// ---------------------------------------------------------------------------
// Cena (spec simulador-cadencia-de-mesa, P0). O motor é instantâneo; a tela toca cada coisa no seu tempo. O servidor
// conta quanto a cena de cada lote dura (a mesma tabela da tela, `scene/sceneTiming.ts`) e guarda o fim dela: o bot
// só age depois, e o prazo de decisão começa ali. Desligado por padrão — o `server/index.ts` liga no boot (testes e
// ferramentas que usam o store direto continuam instantâneos); `SIM_SCENE_PACING=off` mantém desligado em produção.
// ---------------------------------------------------------------------------

let scenePacingEnabled = false;

export function setScenePacingEnabled(enabled: boolean): void {
  scenePacingEnabled = enabled;
}

function isSetupState(state: GameState): boolean {
  return PLAYER_IDS.some((p) => state.pendingDecision[p]?.kind === "mulligan");
}

function sceneCursorFor(state: GameState, pendingAttack: PendingAttack | null): SceneCursor {
  return {
    seq: state.eventLog.length,
    phase: state.phase,
    resourceIds: PLAYER_IDS.flatMap((p) => state.players[p].resourceArea.map((c) => c.instanceId)),
    pendingAttack: state.combat ? pendingAttack : null,
    resolvingCommand: resolvingCommandIn(state),
    fromSetup: isSetupState(state),
  };
}

/** nível da carta pelo id, em qualquer zona (o pouso da Unit pesada dura mais na tela) */
function levelInState(state: GameState, instanceId: string): number | undefined {
  for (const p of PLAYER_IDS) {
    const player = state.players[p];
    for (const zone of [player.battleArea, player.hand, player.baseSection, player.trash] as const) {
      const card = zone.find((c) => c.instanceId === instanceId);
      if (card) return card.def.level;
    }
  }
  return undefined;
}

/** a tela toca as cenas em fila: uma nova começa quando a anterior acabar */
function extendScene(match: MatchRecord, durationMs: number): void {
  if (durationMs <= 0) return;
  match.sceneEndsAt = Math.max(Date.now(), match.sceneEndsAt ?? 0) + durationMs;
}

function matchScenePace(match: MatchRecord): ScenePace {
  return slowestPace(PLAYER_IDS.map((p) => match.seats[p]).filter((s) => s && !s.bot).map((s) => s?.scenePace));
}

function matchSceneSpeed(match: MatchRecord): number {
  return slowestSpeed(PLAYER_IDS.map((p) => match.seats[p]).filter((s) => s && !s.bot).map((s) => s?.sceneSpeed));
}

/** conta a cena dos eventos novos desde a última conta (idempotente: sem eventos novos, nada muda) */
function refreshScene(match: MatchRecord): void {
  const state = match.state;
  // P1: com os dois assentos ocupados, as duas telas tocam a abertura antes da 1ª decisão de Mulligan
  if (scenePacingEnabled && !match.sceneOpeningCounted && isSetupState(state) && match.seats.A && match.seats.B) {
    match.sceneOpeningCounted = true;
    const pace = matchScenePace(match);
    if (pace !== "classic") extendScene(match, scaleScene(openingIntroMs(), pace, matchSceneSpeed(match)));
  }
  const cursor = match.sceneCursor;
  if (cursor && cursor.seq === state.eventLog.length) return;
  // 1ª conta (partida nova, re-hidratada, ou jogo novo do Bo3 com log zerado): só marca o ponto de partida
  if (!scenePacingEnabled || !cursor || cursor.seq > state.eventLog.length) {
    match.sceneCursor = sceneCursorFor(state, null);
    return;
  }
  const events = state.eventLog.slice(cursor.seq);
  const pace = matchScenePace(match);
  const speed = matchSceneSpeed(match);
  const { durationMs, pendingAttack } = sceneDurationMs({
    events,
    pendingAttack: cursor.pendingAttack,
    resolvingCommand: cursor.resolvingCommand,
    phase: cursor.phase,
    resourceIds: new Set(cursor.resourceIds),
    fromSetup: cursor.fromSetup,
    endsWithBurstDecision: PLAYER_IDS.some((p) => state.pendingDecision[p]?.kind === "burst"),
    endsWithDeployChoice: PLAYER_IDS.some((p) => {
      const decision = state.pendingDecision[p];
      return Boolean(decision && decision.kind !== "burst" && hasOwnDeploy(events, p));
    }),
    pace,
    levelOf: (id) => levelInState(state, id),
    speed,
  });
  extendScene(match, durationMs);
  // P1: a preparação tem coreografia própria — a troca de mão (vista pelos dois) e, quando os dois decidiram,
  // escudos, EX Base/Resource e os banners do turno 1
  if (cursor.fromSetup && pace !== "classic") {
    extendScene(match, scaleScene(mulliganRedraws(events).length * mulliganRedrawMs(), pace, speed));
    if (!isSetupState(state)) extendScene(match, scaleScene(setupFinishMs(), pace, speed));
  }
  match.sceneCursor = sceneCursorFor(state, pendingAttack);
}

function sceneWaitMs(match: MatchRecord): number {
  return match.sceneEndsAt ? Math.max(0, match.sceneEndsAt - Date.now()) : 0;
}

/** quanto falta para a cena em andamento terminar na tela (0 = nada) — o bot espera isso antes de pensar */
export function sceneWaitMsFor(matchId: string): number {
  const match = matches.get(matchId);
  return match ? sceneWaitMs(match) : 0;
}

function onTurnTimeout(matchId: string, expectedDeadline: number): void {
  turnTimeouts.delete(matchId);
  sweepStaleMatches();
  const match = matches.get(matchId);
  if (!match) return;
  // a partida já mudou de estado (ação real, ou já tinha sido reagendada) desde que este timeout foi criado — não faz nada, quem reagendou já cuidou.
  if (match.turnDeadlineAt !== expectedDeadline) return;
  if (match.state.gameOver || match.matchStatus === "SIDEBOARDING") return;

  const actingPlayer = decisionOwner(match.state);
  if (actingPlayer) {
    // AFK prolongado: se quem precisa decidir não dá sinal de vida (ping ou
    // ação) há `AUTO_FORFEIT_MS`, encerra por abandono em vez de jogar sozinho
    // pra sempre. Só quando os 2 assentos estão ocupados (partida de verdade).
    const bothSeated = !!match.seats.A && !!match.seats.B;
    const lastSeen = match.lastSeenAt[actingPlayer];
    const idleMs = lastSeen ? Date.now() - lastSeen : Number.POSITIVE_INFINITY;
    if (bothSeated && idleMs >= AUTO_FORFEIT_MS) {
      const opponentSeat: PlayerId = actingPlayer === "A" ? "B" : "A";
      match.state = applyEvents(match.state, [{ type: "GAME_OVER", winner: opponentSeat, reason: "abandonment" }]);
      match.updatedAt = Date.now();
      match.version += 1;
      clearTurnTimer(match.id);
      match.turnDeadlineAt = null;
      handleGameOverTransition(match, opponentSeat, "abandonment");
      persist(match);
      notify(match);
      return;
    }

    try {
      const defAction = defaultActionFor(match.state);
      match.state = applyPlayerAction(match.state, actingPlayer, defAction, ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
      match.actionHistory.push(defAction);
      match.updatedAt = Date.now();
      match.version += 1;
      if (match.state.gameOver) {
        handleGameOverTransition(match, match.state.gameOver.winner, match.state.gameOver.reason);
        persist(match);
        notify(match);
        return;
      }
    } catch (err) {
      // a ação-padrão do passo virou ilegal (não deveria acontecer) — não trava o relógio, só rearma abaixo;
      // o log é o que deixa achar o caso: sem ele a partida ficava presa em silêncio até o W.O.
      console.warn(`[SIMULADOR] ação-padrão do timeout falhou (partida ${matchId}, decisão de ${actingPlayer})`, err);
    }
  }

  armTurnTimer(match);
  persist(match);
  notify(match);
}

function clearSideboardTimer(matchId: string): void {
  const handle = sideboardTimeouts.get(matchId);
  if (handle) {
    clearTimeout(handle);
    sideboardTimeouts.delete(matchId);
  }
}

function armSideboardTimer(match: MatchRecord, durationMs = 180_000): void {
  clearSideboardTimer(match.id);
  const deadline = Date.now() + durationMs;
  match.sideboardDeadlineAt = deadline;
  const handle = setTimeout(() => onSideboardTimeout(match.id, deadline), durationMs);
  sideboardTimeouts.set(match.id, handle);
}

function onSideboardTimeout(matchId: string, expectedDeadline: number): void {
  sideboardTimeouts.delete(matchId);
  sweepStaleMatches();
  const match = matches.get(matchId);
  if (!match) return;
  if (match.matchStatus !== "SIDEBOARDING") return;
  if (match.sideboardDeadlineAt !== expectedDeadline) return;

  startNextBo3Game(match);
}

function handleGameOverTransition(match: MatchRecord, winner: PlayerId | null, _reason: string): void {
  clearTurnTimer(match.id);
  match.turnDeadlineAt = null;

  if (match.format === "bo3") {
    if (winner) {
      match.bo3Score[winner] = (match.bo3Score[winner] ?? 0) + 1;
    }
    if (match.bo3Score.A >= 2 || match.bo3Score.B >= 2) {
      match.matchStatus = "FINISHED";
    } else {
      match.matchStatus = "SIDEBOARDING";
      match.sideboardConfirmed = { A: false, B: false };
      if (match.seats.A?.bot) match.sideboardConfirmed.A = true;
      if (match.seats.B?.bot) match.sideboardConfirmed.B = true;

      if (match.sideboardConfirmed.A && match.sideboardConfirmed.B) {
        startNextBo3Game(match);
        return;
      }

      armSideboardTimer(match);
    }
  } else {
    match.matchStatus = "FINISHED";
  }
}

export function submitSideboard(
  matchId: string,
  userId: string,
  swaps?: SideboardSwapRequest,
): MatchRecord {
  const match = requireMatch(matchId);
  const seat = seatFor(match, userId);
  if (!seat) throw new MatchError("Esse usuário não é jogador desta partida.", 403);
  if (match.matchStatus !== "SIDEBOARDING") {
    throw new MatchError("A partida não está em fase de sideboard.", 400);
  }

  if (swaps && (swaps.mainOut.length > 0 || swaps.sideIn.length > 0)) {
    const currentSideDeck = match.sideboardDecks?.[seat];
    if (!currentSideDeck) {
      throw new MatchError("Deck com sideboard não registrado para este jogador.", 400);
    }
    const updated = applySideboardSwap(currentSideDeck, swaps);
    if (!match.sideboardDecks) match.sideboardDecks = {};
    match.sideboardDecks[seat] = updated;
    if (!match.deckLists) match.deckLists = {};
    match.deckLists[seat] = {
      main: updated.main,
      resources: updated.resources,
    };
  }

  if (!match.sideboardConfirmed) match.sideboardConfirmed = {};
  match.sideboardConfirmed[seat] = true;
  match.lastSeenAt[seat] = Date.now();
  match.updatedAt = Date.now();
  match.version += 1;

  const oppSeat: PlayerId = seat === "A" ? "B" : "A";
  if (match.seats[oppSeat]?.bot) {
    match.sideboardConfirmed[oppSeat] = true;
  }

  if (match.sideboardConfirmed.A && match.sideboardConfirmed.B) {
    return startNextBo3Game(match);
  }

  persist(match);
  notify(match);
  return match;
}

export function startNextBo3Game(match: MatchRecord, chooserFirstPlayer?: PlayerId): MatchRecord {
  clearSideboardTimer(match.id);

  const prevWinner = match.state.gameOver?.winner;
  const prevLoser: PlayerId = prevWinner === "A" ? "B" : "A";
  const firstPlayer: PlayerId = chooserFirstPlayer ?? prevLoser;

  const deckA = match.deckLists?.A;
  const deckB = match.deckLists?.B;
  if (!deckA || !deckB) {
    throw new MatchError("Decks da partida não encontrados para iniciar próximo jogo Bo3.", 500);
  }

  const seed = Math.floor(Math.random() * 2 ** 31);
  const validateDeckSize = !match.freeDeck;
  const newState = match.skipMulligan
    ? advanceToMainPhase(createGame(deckA, deckB, { seed, firstPlayer, validateDeckSize }))
    : createGame(deckA, deckB, { seed, firstPlayer, interactiveMulligan: true, validateDeckSize });

  match.state = newState;
  match.firstPlayer = firstPlayer;
  // jogo novo do Bo3: a abertura toca de novo nas duas telas
  match.sceneOpeningCounted = false;
  match.currentGameIndex = (match.currentGameIndex ?? 1) + 1;
  match.matchStatus = "PLAYING";
  match.sideboardDeadlineAt = null;
  match.sideboardConfirmed = { A: false, B: false };
  match.version += 1;
  match.updatedAt = Date.now();

  armTurnTimer(match);
  persist(match);
  notify(match);
  return match;
}

/**
 * Assina TODAS as partidas de uma vez (broadcast de rede — ver
 * `GlobalMatchListener`). Chamada 1× no boot pela camada Socket.io (1v1 e
 * Arena 4P). Devolve o cancelador.
 */
export function subscribeAllMatches(listener: GlobalMatchListener): () => void {
  globalMatchListeners.add(listener);
  return () => {
    globalMatchListeners.delete(listener);
  };
}

/** IDs de partida cujo fim de jogo já foi registrado no log — evita repetir a cada `notify`. */
const gameOverLogged = new Set<string>();

/** Códigos das cartas jogadas por cada lado, tirados do log do motor (a jogada só guarda o id da peça, que muda a cada partida). */
export function cardsPlayedIn(state: GameState): Record<PlayerId, string[]> {
  const codeById = new Map<string, string>();
  for (const p of PLAYER_IDS) {
    const pl = state.players[p];
    for (const zone of [pl.deck, pl.hand, pl.shields, pl.battleArea, pl.baseSection, pl.trash, pl.exile]) {
      for (const card of zone) codeById.set(card.instanceId, card.def.code);
    }
  }
  const played: Record<PlayerId, Set<string>> = { A: new Set(), B: new Set() };
  for (const event of state.eventLog) {
    if (event.type !== "CARD_PLAYED") continue;
    const code = codeById.get(event.instanceId);
    if (code) played[event.player].add(code);
  }
  return { A: [...played.A], B: [...played.B] };
}

/**
 * "Toma nota" do vencedor/perdedor e do motivo (pedido do Willen) — um
 * `console.info` estruturado na 1ª vez que a partida aparece encerrada.
 * Também entrega o snapshot da partida para o sink de treino e telemetria analítica (`matchLogSink`).
 * Idempotente.
 */
function logGameOverOnce(match: MatchRecord): void {
  const over = match.state.gameOver;
  if (!over || gameOverLogged.has(match.id)) return;
  // No Bo3, só loga o encerramento definitivo da partida quando matchStatus === "FINISHED"
  if (match.format === "bo3" && match.matchStatus !== "FINISHED") return;
  gameOverLogged.add(match.id);
  const loser: PlayerId | null = over.winner === null ? null : over.winner === "A" ? "B" : "A";
  const winnerLabel =
    over.winner === null ? "null" : `${over.winner}(${match.seats[over.winner]?.displayName ?? "?"})`;
  const loserLabel = loser === null ? "null" : `${loser}(${match.seats[loser]?.displayName ?? "?"})`;
  console.info(
    `[SIMULADOR][GAME-OVER] match=${match.id} winner=${winnerLabel} ` +
      `loser=${loserLabel} reason=${over.reason} turn=${match.state.turnNumber}`,
  );

  if (matchLogSink && !match.loggedAt && !match.freeDeck) {
    match.loggedAt = Date.now();
    const draft: MatchLogDraft = {
      matchId: match.id,
      mode: match.mode ?? "casual",
      deckKeyA: match.deckKeys?.A,
      deckKeyB: match.deckKeys?.B,
      deckA: match.deckLists?.A,
      deckB: match.deckLists?.B,
      playerAId: match.seats.A?.userId,
      playerBId: match.seats.B?.userId,
      firstPlayer: match.firstPlayer,
      cardsPlayed: cardsPlayedIn(match.state),
      winner: over.winner ?? "DRAW",
      winReason: over.reason,
      turns: match.state.turnNumber,
      durationMs: Date.now() - match.createdAt,
      seed: match.state.seed,
      engineVersion: match.state.engineVersion ?? "dev",
      actions: match.actionHistory ?? [],
      createdAt: match.createdAt,
    };
    try {
      void Promise.resolve(matchLogSink(draft)).catch((err) => {
        console.warn(`[SIMULADOR] falha ao gravar log da partida ${match.id}:`, err instanceof Error ? err.message : err);
      });
    } catch (err) {
      console.warn(`[SIMULADOR] falha ao despachar log da partida ${match.id}:`, err instanceof Error ? err.message : err);
    }
  }
}

function notify(match: MatchRecord): void {
  refreshScene(match);
  logGameOverOnce(match);
  if (globalMatchListeners.size === 0) return;
  // os dois assentos recebem toda transmissão, então um marcador por partida basta
  const views = matchViewsForBothPlayers(match, match.broadcastEventSeq);
  // 1ª transmissão (partida nova / servidor reiniciado) sai sem eventos por definição; fora isso é lote grande ou
  // jogo novo do Bo3 — registrado para medir antes de remover o caminho antigo da tela (spec animação pelo log, fase 4)
  if (match.broadcastEventSeq !== undefined && !views.A.eventsSince) {
    console.info(
      `[SIMULADOR][ANIMAÇÃO] transmissão sem eventsSince match=${match.id} de=${match.broadcastEventSeq} até=${match.state.eventLog.length}`,
    );
  }
  match.broadcastEventSeq = match.state.eventLog.length;
  for (const listener of globalMatchListeners) listener(match.id, views, match);
}

export function deleteMatch(matchId: string): void {
  clearTurnTimer(matchId);
  clearSideboardTimer(matchId);
  matches.delete(matchId);
  gameOverLogged.delete(matchId);
  if (persistence) {
    void persistence.remove(matchId).catch((err) => {
      console.warn("[SIMULADOR] falha ao apagar a partida do banco:", matchId, err instanceof Error ? err.message : err);
    });
  }
  // Não deixa `pendingMatches` apontando pra uma partida que não existe mais —
  // senão `queueStatusFor` mandaria o jogador de volta pra ela (agora tem um
  // guard lá também, mas limpar na fonte evita entrada morta na memória).
  for (const [userId, status] of pendingMatches) {
    if (status.matchId === matchId) pendingMatches.delete(userId);
  }
}

/** Só pra teste — evita vazar estado de um `it()` pro outro (o store é module-level, não por-request). */
export function _resetAllMatchesForTests(): void {
  for (const handle of turnTimeouts.values()) clearTimeout(handle);
  turnTimeouts.clear();
  for (const handle of sideboardTimeouts.values()) clearTimeout(handle);
  sideboardTimeouts.clear();
  matches.clear();
  globalMatchListeners.clear();
  queue.length = 0;
  pendingMatches.clear();
  gameOverLogged.clear();
  persistence = null;
  bugReportSink = null;
  botTurnSink = null;
  matchLogSink = null;
  scenePacingEnabled = false;
}
