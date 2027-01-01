import { describe, expect, it } from "vitest";
import { createGame } from "./setup";
import type { CardDef, GameState, PlayerId } from "./types";
import { effectiveAp, hasKeyword, keywordValue, satisfiesLinkCondition } from "./types";
import { advanceToMainPhase } from "./phases";
import { applyPlayerAction, type PlayerAction } from "./actions";
import { findCard } from "./events";
import { enumerateLegalActions } from "./legalActions";
import { placeCard } from "./__testkit__/cardHarness";
import { buildSt07DeckList } from "../fixtures/st07Deck";
import { buildSt08DeckList } from "../fixtures/st08Deck";
import { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } from "../content";
import { getCardDefByCode } from "../content/allCardDefs";

/** W14b — GD07 (Blazing Fist, prévia): as 22 cartas reveladas entre 21 e 31/12/2026. */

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
const inZone = (s: GameState, p: PlayerId, zone: "hand" | "trash" | "exile" | "battleArea" | "deck" | "baseSection" | "resourceArea", id: string) =>
  s.players[p][zone].some((c) => c.instanceId === id);
const deploy = (s: GameState, code: string, pairWithUnitId?: string) =>
  act(s, "A", { kind: "deployCard", cardInstanceId: placeCard(s, "A", card(code), "hand"), ...(pairWithUnitId ? { pairWithUnitId } : {}) });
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
const handCount = (s: GameState, p: PlayerId) => s.players[p].hand.length;

const deployUnit = (s: GameState, p: PlayerId, extra: Partial<CardDef> = {}) => placeCard(s, p, UNIT(extra), "battleArea");
/** pareia da mão (dispara 【When Paired】/【When Linked】) */
const pairFromHand = (s: GameState, pilot: CardDef, unitId: string) =>
  act(s, "A", { kind: "deployCard", cardInstanceId: placeCard(s, "A", pilot, "hand"), pairWithUnitId: unitId });
const damageOf = (s: GameState, id: string) => findCard(s, id).damage;
const attack = (s: GameState, attackerId: string, target: { unitId: string } | "player" = "player") => act(s, "A", { kind: "declareAttack", attackerId, target });
const canAttack = (s: GameState, attackerId: string, unitId: string) =>
  enumerateLegalActions(s, "A", ALL_EFFECT_SPECS, { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver }).some(
    (a) => a.kind === "declareAttack" && a.attackerId === attackerId && typeof a.target === "object" && a.target.unitId === unitId,
  );

describe("GD07 — segunda leva da prévia (W14b): dados", () => {
  it("as 22 cartas estão no motor com cor, nível, custo e valores da imagem oficial; a GD07-025 (incompleta) não", () => {
    const row = (n: string) => {
      const c = card(`GD07-${n}`);
      return [c.color, c.level, c.cost, c.ap, c.hp].join(" ");
    };
    expect(Object.fromEntries(["004", "011", "018", "021", "022", "024", "036", "043", "047", "054", "055"].map((n) => [n, row(n)]))).toEqual({
      "004": "blue 3 2 3 2", "011": "blue 4 3 3 4", "018": "blue 3 2 3 3", "021": "green 4 2 4 3", "022": "green 7 5 5 5", "024": "green 8 7 5 6",
      "036": "green 7 5 6 4", "043": "red 4 3 3 3", "047": "red 5 3 4 4", "054": "red 3 2 3 2", "055": "purple 5 4 4 4",
    });
    expect(Object.fromEntries(["060", "076", "078", "081", "083", "095", "098", "102", "104", "105", "128"].map((n) => [n, row(n)]))).toEqual({
      "060": "purple 7 5 5 5", "076": "white 5 3 4 4", "078": "white 6 4 4 5", "081": "white 5 3 5 4", "083": "white 5 3 3 5", "095": "green 4 1 1 2",
      "098": "red 5 1 2 2", "102": "purple 4 1 2 1", "104": "white 4 1 1 2", "105": "white 4 1 2 1", "128": "red 4 1 0 5",
    });
    expect(getCardDefByCode("GD07-025")).toBeUndefined();
  });

  it("vínculos novos: Lockon (Lyle) liga nas Units de [Lockon Stratos]; Captain Ash também é [Asemu Asuno]", () => {
    expect(satisfiesLinkCondition(card("GD07-102"), card("GD07-055"))).toBe(true);
    expect(satisfiesLinkCondition(card("GD07-104"), card("GD07-078"))).toBe(true);
    expect(satisfiesLinkCondition(PILOT({ nameEn: "Asemu Asuno" }), card("GD07-078"))).toBe(true);
    expect(satisfiesLinkCondition(PILOT({ traits: ["Space Pirates"] }), card("GD07-078"))).toBe(true);
    expect(satisfiesLinkCondition(card("GD07-095"), card("GD07-021"))).toBe(true);
    expect(satisfiesLinkCondition(card("GD07-105"), card("GD07-083"))).toBe(true);
    expect(satisfiesLinkCondition(card("GD07-098"), card("GD07-047"))).toBe(true);
  });
});

