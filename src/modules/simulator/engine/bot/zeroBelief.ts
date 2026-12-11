import type { CardDef, CardInstance, GameState, PlayerId } from "../types";
import { otherPlayer } from "../types";
import { getCardDefByCode } from "../../content/allCardDefs";
import { META_CORES } from "../../fixtures/metaCores";
import type { MetaCoreFile } from "../../meta/coreAnalysis";
import type { DeckBelief } from "./beliefs";

/**
 * Crença do Zero System no produto (`beliefs.ts`): as listas do meta vêm dos núcleos de arquétipo dos torneios
 * (`fixtures/metaCores.ts`, uma lista por variante, como o pool do portão), e a lista do bot é o próprio deck dele.
 *
 * Só para o servidor do bot (`driveBotTurn.mjs`): puxa o metaCores inteiro, então não entra no `index.ts` do bot.
 */

/** cartas que vêm do deck principal (Resource e token não) */
function fromMain(def: CardDef): boolean {
  return def.cardType !== "RESOURCE" && !def.isToken;
}

function originalDef(card: CardInstance): CardDef {
  return card.unitFormOf ?? card.def;
}

/** ordem cronológica dos formatos ("GD05.5" entre "GD05" e "GD06") */
function formatRank(key: string): number {
  return Number.parseFloat(key.replace(/^[A-Z]+/, "")) || 0;
}

export interface MetaFormatLists {
  format: string;
  /** sets que podem aparecer no formato (os dele e os dos anteriores) */
  sets: ReadonlySet<string>;
  lists: ReadonlyArray<readonly CardDef[]>;
}

/** uma lista por variante (a mesma regra do pool de temporada: ≥2 listas ou a melhor variante do arquétipo) */
export function metaFormatLists(file: MetaCoreFile = META_CORES, minLists = 2): MetaFormatLists[] {
  const keys = Object.keys(file.formats).sort((a, b) => formatRank(a) - formatRank(b));
  const cumulative = new Set<string>();
  const out: MetaFormatLists[] = [];
  for (const format of keys) {
    const lists: CardDef[][] = [];
    for (const a of file.formats[format].archetypes) {
      for (const v of a.variants) {
        if (v.lists < minLists && v.id !== a.bestVariantId) continue;
        const list: CardDef[] = [];
        for (const [code, quantity] of Object.entries(v.median)) {
          cumulative.add(code.split("-")[0]);
          const def = getCardDefByCode(code);
          if (!def || !fromMain(def)) continue;
          for (let i = 0; i < quantity; i++) list.push(def);
        }
        if (list.length > 0) lists.push(list);
      }
    }
    out.push({ format, sets: new Set(cumulative), lists });
  }
  return out;
}

let cached: MetaFormatLists[] | undefined;

/** o formato mais antigo que cobre todos os sets conhecidos; nenhum cobre → o mais novo */
export function formatForSets(known: ReadonlySet<string>, formats: MetaFormatLists[]): MetaFormatLists | undefined {
  for (const f of formats) if ([...known].every((s) => f.sets.has(s))) return f;
  return formats[formats.length - 1];
}

/**
 * Crença do bot em `seat`. Lê só o que o bot sabe: o deck dele (todas as zonas dele) e as cartas do oponente à
 * vista (mesa, Base, trash, exile). Mão, deck e shields do oponente não entram, nem para escolher o formato.
 */
export function zeroBeliefFor(state: GameState, seat: PlayerId, formats: MetaFormatLists[] = (cached ??= metaFormatLists())): DeckBelief {
  const ownMain: CardDef[] = [];
  for (const zone of Object.values(state.players[seat])) {
    if (!Array.isArray(zone)) continue;
    for (const card of zone as CardInstance[]) {
      if (!card?.def) continue;
      const def = originalDef(card);
      if (fromMain(def)) ownMain.push(def);
    }
  }
  const opp = state.players[otherPlayer(seat)];
  const known = new Set<string>();
  for (const def of ownMain) known.add(def.code.split("-")[0]);
  for (const zone of [opp.battleArea, opp.baseSection, opp.trash, opp.exile]) {
    for (const card of zone) {
      const def = originalDef(card);
      if (fromMain(def)) known.add(def.code.split("-")[0]);
    }
  }
  return { ownMain, opponentLists: formatForSets(known, formats)?.lists ?? [] };
}
