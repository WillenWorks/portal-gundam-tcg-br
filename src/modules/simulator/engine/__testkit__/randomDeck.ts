import type { CardDef } from "../types";
import type { DeckList } from "../setup";
import { ALL_CARD_DEFS } from "../../content/allCardDefs";
import { buildSt01DeckList } from "../../fixtures/st01Deck";

/**
 * Deck aleatório legal na forma (50 cartas, até 2 cores, máx. 4 cópias) com cartas de TODAS as coleções do motor. As
 * listas fixas do fuzz cobrem poucas cartas por set; este cobre combinações que ninguém montou — foi o que achou o
 * alvo errado do GD02-011 e a divergência de menu do ST13-015 (31/12/2026).
 */
const QUOTA = { UNIT: 26, PILOT: 8, COMMAND: 12, BASE: 4 } as const;
const PLAYABLE = Object.values(ALL_CARD_DEFS).filter((d) => d.cardType in QUOTA && !d.isToken && !/^(T|EX\w*)-/.test(d.code));
const COLORS = [...new Set(PLAYABLE.map((d) => d.color))].sort();

export function buildRandomDeck(rng: () => number, focusSet?: string): DeckList {
  const pickFrom = <T,>(list: readonly T[]): T => list[Math.floor(rng() * list.length)];
  const colors = [pickFrom(COLORS), pickFrom(COLORS)];
  const pool = PLAYABLE.filter((d) => colors.includes(d.color));
  const copies = new Map<string, number>();
  const main: CardDef[] = [];
  for (const [type, quota] of Object.entries(QUOTA)) {
    const all = pool.filter((d) => d.cardType === type);
    const focused = focusSet ? all.filter((d) => d.code.startsWith(`${focusSet}-`)) : [];
    let missing: number = quota;
    for (let guard = 0; missing > 0 && guard < 500; guard++) {
      const def = pickFrom(focused.length > 0 && rng() < 0.6 ? focused : all);
      const have = copies.get(def.code) ?? 0;
      const n = Math.min(missing, 4 - have, 1 + Math.floor(rng() * 3));
      for (let i = 0; i < n; i++) main.push(def);
      copies.set(def.code, have + n);
      missing -= n;
    }
  }
  return { main, resources: buildSt01DeckList().resources };
}