describe("GD07 — segunda leva: Units azuis e verdes", () => {
  it("GD07-004 Gundam Ground Type: escolhe 2 Units suas, AP+1 no turno", () => {
    const s = game();
    const gt = placeCard(s, "A", card("GD07-004"), "battleArea");
    const a = deployUnit(s, "A");
    const b = deployUnit(s, "A");
    let t = attack(s, gt);
    expect(entry(t, "A", "GD07-004-Attack")?.targetCount).toEqual({ min: 2, max: 2 });
    t = resolveWith(t, "A", { specId: "GD07-004-Attack", targetIds: [gt, b] });
    expect([gt, a, b].map((id) => effectiveAp(findCard(t, id), t))).toEqual([4, 3, 4]);
  });

  it("GD07-011 Ahead: só como Link Unit; devolve Unit com 2 ou menos de HP", () => {
    const s = game();
    const ahead = placeCard(s, "A", card("GD07-011"), "battleArea");
    const fraca = deployUnit(s, "B", { hp: 2 });
    const forte = deployUnit(s, "B", { hp: 3 });
    expect(entry(attack(s, ahead), "A", "GD07-011-Attack")).toBeUndefined();
    pair(s, ahead, placeCard(s, "A", PILOT({ traits: ["A-Laws"] }), "battleArea"));
    let t = attack(s, ahead);
    expect(entry(t, "A", "GD07-011-Attack")?.legalTargets).toEqual([fraca]);
    t = resolveWith(t, "A", { specId: "GD07-011-Attack", targetIds: [fraca] });
    expect(inZone(t, "B", "hand", fraca)).toBe(true);
    expect(inZone(t, "B", "battleArea", forte)).toBe(true);
  });

  it("GD07-018 GN-X III: recupera 1 HP de uma Unit (A-Laws)", () => {
    const s = game();
    const gnx = placeCard(s, "A", card("GD07-018"), "battleArea");
    const outra = deployUnit(s, "A", { traits: ["CB"] });
    findCard(s, gnx).damage = 2;
    let t = attack(s, gnx);
    expect(entry(t, "A", "GD07-018-Attack")?.legalTargets).not.toContain(outra);
    t = resolveWith(t, "A", { specId: "GD07-018-Attack", targetIds: [gnx] });
    expect(damageOf(t, gnx)).toBe(1);
  });

  it("GD07-021 Apsaras II: destruída com Piloto, revela 1 Piloto (Southeast Asian Battlefront) do topo 3", () => {
    const run = (paired: boolean) => {
      const s = game();
      const aps = placeCard(s, "A", card("GD07-021"), "battleArea");
      if (paired) pair(s, aps, placeCard(s, "A", PILOT(), "battleArea"));
      findCard(s, aps).damage = 2;
      const wall = deployUnit(s, "B", { ap: 9, hp: 9 });
      findCard(s, wall).rested = true;
      onTop(s, "A", UNIT({ traits: [SEA] }));
      onTop(s, "A", PILOT({ traits: ["Zeon"] }));
      const aina = onTop(s, "A", card("GD07-095"));
      return { t: runCombat(attack(s, aps, { unitId: wall })), aina };
    };
    expect(pending(run(false).t, "A")).toBeNull();
    const { t, aina } = run(true);
    expect(entry(t, "A", "GD07-021-Destroyed")?.deckTopReveal?.revealableIds).toEqual([aina]);
    const u = resolveWith(t, "A", { specId: "GD07-021-Destroyed", targetIds: [aina] });
    expect(inZone(u, "A", "hand", aina)).toBe(true);
  });

  it("GD07-022 AGE-3 Fortress: <Repair 2> só com Piloto (Asuno Family); 【Deploy】 libera ataque a Unit ativa de Lv.6 ou menor", () => {
    let s = game();
    const age = deployUnit(s, "A", { traits: ["AGE System"] });
    const lv6 = deployUnit(s, "B", { level: 6 });
    const lv7 = deployUnit(s, "B", { level: 7 });
    expect(canAttack(s, age, lv6)).toBe(false);
    s = deploy(s, "GD07-022");
    s = resolveWith(s, "A", { specId: "GD07-022-Deploy", targetIds: [age] });
    expect([canAttack(s, age, lv6), canAttack(s, age, lv7)]).toEqual([true, false]);
    const fortress = s.players.A.battleArea.find((c) => c.def.code === "GD07-022")!.instanceId;
    expect(hasKeyword(findCard(s, fortress), "Repair", s)).toBe(false);
    pair(s, fortress, placeCard(s, "A", PILOT({ traits: ["Asuno Family"] }), "battleArea"));
    expect(keywordValue(findCard(s, fortress), "Repair", s)).toBe(2);
  });

  it("GD07-024 AGE-FX: revela até 2 Units (AGE System) do topo 3; a terceira vai pro fundo", () => {
    const setup = () => {
      const s = game();
      const fx = placeCard(s, "A", card("GD07-024"), "battleArea");
      const c = onTop(s, "A", card("GD07-022"));
      const b = onTop(s, "A", COMMAND());
      const a = onTop(s, "A", card("GD07-036"));
      return { t: pairFromHand(s, PILOT({ nameEn: "Kio Asuno" }), fx), a, b, c };
    };
    const { t, a, b, c } = setup();
    const q = entry(t, "A", "GD07-024-WhenLinked")!;
    expect([q.deckTopReveal?.max, q.deckTopReveal?.revealableIds]).toEqual([2, [a, c]]);
    // a enumeração (bot) oferece nenhuma, cada uma e as duas
    const picks = enumerateLegalActions(t, "A", ALL_EFFECT_SPECS, { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver })
      .filter((x) => x.kind === "resolveAbility")
      .map((x) => (x.kind === "resolveAbility" ? x.resolutions[0].targetIds.length : -1));
    expect(picks.sort()).toEqual([0, 1, 1, 2]);
    const duas = resolveWith(t, "A", { specId: "GD07-024-WhenLinked", targetIds: [a, c] });
    expect([inZone(duas, "A", "hand", a), inZone(duas, "A", "hand", c), inZone(duas, "A", "hand", b)]).toEqual([true, true, false]);
    expect(duas.players.A.deck[duas.players.A.deck.length - 1].instanceId).toBe(b);
    const nenhuma = resolveWith(t, "A", { specId: "GD07-024-WhenLinked", targetIds: [] });
    expect(nenhuma.players.A.deck.slice(-3).map((x) => x.instanceId).sort()).toEqual([a, b, c].sort());
    expect(() => resolveWith(t, "A", { specId: "GD07-024-WhenLinked", targetIds: [a, b] })).toThrow();
    expect(() => resolveWith(t, "A", { specId: "GD07-024-WhenLinked", targetIds: [a, a] })).toThrow();
  });

  it("carta que revela 1 continua recusando 2 (GD07-021)", () => {
    const s = game();
    const aps = placeCard(s, "A", card("GD07-021"), "battleArea");
    pair(s, aps, placeCard(s, "A", PILOT(), "battleArea"));
    findCard(s, aps).damage = 2;
    const wall = deployUnit(s, "B", { ap: 9, hp: 9 });
    findCard(s, wall).rested = true;
    const p1 = onTop(s, "A", card("GD07-095"));
    const p2 = onTop(s, "A", card("GD07-095"));
    const t = runCombat(attack(s, aps, { unitId: wall }));
    expect(() => resolveWith(t, "A", { specId: "GD07-021-Destroyed", targetIds: [p1, p2] })).toThrow(/no máximo 1/);
  });

  it("GD07-036 AGE-3 Orbital: com Piloto (Asuno Family), 2 de dano em todas as inimigas com <Blocker>", () => {
    const s = game();
    const orbital = placeCard(s, "A", card("GD07-036"), "battleArea");
    const b1 = deployUnit(s, "B", { hp: 5, effectKeywords: ["Blocker"] });
    const b2 = deployUnit(s, "B", { hp: 5, effectKeywords: ["Blocker"] });
    const sem = deployUnit(s, "B", { hp: 5 });
    const semPiloto = attack(s, orbital);
    expect([b1, b2, sem].map((id) => damageOf(semPiloto, id))).toEqual([0, 0, 0]);
    pair(s, orbital, placeCard(s, "A", PILOT({ traits: ["Asuno Family"] }), "battleArea"));
    const t = attack(s, orbital);
    expect([b1, b2, sem].map((id) => damageOf(t, id))).toEqual([2, 2, 0]);
  });
});

