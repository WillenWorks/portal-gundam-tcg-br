import { describe, expect, it } from "vitest";
import { actionOwner, enumerateLegalActions, type LegalAction } from "./legalActions";
import type { GameState, PlayerId } from "./types";
import type { EffectSpec } from "./effectSpec";
import { applyPlayerAction, type PlayerAction } from "./actions";
import { act, board, put, real, resources, unit } from "./bot/puzzles/fixtures";
import { VANILLA_CARD_DEFS } from "../fixtures/vanillaDeck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";

// 10-1-6-5: dois 【When Paired】 simultâneos de cartas diferentes — o da Unit dá dano, o do Piloto pede Unit danificada
const PZ_PAIR_SPECS: EffectSpec[] = [
  {
    id: "PZ-DMG-WhenPaired",
    cardCode: "PZ-DMG",
    trigger: "When Paired",
    actions: [{ op: "damageUnit", target: { kind: "named", name: "target" }, amount: 1 }],
    targetScope: "enemyUnit",
    sourceText: "【When Paired】Choose 1 enemy Unit. Deal 1 damage to it.",
  },
  {
    id: "PZ-FINISH-WhenPaired",
    cardCode: "PZ-FINISH",
    trigger: "When Paired",
    actions: [{ op: "damageUnit", target: { kind: "named", name: "target" }, amount: 3 }],
    targetScope: "enemyUnit",
    targetFilter: "damaged",
    sourceText: "【When Paired】Choose 1 damaged enemy Unit. Deal 3 damage to it.",
  },
  {
    id: "PZ-DRAW-WhenPaired",
    cardCode: "PZ-DRAW",
    trigger: "When Paired",
    actions: [{ op: "draw", player: "controller", n: 1 }],
    sourceText: "【When Paired】Draw 1.",
  },
];
const SPECS_10165 = [...ALL_EFFECT_SPECS, ...PZ_PAIR_SPECS];
const act2 = (s: GameState, seat: PlayerId, a: PlayerAction): GameState =>
  applyPlayerAction(s, seat, a, SPECS_10165, defaultPredicateResolver, defaultTargetFilterResolver);
const legal2 = (s: GameState, seat: PlayerId): LegalAction[] =>
  enumerateLegalActions(s, seat, SPECS_10165, { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver } as never);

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

  it("9-2/9-4: Action Step do fim do turno começa pelo jogador em espera e, depois de uma 【Action】, a vez passa ao oponente", () => {
    let s = board("A");
    resources(s, "A", 3);
    const aces = put(s, "A", "hand", real("GD01-111")); // 3 de dano a Unit inimiga danificada
    const hurt = put(s, "B", "battleArea", unit("PZ-HURT", 2, 4), { damage: 1 });

    s = act(s, "A", { kind: "finishTurn" });
    expect(actionOwner(s)).toBe("B"); // 9-2: começa pelo jogador em espera
    s = act(s, "B", { kind: "passEndPhaseAction" });
    expect(actionOwner(s)).toBe("A");
    const play = legal(s, "A").find((a) => a.kind === "playCommand" && a.cardInstanceId === aces);
    expect(play).toBeDefined();
    s = act(s, "A", play!);
    s = resolvePending(s, "A", (a) => a.kind === "resolveAbility" && a.resolutions.some((r) => r.activate && r.targetIds.includes(hurt)));

    expect(s.players.B.trash.some((c) => c.instanceId === hurt)).toBe(true);
    // 9-4/9-5: o passe do B não foi "consecutivo" ao do A — o B volta a ter a vez de responder
    expect(s.endPhaseAction).not.toBeNull();
    expect(actionOwner(s)).toBe("B");
    s = act(s, "B", { kind: "passEndPhaseAction" });
    expect(actionOwner(s)).toBe("A");
    s = act(s, "A", { kind: "passEndPhaseAction" });
    expect(s.activePlayer).toBe("B"); // os dois passaram em sequência: End/Hand/Cleanup Step e troca de turno
  });

  it("10-1-6-5: efeitos simultâneos resolvem um por vez — o 2º enxerga o resultado do 1º", () => {
    let s = board("A");
    resources(s, "A", 5);
    const u = put(s, "A", "battleArea", unit("PZ-DMG", 3, 3, { triggerKeywords: ["When Paired"] }));
    const p = put(s, "A", "hand", { ...VANILLA_CARD_DEFS.PILOT_01, code: "PZ-FINISH", triggerKeywords: ["When Paired"] });
    const enemy = put(s, "B", "battleArea", unit("PZ-ENEMY", 2, 4));

    s = act2(s, "A", { kind: "deployCard", cardInstanceId: p, pairWithUnitId: u });
    const first = s.pendingDecision.A;
    expect(first?.kind).toBe("abilityResolution");
    if (first?.kind !== "abilityResolution") return;
    expect(first.queue.map((q) => q.specId).sort()).toEqual(["PZ-DMG-WhenPaired", "PZ-FINISH-WhenPaired"]);
    // antes do 1º efeito ninguém está danificado: o do Piloto não tem alvo
    expect(first.queue.find((q) => q.specId === "PZ-FINISH-WhenPaired")!.legalTargets).toEqual([]);

    // ordem escolhida: dano primeiro; a escolha mandada para o 2º (nenhum alvo) ficou velha
    s = act2(s, "A", {
      kind: "resolveAbility",
      resolutions: [
        { specId: "PZ-DMG-WhenPaired", activate: true, targetIds: [enemy] },
        { specId: "PZ-FINISH-WhenPaired", activate: true, targetIds: [] },
      ],
    });
    const second = s.pendingDecision.A;
    expect(second?.kind === "abilityResolution" && second.queue.map((q) => [q.specId, q.legalTargets])).toEqual([["PZ-FINISH-WhenPaired", [enemy]]]);
    const finish = legal2(s, "A").find((a) => a.kind === "resolveAbility" && a.resolutions[0].targetIds.includes(enemy));
    s = act2(s, "A", finish!);
    expect(s.players.B.trash.some((c) => c.instanceId === enemy)).toBe(true); // 1 + 3 = 4 de dano no 2/4
  });

  it("10-1-6-5: efeito automático entra na fila junto e o jogador escolhe a ordem", () => {
    let s = board("A");
    resources(s, "A", 5);
    const u = put(s, "A", "battleArea", unit("PZ-DRAW", 3, 3, { triggerKeywords: ["When Paired"] }));
    const p = put(s, "A", "hand", { ...VANILLA_CARD_DEFS.PILOT_01, code: "PZ-DMG", triggerKeywords: ["When Paired"] });
    put(s, "B", "battleArea", unit("PZ-ENEMY", 2, 5));
    const handBefore = s.players.A.hand.length;

    s = act2(s, "A", { kind: "deployCard", cardInstanceId: p, pairWithUnitId: u });
    expect(s.players.A.hand.length).toBe(handBefore - 1); // a compra ainda não aconteceu sozinha
    const d = s.pendingDecision.A;
    expect(d?.kind === "abilityResolution" && d.queue.map((q) => q.specId).sort()).toEqual(["PZ-DMG-WhenPaired", "PZ-DRAW-WhenPaired"]);
  });

  it("7-6: o Action Step do fim do turno vem antes do descarte por limite de mão", () => {
    let s = board("A");
    for (let i = 0; i < 11; i++) put(s, "A", "hand", unit(`PZ-H${i}`, 1, 1));
    s = act(s, "A", { kind: "finishTurn" });
    expect(s.endPhaseAction).not.toBeNull();
    expect(s.players.A.hand.length).toBeGreaterThanOrEqual(11); // ainda não descartou
  });
});
