import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "../effectSpec";
import type { SelfPlayPolicy } from "../selfPlay";
import type { CardDef, GameState } from "../types";
import type { CardVocabFn } from "./features";
import { valuePolicy } from "./valuePolicy";
import type { ValueNet } from "./valueNet";

/**
 * Rede de valor do Zero System no produto (onda de treino GD01, ZERO-SYSTEM-TREINO.md). A rede foi medida com
 * decks dos formatos GD01 e GD02: ela entra quando TODAS as cartas da partida (dos dois lados) são desses sets.
 * Fora disso o Zero System joga como antes (MCTS do difícil). Cada onda nova amplia a lista depois do portão.
 */
export const ZERO_NET_SETS: ReadonlySet<string> = new Set(["GD01", "GD02", "ST01", "ST02", "ST03", "ST04", "ST05", "ST06"]);

/**
 * config da campeã medida no portão: × Normal 63,7% (GD01) e 63,4% (GD02); × Difícil 60,1% (GD01) e 62,8% (GD02).
 * Âncora Normal, busca de 2 jogadas em toda decisão.
 */
const ZERO_NET_MARGIN = 0.08;
const ZERO_NET_PLAN = { candidates: 4, margin: 0.1, anyDecision: true, veto: "block" as const };

export interface ZeroNet {
  net: ValueNet;
  vocab: CardVocabFn;
}

/** set de um código de carta ("GD01-024" → "GD01", "ST01-RESOURCE" → "ST01") */
export function cardSetOf(code: string): string {
  return code.split("-")[0] ?? "";
}

/** Resource e token não contam: Resource é igual em todo set (só muda a arte) e token nasce de carta da partida. */
function countsForFormat(def: CardDef): boolean {
  return def.cardType !== "RESOURCE" && !def.isToken;
}

/** todas as cartas dos dois jogadores (qualquer zona, inclusive a forma original de uma carta jogada como Unit) são dos sets? */
export function matchFitsSets(state: GameState, sets: ReadonlySet<string>): boolean {
  for (const player of Object.values(state.players)) {
    for (const zone of Object.values(player)) {
      if (!Array.isArray(zone)) continue;
      for (const card of zone) {
        const defs: Array<CardDef | undefined> = [card?.def, card?.unitFormOf];
        for (const def of defs) {
          if (def && countsForFormat(def) && !sets.has(cardSetOf(def.code))) return false;
        }
      }
    }
  }
  return true;
}

export function zeroNetPolicy(options: {
  zeroNet: ZeroNet;
  anchor: SelfPlayPolicy;
  specs: EffectSpec[];
  predicateResolver?: PredicateResolver;
  targetFilterResolver?: TargetFilterResolver;
}): SelfPlayPolicy {
  return valuePolicy({
    net: options.zeroNet.net,
    vocab: options.zeroNet.vocab,
    specs: options.specs,
    predicateResolver: options.predicateResolver,
    targetFilterResolver: options.targetFilterResolver,
    margin: ZERO_NET_MARGIN,
    plan: ZERO_NET_PLAN,
    anchorPolicy: options.anchor,
    mulliganByAnchor: true,
  });
}