describe("GD07 — segunda leva: Units vermelhas e roxas", () => {
  it("GD07-043 Seravee: 【Deploy】 e 【Destroyed】 dão 1 de dano em inimiga com 5 ou menos de AP", () => {
    let s = game();
    const alvo = deployUnit(s, "B", { ap: 5, hp: 5 });
    const forte = deployUnit(s, "B", { ap: 6, hp: 9 });
    findCard(s, forte).rested = true;
    s = deploy(s, "GD07-043");
    expect(entry(s, "A", "GD07-043-Deploy")?.legalTargets).toEqual([alvo]);
    s = resolveWith(s, "A", { specId: "GD07-043-Deploy", targetIds: [alvo] });
    expect(damageOf(s, alvo)).toBe(1);
    const seravee = s.players.A.battleArea.find((c) => c.def.code === "GD07-043")!;
    seravee.enteredZoneOnTurn = 0;
    s = runCombat(attack(s, seravee.instanceId, { unitId: forte }));
    s = resolveWith(s, "A", { specId: "GD07-043-Destroyed", targetIds: [alvo] });
    expect(damageOf(s, alvo)).toBe(2);
  });

  it("GD07-047 00 Gundam: descarta 1 e compra 1, ou recusa", () => {
    const s = game();
    const lixo = placeCard(s, "A", COMMAND(), "hand");
    const t = deploy(s, "GD07-047");
    const sim = resolveWith(t, "A", { specId: "GD07-047-Deploy", targetIds: [lixo] });
    expect([inZone(sim, "A", "trash", lixo), handCount(sim, "A")]).toEqual([true, 1]);
    const nao = resolveWith(t, "A", { specId: "GD07-047-Deploy", activate: false });
    expect([inZone(nao, "A", "hand", lixo), handCount(nao, "A")]).toEqual([true, 1]);
  });

  it("GD07-054 Seraphim: só inimiga sem dano", () => {
    const s = game();
    const seraphim = placeCard(s, "A", card("GD07-054"), "battleArea");
    const inteira = deployUnit(s, "B");
    const ferida = deployUnit(s, "B");
    findCard(s, ferida).damage = 1;
    let t = attack(s, seraphim);
    expect(entry(t, "A", "GD07-054-Attack")?.legalTargets).toEqual([inteira]);
    t = resolveWith(t, "A", { specId: "GD07-054-Attack", targetIds: [inteira] });
    expect(damageOf(t, inteira)).toBe(1);
  });

  it("GD07-055 Cherudim: destruída como Link Unit compra 2; só pareada, compra 1", () => {
    const run = (pilot: CardDef) => {
      const s = game();
      const cher = placeCard(s, "A", card("GD07-055"), "battleArea");
      pair(s, cher, placeCard(s, "A", pilot, "battleArea"));
      const wall = deployUnit(s, "B", { ap: 9, hp: 9 });
      findCard(s, wall).rested = true;
      const lixo = placeCard(s, "A", COMMAND(), "hand");
      const t = runCombat(attack(s, cher, { unitId: wall }));
      return { nao: resolveWith(t, "A", { specId: "GD07-055-Destroyed", activate: false }), sim: resolveWith(t, "A", { specId: "GD07-055-Destroyed", targetIds: [lixo] }) };
    };
    const link = run(card("GD07-102"));
    expect([handCount(link.sim, "A"), handCount(link.nao, "A")]).toEqual([2, 1]);
    expect(handCount(run(PILOT()).sim, "A")).toBe(1);
  });

  it("GD07-055 Cherudim: ao linkar, destruir carta da área de escudo com dano de batalha destrói inimiga com 2+ de dano", () => {
    const s = game();
    const cher = placeCard(s, "A", card("GD07-055"), "battleArea");
    const ferida = deployUnit(s, "B", { hp: 5 });
    const pouco = deployUnit(s, "B", { hp: 5 });
    findCard(s, ferida).damage = 2;
    findCard(s, pouco).damage = 1;
    let t = pairFromHand(s, PILOT({ nameEn: "Lockon Stratos" }), cher);
    t = runCombat(attack(t, cher));
    expect(entry(t, "A", "GD07-055-Granted")?.legalTargets).toEqual([ferida]);
    t = resolveWith(t, "A", { specId: "GD07-055-Granted", targetIds: [ferida] });
    expect(inZone(t, "B", "trash", ferida)).toBe(true);
    // sem linkar neste turno, o ganho não existe
    const u = game();
    const outra = placeCard(u, "A", card("GD07-055"), "battleArea");
    pair(u, outra, placeCard(u, "A", card("GD07-102"), "battleArea"));
    findCard(u, deployUnit(u, "B", { hp: 5 })).damage = 2;
    expect(pending(runCombat(attack(u, outra)), "A")).toBeNull();
  });

  it("GD07-060 Ghirarga: mói 2; com uma carta (Vagan), 1 de dano nela e na inimiga escolhida", () => {
    const run = (vagan: boolean) => {
      const s = game();
      const ghi = placeCard(s, "A", card("GD07-060"), "battleArea");
      const alvo = deployUnit(s, "B");
      const b = onTop(s, "A", COMMAND({ traits: vagan ? ["Vagan"] : [] }));
      const a = onTop(s, "A", UNIT());
      return { t: pairFromHand(s, PILOT(), ghi), ghi, alvo, moidas: [a, b] };
    };
    const sem = run(false);
    expect(sem.moidas.every((id) => inZone(sem.t, "A", "trash", id))).toBe(true);
    expect(pending(sem.t, "A")).toBeNull();
    const com = run(true);
    // a escolha só abre depois das 2 cartas no trash
    expect(com.moidas.every((id) => inZone(com.t, "A", "trash", id))).toBe(true);
    const t = resolveWith(com.t, "A", { specId: "GD07-060-Then", targetIds: [com.alvo] });
    expect([damageOf(t, com.ghi), damageOf(t, com.alvo)]).toEqual([1, 1]);
  });
});

