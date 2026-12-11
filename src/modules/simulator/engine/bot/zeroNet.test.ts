import { afterEach, describe, expect, it } from "vitest";
import { createGame } from "../setup";
import { viewStateFor } from "../viewState";
import { actionOwner, enumerateLegalActions } from "../legalActions";
import { applyPlayerAction } from "../actions";
import { createRng } from "../rng";
import type { GameState } from "../types";
import { buildSt01DeckList } from "../../fixtures/st01Deck";
import { buildSt02DeckList } from "../../fixtures/st02Deck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../../content/index";
import { policyForLevel } from "./levelPolicies";
import { ZERO_NET_SETS, cardSetOf, matchFitsSets } from "./zeroNet";
import { zeroBeliefFor } from "./zeroBelief";
import { loadZeroNet } from "../../../../../services/sim-bot/driveBotTurn.mjs";

const RESOLVERS = { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };

function st01VsSt02(): GameState {
  return createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 7, firstPlayer: "A", interactiveMulligan: true });
}

/** troca a CardDef da 1ª carta da mão de A (cópia rasa do estado — só pra checar o formato) */
function withHandCard(state: GameState, patch: Record<string, unknown>): GameState {
  const [first, ...rest] = state.players.A.hand;
  const hand = [{ ...first, def: { ...first.def, ...patch } }, ...rest];
  return { ...state, players: { ...state.players, A: { ...state.players.A, hand } } };
}

afterEach(() => {
  delete process.env.SIM_ZERO_NET;
});

describe("Zero System: rede só nos sets medidos", () => {
  it("set pelo código da carta", () => {
    expect(cardSetOf("GD01-024")).toBe("GD01");
    expect(cardSetOf("ST01-RESOURCE")).toBe("ST01");
  });

  it("ST01 × ST02 é partida do formato da rede", () => {
    expect(matchFitsSets(st01VsSt02(), ZERO_NET_SETS)).toBe(true);
  });

  it("cartas dos pools medidos (GD02, ST06, GD06, EB01) continuam no formato da rede", () => {
    for (const code of ["GD02-001", "ST06-001", "GD06-001", "EB01-001", "ST14-001"]) {
      expect(matchFitsSets(withHandCard(st01VsSt02(), { code }), ZERO_NET_SETS)).toBe(true);
    }
  });

  it("uma carta de set não medido (ST10, coleção nova) tira a partida do formato", () => {
    expect(matchFitsSets(withHandCard(st01VsSt02(), { code: "ST10-001" }), ZERO_NET_SETS)).toBe(false);
    expect(matchFitsSets(withHandCard(st01VsSt02(), { code: "GD07-001" }), ZERO_NET_SETS)).toBe(false);
  });

  it("Resource e token de outro set não contam", () => {
    const state = st01VsSt02();
    expect(matchFitsSets(withHandCard(state, { code: "ST07-RESOURCE", cardType: "RESOURCE" }), ZERO_NET_SETS)).toBe(true);
    expect(matchFitsSets(withHandCard(state, { code: "T-020", isToken: true }), ZERO_NET_SETS)).toBe(true);
  });
});

describe("Zero System: pesos versionados", () => {
  it("o worker carrega a rede campeã (formato válido para as features de hoje)", () => {
    const zeroNet = loadZeroNet();
    expect(zeroNet).not.toBeNull();
    expect(zeroNet!.net.layers.length).toBeGreaterThan(0);
  });

  it("SIM_ZERO_NET=off desliga a rede (volta ao MCTS sem deploy)", () => {
    process.env.SIM_ZERO_NET = "off";
    expect(loadZeroNet()).toBeNull();
  });

  it.each([
    ["sem crença", false],
    ["com a crença do meta", true],
  ])("zero_system com a rede joga só ações legais (%s)", (_label, withBelief) => {
    let state = st01VsSt02();
    const base = loadZeroNet()!;
    const policies = {
      A: policyForLevel("zero_system", { specs: ALL_EFFECT_SPECS, ...RESOLVERS, zeroNet: withBelief ? { ...base, belief: zeroBeliefFor(state, "A") } : base }),
      B: policyForLevel("zero_system", { specs: ALL_EFFECT_SPECS, ...RESOLVERS, zeroNet: withBelief ? { ...base, belief: zeroBeliefFor(state, "B") } : base }),
    };
    const rng = createRng(3);
    for (let i = 0; i < 30 && !state.gameOver; i++) {
      const owner = actionOwner(state);
      if (!owner) break;
      const legal = enumerateLegalActions(state, owner, ALL_EFFECT_SPECS, RESOLVERS);
      if (legal.length === 0) break;
      const action = policies[owner](viewStateFor(state, owner), legal, rng);
      expect(legal).toContain(action);
      state = applyPlayerAction(state, owner, action, ALL_EFFECT_SPECS, RESOLVERS.predicateResolver, RESOLVERS.targetFilterResolver);
    }
    expect(state.turnNumber).toBeGreaterThan(1);
  }, 60_000);
});
