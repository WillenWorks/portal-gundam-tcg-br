import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "../effectSpec";
import type { GameState, PlayerId } from "../types";
import type { LegalAction } from "../legalActions";
import type { Rng } from "../rng";
import type { SelfPlayPolicy } from "../selfPlay";
import type { ViewGameState } from "../viewState";
import { viewStateFor } from "../viewState";
import { applyForEval, deriveRng, determinize } from "./evaluation";
import { FEATURE_SIZE, extractFeatures, type CardVocabFn } from "./features";
import { chooseAction as heuristicChoose } from "./heuristicPolicy";
import { sampleDeterminization, type DeckBelief } from "./beliefs";
import { planTurn } from "./turnPlanner";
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
  /**
   * Busca de 2 jogadas na Main Phase própria: as `candidates` melhores pela avaliação de 1 passo (mais a âncora) são
   * jogadas até o fim do turno SEGUINTE do oponente (resto do meu turno + a resposta dele, heurística dos dois lados)
   * e a posição final é avaliada pela rede. Com `anyDecision`, vale também no Action Step, bloqueio e turno do oponente.
   */
  plan?: {
    candidates?: number;
    margin?: number;
    /** também no Action Step/bloqueio/turno do oponente */
    anyDecision?: boolean;
    /**
     * veto da avaliação de posição feita à mão sobre a troca da âncora: `"block"` só nas decisões de bloqueio (onde a
     * rede preferia perder a Base a bloquear); `true` em toda decisão — medido: derruba de 64% pra 55,7% contra o Normal
     * (a avaliação à mão é mais fraca que a rede no resto). `"block-pass"`: bloqueio e também quando a troca é encerrar
     * o turno no lugar da jogada da âncora (minerador de erros, 07/12: a r9 passava o turno sem baixar/atacar onde o
     * Normal jogava e ganhava) — medido: 61,8% × 62,4% sem ele (pior, dentro do ruído); fica desligado. Default
     * desligado.
     */
    veto?: boolean | "block" | "block-pass";
    /** estados sorteados por candidata (média), com as cartas escondidas tiradas de `belief` — default 1 */
    samples?: number;
    /** listas conhecidas: a do bot e as do meta que o oponente pode estar jogando (`beliefs.ts`) */
    belief?: DeckBelief;
  };
  /**
   * mulligan pela âncora: a rede avaliaria uma única mão nova sorteada num deck determinizado (07/12; portão r9:
   * 63,2% × 62,4% sem, 27/27 decks com ganho — dentro do ruído, mas sem custo e com motivo).
   */
  mulliganByAnchor?: boolean;
  /**
   * Policy da jogada-âncora (a que a rede só troca com margem). Default: heurística pura "normal". Com o nível Normal do
   * app (heurística + lookahead de efeitos + planejador), a rede herda as linhas dele — ex.: segurar Command de
   * 【Action】 pro ataque do oponente — em vez das lacunas da heurística pura.
   */
  anchorPolicy?: SelfPlayPolicy;
}

/** valor da posição para `seat`: fim de jogo é ±2 (acima de qualquer saída da rede) */
function netValue(opts: ValuePolicyOptions, state: GameState, seat: PlayerId): number {
  if (state.gameOver) return state.gameOver.winner === seat ? 2 : -2;
  return valueOfState(opts.net, viewStateFor(state, seat), opts.vocab);
}

export function valueOfState(net: ValueNet, view: ViewGameState, vocab: CardVocabFn): number {
  return predictValue(net, extractFeatures(view, view.viewer, vocab));
}

function pickAnchor(view: ViewGameState, legal: LegalAction[], rng: Rng, opts: ValuePolicyOptions): LegalAction {
  if (opts.anchorPolicy) {
    const a = opts.anchorPolicy(view, legal, deriveRng(rng));
    if (legal.includes(a)) return a;
    const key = JSON.stringify(a);
    const same = legal.find((l) => JSON.stringify(l) === key); // policy que devolve cópia da ação
    if (same) return same;
  }
  return heuristicChoose(view, legal, deriveRng(rng), "normal");
}