describe("GD07 — segunda leva: Units brancas", () => {
  it("GD07-076 Gundam Rose: AP-2 em inimiga de Lv.4 ou menor", () => {
    const s = game();
    const lv4 = deployUnit(s, "B", { level: 4 });
    deployUnit(s, "B", { level: 5 });
    let t = deploy(s, "GD07-076");
    expect(entry(t, "A", "GD07-076-Deploy")?.legalTargets).toEqual([lv4]);
    t = resolveWith(t, "A", { specId: "GD07-076-Deploy", targetIds: [lv4] });
    expect(effectiveAp(findCard(t, lv4), t)).toBe(1);
  });

  it("GD07-078 Dark Hound: dano de batalha e sobreviveu → descansa inimiga de Lv.5 ou menor (1× por turno)", () => {
    const setup = (extra: { paired?: boolean; ap?: number } = {}) => {
      const s = game();
      const hound = placeCard(s, "A", card("GD07-078"), "battleArea");
      if (extra.paired !== false) pair(s, hound, placeCard(s, "A", PILOT(), "battleArea"));
      const wall = deployUnit(s, "B", { ap: extra.ap ?? 2, hp: 9, level: 6 });
      findCard(s, wall).rested = true;
      const lv5 = deployUnit(s, "B", { level: 5 });
      return { t: runCombat(attack(s, hound, { unitId: wall })), hound, lv5 };
    };
    const ok = setup();
    expect(entry(ok.t, "A", "GD07-078-DamagedByEnemy")?.legalTargets).toEqual([ok.lv5]);
    const t = resolveWith(ok.t, "A", { specId: "GD07-078-DamagedByEnemy", targetIds: [ok.lv5] });
    expect(findCard(t, ok.lv5).rested).toBe(true);
    // destruída na troca, sem Piloto, ou dano 0: não reage
    expect(pending(setup({ ap: 9 }).t, "A")).toBeNull();
    expect(pending(setup({ paired: false }).t, "A")).toBeNull();
    expect(pending(setup({ ap: 0 }).t, "A")).toBeNull();
  });

  it("GD07-078 Dark Hound: dano de efeito não ativa nem gasta o 1× por turno", () => {
    const s = game();
    const hound = placeCard(s, "B", card("GD07-078"), "battleArea");
    pair(s, hound, placeCard(s, "B", PILOT(), "battleArea"));
    deployUnit(s, "A", { level: 2 });
    let t = deploy(s, "GD07-043");
    t = resolveWith(t, "A", { specId: "GD07-043-Deploy", targetIds: [hound] });
    expect(damageOf(t, hound)).toBe(1);
    expect(pending(t, "B")).toBeNull();
    expect(findCard(t, hound).usedKeywordsThisTurn).toEqual([]);
  });

  it("GD07-083 Jesta: AP+2 com 4 Commands no trash", () => {
    const s = game();
    const jesta = placeCard(s, "A", card("GD07-083"), "battleArea");
    for (let i = 0; i < 3; i++) placeCard(s, "A", COMMAND(), "trash");
    expect(effectiveAp(findCard(s, jesta), s)).toBe(3);
    placeCard(s, "A", COMMAND(), "trash");
    expect(effectiveAp(findCard(s, jesta), s)).toBe(5);
  });
});

