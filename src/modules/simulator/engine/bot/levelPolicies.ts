import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "../effectSpec";
import type { SelfPlayPolicy } from "../selfPlay";
import { randomLegal } from "../selfPlay";
import { heuristicPolicy } from "./heuristicPolicy";
import { mctsPolicy } from "./mctsPolicy";
import { turnPlannerPolicy } from "./turnPlanner";
import { zeroNetPolicy, type ZeroNet } from "./zeroNet";
import { zeroSystemPolicy, type ZeroSystemPersona } from "./zeroSystemPolicy";

/**
 * Fonte única da configuração de cada nível do bot (spec bot-avaliacao-forca):
 * o `driveBotTurn` (bot que o jogador enfrenta) e a escada de Elo montam a
 * policy por aqui, então a escada mede exatamente o bot do produto. `random` só
 * existe como âncora da escada (Elo 0). O modo neural do `normal` (dev, lê
 * arquivo) continua no `driveBotTurn`.
 */
export const BOT_LEVELS = ["random", "facil", "normal", "dificil", "zero_system"] as const;
/**
 * Níveis em avaliação na escada/banco — fora do produto. `*_v1` = configuração do
 * produto antes do planejador de turno (2026-09-24), mantida pra comparação;
 * `zero_personas` = o Zero System jogando com as personas (antes do counter).
 */
export const EXPERIMENTAL_LEVELS = ["normal_v1", "dificil_v1", "zero_personas", "zero_mcts", "dificil_32"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number] | (typeof EXPERIMENTAL_LEVELS)[number];
/** todo nível aceito pelos scripts de medição */
export const MEASURABLE_LEVELS: readonly BotLevel[] = [...BOT_LEVELS, ...EXPERIMENTAL_LEVELS];

/** config do MCTS do nível difícil no produto */
export const DIFICIL_ROLLOUTS = 16;
export const DIFICIL_DEPTH_TURNS = 8;
/**
 * Teto por decisão do difícil (âncora + rollouts). Cabe no "tempo de pensar" de
 * 1–2s do bot: o `driveBotTurn` desconta o tempo de cálculo da espera.
 */
export const DIFICIL_BUDGET_MS = 1500;
/** parte do orçamento do difícil que o planejador (âncora) pode usar */
export const DIFICIL_PLAN_BUDGET_MS = 500;

export interface LevelPolicyOptions {
  specs: EffectSpec[];
  predicateResolver?: PredicateResolver;
  targetFilterResolver?: TargetFilterResolver;
  persona?: ZeroSystemPersona;
  /** sobrescreve os rollouts do difícil (a escada usa menos pra caber no tempo; o relatório registra) */
  mctsRollouts?: number;
  /**
   * `false` desliga os tetos de tempo (lookahead, planejador, MCTS): a decisão passa a
   * depender só do estado e da seed, não da carga da máquina. Pra MEDIÇÃO (matriz em
   * paralelo); o produto usa os tetos (default).
   */
  timeBudgets?: boolean;
  /**
   * Rede de valor do Zero System. Quem chama decide se a partida é do formato da rede (`matchFitsSets`); com ela, o
   * `zero_system` joga pela rede (âncora = Normal) em vez do MCTS do difícil.
   */
  zeroNet?: ZeroNet;
}

export function policyForLevel(level: BotLevel, opts: LevelPolicyOptions): SelfPlayPolicy {
  // Lookahead de efeitos (spec bot-lookahead-efeitos) nos níveis que o bot real usa;
  // cada chamada cria uma instância nova (o contador de ativações é por instância).
  const unbounded = opts.timeBudgets === false;
  const lookahead = {
    specs: opts.specs,
    predicateResolver: opts.predicateResolver,
    targetFilterResolver: opts.targetFilterResolver,
    ...(unbounded ? { budgetMs: Number.POSITIVE_INFINITY } : {}),
  };
  const mctsBudget = (ms: number): number | undefined => (unbounded ? undefined : ms);
  const mcts = {
    rollouts: opts.mctsRollouts ?? DIFICIL_ROLLOUTS,
    depthTurns: DIFICIL_DEPTH_TURNS,
    specs: opts.specs,
    predicateResolver: opts.predicateResolver,
    targetFilterResolver: opts.targetFilterResolver,
  };
  // spec bot-planejamento-turno: heurística normal + planejador de turno na Main Phase
  const planner = (budgetMs?: number) =>
    turnPlannerPolicy(heuristicPolicy({ level: "normal", lookahead }), { ...lookahead, budgetMs: unbounded ? Number.POSITIVE_INFINITY : budgetMs });
  switch (level) {
    case "random":
      return randomLegal;
    case "facil":
      return heuristicPolicy({ level: "facil" });
    case "normal":
      return planner();
    case "zero_system":
    case "dificil":
      if (level === "zero_system" && opts.zeroNet) {
        // rede da onda GD01 + crença do meta: 64% × difícil e 67–69% × normal no portão (GD01/GD02/GD06, ZERO-SYSTEM-TREINO.md)
        return zeroNetPolicy({ zeroNet: opts.zeroNet, anchor: planner(), specs: opts.specs, predicateResolver: opts.predicateResolver, targetFilterResolver: opts.targetFilterResolver });
      }
      // MCTS ancorado no planejador (docs/bot/README.md: ~+310 Elo sobre o normal v1).
      // Sem a rede (fora do formato dela), o Zero System joga igual ao difícil; o outro
      // diferencial dele é o counter do deck do jogador (spec bot-zero-system-forte).
      return mctsPolicy({ ...mcts, anchor: planner(DIFICIL_PLAN_BUDGET_MS), budgetMs: mctsBudget(DIFICIL_BUDGET_MS) });
    case "zero_personas":
      return zeroSystemPolicy({ persona: opts.persona ?? "adaptive", lookahead });
    case "normal_v1":
      return heuristicPolicy({ level: "normal", lookahead });
    case "dificil_v1":
      return mctsPolicy({ ...mcts, lookahead });
    case "zero_mcts":
      // MCTS ancorado nas personas do zero_system (empatou com o normal — ver README)
      return mctsPolicy({ ...mcts, anchor: zeroSystemPolicy({ persona: opts.persona ?? "adaptive", lookahead }) });
    case "dificil_32":
      // candidato ao zero_system: o difícil com o dobro de busca e de orçamento
      return mctsPolicy({
        ...mcts,
        rollouts: 2 * (opts.mctsRollouts ?? DIFICIL_ROLLOUTS),
        anchor: planner(DIFICIL_PLAN_BUDGET_MS),
        budgetMs: mctsBudget(2 * DIFICIL_BUDGET_MS),
      });
    default:
      throw new Error(`policyForLevel: nível desconhecido "${String(level)}"`);
  }
}
