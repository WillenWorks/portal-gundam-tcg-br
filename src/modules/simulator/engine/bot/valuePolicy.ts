import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "../effectSpec";
import type { LegalAction } from "../legalActions";
import type { Rng } from "../rng";
import type { SelfPlayPolicy } from "../selfPlay";
import type { ViewGameState } from "../viewState";
import { viewStateFor } from "../viewState";
import { applyForEval, deriveRng, determinize } from "./evaluation";
import { FEATURE_SIZE, extractFeatures, type CardVocabFn } from "./features";
import { chooseAction as heuristicChoose } from "./heuristicPolicy";
import { predictValue, validateValueNet, type ValueNet } from "./valueNet";

/**
 * Policy guiada pela rede de valor (onda de treino Zero System): para cada ação legal, aplica a ação num estado
 * determinizado a partir da VIEW (mesma postura honesta do MCTS: a mão do oponente é palpite) e avalia a posição
 * resultante pela rede, lida da visão do próprio assento. Escolhe a melhor; a jogada da heurística (âncora) só perde
 * se outra a superar por `margin` — o ruído da rede não faz o bot trocar uma jogada boa por outra igual.
 *
 * Custo: 1 aplicação + 1 forward da MLP por ação, em vez das partidas inteiras simuladas pelo MCTS.
 */
export interface ValuePolicyOptions {
  net: ValueNet;
  vocab: CardVocabFn;
  specs: EffectSpec[];
  predicateResolver?: PredicateResolver;
  targetFilterResolver?: TargetFilterResolver;
  /** vantagem mínima sobre a âncora pra trocar de jogada — default 0.15 (valor vai de -1 a 1; abaixo disso é ruído da rede) */
  margin?: number;
  /** acima de tantas ações legais, joga a âncora (custo) — default 40 */
  maxBranching?: number;
  /** exploração no self-play: chance de jogar uma ação aleatória entre as 3 melhores — default 0 */
  explore?: number;
}

export function valueOfState(net: ValueNet, view: ViewGameState, vocab: CardVocabFn): number {
  return predictValue(net, extractFeatures(view, view.viewer, vocab));
}

export function chooseByValue(view: ViewGameState, legal: LegalAction[], rng: Rng, opts: ValuePolicyOptions): LegalAction {
  if (legal.length === 0) throw new Error("valuePolicy: lista de ações legais vazia");
  if (legal.length === 1) return legal[0];
  const anchor = heuristicChoose(view, legal, deriveRng(rng), "normal");
  if (legal.length > (opts.maxBranching ?? 40)) return anchor;

  const seat = view.viewer;
  const determinized = determinize(view);
  const scored: Array<{ action: LegalAction; v: number }> = [];
  let anchorV = Number.NEGATIVE_INFINITY;
  for (const action of legal) {
    const after = applyForEval(action, determinized, seat, opts);
    if (after === null) continue;
    const v = after.gameOver ? (after.gameOver.winner === seat ? 2 : -2) : valueOfState(opts.net, viewStateFor(after, seat), opts.vocab);
    scored.push({ action, v });
    if (action === anchor) anchorV = v;
  }
  if (scored.length === 0) return anchor;
  scored.sort((a, b) => b.v - a.v);

  if (opts.explore && rng() < opts.explore) return scored[Math.floor(rng() * Math.min(3, scored.length))].action;
  const best = scored[0];
  if (anchorV === Number.NEGATIVE_INFINITY) return best.action;
  return best.v > anchorV + (opts.margin ?? 0.15) ? best.action : anchor;
}

export function valuePolicy(opts: ValuePolicyOptions): SelfPlayPolicy {
  validateValueNet(opts.net, FEATURE_SIZE);
  return (view, legal, rng) => chooseByValue(view, legal, rng, opts);
}