export function chooseByValue(view: ViewGameState, legal: LegalAction[], rng: Rng, opts: ValuePolicyOptions): LegalAction {
  if (legal.length === 0) throw new Error("valuePolicy: lista de ações legais vazia");
  if (legal.length === 1) return legal[0];
  const anchor = pickAnchor(view, legal, rng, opts);
  if (legal.length > (opts.maxBranching ?? 40)) return anchor;
  if (opts.mulliganByAnchor && anchor.kind === "resolveMulligan") return anchor;

  const seat = view.viewer;
  const determinized = determinize(view);
  const scored: Array<{ action: LegalAction; v: number }> = [];
  let anchorV = Number.NEGATIVE_INFINITY;
  for (const action of legal) {
    const after = applyForEval(action, determinized, seat, opts);
    if (after === null) continue;
    const v = netValue(opts, after, seat);
    scored.push({ action, v });
    if (action === anchor) anchorV = v;
  }
  if (scored.length === 0) return anchor;
  scored.sort((a, b) => b.v - a.v);

  if (opts.explore && rng() < opts.explore) return scored[Math.floor(rng() * Math.min(3, scored.length))].action;

  if (opts.plan) {
    const k = opts.plan.candidates ?? 4;
    const candidates = [anchor, ...scored.map((s) => s.action).filter((a) => a !== anchor).slice(0, k)];
    const plan = planTurn(view, candidates, {
      specs: opts.specs,
      predicateResolver: opts.predicateResolver,
      targetFilterResolver: opts.targetFilterResolver,
      preferred: anchor,
      budgetMs: Number.POSITIVE_INFINITY, // custo limitado por `candidates`, não por relógio: resultado igual sob qualquer carga
      seed: Math.floor(rng() * 2 ** 31),
      evaluate: (state, s) => netValue(opts, state, s),
      anyDecision: opts.plan.anyDecision,
      samples: opts.plan.samples,
      sampleStart: opts.plan.belief ? (r) => sampleDeterminization(view, opts.plan!.belief!, r) : undefined,
    });
    if (plan) {
      const anchorPlan = plan.ranked.find((r) => r.action === anchor);
      if (!anchorPlan) return plan.best.action;
      if (plan.best.value <= anchorPlan.value + (opts.plan.margin ?? 0.05)) return anchor;
      const isBlock = (a: LegalAction) => a.kind === "activateBlocker" || a.kind === "skipBlock";
      const vetoMode = opts.plan.veto;
      const vetoOn =
        vetoMode === true ||
        ((vetoMode === "block" || vetoMode === "block-pass") && isBlock(anchor)) ||
        (vetoMode === "block-pass" && plan.best.action.kind === "finishTurn" && anchor.kind !== "finishTurn");
      if (!vetoOn) return plan.best.action;
      // veto: a troca só vale se a avaliação de posição feita à mão (a do Normal) também não a achar pior — a rede
      // sozinha já preferiu perder a Base a bloquear (banco de situações); dois juízes discordando = fica a âncora
      const check = planTurn(view, [anchor, plan.best.action], {
        specs: opts.specs,
        predicateResolver: opts.predicateResolver,
        targetFilterResolver: opts.targetFilterResolver,
        preferred: anchor,
        budgetMs: Number.POSITIVE_INFINITY,
        seed: Math.floor(rng() * 2 ** 31),
        anyDecision: opts.plan.anyDecision,
      });
      const byHand = (a: LegalAction) => check?.ranked.find((r) => r.action === a)?.value;
      const anchorHand = byHand(anchor);
      const bestHand = byHand(plan.best.action);
      if (anchorHand !== undefined && bestHand !== undefined && bestHand < anchorHand) return anchor;
      return plan.best.action;
    }
  }

  const best = scored[0];
  if (anchorV === Number.NEGATIVE_INFINITY) return best.action;
  return best.v > anchorV + (opts.margin ?? 0.15) ? best.action : anchor;
}

export function valuePolicy(opts: ValuePolicyOptions): SelfPlayPolicy {
  validateValueNet(opts.net, FEATURE_SIZE);
  return (view, legal, rng) => chooseByValue(view, legal, rng, opts);
}
