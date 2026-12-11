import type { CardDef, CardInstance, GameState, PlayerId, Zone } from "../types";
import { otherPlayer } from "../types";
import type { Rng } from "../rng";
import type { ViewGameState } from "../viewState";
import { determinize } from "./evaluation";

/**
 * Crença sobre as cartas escondidas — o que a busca usa no lugar das cartas genéricas de `determinize`.
 *
 * - Lado do bot: ele conhece a própria lista; deck e shields viram uma ordem sorteada do que sobrou dela (lista menos
 *   o que já está à vista: mão, mesa, Base, trash, exile).
 * - Oponente: uma lista do meta é sorteada com peso pelo quanto ela explica as cartas que ele já mostrou; mão, deck e
 *   shields dele viram o resto dessa lista, embaralhado. É o raciocínio de quem reconhece o arquétipo do outro lado.
 *
 * Nada aqui lê carta escondida de verdade: a entrada é só a VIEW do bot (+ as listas), então o mesmo view dá o mesmo
 * sorteio qualquer que seja a mão real do oponente (teste em `beliefs.test.ts`).
 */
export interface DeckBelief {
  /** deck principal do bot (a lista que ele registrou) */
  ownMain?: readonly CardDef[];
  /** listas do meta que o oponente pode estar jogando */
  opponentLists?: ReadonlyArray<readonly CardDef[]>;
}

/** peso de uma lista por carta vista que ela explica (e^2 por carta: 3 cartas de diferença ≈ 400×) */
const MATCH_WEIGHT = 2;

/** código "de origem" da carta (Units montadas como Pilot etc. voltam à forma original) */
function codeOf(card: CardInstance): string {
  return (card.unitFormOf ?? card.def).code;
}

function countCodes(codes: readonly string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of codes) m.set(c, (m.get(c) ?? 0) + 1);
  return m;
}

/** cartas do deck principal já à vista de `pid` (tokens e Resources não vêm do deck principal) */
function seenFromMain(state: GameState, pid: PlayerId, includeHand: boolean): string[] {
  const p = state.players[pid];
  const zones: CardInstance[][] = [p.battleArea, p.baseSection, p.trash, p.exile];
  if (includeHand) zones.push(p.hand);
  const out: string[] = [];
  for (const zone of zones) {
    for (const c of zone) {
      const def = c.unitFormOf ?? c.def;
      if (def.isToken || def.cardType === "RESOURCE" || def.code.startsWith("MCTS-FILLER")) continue;
      out.push(codeOf(c));
    }
  }
  return out;
}

/** o que sobra da lista depois de tirar as cartas vistas (carta vista fora da lista é ignorada) */
function remainderOf(list: readonly CardDef[], seen: readonly string[]): CardDef[] {
  const left = countCodes(seen);
  const out: CardDef[] = [];
  for (const def of list) {
    const k = left.get(def.code) ?? 0;
    if (k > 0) left.set(def.code, k - 1);
    else out.push(def);
  }
  return out;
}

/** quantas cartas vistas a lista explica (multiconjunto) */
function explained(list: readonly CardDef[], seen: readonly string[]): number {
  const have = countCodes(list.map((d) => d.code));
  let n = 0;
  for (const code of seen) {
    const k = have.get(code) ?? 0;
    if (k > 0) {
      n++;
      have.set(code, k - 1);
    }
  }
  return n;
}

/** sorteia uma lista do oponente com peso e^(MATCH_WEIGHT × cartas explicadas) */
export function pickOpponentList(lists: ReadonlyArray<readonly CardDef[]>, seen: readonly string[], rng: Rng): readonly CardDef[] | null {
  if (lists.length === 0) return null;
  const scores = lists.map((l) => explained(l, seen));
  const top = Math.max(...scores);
  const weights = scores.map((s) => Math.exp(MATCH_WEIGHT * (s - top)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < lists.length; i++) {
    r -= weights[i];
    if (r <= 0) return lists[i];
  }
  return lists[lists.length - 1];
}

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** troca as `CardInstance` genéricas de uma zona escondida por cartas da fila (sobra genérica se a fila acabar) */
function refill(cards: CardInstance[], queue: CardDef[], owner: PlayerId, zone: Zone): CardInstance[] {
  return cards.map((c, i) => {
    const def = queue.shift();
    return def ? { ...c, def, instanceId: `bel-${owner}-${zone}-${i}` } : c;
  });
}

/**
 * Estado especulado com as cartas escondidas sorteadas pela crença. Sem crença (ou lista vazia), cai no `determinize`
 * de sempre (cartas genéricas).
 */
export function sampleDeterminization(view: ViewGameState, belief: DeckBelief, rng: Rng): GameState {
  const state = determinize(view);
  const me = view.viewer;
  const opp = otherPlayer(me);

  if (belief.ownMain && belief.ownMain.length > 0) {
    const p = state.players[me];
    const queue = shuffled(remainderOf(belief.ownMain, seenFromMain(state, me, true)), rng);
    p.deck = refill(p.deck, queue, me, "deck");
    p.shields = refill(p.shields, queue, me, "shields");
  }

  if (belief.opponentLists && belief.opponentLists.length > 0) {
    const seen = seenFromMain(state, opp, false);
    const list = pickOpponentList(belief.opponentLists, seen, rng);
    if (list) {
      const p = state.players[opp];
      const queue = shuffled(remainderOf(list, seen), rng);
      p.hand = refill(p.hand, queue, opp, "hand");
      p.deck = refill(p.deck, queue, opp, "deck");
      p.shields = refill(p.shields, queue, opp, "shields");
    }
  }
  return state;
}
