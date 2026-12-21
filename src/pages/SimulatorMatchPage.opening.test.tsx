// @vitest-environment jsdom
/**
 * Teste de tela da abertura da partida (introStage): moeda → campo → deck → mão → Mulligan → escudos → EX →
 * banners do turno 1 → mesa liberada. Roda a página de verdade, com visões reais do motor (`matchViewFor`) e só o
 * transporte simulado. Protege a extração da máquina de abertura do SimulatorMatchPage (próxima fatia).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SimulatorMatchView } from "@/lib/api";
import { createGame } from "@/modules/simulator/engine/setup";
import { advanceToMainPhase } from "@/modules/simulator/engine/phases";
import { applyPlayerAction, type PlayerAction } from "@/modules/simulator/engine/actions";
import type { GameState, PlayerId } from "@/modules/simulator/engine/types";
import { matchViewFor, type MatchRecord } from "@/modules/simulator/server/matchStore";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "@/modules/simulator/content";
import { buildSt01DeckList } from "@/modules/simulator/fixtures/st01Deck";
import { buildSt02DeckList } from "@/modules/simulator/fixtures/st02Deck";

// ── transporte simulado: a página recebe as visões por `applyIncomingView`, e cada ação do jogador A é aplicada no
//    motor; o assento B (o "bot") responde o Mulligan dele na mesma hora ────────────────────────────────────────────
const transport = vi.hoisted(() => ({
  apply: null as null | ((view: SimulatorMatchView) => void),
  onAction: null as null | ((action: PlayerAction) => Promise<void>),
  sent: [] as PlayerAction[],
}));
vi.mock("@/modules/simulator/network/useMatchTransport", () => ({
  useMatchTransport: ({ applyIncomingView }: { applyIncomingView: (view: SimulatorMatchView) => void }) => {
    transport.apply = applyIncomingView;
    return {
      connState: "live",
      transport: "socket",
      deadReason: null,
      reconnectAttempt: 0,
      lastPingMs: null,
      opponentOnline: true,
      sendAction: async (action: PlayerAction) => {
        transport.sent.push(action);
        await transport.onAction?.(action);
      },
      teardown: () => {},
    };
  },
}));
// áudio é no-op no jsdom: qualquer método, em qualquer encadeamento (`sampleSfx.scope().play(...)`), não faz nada
const silent = vi.hoisted(() => {
  const fn: () => unknown = () => proxy;
  const proxy: unknown = new Proxy(fn, { get: (_t, key) => (key === "then" ? undefined : proxy), apply: () => proxy });
  return proxy;
});
vi.mock("@/modules/simulator/audio/soundEffects", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sfx: silent,
}));
vi.mock("@/modules/simulator/audio/sampleEngine", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sampleSfx: silent,
}));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const stub = new Proxy({} as Record<string, unknown>, {
    get: (_t, key: string) => (key === "listCards" ? async () => [] : async () => ({})),
  });
  return { ...actual, api: stub };
});

import SimulatorMatchPage from "./SimulatorMatchPage";

const opts = { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };

function record(state: GameState): MatchRecord {
  return {
    id: "match-teste",
    state,
    seats: { A: { userId: "u-a", displayName: "Jogador" }, B: { userId: "bot", displayName: "Bot", bot: true } } as unknown as MatchRecord["seats"],
    deckKeys: { A: "ST01", B: "ST02" },
    createdAt: 0,
    updatedAt: 0,
    version: 1,
    turnDeadlineAt: null,
    lastSeenAt: {},
    actionHistory: [],
    mode: "training",
    format: "bo1",
    matchStatus: "PLAYING",
    bo3Score: { A: 0, B: 0 },
    currentGameIndex: 1,
  } as MatchRecord;
}

function act2(rec: MatchRecord, seat: PlayerId, action: PlayerAction) {
  rec.state = applyPlayerAction(rec.state, seat, action, ALL_EFFECT_SPECS, opts.predicateResolver, opts.targetFilterResolver);
  rec.version++;
}

/** o "bot" (B) responde a decisão de Mulligan dele assim que ela aparece */
function botAnswersMulligan(rec: MatchRecord, keep: boolean) {
  if (rec.state.pendingDecision.B?.kind === "mulligan") act2(rec, "B", { kind: "resolveMulligan", keep });
}

const stage = () => document.querySelector("[data-intro-stage]")?.getAttribute("data-intro-stage");

/** avança o relógio em passos (as etapas da abertura são encadeadas por timers) até a etapa esperada */
async function advanceUntil(expected: string, maxMs = 60_000) {
  for (let t = 0; t < maxMs && stage() !== expected; t += 250) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
  }
  expect(stage()).toBe(expected);
}

