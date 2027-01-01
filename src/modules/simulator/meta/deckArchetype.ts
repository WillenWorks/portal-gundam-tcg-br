import type { DeckList } from "../engine/setup";
import { META_CORES } from "../fixtures/metaCores";
import { listOverlap } from "./coreAnalysis";

/** cópias em comum com a lista do meta a partir das quais o deck é daquele arquétipo (mesmo corte das variantes) */
export const ARCHETYPE_MIN_OVERLAP = 0.55;

interface KnownList {
  name: string;
  list: Record<string, number>;
}

let known: KnownList[][] | null = null;
/** listas reais de cada arquétipo, por temporada (da mais nova para a mais antiga) */
function knownListsBySeason(): KnownList[][] {
  return (known ??= Object.entries(META_CORES.formats)
    .filter(([format]) => /^GD\d+$/.test(format))
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([, format]) => format.archetypes.flatMap((a) => [a.median, ...a.variants.map((v) => v.median)].map((list) => ({ name: a.name, list })))));
}

/**
 * Arquétipo de torneio mais parecido com a lista; `null` se o deck não parece com nenhum. A temporada mais nova em que ele
 * se encaixa decide: o mesmo arquétipo muda de nome de uma para outra, e a estatística precisa de um nome só.
 */
export function deckArchetypeName(deck: Pick<DeckList, "main"> | null | undefined): string | null {
  if (!deck?.main?.length) return null;
  const counts: Record<string, number> = {};
  for (const card of deck.main) counts[card.code] = (counts[card.code] ?? 0) + 1;
  for (const lists of knownListsBySeason()) {
    let best: { name: string; overlap: number } | null = null;
    for (const k of lists) {
      const overlap = listOverlap(counts, k.list);
      if (overlap >= ARCHETYPE_MIN_OVERLAP && overlap > (best?.overlap ?? 0)) best = { name: k.name, overlap };
    }
    if (best) return best.name;
  }
  return null;
}
