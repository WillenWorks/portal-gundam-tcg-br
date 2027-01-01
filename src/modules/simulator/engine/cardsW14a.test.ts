import { describe, expect, it } from "vitest";
import { createGame, TOKEN_EX_RESOURCE_CODE } from "./setup";
import type { CardDef, GameState, PlayerId } from "./types";
import { effectiveAp, hasKeyword, keywordValue, satisfiesLinkCondition } from "./types";
import { advanceToMainPhase } from "./phases";
import { applyPlayerAction, type PlayerAction } from "./actions";
import { findCard } from "./events";
import { resolveEffectSpec } from "./effectSpec";
import { enumerateLegalActions } from "./legalActions";
import { placeCard } from "./__testkit__/cardHarness";
import { buildSt07DeckList } from "../fixtures/st07Deck";
import { buildSt08DeckList } from "../fixtures/st08Deck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";
import { getCardDefByCode } from "../content/allCardDefs";

/** W14a — GD07 (Blazing Fist, prévia): as 52 cartas reveladas nos spoilers oficiais até 20/12/2026. */

const card = (code: string): CardDef => {
  const def = getCardDefByCode(code);
  if (!def) throw new Error(code);
  return def;
};
const UNIT = (extra: Partial<CardDef> = {}): CardDef => ({
  code: "TEST-UNIT",
  nameEn: "Test Unit",
  cardType: "UNIT",
  color: "white",
  level: 3,
  cost: 2,
  ap: 3,
  hp: 3,
  traits: [],
  ...extra,
});
const PILOT = (extra: Partial<CardDef> = {}): CardDef => ({
  code: "TEST-PILOT",
  nameEn: "Test Pilot",
  cardType: "PILOT",
  color: "white",
  level: 1,
  cost: 1,
  ap: 0,
  hp: 0,
  traits: [],
  ...extra,
});
const COMMAND = (extra: Partial<CardDef> = {}): CardDef => ({ code: "TEST-CMD", nameEn: "Test Command", cardType: "COMMAND", color: "white", level: 1, cost: 1, traits: [], ...extra });
const RESOURCE: CardDef = { code: "TEST-RES", nameEn: "Resource", cardType: "RESOURCE", color: "white", level: 0, cost: 0, ap: 0, hp: 0 };
const SHIELD = UNIT({ code: "TEST-SHIELD", nameEn: "Plain Shield" });
const SEA = "Southeast Asian Battlefront";

function game(): GameState {
  const state = advanceToMainPhase(createGame(buildSt07DeckList(), buildSt08DeckList(), { seed: 107, firstPlayer: "A" }));
  for (const p of ["A", "B"] as const) {
    state.players[p].battleArea = [];
    state.players[p].baseSection = [];
    state.players[p].trash = [];
    state.players[p].shields = [];
    state.players[p].hand = [];
    for (let i = 0; i < 3; i++) placeCard(state, p, SHIELD, "shields");
    state.players[p].resourceArea = [];
    for (let i = 0; i < 9; i++) placeCard(state, p, RESOURCE, "resourceArea");
  }
  return state;
}
function act(state: GameState, player: PlayerId, action: PlayerAction): GameState {
  return applyPlayerAction(state, player, action, ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
}
const pending = (state: GameState, player: PlayerId) => {
  const d = state.pendingDecision[player];
  return d?.kind === "abilityResolution" ? d : null;
};
const entry = (state: GameState, player: PlayerId, specId: string) => pending(state, player)?.queue.find((q) => q.specId === specId);
type Resolution = Extract<PlayerAction, { kind: "resolveAbility" }>["resolutions"][number];
const resolveWith = (state: GameState, player: PlayerId, r: Partial<Resolution> & { specId: string }) =>
  act(state, player, { kind: "resolveAbility", resolutions: [{ activate: true, targetIds: [], ...r }] });
/** resolve o spec se ele estiver na fila (efeito sem escolha pode resolver sozinho) */
const resolveIf = (state: GameState, player: PlayerId, r: Partial<Resolution> & { specId: string }) => (entry(state, player, r.specId) ? resolveWith(state, player, r) : state);
const inZone = (s: GameState, p: PlayerId, zone: "hand" | "trash" | "exile" | "battleArea" | "deck" | "baseSection" | "resourceArea", id: string) =>
  s.players[p][zone].some((c) => c.instanceId === id);
const deploy = (s: GameState, code: string, pairWithUnitId?: string) =>
  act(s, "A", { kind: "deployCard", cardInstanceId: placeCard(s, "A", card(code), "hand"), ...(pairWithUnitId ? { pairWithUnitId } : {}) });
const play = (s: GameState, code: string, trigger: "Main" | "Action", targets?: Record<string, string[]>) =>
  act(s, "A", { kind: "playCommand", cardInstanceId: placeCard(s, "A", card(code), "hand"), trigger, ...(targets ? { targets } : {}) });
function pair(s: GameState, unitId: string, pilotId: string) {
  findCard(s, unitId).pairedPilotId = pilotId;
  findCard(s, pilotId).pairedUnitId = unitId;
}
/** carta no TOPO do deck do jogador */
function onTop(s: GameState, p: PlayerId, def: CardDef): string {
  const id = placeCard(s, p, def, "deck");
  const deck = s.players[p].deck;
  deck.unshift(deck.splice(deck.findIndex((c) => c.instanceId === id), 1)[0]);
  return id;
}
function runCombat(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 10 && s.combat && !s.pendingDecision.A && !s.pendingDecision.B; i++) {
    if (s.combat.step === "block") s = act(s, s.combat.defendingPlayer, { kind: "skipBlock" });
    else if (s.combat.step === "action") s = act(s, s.combat.actionPriority, { kind: "passAction" });
    else break;
  }
  return s;
}
/** A ataca `target`; chega no Action Step com a prioridade em A */
function toActionStep(state: GameState, attacker: string, target: { unitId: string } | "player"): GameState {
  let s = act(state, "A", { kind: "declareAttack", attackerId: attacker, target });
  if (s.combat?.step === "block") s = act(s, "B", { kind: "skipBlock" });
  if (s.combat?.actionPriority === "B") s = act(s, "B", { kind: "passAction" });
  return s;
}
const handCount = (s: GameState, p: PlayerId) => s.players[p].hand.length;
const exCount = (s: GameState, p: PlayerId) => s.players[p].resourceArea.filter((c) => c.def.code === TOKEN_EX_RESOURCE_CODE).length;