describe("GD07 — segunda leva: Pilotos e Base", () => {
  it("GD07-095 Aina: 2 de dano em <Blocker> de Lv. igual ou menor que a Unit pareada", () => {
    const s = game();
    const unit = deployUnit(s, "A", { level: 4 });
    pair(s, unit, placeCard(s, "A", card("GD07-095"), "battleArea"));
    const lv4 = deployUnit(s, "B", { level: 4, hp: 5, effectKeywords: ["Blocker"] });
    deployUnit(s, "B", { level: 5, effectKeywords: ["Blocker"] });
    deployUnit(s, "B", { level: 1 });
    let t = attack(s, unit);
    expect(entry(t, "A", "GD07-095-Attack")?.legalTargets).toEqual([lv4]);
    t = resolveWith(t, "A", { specId: "GD07-095-Attack", targetIds: [lv4] });
    expect(damageOf(t, lv4)).toBe(2);
  });

  it("GD07-098 Setsuna: no turno em que pareia, a Unit ganha 【Attack】 com 1 de dano; no seguinte, não", () => {
    const s = game();
    const unit = deployUnit(s, "A");
    const outra = deployUnit(s, "A");
    const alvo = deployUnit(s, "B", { hp: 5 });
    const pareada = pairFromHand(s, card("GD07-098"), unit);
    // só o ataque desta Unit
    expect(pending(attack(pareada, outra), "A")).toBeNull();
    let t = attack(pareada, unit);
    expect(entry(t, "A", "GD07-098-Granted")?.legalTargets).toEqual([alvo]);
    t = resolveWith(t, "A", { specId: "GD07-098-Granted", targetIds: [alvo] });
    expect(damageOf(t, alvo)).toBe(1);
    expect(t.combat?.step).toBe("block"); // o ataque segue depois da escolha
    const depois: GameState = { ...pareada, turnNumber: pareada.turnNumber + 2 };
    expect(pending(attack(depois, unit), "A")).toBeNull();
  });

  it("GD07-102 Lockon (Lyle): o próximo dano da inimiga escolhida é 1 maior, uma vez, e só neste turno", () => {
    const s = game();
    const unit = deployUnit(s, "A");
    const alvo = deployUnit(s, "B", { ap: 5, hp: 9 });
    let t = pairFromHand(s, card("GD07-102"), unit);
    t = resolveWith(t, "A", { specId: "GD07-102-WhenPaired", targetIds: [alvo] });
    const armado = t;
    const seravee = (st: GameState) => {
      const u = deploy(st, "GD07-043");
      return resolveWith(u, "A", { specId: "GD07-043-Deploy", targetIds: [alvo] });
    };
    t = seravee(t);
    expect(damageOf(t, alvo)).toBe(2);
    t = seravee(t);
    expect(damageOf(t, alvo)).toBe(3);
    const outroTurno: GameState = { ...armado, turnNumber: armado.turnNumber + 2 };
    expect(damageOf(seravee(outroTurno), alvo)).toBe(1);
    // vale pro dano de batalha
    findCard(armado, alvo).rested = true;
    const atacante = placeCard(armado, "A", UNIT({ ap: 3, hp: 9 }), "battleArea");
    expect(damageOf(runCombat(attack(armado, atacante, { unitId: alvo })), alvo)).toBe(4);
  });

  it("GD07-102 Lockon (Lyle): soma antes das reduções; dano reduzido a 0 não gasta o aumento", () => {
    const s = game();
    const unit = deployUnit(s, "A");
    const alvo = deployUnit(s, "B", { ap: 3, hp: 9, damageReductions: [{ amount: 2, kind: "effect" }] });
    let t = pairFromHand(s, card("GD07-102"), unit);
    t = resolveWith(t, "A", { specId: "GD07-102-WhenPaired", targetIds: [alvo] });
    t = deploy(t, "GD07-043");
    t = resolveWith(t, "A", { specId: "GD07-043-Deploy", targetIds: [alvo] });
    expect(damageOf(t, alvo)).toBe(0); // 1 + 1 − 2
    findCard(t, alvo).rested = true;
    const atacante = placeCard(t, "A", UNIT({ ap: 3, hp: 9 }), "battleArea");
    expect(damageOf(runCombat(attack(t, atacante, { unitId: alvo })), alvo)).toBe(4);
  });

  it("GD07-104 Captain Ash: ao linkar, todas as inimigas ficam com AP-1", () => {
    const s = game();
    const hound = placeCard(s, "A", card("GD07-078"), "battleArea");
    const e1 = deployUnit(s, "B");
    const e2 = deployUnit(s, "B", { ap: 1 });
    const t = pairFromHand(s, card("GD07-104"), hound);
    expect([e1, e2].map((id) => effectiveAp(findCard(t, id), t))).toEqual([2, 0]);
    // só pareado (sem Link) não ativa
    const u = game();
    const unit = deployUnit(u, "A");
    const e3 = deployUnit(u, "B");
    const v = pairFromHand(u, card("GD07-104"), unit);
    expect(effectiveAp(findCard(v, e3), v)).toBe(3);
  });

  it("GD07-105 Nigel: <Blocker> enquanto um efeito aumenta o AP; o AP do próprio Piloto não conta", () => {
    const s = game();
    const jesta = placeCard(s, "A", card("GD07-083"), "battleArea");
    pair(s, jesta, placeCard(s, "A", card("GD07-105"), "battleArea"));
    expect(effectiveAp(findCard(s, jesta), s)).toBe(5);
    expect(hasKeyword(findCard(s, jesta), "Blocker", s)).toBe(false);
    // redução não é aumento
    findCard(s, jesta).statModifiers.push({ stat: "ap", amount: -1, duration: "endOfTurn", appliedOnTurn: s.turnNumber });
    expect(hasKeyword(findCard(s, jesta), "Blocker", s)).toBe(false);
    // aumento contínuo dela mesma (4 Commands no trash)
    for (let i = 0; i < 4; i++) placeCard(s, "A", COMMAND(), "trash");
    expect(hasKeyword(findCard(s, jesta), "Blocker", s)).toBe(true);
    // aumento do turno
    const u = game();
    const unit = deployUnit(u, "A");
    pair(u, unit, placeCard(u, "A", card("GD07-105"), "battleArea"));
    findCard(u, unit).statModifiers.push({ stat: "ap", amount: 1, duration: "endOfTurn", appliedOnTurn: u.turnNumber });
    expect(hasKeyword(findCard(u, unit), "Blocker", u)).toBe(true);
  });

  it("GD07-105 Nigel: bônus de AP que depende do próprio <Blocker> não entra em laço", () => {
    const s = game();
    const unit = deployUnit(s, "A");
    pair(s, unit, placeCard(s, "A", card("GD07-105"), "battleArea"));
    placeCard(
      s,
      "A",
      UNIT({ staticAbilities: [{ condition: "always", scope: "allFriendlyUnits", stat: "ap", amount: 1, targetCondition: { kind: "hasKeyword", keyword: "Blocker" } }] }),
      "battleArea",
    );
    expect(hasKeyword(findCard(s, unit), "Blocker", s)).toBe(false);
    expect(effectiveAp(findCard(s, unit), s)).toBe(5);
  });

  it("GD07-128 Ptolemaios 2: escudo pra mão e, no seu turno, (CB) pode atacar Unit ativa de Lv.3 ou menor", () => {
    const s = game();
    const cb = deployUnit(s, "A", { traits: ["CB"] });
    const outra = deployUnit(s, "A");
    const lv3 = deployUnit(s, "B", { level: 3 });
    const lv4 = deployUnit(s, "B", { level: 4 });
    let t = deploy(s, "GD07-128");
    expect(entry(t, "A", "GD07-128-Deploy")?.legalTargets).toEqual([cb]);
    t = resolveWith(t, "A", { specId: "GD07-128-Deploy", targetIds: [cb] });
    expect([handCount(t, "A"), t.players.A.shields.length]).toEqual([1, 2]);
    expect([canAttack(t, cb, lv3), canAttack(t, cb, lv4), canAttack(t, outra, lv3)]).toEqual([true, false, false]);
  });

  it("GD07-128 no 【Burst】 (turno do oponente): deploya e dá o escudo, sem escolher Unit", () => {
    const s = game();
    s.players.B.shields = [];
    placeCard(s, "B", card("GD07-128"), "shields");
    const resto = placeCard(s, "B", SHIELD, "shields");
    deployUnit(s, "B", { traits: ["CB"] });
    const atacante = deployUnit(s, "A");
    let t = runCombat(attack(s, atacante));
    expect(t.pendingDecision.B?.kind).toBe("burst");
    t = act(t, "B", { kind: "resolveBurstDecision", activate: true });
    expect(t.players.B.baseSection.map((c) => c.def.code)).toEqual(["GD07-128"]);
    expect(inZone(t, "B", "hand", resto)).toBe(true);
    expect(pending(t, "B")).toBeNull();
  });
});

