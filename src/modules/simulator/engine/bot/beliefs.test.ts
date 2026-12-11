import { describe, expect, it } from "vitest";
import { createGame } from "../setup";
import { viewStateFor } from "../viewState";
import { createRng } from "../rng";
import type { GameState } from "../types";
import { buildSt01DeckList } from "../../fixtures/st01Deck";
import { buildSt02DeckList } from "../../fixtures/st02Deck";
import { pickOpponentList, sampleDeterminization } from "./beliefs";

const st01 = buildSt01DeckList();
const st02 = buildSt02DeckList();

function game(seed = 7): GameState {
  return createGame(st01, st02, { seed, firstPlayer: "A", interactiveMulligan: true });
}

const codes = (cards: { def: { code: string } }[]) => cards.map((c) => c.def.code).sort();

describe("crença sobre as cartas escondidas", () => {
  it("não lê a mão real do oponente: mesma view, mesmo sorteio", () => {
    const real = game();
    // outra mão real do oponente (B), mesma view de A (A não enxerga a mão de B)
    const other: GameState = { ...real, players: { ...real.players, B: { ...real.players.B, hand: [...real.players.B.hand].reverse().map((c, i) => ({ ...c, def: st01.main[i] })) } } };
    const belief = { ownMain: st01.main, opponentLists: [st01.main, st02.main] };
    const a = sampleDeterminization(viewStateFor(real, "A"), belief, createRng(5));
    const b = sampleDeterminization(viewStateFor(other, "A"), belief, createRng(5));
    expect(codes(a.players.B.hand)).toEqual(codes(b.players.B.hand));
    expect(codes(a.players.B.deck)).toEqual(codes(b.players.B.deck));
  });

  it("deck + shields do bot = lista menos o que está à vista", () => {
    const s = game();
    const sampled = sampleDeterminization(viewStateFor(s, "A"), { ownMain: st01.main }, createRng(3));
    const p = sampled.players.A;
    const all = [...codes(p.deck), ...codes(p.shields), ...codes(p.hand)].sort();
    expect(all).toEqual(st01.main.map((d) => d.code).sort());
  });

  it("oponente: mão + deck + shields vêm de uma lista do meta", () => {
    const s = game();
    const sampled = sampleDeterminization(viewStateFor(s, "A"), { opponentLists: [st02.main] }, createRng(3));
    const p = sampled.players.B;
    const all = [...codes(p.deck), ...codes(p.shields), ...codes(p.hand)].sort();
    expect(all).toEqual(st02.main.map((d) => d.code).sort());
  });

  it("a lista que explica as cartas vistas é a escolhida", () => {
    const seen = st02.main.slice(0, 4).map((d) => d.code);
    const rng = createRng(11);
    let hits = 0;
    for (let i = 0; i < 50; i++) if (pickOpponentList([st01.main, st02.main], seen, rng) === st02.main) hits++;
    expect(hits).toBeGreaterThan(45);
  });

  it("sem crença nada muda (cartas genéricas)", () => {
    const s = game();
    const sampled = sampleDeterminization(viewStateFor(s, "A"), {}, createRng(1));
    expect(sampled.players.B.hand.every((c) => c.def.code.startsWith("MCTS-FILLER"))).toBe(true);
  });
});