describe("GD07 — dados da prévia", () => {
  it("as 52 cartas reveladas estão no catálogo do motor, com os bônus de Piloto lidos das cartas", () => {
    for (const code of ["GD07-001", "GD07-046", "GD07-099", "GD07-108", "GD07-130"]) expect(getCardDefByCode(code)).toBeDefined();
    expect([card("GD07-094").ap, card("GD07-094").hp]).toEqual([2, 1]);
    expect([card("GD07-096").ap, card("GD07-096").hp]).toEqual([0, 3]);
    expect(card("GD07-108").pilotMode).toEqual({ pilotName: "Karen Joshua", ap: 2, hp: 0 });
    expect(card("GD07-117").pilotMode).toEqual({ pilotName: "Kyral Mekirel", ap: 2, hp: 0 });
    expect(card("GD07-121").pilotMode).toEqual({ pilotName: "Soma Peries", ap: 1, hp: 1 });
    // "Earth" no spoiler do Gouf Custom era a zona, não um trait
    expect(card("GD07-019").traits).toEqual(["Zeon", SEA]);
    expect(keywordValue).toBeTypeOf("function");
  });
});

describe("GD07 — conferência com a imagem oficial (31/12/2026)", () => {
  it("cores lidas da moldura: a leitura automática tinha trocado vermelho e branco por roxo", () => {
    const color = (n: string) => card(`GD07-${n}`).color;
    for (const n of ["038", "039", "042", "046", "048", "051", "052", "099", "117"]) expect([n, color(n)]).toEqual([n, "red"]);
    for (const n of ["087", "091", "122", "130"]) expect([n, color(n)]).toEqual([n, "white"]);
    for (const n of ["058", "061", "062", "063", "064", "066", "072", "101", "103", "119", "121"]) expect([n, color(n)]).toEqual([n, "purple"]);
  });

  it("GD07-031 Apsaras I faz Link com a Aina Sakhalin; GD07-052 e GD07-007 com os Pilotos impressos nas Commands", () => {
    expect(satisfiesLinkCondition(PILOT({ code: "TEST-AINA", nameEn: "Aina Sakhalin" }), card("GD07-031"))).toBe(true);
    const asPilot = (code: string) => PILOT({ code: `TEST-${code}`, nameEn: card(code).pilotMode!.pilotName, traits: card(code).traits });
    expect(satisfiesLinkCondition(asPilot("GD07-117"), card("GD07-052"))).toBe(true);
    expect(satisfiesLinkCondition(asPilot("GD07-121"), card("GD07-007"))).toBe(true);
  });

  it("GD07-096 Kio Asuno 【When Linked】: AP+1 a cada 4 do seu Lv. nas suas (Earth Federation)/(AGE System)", () => {
    let s = game();
    const level = s.players.A.resourceArea.length;
    const age3 = placeCard(s, "A", card("GD07-020"), "battleArea");
    const ally = placeCard(s, "A", UNIT({ code: "TEST-EF", traits: ["Earth Federation"] }), "battleArea");
    const other = placeCard(s, "A", UNIT({ code: "TEST-ZEON", traits: ["Zeon"] }), "battleArea");
    const before = [ally, other].map((id) => effectiveAp(findCard(s, id), s));
    s = deploy(s, "GD07-096", age3);
    s = resolveIf(s, "A", { specId: "GD07-020-WhenPaired" });
    const now = s.players.A.resourceArea.length;
    expect(now).toBeGreaterThanOrEqual(level);
    const gain = effectiveAp(findCard(s, ally), s) - before[0];
    expect([Math.floor(level / 4), Math.floor(now / 4)]).toContain(gain);
    expect(gain).toBeGreaterThan(0);
    expect(effectiveAp(findCard(s, other), s)).toBe(before[1]);
  });
});

