import { describe, expect, it } from "vitest";
import { createGame } from "../setup";
import type { CardInstance, GameState } from "../types";
import { getCardDefByCode } from "../../content/allCardDefs";
import { buildSt01DeckList } from "../../fixtures/st01Deck";
import { buildSt02DeckList } from "../../fixtures/st02Deck";
import { formatForSets, metaFormatLists, zeroBeliefFor } from "./zeroBelief";

const formats = metaFormatLists();

function st01VsSt02(): GameState {
  return createGame(buildSt01DeckList(), buildSt02DeckList(), { seed: 7, firstPlayer: "A", interactiveMulligan: true });
}

/** B com outra carta numa zona (cópia rasa) */
function withOpponentCard(state: GameState, zone: "hand" | "deck" | "trash", code: string): GameState {
  const def = getCardDefByCode(code)!;
  const cards: CardInstance[] = [...state.players.B[zone]];
  const base = cards[0] ?? state.players.B.deck[0];
  cards[0] = { ...base, def, instanceId: `teste-${code}` };
  return { ...state, players: { ...state.players, B: { ...state.players.B, [zone]: cards } } };
}

const formatOf = (belief: { opponentLists?: unknown }) => formats.find((f) => f.lists === belief.opponentLists)?.format;

describe("crença do Zero System (listas do meta)", () => {
  it("formatos em ordem cronológica, cada um com listas de deck principal (sem Resource)", () => {
    const keys = formats.map((f) => f.format);
    expect(keys.indexOf("GD05")).toBeLessThan(keys.indexOf("GD05.5"));
    expect(keys.indexOf("GD05.5")).toBeLessThan(keys.indexOf("GD06"));
    for (const f of formats) {
      expect(f.lists.length).toBeGreaterThan(0);
      for (const list of f.lists) {
        expect(list.length).toBeGreaterThanOrEqual(40);
        expect(list.length).toBeLessThanOrEqual(50);
        expect(list.every((d) => d.cardType !== "RESOURCE" && !d.isToken)).toBe(true);
      }
    }
  });

  it("formato: o mais antigo que cobre os sets conhecidos; set desconhecido → o mais novo", () => {
    expect(formatForSets(new Set(["GD01", "ST01"]), formats)?.format).toBe("GD01");
    expect(formatForSets(new Set(["GD01", "ST06"]), formats)?.format).toBe("GD02");
    expect(formatForSets(new Set(["GD06"]), formats)?.format).toBe("GD06");
    expect(formatForSets(new Set(["GD99"]), formats)?.format).toBe(formats[formats.length - 1].format);
  });

  it("lista do bot = o deck principal dele (50 cartas, sem Resource)", () => {
    const belief = zeroBeliefFor(st01VsSt02(), "A", formats);
    expect(belief.ownMain).toHaveLength(50);
    expect(belief.ownMain!.map((d) => d.code).sort()).toEqual(buildSt01DeckList().main.map((d) => d.code).sort());
  });

  it("ST01 × ST02: listas do meta do GD01", () => {
    expect(formatOf(zeroBeliefFor(st01VsSt02(), "A", formats))).toBe("GD01");
  });

  it("carta escondida do oponente (mão, deck) não muda o formato; carta à vista (trash) muda", () => {
    const state = st01VsSt02();
    expect(formatOf(zeroBeliefFor(withOpponentCard(state, "hand", "GD06-001"), "A", formats))).toBe("GD01");
    expect(formatOf(zeroBeliefFor(withOpponentCard(state, "deck", "GD06-001"), "A", formats))).toBe("GD01");
    expect(formatOf(zeroBeliefFor(withOpponentCard(state, "trash", "GD06-001"), "A", formats))).toBe("GD06");
  });
});
