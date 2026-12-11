import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "../effectSpec";
import type { SelfPlayPolicy } from "../selfPlay";
import type { CardDef, GameState } from "../types";
import type { CardVocabFn } from "./features";
import type { DeckBelief } from "./beliefs";
import { valuePolicy } from "./valuePolicy";
import type { ValueNet } from "./valueNet";

/**
 * Rede de valor do Zero System no produto (ZERO-SYSTEM-TREINO.md). A rede foi treinada no GD01 e medida com os decks
 * de torneio dos formatos GD01, GD02 e GD06: ela entra quando TODAS as cartas da partida (dos dois lados) são de sets
 * que apareceram nesses pools. Fora disso (hoje: ST10 e coleções novas) o Zero System joga como antes (MCTS do difícil).
 */
export const ZERO_NET_SETS: ReadonlySet<string> = new Set([
  "GD01", "GD02", "GD03", "GD04", "GD05", "GD06", "EB01",
  "ST01", "ST02", "ST03", "ST04", "ST05", "ST06", "ST07", "ST08", "ST09", "ST11", "ST12", "ST13", "ST14",
]);

/**
 * config medida no portão (âncora Normal, busca de 2 jogadas em toda decisão). Com a crença (`belief`), cada candidata
 * é jogada em 4 estados com as cartas escondidas sorteadas das listas do meta: × Normal 66,8% (GD01/GD02) e 68,8%
 * (GD06); × Difícil 64,3% (GD06). Sem ela: 64,4%, 65,9% e 59,9%.
 */
const ZERO_NET_MARGIN = 0.08;
const ZERO_NET_PLAN = { candidates: 4, margin: 0.1, anyDecision: true, veto: "block" as const };
const ZERO_NET_SAMPLES = 4;

export interface ZeroNet {
  net: ValueNet;
  vocab: CardVocabFn;
  /** listas conhecidas (a do bot e as do meta, `zeroBelief.ts`); sem ela as cartas escondidas são genéricas */
  belief?: DeckBelief;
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
    plan: options.zeroNet.belief ? { ...ZERO_NET_PLAN, samples: ZERO_NET_SAMPLES, belief: options.zeroNet.belief } : ZERO_NET_PLAN,
    anchorPolicy: options.anchor,
    mulliganByAnchor: true,
  });
}