describe("GD07 — Units", () => {
  it("GD07-001 Ez8 【Deploy】: com 2 outras (SEA), devolve 1 inimiga Lv.4 ou menor; sem elas, nada", () => {
    let s = game();
    const low = placeCard(s, "B", UNIT({ code: "TEST-LOW", level: 4 }), "battleArea");
    const high = placeCard(s, "B", UNIT({ code: "TEST-HIGH", level: 5 }), "battleArea");
    placeCard(s, "A", UNIT({ code: "TEST-SEA1", traits: [SEA] }), "battleArea");
    placeCard(s, "A", UNIT({ code: "TEST-SEA2", traits: [SEA] }), "battleArea");
    s = deploy(s, "GD07-001");
    expect(entry(s, "A", "GD07-001-Deploy")?.legalTargets).toEqual([low]);
    s = resolveWith(s, "A", { specId: "GD07-001-Deploy", targetIds: [low] });
    expect(inZone(s, "B", "hand", low)).toBe(true);
    expect(inZone(s, "B", "battleArea", high)).toBe(true);

    let t = game();
    const victim = placeCard(t, "B", UNIT({ code: "TEST-V", level: 2 }), "battleArea");
    placeCard(t, "A", UNIT({ code: "TEST-SEA1", traits: [SEA] }), "battleArea");
    t = deploy(t, "GD07-001");
    t = resolveIf(t, "A", { specId: "GD07-001-Deploy", targetIds: [victim] });
    expect(inZone(t, "B", "battleArea", victim)).toBe(true);
  });

  it("GD07-005 Kshatriya Repaired 【Deploy】: compra 1 só com 4+ Commands no trash", () => {
    let s = game();
    for (let i = 0; i < 4; i++) placeCard(s, "A", COMMAND({ code: `TEST-C${i}` }), "trash");
    const before = handCount(s, "A");
    s = deploy(s, "GD07-005");
    s = resolveIf(s, "A", { specId: "GD07-005-Deploy" });
    expect(handCount(s, "A")).toBe(before + 1);

    let t = game();
    for (let i = 0; i < 3; i++) placeCard(t, "A", COMMAND({ code: `TEST-C${i}` }), "trash");
    const tBefore = handCount(t, "A");
    t = deploy(t, "GD07-005");
    t = resolveIf(t, "A", { specId: "GD07-005-Deploy" });
    expect(handCount(t, "A")).toBe(tBefore);
  });

  it("GD07-006 Ξ Gundam: AP+2 enquanto houver uma Link Unit (Mafty) — ela mesma conta", () => {
    const s = game();
    const xi = placeCard(s, "A", card("GD07-006"), "battleArea");
    expect(effectiveAp(findCard(s, xi), s)).toBe(4);
    const hathaway = placeCard(s, "A", PILOT({ code: "TEST-HATHAWAY", nameEn: "Hathaway Noa" }), "battleArea");
    pair(s, xi, hathaway);
    expect(effectiveAp(findCard(s, xi), s)).toBe(4 + 2);
  });

  it("GD07-007 Smultron: pareada, no seu turno, recuperar HP compra 1 (uma vez por turno); sem Piloto, nada", () => {
    const s = game();
    const unit = placeCard(s, "A", card("GD07-007"), "battleArea", { damage: 2 });
    const heal = (id: string) =>
      resolveEffectSpec(
        { id: "TEST-HEAL", cardCode: "TEST", trigger: "Main", actions: [{ op: "heal", target: { kind: "instance", instanceId: id }, amount: 1 }], sourceText: "" },
        { state: s, controller: "A", sourceInstanceId: id, turnNumber: s.turnNumber, targets: {} },
      );
    expect(heal(unit).some((e) => e.type === "DRAW_CARD")).toBe(false);
    const soma = placeCard(s, "A", PILOT({ code: "TEST-SOMA", nameEn: "Soma Peries" }), "battleArea");
    pair(s, unit, soma);
    expect(heal(unit).some((e) => e.type === "DRAW_CARD")).toBe(true);
  });

  it("GD07-019 Gouf Custom: Piloto (SEA) dá <Breach 3> no turno; 【Deploy】 libera atacar Unit ativa de Lv. igual ou menor", () => {
    let s = game();
    const gouf = placeCard(s, "A", card("GD07-019"), "battleArea");
    s = deploy(s, "GD07-097", gouf);
    s = resolveIf(s, "A", { specId: "GD07-019-WhenPaired" });
    expect(keywordValue(findCard(s, gouf), "Breach", s)).toBe(3);

    let t = game();
    const ally = placeCard(t, "A", UNIT({ code: "TEST-ALLY", level: 4 }), "battleArea");
    const activeLow = placeCard(t, "B", UNIT({ code: "TEST-ACT", level: 4 }), "battleArea");
    t = deploy(t, "GD07-019");
    t = resolveWith(t, "A", { specId: "GD07-019-Deploy", targetIds: [ally] });
    t = act(t, "A", { kind: "declareAttack", attackerId: ally, target: { unitId: activeLow } });
    expect(t.combat?.attackerId).toBe(ally);
  });

  it("GD07-019 Gouf Custom: Piloto sem (SEA) não dá <Breach 3>", () => {
    let s = game();
    const gouf = placeCard(s, "A", card("GD07-019"), "battleArea");
    s = deploy(s, "GD07-099", gouf);
    s = resolveIf(s, "A", { specId: "GD07-019-WhenPaired" });
    expect(hasKeyword(findCard(s, gouf), "Breach", s)).toBe(false);
  });

  it("GD07-020 AGE-3 Normal 【When Paired】: põe 1 EX Resource e reduz em 2 o próximo dano de batalha", () => {
    let s = game();
    const age3 = placeCard(s, "A", card("GD07-020"), "battleArea");
    const exBefore = exCount(s, "A");
    s = deploy(s, "GD07-096", age3);
    s = resolveIf(s, "A", { specId: "GD07-020-WhenPaired" });
    expect(exCount(s, "A")).toBe(exBefore + 1);
    expect(findCard(s, age3).damageModifiers?.length ?? 0).toBeGreaterThan(0);
  });

  it("GD07-023 AGE-1 Glansa: no fim do seu turno, sem Piloto, pareia um Flit Asuno do trash e descarta 1", () => {
    let s = game();
    const glansa = placeCard(s, "A", card("GD07-023"), "battleArea");
    const flit = placeCard(s, "A", PILOT({ code: "TEST-FLIT", nameEn: "Flit Asuno" }), "trash");
    placeCard(s, "A", PILOT({ code: "TEST-OTHER", nameEn: "Someone Else" }), "trash");
    const discard = placeCard(s, "A", UNIT({ code: "TEST-DISCARD" }), "hand");
    s = act(s, "A", { kind: "finishTurn" });
    for (let i = 0; i < 4 && s.endPhaseAction && !pending(s, "A"); i++) s = act(s, s.endPhaseAction.priority, { kind: "passEndPhaseAction" });
    const e = entry(s, "A", "GD07-023-EndOfTurn");
    expect(e?.trashSearch?.legalTrashIds).toEqual([flit]);
    s = resolveWith(s, "A", { specId: "GD07-023-EndOfTurn", targetIds: [flit] });
    expect(entry(s, "A", "GD07-023-Then")?.handDiscard?.n).toBe(1);
    s = resolveWith(s, "A", { specId: "GD07-023-Then", targetIds: [discard] });
    expect(findCard(s, glansa).pairedPilotId).toBe(flit);
    expect(inZone(s, "A", "trash", discard)).toBe(true);
  });

  it("GD07-026 Hamma-Hamma 【Deploy】: 1 Unit (Neo Zeon) sua ganha <Breach 1> no turno", () => {
    let s = game();
    const nz = placeCard(s, "A", UNIT({ code: "TEST-NZ", traits: ["Neo Zeon"] }), "battleArea");
    placeCard(s, "A", UNIT({ code: "TEST-EF", traits: ["Earth Federation"] }), "battleArea");
    s = deploy(s, "GD07-026");
    expect(entry(s, "A", "GD07-026-Deploy")?.legalTargets).toContain(nz);
    s = resolveWith(s, "A", { specId: "GD07-026-Deploy", targetIds: [nz] });
    expect(keywordValue(findCard(s, nz), "Breach", s)).toBe(1);
  });

  it("GD07-028 Full Glansa: descansada, puxa o ataque inimigo para ela", () => {
    let s = game();
    const glansa = placeCard(s, "B", card("GD07-028"), "battleArea", { rested: true });
    const other = placeCard(s, "B", UNIT({ code: "TEST-OTHER" }), "battleArea", { rested: true });
    const attacker = placeCard(s, "A", UNIT({ code: "TEST-ATK" }), "battleArea");
    expect(() => act(s, "A", { kind: "declareAttack", attackerId: attacker, target: { unitId: other } })).toThrow();
    s = act(s, "A", { kind: "declareAttack", attackerId: attacker, target: { unitId: glansa } });
    expect(s.combat?.attackerId).toBe(attacker);
  });

  it("GD07-031 Apsaras I 【Deploy】: das 2 do topo, 1 volta pro topo e 1 vai pro fundo", () => {
    let s = game();
    const second = onTop(s, "A", UNIT({ code: "TEST-SECOND" }));
    const first = onTop(s, "A", UNIT({ code: "TEST-FIRST" }));
    s = deploy(s, "GD07-031");
    s = resolveWith(s, "A", { specId: "GD07-031-Deploy", targetIds: [second, first] });
    const deck = s.players.A.deck;
    expect(deck[0].instanceId).toBe(second);
    expect(deck[deck.length - 1].instanceId).toBe(first);
  });

  it("GD07-033 Gouf Flight Type: no seu turno, não recebe dano de batalha de <Blocker> Lv.4 ou menor", () => {
    let s = game();
    const gouf = placeCard(s, "A", card("GD07-033"), "battleArea");
    const blocker = placeCard(s, "B", UNIT({ code: "TEST-BLK", level: 4, ap: 5, hp: 9, effectKeywords: ["Blocker"] }), "battleArea");
    s = act(s, "A", { kind: "declareAttack", attackerId: gouf, target: "player" });
    s = act(s, "B", { kind: "activateBlocker", blockerId: blocker });
    s = runCombat(s);
    expect(inZone(s, "A", "battleArea", gouf)).toBe(true);
    expect(findCard(s, gouf).damage).toBe(0);
  });

  it("GD07-038 Noble (Berserker) 【Activate･Main】: exila 1 Unit (MF) do trash e pode atacar ativa Lv.4-", () => {
    let s = game();
    const noble = placeCard(s, "A", card("GD07-038"), "battleArea");
    const mf = placeCard(s, "A", UNIT({ code: "TEST-MF", traits: ["MF"] }), "trash");
    const enemy = placeCard(s, "B", UNIT({ code: "TEST-E", level: 4 }), "battleArea");
    expect(() => act(s, "A", { kind: "declareAttack", attackerId: noble, target: { unitId: enemy } })).toThrow();
    s = act(s, "A", { kind: "activateAbility", sourceInstanceId: noble });
    s = resolveIf(s, "A", { specId: "GD07-038-ActivateMain" });
    expect(inZone(s, "A", "exile", mf)).toBe(true);
    s = act(s, "A", { kind: "declareAttack", attackerId: noble, target: { unitId: enemy } });
    expect(s.combat?.attackerId).toBe(noble);
  });

  it("GD07-038 Noble (Berserker) 【Deploy】: carta (Special Move) no topo pode ir pra mão", () => {
    let s = game();
    const move = onTop(s, "A", COMMAND({ code: "TEST-MOVE", traits: ["Special Move"] }));
    s = deploy(s, "GD07-038");
    s = resolveWith(s, "A", { specId: "GD07-038-Deploy", targetIds: [move] });
    expect(inZone(s, "A", "hand", move)).toBe(true);
  });

  it("GD07-039 00 Gundam 【When Linked】: Units (CB) atacando não podem ser bloqueadas por Units danificadas", () => {
    let s = game();
    const oo = placeCard(s, "A", card("GD07-039"), "battleArea");
    const cb = placeCard(s, "A", UNIT({ code: "TEST-CB", traits: ["CB"] }), "battleArea");
    const damagedBlocker = placeCard(s, "B", UNIT({ code: "TEST-DMG", hp: 5, effectKeywords: ["Blocker"] }), "battleArea", { damage: 1 });
    const freshBlocker = placeCard(s, "B", UNIT({ code: "TEST-FRESH", hp: 5, effectKeywords: ["Blocker"] }), "battleArea");
    s = deploy(s, "GD07-099", oo); // qualquer Piloto: o Link do 00 é [Setsuna F. Seiei]
    expect(hasKeyword(findCard(s, cb), "DamagedCannotBlock", s)).toBe(false);
    s = game();
    const oo2 = placeCard(s, "A", card("GD07-039"), "battleArea");
    const cb2 = placeCard(s, "A", UNIT({ code: "TEST-CB", traits: ["CB"] }), "battleArea");
    const dmg2 = placeCard(s, "B", UNIT({ code: "TEST-DMG", hp: 5, effectKeywords: ["Blocker"] }), "battleArea", { damage: 1 });
    const fresh2 = placeCard(s, "B", UNIT({ code: "TEST-FRESH", hp: 5, effectKeywords: ["Blocker"] }), "battleArea");
    const setsuna = placeCard(s, "A", PILOT({ code: "TEST-SETSUNA", nameEn: "Setsuna F. Seiei" }), "hand");
    s = act(s, "A", { kind: "deployCard", cardInstanceId: setsuna, pairWithUnitId: oo2 });
    s = resolveIf(s, "A", { specId: "GD07-039-WhenLinked" });
    expect(hasKeyword(findCard(s, cb2), "DamagedCannotBlock", s)).toBe(true);
    s = act(s, "A", { kind: "declareAttack", attackerId: cb2, target: "player" });
    expect(() => act(s, "B", { kind: "activateBlocker", blockerId: dmg2 })).toThrow();
    const blocks = enumerateLegalActions(s, "B", ALL_EFFECT_SPECS).filter((a) => a.kind === "activateBlocker").map((a) => (a as { blockerId: string }).blockerId);
    expect(blocks).toEqual([fresh2]);
    expect([damagedBlocker, freshBlocker]).toHaveLength(2);
  });

  it("GD07-042 Virsago CB 【When Paired】: com o oponente em 3 Shields ou menos, 2 de dano em até 2 Units com 5 AP ou menos", () => {
    let s = game();
    const virsago = placeCard(s, "A", card("GD07-042"), "battleArea");
    const e1 = placeCard(s, "B", UNIT({ code: "TEST-E1", ap: 5, hp: 4 }), "battleArea");
    const e2 = placeCard(s, "B", UNIT({ code: "TEST-E2", ap: 2, hp: 4 }), "battleArea");
    const big = placeCard(s, "B", UNIT({ code: "TEST-BIG", ap: 6, hp: 4 }), "battleArea");
    s = deploy(s, "GD07-099", virsago);
    expect(entry(s, "A", "GD07-042-WhenPaired")?.legalTargets).not.toContain(big);
    s = resolveWith(s, "A", { specId: "GD07-042-WhenPaired", targetIds: [e1, e2] });
    expect(findCard(s, e1).damage).toBe(2);
    expect(findCard(s, e2).damage).toBe(2);
  });

  it("GD07-058 Gerbera Tetra: 【When Paired】 dá EX Resource ao oponente e ganha <First Strike> enquanto ele tiver um", () => {
    let s = game();
    const gerbera = placeCard(s, "A", card("GD07-058"), "battleArea");
    for (const r of s.players.B.resourceArea.filter((c) => c.def.code === TOKEN_EX_RESOURCE_CODE)) s.players.B.resourceArea.splice(s.players.B.resourceArea.indexOf(r), 1);
    expect(hasKeyword(findCard(s, gerbera), "First Strike", s)).toBe(false);
    s = deploy(s, "GD07-103", gerbera);
    s = resolveIf(s, "A", { specId: "GD07-058-WhenPaired" });
    s = resolveIf(s, "A", { specId: "GD07-103-WhenPaired" });
    expect(exCount(s, "B")).toBe(1);
    expect(keywordValue(findCard(s, gerbera), "Breach", s)).toBe(3);
    expect(hasKeyword(findCard(s, gerbera), "First Strike", s)).toBe(true);
  });

  it("GD07-061 Fawn Farsia 【Attack】: exila 1 carta (Vagan) do trash e ativa 1 Resource descansado", () => {
    let s = game();
    const fawn = placeCard(s, "A", card("GD07-061"), "battleArea");
    const vagan = placeCard(s, "A", UNIT({ code: "TEST-VAGAN", traits: ["Vagan"] }), "trash");
    const rested = s.players.A.resourceArea[1].instanceId;
    findCard(s, rested).rested = true;
    s = act(s, "A", { kind: "declareAttack", attackerId: fawn, target: "player" });
    s = resolveWith(s, "A", { specId: "GD07-061-Attack", targetIds: [rested] });
    expect(inZone(s, "A", "exile", vagan)).toBe(true);
    expect(findCard(s, rested).rested).toBe(false);
  });

  it("GD07-062 Gato's Gelgoog 【Attack】: AP+1 só se a carta do topo for Unit (Zeon)", () => {
    let s = game();
    const gato = placeCard(s, "A", card("GD07-062"), "battleArea");
    const zeonUnit = onTop(s, "A", UNIT({ code: "TEST-ZU", traits: ["Zeon"] }));
    s = act(s, "A", { kind: "declareAttack", attackerId: gato, target: "player" });
    s = resolveIf(s, "A", { specId: "GD07-062-Attack" });
    expect(inZone(s, "A", "trash", zeonUnit)).toBe(true);
    expect(effectiveAp(findCard(s, gato), s)).toBe(5);

    let t = game();
    const gato2 = placeCard(t, "A", card("GD07-062"), "battleArea");
    onTop(t, "A", COMMAND({ code: "TEST-ZC", traits: ["Zeon"] }));
    t = act(t, "A", { kind: "declareAttack", attackerId: gato2, target: "player" });
    t = resolveIf(t, "A", { specId: "GD07-062-Attack" });
    expect(effectiveAp(findCard(t, gato2), t)).toBe(4);
  });

  it("GD07-063 Gelgoog Marine Commander 【During Pair】【Destroyed】: os 2 jogadores compram 1", () => {
    let s = game();
    const gelgoog = placeCard(s, "A", card("GD07-063"), "battleArea");
    const cima = placeCard(s, "A", card("GD07-103"), "battleArea");
    pair(s, gelgoog, cima);
    const wall = placeCard(s, "B", UNIT({ code: "TEST-WALL", ap: 9, hp: 9 }), "battleArea", { rested: true });
    const [a, b] = [handCount(s, "A"), handCount(s, "B")];
    s = toActionStep(s, gelgoog, { unitId: wall });
    s = runCombat(s);
    s = resolveIf(s, "A", { specId: "GD07-063-Destroyed" });
    expect(handCount(s, "A")).toBe(a + 1);
    expect(handCount(s, "B")).toBe(b + 1);
  });

  it("GD07-064 Cherudim 【Deploy】: só com Unit inimiga danificada em jogo", () => {
    let s = game();
    const cb = placeCard(s, "A", UNIT({ code: "TEST-CB", traits: ["CB"] }), "battleArea");
    placeCard(s, "B", UNIT({ code: "TEST-HURT" }), "battleArea", { damage: 1 });
    s = deploy(s, "GD07-064");
    s = resolveWith(s, "A", { specId: "GD07-064-Deploy", targetIds: [cb] });
    expect(findCard(s, cb).damageModifiers?.length ?? 0).toBeGreaterThan(0);

    let t = game();
    const cb2 = placeCard(t, "A", UNIT({ code: "TEST-CB", traits: ["CB"] }), "battleArea");
    placeCard(t, "B", UNIT({ code: "TEST-FINE" }), "battleArea");
    t = deploy(t, "GD07-064");
    t = resolveIf(t, "A", { specId: "GD07-064-Deploy", targetIds: [cb2] });
    expect(findCard(t, cb2).damageModifiers?.length ?? 0).toBe(0);
  });

  it("GD07-072 Jilsbain 【Deploy】: com Piloto (X-Rounder) em jogo, compra 1 e descarta 1", () => {
    let s = game();
    const unit = placeCard(s, "A", UNIT({ code: "TEST-U" }), "battleArea");
    const fram = placeCard(s, "A", card("GD07-101"), "battleArea");
    pair(s, unit, fram);
    const discard = placeCard(s, "A", UNIT({ code: "TEST-D" }), "hand");
    const before = handCount(s, "A");
    s = deploy(s, "GD07-072");
    s = resolveWith(s, "A", { specId: "GD07-072-Deploy", targetIds: [discard] });
    expect(handCount(s, "A")).toBe(before);
    expect(inZone(s, "A", "trash", discard)).toBe(true);
  });

  it("GD07-073 Banshee Norn 【Deploy】: Command branca do trash vai pra mão", () => {
    let s = game();
    const white = placeCard(s, "A", COMMAND({ code: "TEST-WC", color: "white" }), "trash");
    placeCard(s, "A", COMMAND({ code: "TEST-PC", color: "purple" }), "trash");
    s = deploy(s, "GD07-073");
    expect(entry(s, "A", "GD07-073-Deploy")?.trashSearch?.legalTrashIds).toEqual([white]);
    s = resolveWith(s, "A", { specId: "GD07-073-Deploy", targetIds: [white] });
    expect(inZone(s, "A", "hand", white)).toBe(true);
  });

  it("GD07-074 Burning Gundam: ganha <Suppression> depois de uma Command (Shuffle Alliance)", () => {
    let s = game();
    const burning = placeCard(s, "A", card("GD07-074"), "battleArea");
    expect(hasKeyword(findCard(s, burning), "Suppression", s)).toBe(false);
    const enemy = placeCard(s, "B", UNIT({ code: "TEST-E", ap: 5 }), "battleArea");
    s = play(s, "GD07-122", "Main", { target: [enemy] });
    s = resolveIf(s, "A", { specId: "GD07-122-Main", targetIds: [enemy] });
    expect(hasKeyword(findCard(s, burning), "Suppression", s)).toBe(true);
  });

  it("GD07-079 Jesta Cannon / GD07-087 Hurricane: <Blocker> pela condição do trash", () => {
    const s = game();
    const jesta = placeCard(s, "A", card("GD07-079"), "battleArea");
    const hurricane = placeCard(s, "A", card("GD07-087"), "battleArea");
    expect(hasKeyword(findCard(s, jesta), "Blocker", s)).toBe(false);
    expect(hasKeyword(findCard(s, hurricane), "Blocker", s)).toBe(false);
    for (let i = 0; i < 4; i++) placeCard(s, "A", COMMAND({ code: `TEST-C${i}` }), "trash");
    placeCard(s, "A", UNIT({ code: "TEST-MF", traits: ["MF"] }), "trash");
    expect(hasKeyword(findCard(s, jesta), "Blocker", s)).toBe(true);
    expect(hasKeyword(findCard(s, hurricane), "Blocker", s)).toBe(true);
  });

  it("GD07-087 Hurricane 【Attack】: AP-4 no turno (não fica negativo no ataque)", () => {
    let s = game();
    const hurricane = placeCard(s, "A", card("GD07-087"), "battleArea");
    s = act(s, "A", { kind: "declareAttack", attackerId: hurricane, target: "player" });
    s = resolveIf(s, "A", { specId: "GD07-087-Attack" });
    expect(effectiveAp(findCard(s, hurricane), s)).toBe(0);
  });

  it("GD07-086 Shining 【Destroyed】: compra 1 e descarta 1", () => {
    let s = game();
    const shining = placeCard(s, "A", card("GD07-086"), "battleArea");
    const keep = placeCard(s, "A", UNIT({ code: "TEST-KEEP" }), "hand");
    const wall = placeCard(s, "B", UNIT({ code: "TEST-WALL", ap: 9, hp: 9 }), "battleArea", { rested: true });
    s = toActionStep(s, shining, { unitId: wall });
    s = runCombat(s);
    s = resolveWith(s, "A", { specId: "GD07-086-Destroyed", targetIds: [keep] });
    expect(inZone(s, "A", "trash", keep)).toBe(true);
  });
});

