import { describe, expect, it } from "vitest";
import { actionOwner, enumerateLegalActions, type LegalAction } from "./legalActions";
import type { GameState, PlayerId } from "./types";
import { act, board, put, real, resources, unit } from "./bot/puzzles/fixtures";
import { VANILLA_CARD_DEFS } from "../fixtures/vanillaDeck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";

/**
 * Regras do vídeo "10 Rulings" (EspiraTCG, oh85RpRKkCs), conferidas no motor com cartas reais
 * (LINHAS-DE-JOGO.md, checklist "conferir no motor").
 */

const legal = (s: GameState, seat: PlayerId): LegalAction[] =>
  enumerateLegalActions(s, seat, ALL_EFFECT_SPECS, { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver } as never);

/** pareia `pilot` (já na Battle Area) com `unitId`, como o motor deixa depois de um deploy pareado */
function pairOnBoard(s: GameState, seat: PlayerId, unitId: string, pilotId: string): void {
  const area = s.players[seat].battleArea;
  area.find((c) => c.instanceId === unitId)!.pairedPilotId = pilotId;
  area.find((c) => c.instanceId === pilotId)!.pairedUnitId = unitId;
}

/** resolve decisões pendentes de `seat` escolhendo a primeira ação que `pick` aceitar */
function resolvePending(s: GameState, seat: PlayerId, pick: (a: LegalAction) => boolean): GameState {
  for (let i = 0; i < 6 && s.pendingDecision?.[seat] && actionOwner(s) === seat; i++) {
    const options = legal(s, seat);
    s = act(s, seat, options.find(pick) ?? options[0]);
  }
  return s;
}

describe("10 Rulings — conferência no motor", () => {
  it("Unit e Piloto pareados voltam juntos para a mão (bounce da Aile Strike com Kira)", () => {
    let s = board("A");
    resources(s, "A", 5);
    const aile = put(s, "A", "battleArea", real("ST04-001"));
    const kira = put(s, "A", "hand", real("ST04-010"));
    const threat = put(s, "B", "battleArea", unit("PZ-THREAT", 5, 4));
    const pilot = put(s, "B", "battleArea", VANILLA_CARD_DEFS.PILOT_01);
    pairOnBoard(s, "B", threat, pilot);

    s = act(s, "A", { kind: "deployCard", cardInstanceId: kira, pairWithUnitId: aile });
    s = resolvePending(s, "A", (a) => a.kind === "resolveAbility" && a.resolutions.some((r) => r.activate && r.targetIds.includes(threat)));

    const handB = s.players.B.hand.map((c) => c.instanceId);
    expect(handB).toContain(threat);
    expect(handB).toContain(pilot);
    expect(s.players.B.battleArea).toHaveLength(0);
  });

  it("não se troca o Piloto de uma Unit já pareada", () => {
    const s = board("A");
    resources(s, "A", 5);
    const target = put(s, "A", "battleArea", unit("PZ-UNIT", 3, 3));
    const pilot = put(s, "A", "battleArea", VANILLA_CARD_DEFS.PILOT_01);
    pairOnBoard(s, "A", target, pilot);
    put(s, "A", "hand", VANILLA_CARD_DEFS.PILOT_01);

    const pairsOnTarget = legal(s, "A").filter((a) => a.kind === "deployCard" && a.pairWithUnitId === target);
    expect(pairsOnTarget).toHaveLength(0);
  });

  it("substituir Unit com o campo cheio manda ao trash sem destruir: 【Destroyed】 não dispara e o Piloto vai junto", () => {
    let s = board("A");
    resources(s, "A", 10);
    const zaku = put(s, "A", "battleArea", real("ST03-006")); // 【Destroyed】 olha o topo do deck
    const pilot = put(s, "A", "battleArea", VANILLA_CARD_DEFS.PILOT_01);
    pairOnBoard(s, "A", zaku, pilot);
    for (let i = 0; i < 5; i++) put(s, "A", "battleArea", unit(`PZ-U${i}`, 1, 1));
    const seventh = put(s, "A", "hand", unit("PZ-SEVENTH", 1, 1));

    s = act(s, "A", { kind: "deployCard", cardInstanceId: seventh });
    expect(s.pendingDecision.A?.kind).toBe("zoneOverflow");
    s = act(s, "A", { kind: "resolveZoneOverflow", instanceId: zaku });

    expect(s.pendingDecision.A).toBeNull();
    const trash = s.players.A.trash.map((c) => c.instanceId);
    expect(trash).toContain(zaku);
    expect(trash).toContain(pilot);
    expect(s.players.A.battleArea.some((c) => c.instanceId === pilot)).toBe(false);
  });

  it("8-2-4: alvo sai durante o 【Attack】 → Battle End Step, sem Block nem Action Step (GD01-029 destrói o <Blocker> atacado)", () => {
    let s = board("A");
    resources(s, "A", 5);
    const attacker = put(s, "A", "battleArea", real("GD01-029"));
    const blocker = put(s, "B", "battleArea", unit("PZ-BLK", 1, 5, { effectKeywords: ["Blocker"], level: 2 }), { rested: true });
    // outro <Blocker> ativo: antes da correção o B ainda podia bloquear com ele e abrir uma batalha que não existe
    put(s, "B", "battleArea", unit("PZ-BLK2", 6, 6, { effectKeywords: ["Blocker"] }));

    s = act(s, "A", { kind: "declareAttack", attackerId: attacker, target: { unitId: blocker } });
    s = resolvePending(s, "A", (a) => a.kind === "resolveAbility" && a.resolutions.some((r) => r.activate && r.targetIds.includes(blocker)));

    expect(s.players.B.battleArea.some((c) => c.instanceId === blocker)).toBe(false);
    expect(s.combat).toBeFalsy();
    expect(s.players.A.battleArea.find((c) => c.instanceId === attacker)?.damage).toBe(0);
  });
});
