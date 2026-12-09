import { describe, expect, it } from "vitest";
import { createGame } from "../setup";
import { viewStateFor } from "../viewState";
import { actionOwner, enumerateLegalActions } from "../legalActions";
import { applyPlayerAction } from "../actions";
import { createRng } from "../rng";
import { buildSt01DeckList } from "../../fixtures/st01Deck";
import { buildSt02DeckList } from "../../fixtures/st02Deck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../../content/index";
import { FEATURE_SIZE, extractFeatures } from "./features";
import { makeCardVocab } from "./cardVocab";
import { chooseAction as heuristicChoose } from "./heuristicPolicy";
import { deriveRng } from "./evaluation";
import { predictValue, validateValueNet, type ValueNet } from "./valueNet";
import { chooseByValue, valuePolicy } from "./valuePolicy";

const RESOLVERS = { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };
const VOCAB = makeCardVocab(ALL_EFFECT_SPECS);

/** rede linear de 1 camada: valor = tanh(soma(w_i * x_i) + b) */
function linearNet(weights: (i: number) => number, b = 0): ValueNet {
  return { featureSize: FEATURE_SIZE, layers: [{ inSize: FEATURE_SIZE, outSize: 1, act: "tanh", w: Array.from({ length: FEATURE_SIZE }, (_, i) => weights(i)), b: [b] }] };
}

function midGame(steps = 30) {
  let state = createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 11, firstPlayer: "A", interactiveMulligan: true });
  for (let i = 0; i < steps && !state.gameOver; i++) {
    const owner = actionOwner(state);
    if (!owner) break;
    const legal = enumerateLegalActions(state, owner, ALL_EFFECT_SPECS, RESOLVERS);
    if (legal.length === 0) break;
    state = applyPlayerAction(state, owner, legal[legal.length - 1], ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
  }
  return state;
}

describe("valueNet", () => {
  it("forward de MLP de 2 camadas bate com a conta à mão", () => {
    const net: ValueNet = {
      featureSize: 2,
      layers: [
        { inSize: 2, outSize: 2, act: "relu", w: [1, -1, 2, 1], b: [0, 0.5] },
        { inSize: 2, outSize: 1, act: "linear", w: [0.5, -1], b: [0.1] },
      ],
    };
    // h = relu([1*1 + 2*3, -1*1 + 1*3 + 0.5]) = [7, 2.5]; y = 0.5*7 - 2.5 + 0.1
    expect(predictValue(net, [1, 3])).toBeCloseTo(1.1, 5);
  });

  it("recusa rede de outro layout de features ou com saída errada", () => {
    expect(() => validateValueNet(linearNet(() => 0), FEATURE_SIZE + 1)).toThrow(/features/);
    const bad: ValueNet = { featureSize: 2, layers: [{ inSize: 2, outSize: 2, act: "relu", w: [0, 0, 0, 0], b: [0, 0] }] };
    expect(() => validateValueNet(bad, 2)).toThrow(/saída/);
  });
});

describe("valuePolicy", () => {
  it("rede neutra (valor constante) joga exatamente a âncora da heurística", () => {
    const state = midGame();
    const owner = actionOwner(state)!;
    const legal = enumerateLegalActions(state, owner, ALL_EFFECT_SPECS, RESOLVERS);
    const view = viewStateFor(state, owner);
    const opts = { net: linearNet(() => 0), vocab: VOCAB, specs: ALL_EFFECT_SPECS, ...RESOLVERS };
    const chosen = chooseByValue(view, legal, createRng(3), opts);
    const anchor = heuristicChoose(view, legal, deriveRng(createRng(3)), "normal");
    expect(chosen).toEqual(anchor);
  });

  it("joga uma partida inteira sem erro e lê a visão do próprio assento", () => {
    const net = linearNet((i) => (i % 7 === 0 ? 0.05 : 0));
    const policy = valuePolicy({ net, vocab: VOCAB, specs: ALL_EFFECT_SPECS, ...RESOLVERS, margin: 0 });
    let state = createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 5, firstPlayer: "A", interactiveMulligan: true });
    const rng = createRng(9);
    for (let i = 0; i < 3000 && !state.gameOver; i++) {
      const owner = actionOwner(state);
      if (!owner) break;
      const legal = enumerateLegalActions(state, owner, ALL_EFFECT_SPECS, RESOLVERS);
      if (legal.length === 0) break;
      const view = viewStateFor(state, owner);
      expect(extractFeatures(view, owner, VOCAB)).toHaveLength(FEATURE_SIZE);
      state = applyPlayerAction(state, owner, policy(view, legal, rng), ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
    }
    expect(state.turnNumber).toBeGreaterThan(2);
  }, 60_000);
});