describe("GD07 — Pilotos", () => {
  it("GD07-093 Louise: no seu turno, ao destruir em batalha, 1 Unit (A-Laws) recupera 2", () => {
    let s = game();
    const unit = placeCard(s, "A", UNIT({ code: "TEST-AL", ap: 5, traits: ["A-Laws"] }), "battleArea", { damage: 2 });
    const louise = placeCard(s, "A", card("GD07-093"), "battleArea");
    pair(s, unit, louise);
    const victim = placeCard(s, "B", UNIT({ code: "TEST-V", ap: 1, hp: 2 }), "battleArea", { rested: true });
    s = toActionStep(s, unit, { unitId: victim });
    s = runCombat(s);
    s = resolveWith(s, "A", { specId: "GD07-093-DestroyedEnemy", targetIds: [unit] });
    expect(findCard(s, unit).damage).toBeLessThanOrEqual(1);
  });

  it("GD07-094 Shiro: a Unit pareada não conta como \"other\" — precisa de 2 OUTRAS (SEA)", () => {
    let s = game();
    const seaUnit = placeCard(s, "A", UNIT({ code: "TEST-SEA0", traits: [SEA] }), "battleArea");
    placeCard(s, "A", UNIT({ code: "TEST-SEA1", traits: [SEA] }), "battleArea");
    const before = handCount(s, "A");
    s = deploy(s, "GD07-094", seaUnit);
    s = resolveIf(s, "A", { specId: "GD07-094-WhenPaired" });
    expect(handCount(s, "A")).toBe(before);

    let t = game();
    const seaUnit2 = placeCard(t, "A", UNIT({ code: "TEST-SEA0", traits: [SEA] }), "battleArea");
    placeCard(t, "A", UNIT({ code: "TEST-SEA1", traits: [SEA] }), "battleArea");
    placeCard(t, "A", UNIT({ code: "TEST-SEA2", traits: [SEA] }), "battleArea");
    const tBefore = handCount(t, "A");
    t = deploy(t, "GD07-094", seaUnit2);
    t = resolveIf(t, "A", { specId: "GD07-094-WhenPaired" });
    expect(handCount(t, "A")).toBe(tBefore + 1);
  });

  it("GD07-097 Norris: no seu turno, Unit (SEA) pareada não recebe dano de batalha de Lv.3 ou menor", () => {
    let s = game();
    const sea = placeCard(s, "A", UNIT({ code: "TEST-SEA", ap: 1, hp: 3, traits: [SEA] }), "battleArea");
    const norris = placeCard(s, "A", card("GD07-097"), "battleArea");
    pair(s, sea, norris);
    const lv3 = placeCard(s, "B", UNIT({ code: "TEST-LV3", level: 3, ap: 5, hp: 9 }), "battleArea", { rested: true });
    s = toActionStep(s, sea, { unitId: lv3 });
    s = runCombat(s);
    expect(findCard(s, sea).damage).toBe(0);
  });

  it("GD07-099 Allenby: só numa Unit (MF) a pareada ganha <Breach 1>", () => {
    const s = game();
    const mf = placeCard(s, "A", UNIT({ code: "TEST-MF", traits: ["MF"] }), "battleArea");
    const other = placeCard(s, "A", UNIT({ code: "TEST-OTHER" }), "battleArea");
    const allenby = placeCard(s, "A", card("GD07-099"), "battleArea");
    pair(s, mf, allenby);
    expect(keywordValue(findCard(s, mf), "Breach", s)).toBe(1);
    expect(hasKeyword(findCard(s, other), "Breach", s)).toBe(false);
    pair(s, other, allenby);
    findCard(s, mf).pairedPilotId = undefined;
    expect(hasKeyword(findCard(s, other), "Breach", s)).toBe(false);
  });

  it("GD07-101 Fram 【When Linked】: compra 1 só se a Unit estiver danificada", () => {
    let s = game();
    const fawn = placeCard(s, "A", card("GD07-061"), "battleArea", { damage: 1 });
    const before = handCount(s, "A");
    s = deploy(s, "GD07-101", fawn);
    s = resolveIf(s, "A", { specId: "GD07-101-WhenLinked" });
    expect(handCount(s, "A")).toBe(before + 1);
  });

  it("GD07-103 Cima 【When Paired】: carta (Zeon) no topo → AP+1 na Unit pareada", () => {
    let s = game();
    const unit = placeCard(s, "A", UNIT({ code: "TEST-U", ap: 3 }), "battleArea");
    onTop(s, "A", COMMAND({ code: "TEST-ZC", traits: ["Zeon"] }));
    s = deploy(s, "GD07-103", unit);
    s = resolveIf(s, "A", { specId: "GD07-103-WhenPaired" });
    expect(effectiveAp(findCard(s, unit), s)).toBe(3 + 1 + 1); // Piloto +1 e efeito +1
  });
});

