import { describe, expect, it } from "vitest";
import { act, board, put, unit } from "./bot/puzzles/fixtures";

describe("derrota por deck vazio na verificação de regras (1-2-2-2 / 11-2-1-2)", () => {
  it("quem fica sem deck perde na hora, mesmo fora da fase de compra", () => {
    const state = board("A");
    state.players.B.deck = [];
    put(state, "A", "battleArea", unit("PZ-U", 1, 1));
    const after = act(state, "A", { kind: "finishTurn" });
    expect(after.gameOver).toEqual({ winner: "A", reason: "deckOut" });
  });

  it("os dois sem deck na mesma verificação: os dois são derrotados (sem vencedor)", () => {
    const state = board("A");
    state.players.A.deck = [];
    state.players.B.deck = [];
    const after = act(state, "A", { kind: "finishTurn" });
    expect(after.gameOver).toEqual({ winner: null, reason: "deckOut" });
  });

  it("deck com cartas: o jogo segue", () => {
    const state = board("A");
    const after = act(state, "A", { kind: "finishTurn" });
    expect(after.gameOver).toBeFalsy();
  });
});