/** monta a página e entrega a 1ª visão; a mesa só aparece depois do catálogo de artes carregar */
async function mount(rec: MatchRecord) {
  render(<SimulatorMatchPage matchId={rec.id} />);
  act(() => transport.apply!(matchViewFor(rec, "A")));
  for (let i = 0; i < 200 && !stage(); i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
  }
}

// o catálogo de artes importa o módulo de traduções sob demanda: carregado antes, a página monta sem esperar
beforeAll(async () => {
  await import("@/i18n/translatedCardsData");
}, 60_000);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  transport.apply = null;
  transport.onAction = null;
  transport.sent = [];
  localStorage.clear();
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SimulatorMatchPage — abertura da partida (introStage)", { timeout: 60_000 }, () => {
  it("quem começa: moeda → mão → fica com a mão → espera o bot → escudos → EX → banners → mesa liberada", async () => {
    const rec = record(createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 7, firstPlayer: "A", interactiveMulligan: true }));
    transport.onAction = async (action) => {
      const from = rec.state.eventLog.length;
      act2(rec, "A", action);
      botAnswersMulligan(rec, true);
      act(() => transport.apply!(matchViewFor(rec, "A", from)));
    };
    await mount(rec);
    expect(["field-ready", "player-choice"]).toContain(stage());

    await advanceUntil("player-choice");
    await advanceUntil("mulligan-decision");
    // a mão aberta já está na tela e o modal pede a decisão
    fireEvent.click(screen.getByText("Ficar com esta mão"));
    // o bot decidiu na mesma resposta: a preparação fechou, os escudos saem, o EX aparece e o turno 1 é anunciado
    await advanceUntil("complete");
    expect(transport.sent).toEqual([{ kind: "resolveMulligan", keep: true }]);
    expect(rec.state.pendingDecision.A?.kind).not.toBe("mulligan");
    expect(rec.state.players.A.shields.length).toBeGreaterThanOrEqual(6);
  });

  it("Mulligan: trocar a mão passa pela animação da troca antes de seguir", async () => {
    const rec = record(createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 11, firstPlayer: "A", interactiveMulligan: true }));
    transport.onAction = async (action) => {
      const from = rec.state.eventLog.length;
      act2(rec, "A", action);
      botAnswersMulligan(rec, true);
      act(() => transport.apply!(matchViewFor(rec, "A", from)));
    };
    await mount(rec);
    await advanceUntil("mulligan-decision");
    fireEvent.click(screen.getByText("Trocar a mão (Mulligan)"));
    // a etapa da troca começa no clique, antes da resposta do servidor
    expect(stage()).toBe("mulligan-anim");
    await advanceUntil("complete");
    expect(transport.sent).toEqual([{ kind: "resolveMulligan", keep: false }]);
  });

  it("quem joga em 2º: espera o oponente decidir, depois decide a própria mão", async () => {
    const rec = record(createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 5, firstPlayer: "B", interactiveMulligan: true }));
    transport.onAction = async (action) => {
      const from = rec.state.eventLog.length;
      act2(rec, "A", action);
      act(() => transport.apply!(matchViewFor(rec, "A", from)));
    };
    await mount(rec);
    await advanceUntil("mulligan-decision");
    // B (quem começa) ainda não decidiu: a tela de A mostra a espera, sem o modal
    expect(screen.queryByText("Ficar com esta mão")).toBeNull();
    expect(screen.getByTestId("mulligan-wait")).toBeTruthy();

    // o bot decide; a visão nova chega e o modal de A abre
    const from = rec.state.eventLog.length;
    botAnswersMulligan(rec, true);
    act(() => transport.apply!(matchViewFor(rec, "A", from)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    fireEvent.click(screen.getByText("Ficar com esta mão"));
    await advanceUntil("complete");
  });

  it("reconexão no meio da partida (turno 2+): pula a abertura e libera a mesa", async () => {
    let state = advanceToMainPhase(createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 3, firstPlayer: "A" }));
    for (let i = 0; i < 2 && state.turnNumber < 2; i++) {
      state = applyPlayerAction(state, state.activePlayer, { kind: "finishTurn" }, ALL_EFFECT_SPECS, opts.predicateResolver, opts.targetFilterResolver);
      for (let j = 0; j < 6 && state.endPhaseAction; j++) {
        state = applyPlayerAction(state, state.endPhaseAction.priority, { kind: "passEndPhaseAction" }, ALL_EFFECT_SPECS, opts.predicateResolver, opts.targetFilterResolver);
      }
    }
    expect(state.turnNumber).toBeGreaterThanOrEqual(2);
    await mount(record(state));
    await advanceUntil("complete", 5_000);
  });
});