describe("GD07 — Commands", () => {
  it("GD07-108 Senior Noncom 【Main】: 1 de dano numa descansada; 2 com 3+ Units suas", () => {
    let s = game();
    const victim = placeCard(s, "B", UNIT({ code: "TEST-V", hp: 5 }), "battleArea", { rested: true });
    s = play(s, "GD07-108", "Main", { target: [victim] });
    s = resolveIf(s, "A", { specId: "GD07-108-Main", targetIds: [victim] });
    expect(findCard(s, victim).damage).toBe(1);

    let t = game();
    const v2 = placeCard(t, "B", UNIT({ code: "TEST-V", hp: 5 }), "battleArea", { rested: true });
    for (let i = 0; i < 3; i++) placeCard(t, "A", UNIT({ code: `TEST-A${i}` }), "battleArea");
    t = play(t, "GD07-108", "Main", { target: [v2] });
    t = resolveIf(t, "A", { specId: "GD07-108-Main", targetIds: [v2] });
    expect(findCard(t, v2).damage).toBe(2);
  });

  it("GD07-111 Difference in Ability 【Action】: Unit batalhando um <Blocker> ganha <First Strike> na batalha", () => {
    let s = game();
    const attacker = placeCard(s, "A", UNIT({ code: "TEST-ATK", ap: 3, hp: 2 }), "battleArea");
    const blocker = placeCard(s, "B", UNIT({ code: "TEST-BLK", ap: 3, hp: 3, effectKeywords: ["Blocker"] }), "battleArea");
    s = act(s, "A", { kind: "declareAttack", attackerId: attacker, target: "player" });
    s = act(s, "B", { kind: "activateBlocker", blockerId: blocker });
    if (s.combat?.actionPriority === "B") s = act(s, "B", { kind: "passAction" });
    s = play(s, "GD07-111", "Action", { target: [attacker] });
    s = resolveIf(s, "A", { specId: "GD07-111-Action", targetIds: [attacker] });
    expect(hasKeyword(findCard(s, attacker), "First Strike", s)).toBe(true);
    s = runCombat(s);
    expect(inZone(s, "B", "trash", blocker)).toBe(true);
    expect(inZone(s, "A", "battleArea", attacker)).toBe(true);
  });

  it("GD07-117 Mandala-Enjin: 1 de dano a cada 4 Units (MF) no trash", () => {
    let s = game();
    for (let i = 0; i < 8; i++) placeCard(s, "A", UNIT({ code: `TEST-MF${i}`, traits: ["MF"] }), "trash");
    const victim = placeCard(s, "B", UNIT({ code: "TEST-V", hp: 9 }), "battleArea");
    s = play(s, "GD07-117", "Main", { target: [victim] });
    s = resolveIf(s, "A", { specId: "GD07-117-Main", targetIds: [victim] });
    expect(findCard(s, victim).damage).toBe(2);
  });

  it("GD07-119 Betrayal: destrói 1 Unit sua e o OPONENTE escolhe qual dele é destruída", () => {
    let s = game();
    const mine = placeCard(s, "A", UNIT({ code: "TEST-MINE" }), "battleArea");
    const theirs1 = placeCard(s, "B", UNIT({ code: "TEST-T1" }), "battleArea");
    const theirs2 = placeCard(s, "B", UNIT({ code: "TEST-T2" }), "battleArea");
    s = play(s, "GD07-119", "Main", { target: [mine] });
    s = resolveIf(s, "A", { specId: "GD07-119-Main", targetIds: [mine] });
    expect(inZone(s, "A", "trash", mine)).toBe(true);
    expect(entry(s, "B", "GD07-119-Then")?.legalTargets.sort()).toEqual([theirs1, theirs2].sort());
    s = resolveWith(s, "B", { specId: "GD07-119-Then", targetIds: [theirs2] });
    expect(inZone(s, "B", "trash", theirs2)).toBe(true);
    expect(inZone(s, "B", "battleArea", theirs1)).toBe(true);
  });

  it("GD07-119 Betrayal: sem Unit sua, não pode ser jogada", () => {
    const s = game();
    placeCard(s, "B", UNIT({ code: "TEST-T1" }), "battleArea");
    expect(() => play(s, "GD07-119", "Main")).toThrow();
  });

  it("GD07-121 Marie's Memories: reduz 2 na batalha; 3 numa Link Unit (CB)", () => {
    let s = game();
    const attacker = placeCard(s, "A", UNIT({ code: "TEST-ATK", ap: 1, hp: 3 }), "battleArea");
    const wall = placeCard(s, "B", UNIT({ code: "TEST-WALL", ap: 4, hp: 9 }), "battleArea", { rested: true });
    s = toActionStep(s, attacker, { unitId: wall });
    s = play(s, "GD07-121", "Action", { target: [attacker] });
    s = resolveIf(s, "A", { specId: "GD07-121-Action", targetIds: [attacker] });
    s = runCombat(s);
    expect(findCard(s, attacker).damage).toBe(2);

    let t = game();
    const cb = placeCard(t, "A", UNIT({ code: "TEST-CB", ap: 1, hp: 3, traits: ["CB"], link: { kind: "pilotName", values: ["Lockon"] } }), "battleArea");
    const lockon = placeCard(t, "A", PILOT({ code: "TEST-LOCKON", nameEn: "Lockon" }), "battleArea");
    pair(t, cb, lockon);
    const wall2 = placeCard(t, "B", UNIT({ code: "TEST-WALL", ap: 4, hp: 9 }), "battleArea", { rested: true });
    t = toActionStep(t, cb, { unitId: wall2 });
    t = play(t, "GD07-121", "Action", { target: [cb] });
    t = resolveIf(t, "A", { specId: "GD07-121-Action", targetIds: [cb] });
    t = runCombat(t);
    expect(findCard(t, cb).damage).toBe(1);
  });

  it("GD07-122 Erupting Burning Finger: AP-3; com Burning Gundam atacando, destrói 1 inimiga com 0 AP", () => {
    let s = game();
    const burning = placeCard(s, "A", card("GD07-074"), "battleArea");
    const victim = placeCard(s, "B", UNIT({ code: "TEST-V", ap: 3, hp: 9 }), "battleArea");
    s = toActionStep(s, burning, "player");
    s = play(s, "GD07-122", "Action", { target: [victim] });
    s = resolveIf(s, "A", { specId: "GD07-122-Action", targetIds: [victim] });
    expect(effectiveAp(findCard(s, victim), s)).toBe(0);
    expect(entry(s, "A", "GD07-122-Then")?.legalTargets).toEqual([victim]);
    s = resolveWith(s, "A", { specId: "GD07-122-Then", targetIds: [victim] });
    expect(inZone(s, "B", "trash", victim)).toBe(true);

    let t = game();
    const v2 = placeCard(t, "B", UNIT({ code: "TEST-V", ap: 3, hp: 9 }), "battleArea");
    t = play(t, "GD07-122", "Main", { target: [v2] });
    t = resolveIf(t, "A", { specId: "GD07-122-Main", targetIds: [v2] });
    expect(entry(t, "A", "GD07-122-Then")).toBeUndefined();
    expect(inZone(t, "B", "battleArea", v2)).toBe(true);
  });

  it("GD07-125 Anti Federation Group: 1 carta de Unit do trash do oponente vai pro fundo do deck dele (aproximação)", () => {
    let s = game();
    const unitCard = placeCard(s, "B", UNIT({ code: "TEST-BU" }), "trash");
    placeCard(s, "B", COMMAND({ code: "TEST-BC" }), "trash");
    s = play(s, "GD07-125", "Main");
    s = resolveIf(s, "A", { specId: "GD07-125-Main" });
    const deck = s.players.B.deck;
    expect(deck[deck.length - 1].instanceId).toBe(unitCard);
  });
});

