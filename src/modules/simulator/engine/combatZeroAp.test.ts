import { describe, expect, it } from "vitest";
import { actionOwner } from "./legalActions";
import type { GameState, PlayerId } from "./types";
import { act, board, put, real, resources, setShields, unit } from "./bot/puzzles/fixtures";

/**
 * Regras 8-5-2-2 / 8-5-2-3-1 + FAQ ("a Unit with 0 AP does not deal damage"): ataque ao jogador com 0 AP não
 * destrói escudo e, sem escudo, não derrota. Caso real: Unforeseen Incident (AP-3) num atacante de 3 AP.
 */
function attackWithZeroAp(shields: number): GameState {
  let state = board("B");
  setShields(state, "A", shields);
  resources(state, "A", 3);
  const unforeseen = put(state, "A", "hand", real("ST01-014"));
  const attacker = put(state, "B", "battleArea", unit("PZ-ATK", 3, 3));
  state = act(state, "B", { kind: "declareAttack", attackerId: attacker, target: "player" });
  const pass = (s: GameState, who: PlayerId) => act(s, who, s.combat?.step === "block" ? { kind: "skipBlock" } : { kind: "passAction" });
  while (state.combat && !(state.combat.step === "action" && actionOwner(state) === "A")) state = pass(state, actionOwner(state)!);
  state = act(state, "A", { kind: "playCommand", cardInstanceId: unforeseen, trigger: "Action", targets: { target: [attacker] } });
  for (let i = 0; i < 10 && state.combat && !state.gameOver; i++) state = pass(state, actionOwner(state)!);
  return state;
}

describe("ataque com 0 AP não causa dano", () => {
  it("escudo não é destruído", () => {
    const state = attackWithZeroAp(2);
    expect(state.combat).toBeFalsy();
    expect(state.players.A.shields).toHaveLength(2);
  });

  it("sem escudo e sem Base, o jogador não perde", () => {
    const state = attackWithZeroAp(0);
    expect(state.gameOver).toBeFalsy();
  });
});