describe('"with battle damage": o dano do <Breach> é de efeito (Q151/Q539)', () => {
  /** Unit `code` com <Breach 1> destrói uma Unit inimiga; o <Breach> leva o escudo */
  const breach = (code: string, prep?: (s: GameState, id: string) => void) => {
    const s = game();
    const unit = placeCard(s, "A", card(code), "battleArea");
    findCard(s, unit).keywordGrants.push({ keyword: "Breach 1", duration: "endOfTurn", appliedOnTurn: s.turnNumber });
    prep?.(s, unit);
    const victim = deployUnit(s, "B", { ap: 0, hp: 1 });
    findCard(s, victim).rested = true;
    deployUnit(s, "B", { ap: 2, hp: 5, level: 3 });
    const t = runCombat(attack(s, unit, { unitId: victim }));
    expect(t.players.B.shields.length).toBe(2);
    return { t, unit };
  };

  it("ST10-001 não fica ativa pelo escudo que o <Breach> destruiu", () => {
    const { t, unit } = breach("ST10-001");
    expect(findCard(t, unit).rested).toBe(true);
    // no ataque direto continua valendo
    const s = game();
    const direto = placeCard(s, "A", card("ST10-001"), "battleArea");
    expect(findCard(runCombat(attack(s, direto)), direto).rested).toBe(false);
  });

  it("GD05-035 (\"with damage\") continua reagindo ao <Breach>", () => {
    const { t } = breach("GD05-035");
    expect(entry(t, "A", "GD05-035-Reaction")).toBeDefined();
  });

  it("GD07-055: o efeito ganho também não reage ao <Breach>", () => {
    const s = game();
    const cher = placeCard(s, "A", card("GD07-055"), "battleArea");
    findCard(s, cher).keywordGrants.push({ keyword: "Breach 1", duration: "endOfTurn", appliedOnTurn: s.turnNumber });
    const victim = deployUnit(s, "B", { ap: 0, hp: 1 });
    findCard(s, victim).rested = true;
    findCard(s, deployUnit(s, "B", { hp: 5 })).damage = 2;
    const t = runCombat(attack(pairFromHand(s, PILOT({ nameEn: "Lockon Stratos" }), cher), cher, { unitId: victim }));
    expect(t.players.B.shields.length).toBe(2);
    expect(pending(t, "A")).toBeNull();
  });
});