describe("GD07 — Bases", () => {
  it("GD07-127 Lhasa Base: Unit (SEA) que destrói em batalha pode recuperar 1", () => {
    let s = game();
    placeCard(s, "A", card("GD07-127"), "baseSection");
    const sea = placeCard(s, "A", UNIT({ code: "TEST-SEA", ap: 5, hp: 4, traits: [SEA] }), "battleArea", { damage: 2 });
    const victim = placeCard(s, "B", UNIT({ code: "TEST-V", ap: 1, hp: 2 }), "battleArea", { rested: true });
    s = toActionStep(s, sea, { unitId: victim });
    s = runCombat(s);
    s = resolveWith(s, "A", { specId: "GD07-127-AllyDestroyedEnemy" });
    expect(findCard(s, sea).damage).toBe(2); // 2 de antes + 1 do combate - 1 curado
  });

  it("GD07-130 Arena 【Activate･Main】: depois de uma Command (Special Move), descansa a Base e ativa 1 Resource", () => {
    let s = game();
    const arena = placeCard(s, "A", card("GD07-130"), "baseSection");
    const enemy = placeCard(s, "B", UNIT({ code: "TEST-E", hp: 9 }), "battleArea");
    s = play(s, "GD07-117", "Main", { target: [enemy] });
    s = resolveIf(s, "A", { specId: "GD07-117-Main", targetIds: [enemy] });
    const rested = s.players.A.resourceArea.find((r) => r.rested)!.instanceId;
    s = act(s, "A", { kind: "activateAbility", sourceInstanceId: arena, targets: { target: [rested] } });
    s = resolveIf(s, "A", { specId: "GD07-130-ActivateMain", targetIds: [rested] });
    expect(findCard(s, arena).rested).toBe(true);
    expect(findCard(s, rested).rested).toBe(false);
  });
});
