import { describe, expect, it } from "vitest";
import { createGame } from "./setup";
import type { CardDef, GameState, PlayerId } from "./types";
import { advanceToMainPhase } from "./phases";
import { applyPlayerAction, type PlayerAction } from "./actions";
import { actionOwner } from "./legalActions";
import { findCard } from "./events";
import { placeCard } from "./__testkit__/cardHarness";
import { buildSt07DeckList } from "../fixtures/st07Deck";
import { buildSt08DeckList } from "../fixtures/st08Deck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";
import { getCardDefByCode } from "../content/allCardDefs";

/**
 * Fuzz de decks aleatórios (31/12/2026): efeito de "fim do seu turno" que gera outro efeito com escolha deixava a partida
 * parada na End Phase, sem ninguém poder agir. O turno tem de seguir quando a última escolha fecha.
 */
const card = (code: string): CardDef => getCardDefByCode(code)!;
const act = (s: GameState, p: PlayerId, a: PlayerAction) => applyPlayerAction(s, p, a, ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
const game = () => {
  let s = createGame(buildSt07DeckList(), buildSt08DeckList(), { seed: 7, firstPlayer: "A" });
  s = advanceToMainPhase(s);
  s.players.A.hand = [];
  s.players.A.baseSection = [];
  return s;
};
function endTurn(state: GameState): GameState {
  let s = act(state, "A", { kind: "finishTurn" });
  while (s.endPhaseAction && !s.pendingDecision.A && !s.pendingDecision.B) s = act(s, s.endPhaseAction.priority, { kind: "passEndPhaseAction" });
  return s;
}
const queue = (s: GameState, p: PlayerId) => {
  const d = s.pendingDecision[p];
  if (d?.kind !== "abilityResolution") throw new Error(`sem decisão de efeito: ${JSON.stringify(d)}`);
  return d.queue;
};
const resolve = (s: GameState, p: PlayerId, targetIds: string[], activate = true) =>
  act(s, p, { kind: "resolveAbility", resolutions: queue(s, p).map((q) => ({ specId: q.specId, activate, targetIds })) });

describe("passo parado por efeito em cadeia", () => {
  it("fim do turno: GD07-023 pareia o Flit (GD02-088) do trash, o 【When Linked】 dele escolhe, e o turno passa", () => {
    let s = game();
    const glansa = placeCard(s, "A", card("GD07-023"), "battleArea");
    const flit = placeCard(s, "A", card("GD02-088"), "trash");
    s = endTurn(s);
    s = resolve(s, "A", [flit]);
    expect(findCard(s, glansa).pairedPilotId).toBe(flit);
    for (let i = 0; i < 4 && s.pendingDecision.A; i++) s = resolve(s, "A", []);
    expect(s.pendingDecision.A).toBeNull();
    expect({ phase: s.phase, active: s.activePlayer, quemAge: actionOwner(s) }).toEqual({ phase: "main", active: "B", quemAge: "B" });
  });

  it("fim do turno: tokens que passam do limite de 6 Units abrem o descarte, e o turno passa depois dele", () => {
    let s = game();
    const unit = placeCard(s, "A", card("EB01-022"), "battleArea");
    const pilot = placeCard(s, "A", { ...card("GD02-088"), code: "TEST-PILOT", nameEn: "Piloto de teste", traits: ["G Generation"] }, "battleArea");
    findCard(s, unit).pairedPilotId = pilot;
    findCard(s, pilot).pairedUnitId = unit;
    for (let i = 0; i < 5; i++) placeCard(s, "A", { code: `TEST-${i}`, nameEn: `U${i}`, cardType: "UNIT", color: "green", level: 1, cost: 1, ap: 1, hp: 3, traits: [] }, "battleArea");
    s = endTurn(s);
    s = resolve(s, "A", []);
    for (let i = 0; i < 4 && s.pendingDecision.A?.kind === "zoneOverflow"; i++) s = act(s, "A", { kind: "resolveZoneOverflow", instanceId: s.pendingDecision.A.legalTargets[0] });
    expect(s.players.A.battleArea.filter((c) => c.def.cardType === "UNIT")).toHaveLength(6);
    expect({ phase: s.phase, active: s.activePlayer, quemAge: actionOwner(s) }).toEqual({ phase: "main", active: "B", quemAge: "B" });
  });
});
