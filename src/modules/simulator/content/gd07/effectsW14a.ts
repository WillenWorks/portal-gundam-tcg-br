import type { EffectSpec } from "../../engine/effectSpec";
import { EX_RESOURCE_TOKEN } from "../../engine/setup";

/**
 * GD07 (Blazing Fist) — W14a, PRÉVIA: as 52 cartas reveladas nos spoilers oficiais até 20/12/2026. Texto em
 * `data/gcg-official-cards.json` (`preview: true`); quando a lista oficial sair, os testes de cláusula apontam o que
 * mudou. Sem FAQ oficial ainda — onde o texto deixa dúvida, o comentário diz a leitura adotada.
 * Cláusulas que pedem motor novo estão em `content/deferred.ts` (W14b).
 */

const target = { kind: "named", name: "target" } as const;
const self = { kind: "self" } as const;
const pairedUnit = { kind: "pairedUnit" } as const;

const pilotBurst = (code: string): EffectSpec => ({
  id: `${code}-Burst`,
  cardCode: code,
  trigger: "Burst",
  actions: [{ op: "moveZone", target: self, toZone: "hand" }],
  sourceText: "【Burst】Add this card to your hand.",
});

const baseBurst = (code: string): EffectSpec => ({
  id: `${code}-Burst`,
  cardCode: code,
  trigger: "Burst",
  actions: [{ op: "deployThisCard" }],
  sourceText: "【Burst】Deploy this card.",
});

const baseDeployShield = (code: string): EffectSpec => ({
  id: `${code}-Deploy`,
  cardCode: code,
  trigger: "Deploy",
  actions: [{ op: "addShieldToHand", player: "controller", count: 1 }],
  sourceText: "【Deploy】Add 1 of your Shields to your hand.",
});

/** 【Main】/【Action】 — o mesmo efeito nos dois gatilhos */
const mainAndAction = (code: string, spec: Omit<EffectSpec, "id" | "cardCode" | "trigger">): EffectSpec[] => [
  { ...spec, id: `${code}-Main`, cardCode: code, trigger: "Main" },
  { ...spec, id: `${code}-Action`, cardCode: code, trigger: "Action" },
];

// ───────────────────────────── Units azuis ─────────────────────────────
const BLUE: EffectSpec[] = [
  {
    id: "GD07-001-Deploy",
    cardCode: "GD07-001",
    trigger: "Deploy",
    optional: true,
    condition: { predicate: "controllerOtherUnitCountWithAnyTraitAtLeast:Southeast Asian Battlefront:2", then: [{ op: "moveZone", target, toZone: "hand" }] },
    actions: [],
    targetScope: "enemyUnit",
    targetFilter: "level<=4",
    sourceText:
      "【Deploy】If you have 2 or more other (Southeast Asian Battlefront) Units in play, you may choose 1 enemy Unit that is Lv.4 or lower. Return it to its owner's hand.",
  },
  {
    id: "GD07-005-Deploy",
    cardCode: "GD07-005",
    trigger: "Deploy",
    condition: { predicate: "controllerTrashCardTypeCountAtLeast:COMMAND:4", then: [{ op: "draw", player: "controller", n: 1 }] },
    actions: [],
    sourceText: "【Deploy】If there are 4 or more Command cards in your trash, draw 1.",
  },
];

// ───────────────────────────── Units verdes ─────────────────────────────
const GREEN: EffectSpec[] = [
  // GD07-019 Gouf Custom — 【When Paired･(Southeast Asian Battlefront) Pilot】 (mesmo molde do GD01-025)
  {
    id: "GD07-019-WhenPaired",
    cardCode: "GD07-019",
    trigger: "When Paired",
    condition: {
      predicate: "pairedPilotHasTrait:Southeast Asian Battlefront",
      then: [{ op: "grantKeyword", target: self, keyword: "Breach 3", duration: "endOfTurn" }],
    },
    actions: [],
    sourceText: "【When Paired･(Southeast Asian Battlefront) Pilot】This Unit gains <Breach 3> during this turn.",
  },
  // "■This Unit may choose an active enemy Unit whose Lv. is equal to or lower than this Unit" — "this Unit" é a Unit escolhida
  {
    id: "GD07-019-Deploy",
    cardCode: "GD07-019",
    trigger: "Deploy",
    actions: [{ op: "grantAttackTargetRelax", target, levelAtMostSelf: true }],
    targetScope: "friendlyUnit",
    sourceText:
      "【Deploy】Choose 1 of your Units. It gains the following effect during this turn:\n■This Unit may choose an active enemy Unit whose Lv. is equal to or lower than this Unit as its attack target.",
  },
  // GD07-020 Gundam AGE-3 Normal — "reduce the next battle damage this Unit receives this turn by 2" (mesmo molde do GD04-093)
  {
    id: "GD07-020-WhenPaired",
    cardCode: "GD07-020",
    trigger: "When Paired",
    oncePerTurn: true,
    actions: [
      { op: "spawnToken", def: EX_RESOURCE_TOKEN, player: "controller", zone: "resourceArea" },
      { op: "grantDamageModifier", target: self, amount: 2, kind: "battle", scope: "next" },
    ],
    sourceText: "【When Paired】【Once per Turn】Place 1 EX Resource. Then, reduce the next battle damage this Unit receives this turn by 2.",
  },
  // GD07-023 Gundam AGE-1 Glansa — fim do seu turno, sem Piloto: pareia 1 "Flit Asuno" do trash; "If you do, discard 1"
  {
    id: "GD07-023-EndOfTurn",
    cardCode: "GD07-023",
    trigger: "Reaction:endOfTurn",
    reaction: { event: "endOfTurn", subject: "self", turn: "yours" },
    optional: true,
    condition: { predicate: "selfNotPaired", then: [{ op: "pairFromTrashSearch", player: "controller", filter: { cardType: "PILOT", nameContains: "Flit Asuno" } }] },
    // E4 — uma fila não carrega busca no trash + descarte juntos: o descarte vem na continuação (molde do GD05-097)
    condition2: { predicate: "chosenNonEmpty:trashSearch", then: [{ op: "thenTrigger", trigger: "Then:1" }] },
    actions: [],
    sourceText:
      "At the end of your turn, if a Pilot is not paired with this Unit, you may choose 1 Pilot card with \"Flit Asuno\" in its card name from your trash. Pair it with this Unit. If you do, discard 1.",
  },
  {
    id: "GD07-023-Then",
    cardCode: "GD07-023",
    trigger: "Then:1",
    actions: [{ op: "discardNamed", player: "controller", name: "discard", n: 1 }],
    sourceText: "If you do, discard 1.",
  },
  {
    id: "GD07-026-Deploy",
    cardCode: "GD07-026",
    trigger: "Deploy",
    actions: [{ op: "grantKeyword", target, keyword: "Breach 1", duration: "endOfTurn" }],
    targetScope: "friendlyUnit",
    targetFilter: "trait:Neo Zeon",
    sourceText: "【Deploy】Choose 1 of your (Neo Zeon) Units. It gains <Breach 1> during this turn.",
  },
  // GD07-031 Apsaras I — mesmo molde do ST02-015 (escolha de qual vai pro topo/fundo)
  {
    id: "GD07-031-Deploy",
    cardCode: "GD07-031",
    trigger: "Deploy",
    actions: [
      { op: "moveWithinDeck", target: { kind: "named", name: "toTop" }, position: "top" },
      { op: "moveWithinDeck", target: { kind: "named", name: "toBottom" }, position: "bottom" },
    ],
    sourceText: "【Deploy】Look at the top 2 cards of your deck and return 1 to the top and 1 to the bottom.",
  },
];

// ───────────────────────────── Units roxas ─────────────────────────────
const PURPLE: EffectSpec[] = [
  // GD07-058 Gerbera Tetra — "choose 1 enemy player. That player places 1 EX Resource." (1×1: o oponente ganha o EX Resource)
  {
    id: "GD07-058-WhenPaired",
    cardCode: "GD07-058",
    trigger: "When Paired",
    actions: [
      { op: "grantKeyword", target: self, keyword: "Breach 3", duration: "endOfTurn" },
      { op: "spawnToken", def: EX_RESOURCE_TOKEN, player: "opponent", zone: "resourceArea" },
    ],
    sourceText: "【When Paired】This Unit gains <Breach 3> during this turn. Then, choose 1 enemy player. That player places 1 EX Resource.",
  },
  // GD07-061 Fawn Farsia — mesmo molde do GD06-002 ("you may … exile … If you do, choose …")
  {
    id: "GD07-061-Attack",
    cardCode: "GD07-061",
    trigger: "Attack",
    oncePerTurn: true,
    optional: true,
    condition: {
      predicate: "controllerTrashCardCountWithTraitAtLeast:Vagan:1",
      then: [
        { op: "moveZone", target: { kind: "group", group: { kind: "firstNInTrash", count: 1, filter: { anyTrait: ["Vagan"] } } }, toZone: "exile" },
        { op: "setActive", target },
      ],
    },
    actions: [],
    targetScope: "ownResource",
    targetFilter: "rested",
    sourceText:
      "【Attack】【Once per Turn】You may choose 1 (Vagan) card from your trash. Exile it from the game. If you do, choose 1 of your rested Resources. Set it as active.",
  },
  // GD07-062 Anavel Gato's Gelgoog — a condição lê o topo ANTES do mill (mesmo molde do GD06-052)
  {
    id: "GD07-062-Attack",
    cardCode: "GD07-062",
    trigger: "Attack",
    condition: { predicate: "topOfDeckUnitHasAnyTrait:1:Zeon", then: [{ op: "modifyStat", target: self, stat: "ap", amount: 1, duration: "endOfTurn" }] },
    actions: [{ op: "millToTrash", player: "controller", count: 1 }],
    sourceText:
      "【Attack】Place the top card of your deck into your trash. If you place a (Zeon) Unit card with this effect, this Unit gets AP+1 during this turn.",
  },
  {
    id: "GD07-063-Destroyed",
    cardCode: "GD07-063",
    trigger: "Destroyed",
    duringPair: true,
    actions: [
      { op: "draw", player: "controller", n: 1 },
      { op: "draw", player: "opponent", n: 1 },
    ],
    sourceText: "【During Pair】【Destroyed】All players draw 1.",
  },
  {
    id: "GD07-064-Deploy",
    cardCode: "GD07-064",
    trigger: "Deploy",
    condition: { predicate: "enemyDamagedUnitInPlay", then: [{ op: "grantDamageModifier", target, amount: 2, kind: "battle", scope: "next" }] },
    actions: [],
    targetScope: "friendlyUnit",
    targetFilter: "trait:CB",
    sourceText: "【Deploy】If a damaged enemy Unit is in play, choose 1 of your (CB) Units. Reduce the next battle damage it receives this turn by 2.",
  },
  {
    id: "GD07-072-Deploy",
    cardCode: "GD07-072",
    trigger: "Deploy",
    condition: {
      predicate: "controllerHasPilotWithTrait:X-Rounder",
      then: [
        { op: "draw", player: "controller", n: 1 },
        { op: "discardNamed", player: "controller", name: "discard", n: 1 },
      ],
    },
    actions: [],
    sourceText: "【Deploy】If you have an (X-Rounder) Pilot in play, draw 1. If you do, discard 1.",
  },
];

// ───────────────────────────── Units vermelhas ─────────────────────────────
const RED: EffectSpec[] = [
  // GD07-038 Noble Gundam (Berserker Mode) — "(MF)/(Special Move) card": qualquer tipo com um dos traits (mesmo molde do GD01-048)
  {
    id: "GD07-038-Deploy",
    cardCode: "GD07-038",
    trigger: "Deploy",
    optional: true,
    actions: [{ op: "lookAtTopFilterReveal", player: "controller", count: 1, filter: { anyTrait: ["MF", "Special Move"] } }],
    sourceText:
      "【Deploy】Look at the top card of your deck. If it is an (MF)/(Special Move) card, you may reveal it and add it to your hand. Return any remaining card to the bottom of your deck.",
  },
  {
    id: "GD07-038-ActivateMain",
    cardCode: "GD07-038",
    trigger: "Activate·Main",
    oncePerTurn: true,
    cost: [{ op: "moveZone", target: { kind: "group", group: { kind: "firstNInTrash", count: 1, filter: { cardType: "UNIT", anyTrait: ["MF"] } } }, toZone: "exile" }],
    actions: [{ op: "grantAttackTargetRelax", target: self, maxLevel: 4 }],
    sourceText:
      "【Activate･Main】【Once per Turn】Exile 1 (MF) Unit card in your trash from the game：During this turn, this Unit may choose an active enemy Unit that is Lv.4 or lower as its attack target.",
  },
  // GD07-042 Gundam Virsago Chest Break — "an enemy player with 3 or less Shields" (1×1: o oponente)
  {
    id: "GD07-042-WhenPaired",
    cardCode: "GD07-042",
    trigger: "When Paired",
    condition: { predicate: "enemyShieldCountAtMost:3", then: [{ op: "damageUnit", target: { kind: "namedGroup", name: "target" }, amount: 2 }] },
    actions: [],
    targetScope: "enemyUnit",
    targetFilter: "ap<=5",
    targetCount: { min: 1, max: 2 },
    sourceText: "【When Paired】If there is an enemy player with 3 or less Shields, choose 1 to 2 enemy Units with 5 or less AP. Deal 2 damage to them.",
  },
  {
    id: "GD07-039-Attack",
    cardCode: "GD07-039",
    trigger: "Attack",
    actions: [{ op: "damageUnit", target, amount: 1 }],
    targetScope: "enemyUnit",
    sourceText: "【Attack】Choose 1 enemy Unit. Deal 1 damage to it.",
  },
  // "■Damaged enemy Units can't activate <Blocker> while this Unit is attacking." — restrição sintética no atacante (combat.ts)
  {
    id: "GD07-039-WhenLinked",
    cardCode: "GD07-039",
    trigger: "When Linked",
    actions: [{ op: "grantKeyword", target: { kind: "group", group: { kind: "allFriendlyUnits", trait: "CB" } }, keyword: "DamagedCannotBlock", duration: "endOfTurn" }],
    sourceText:
      "【When Linked】All your (CB) Units gain the following effect during this turn:\n■Damaged enemy Units can't activate <Blocker> while this Unit is attacking.",
  },
];

// ───────────────────────────── Units brancas ─────────────────────────────
const WHITE: EffectSpec[] = [
  {
    id: "GD07-073-Deploy",
    cardCode: "GD07-073",
    trigger: "Deploy",
    actions: [{ op: "searchTrashToHand", player: "controller", filter: { cardType: "COMMAND", color: "white" } }],
    sourceText: "【Deploy】Choose 1 white Command card from your trash. Add it to your hand.",
  },
  {
    id: "GD07-086-Destroyed",
    cardCode: "GD07-086",
    trigger: "Destroyed",
    actions: [
      { op: "draw", player: "controller", n: 1 },
      { op: "discardNamed", player: "controller", name: "discard", n: 1 },
    ],
    sourceText: "【Destroyed】Draw 1. Then, discard 1.",
  },
  {
    id: "GD07-087-Attack",
    cardCode: "GD07-087",
    trigger: "Attack",
    actions: [{ op: "modifyStat", target: self, stat: "ap", amount: -4, duration: "endOfTurn" }],
    sourceText: "【Attack】This Unit gets AP-4 during this turn.",
  },
];

// ───────────────────────────── Pilotos ─────────────────────────────
const PILOTS: EffectSpec[] = [
  pilotBurst("GD07-093"),
  // GD07-093 Louise Halevy — "this Unit" = a Unit pareada (mesmo par de reação do GD06-002, num Piloto)
  {
    id: "GD07-093-DestroyedEnemy",
    cardCode: "GD07-093",
    trigger: "Reaction:destroyedEnemyInBattle",
    reaction: { event: "destroyedEnemyInBattle", subject: "self", turn: "yours" },
    oncePerTurn: true,
    actions: [{ op: "heal", target, amount: 2 }],
    targetScope: "friendlyUnit",
    targetFilter: "trait:A-Laws",
    sourceText: "【Once per Turn】During your turn, when this Unit destroys an enemy Unit with battle damage, choose 1 of your (A-Laws) Units. It recovers 2 HP.",
  },
  pilotBurst("GD07-094"),
  // GD07-094 Shiro Amada — num Piloto, "other" não conta a Unit pareada (predicado ajustado na W14a)
  {
    id: "GD07-094-WhenPaired",
    cardCode: "GD07-094",
    trigger: "When Paired",
    condition: { predicate: "controllerOtherUnitCountWithAnyTraitAtLeast:Southeast Asian Battlefront:2", then: [{ op: "draw", player: "controller", n: 1 }] },
    actions: [],
    sourceText: "【When Paired】If you have 2 or more other (Southeast Asian Battlefront) Units in play, draw 1.",
  },
  pilotBurst("GD07-096"),
  // GD07-096 Kio Asuno — carta revelada em japonês ("自分のLv.4につきAP+1"): AP+1 a cada 4 do Lv. do jogador
  {
    id: "GD07-096-WhenLinked",
    cardCode: "GD07-096",
    trigger: "When Linked",
    actions: [
      {
        op: "modifyStat",
        target: { kind: "group", group: { kind: "allFriendlyUnits", anyTraits: ["Earth Federation", "AGE System"] } },
        stat: "ap",
        amount: 1,
        amountFrom: { kind: "controllerLevelDiv", div: 4 },
        duration: "endOfTurn",
      },
    ],
    sourceText: "【When Linked】During this turn, all of your (Earth Federation)/(AGE System) Units get AP+1 for every 4 of your Lv.",
  },
  pilotBurst("GD07-097"),
  pilotBurst("GD07-099"),
  pilotBurst("GD07-101"),
  {
    id: "GD07-101-WhenLinked",
    cardCode: "GD07-101",
    trigger: "When Linked",
    condition: { predicate: "selfIsDamaged", then: [{ op: "draw", player: "controller", n: 1 }] },
    actions: [],
    sourceText: "【When Linked】If this Unit is damaged, draw 1.",
  },
  pilotBurst("GD07-103"),
  {
    id: "GD07-103-WhenPaired",
    cardCode: "GD07-103",
    trigger: "When Paired",
    condition: { predicate: "topOfDeckHasAnyTrait:1:Zeon", then: [{ op: "modifyStat", target: pairedUnit, stat: "ap", amount: 1, duration: "endOfTurn" }] },
    actions: [{ op: "millToTrash", player: "controller", count: 1 }],
    sourceText:
      "【When Paired】Place the top card of your deck into your trash. If you place a (Zeon) card with this effect, this Unit gets AP+1 during this turn.",
  },
];

// ───────────────────────────── Commands ─────────────────────────────
const COMMANDS: EffectSpec[] = [
  {
    id: "GD07-108-Main",
    cardCode: "GD07-108",
    trigger: "Main",
    // a fonte é a Command (fora da Battle Area): "other" conta todas as suas Units
    condition: {
      predicate: "controllerOtherUnitCountAtLeast:3",
      then: [{ op: "damageUnit", target, amount: 2 }],
      else: [{ op: "damageUnit", target, amount: 1 }],
    },
    actions: [],
    targetScope: "enemyUnit",
    targetFilter: "rested",
    sourceText: "【Main】Choose 1 rested enemy Unit. Deal 1 damage to it. If you have 3 or more Units in play, deal 2 damage instead.",
  },
  {
    id: "GD07-111-Burst",
    cardCode: "GD07-111",
    trigger: "Burst",
    actions: [{ op: "damageUnit", target, amount: 2 }],
    targetScope: "enemyUnit",
    targetFilter: "hasKeyword:Blocker",
    sourceText: "【Burst】Choose 1 enemy Unit with <Blocker>. Deal 2 damage to it.",
  },
  {
    id: "GD07-111-Action",
    cardCode: "GD07-111",
    trigger: "Action",
    actions: [{ op: "grantKeyword", target, keyword: "First Strike", duration: "thisBattle" }],
    targetScope: "friendlyUnit",
    targetFilter: "battlingEnemyHasKeyword:Blocker",
    sourceText: "【Action】Choose 1 of your Units battling an enemy Unit with <Blocker>. It gains <First Strike> during this battle.",
  },
  ...mainAndAction("GD07-117", {
    actions: [{ op: "damageUnit", target, amount: 1, amountFrom: { kind: "controllerTrashCount", filter: { cardType: "UNIT", anyTrait: ["MF"] }, div: 4 } }],
    targetScope: "enemyUnit",
    sourceText: "【Main】/【Action】Choose 1 enemy Unit. Deal 1 damage to it for every 4 (MF) Unit cards in your trash.",
  }),
  // GD07-119 Betrayal — mesmo molde do ST12-013: a escolha da Unit do oponente é DELE (continuação decidida pelo oponente)
  {
    id: "GD07-119-Main",
    cardCode: "GD07-119",
    trigger: "Main",
    targetRequiredToPlay: true,
    actions: [
      { op: "destroy", target },
      { op: "thenTrigger", trigger: "Then:1", decidedBy: "opponent" },
    ],
    targetScope: "friendlyUnit",
    sourceText: "【Main】Choose 1 of your Units. Destroy it.",
  },
  {
    id: "GD07-119-Then",
    cardCode: "GD07-119",
    trigger: "Then:1",
    actions: [{ op: "destroy", target }],
    targetScope: "enemyUnit",
    sourceText: "If you do, choose 1 enemy player. That player chooses 1 of their Units. Destroy it.",
  },
  {
    id: "GD07-121-Action",
    cardCode: "GD07-121",
    trigger: "Action",
    condition: {
      predicate: "chosenIsLinkUnit:target;chosenHasTrait:target:CB",
      then: [{ op: "grantDamageModifier", target, amount: 3, scope: "battle" }],
      else: [{ op: "grantDamageModifier", target, amount: 2, scope: "battle" }],
    },
    actions: [],
    targetScope: "friendlyUnit",
    sourceText: "【Action】Choose 1 friendly Unit. During this battle, reduce damage it receives by 2. If it is a (CB) Link Unit, reduce it by 3 instead.",
  },
  // GD07-122 Erupting Burning Finger — o 2º alvo ("enemy Unit with 0 AP") é escolhido DEPOIS do AP-3 (continuação)
  {
    id: "GD07-122-Burst",
    cardCode: "GD07-122",
    trigger: "Burst",
    actions: [{ op: "modifyStat", target, stat: "ap", amount: -3, duration: "endOfTurn" }],
    condition: { predicate: "controllerAttackingUnitNameContains:Burning Gundam", then: [{ op: "thenTrigger", trigger: "Then:1" }] },
    targetScope: "enemyUnit",
    sourceText: "【Burst】Activate this card's 【Main】.",
  },
  ...mainAndAction("GD07-122", {
    actions: [{ op: "modifyStat", target, stat: "ap", amount: -3, duration: "endOfTurn" }],
    condition: { predicate: "controllerAttackingUnitNameContains:Burning Gundam", then: [{ op: "thenTrigger", trigger: "Then:1" }] },
    targetScope: "enemyUnit",
    sourceText: "【Main】/【Action】Choose 1 enemy Unit. It gets AP-3 during this turn.",
  }),
  {
    id: "GD07-122-Then",
    cardCode: "GD07-122",
    trigger: "Then:1",
    actions: [{ op: "destroy", target }],
    targetScope: "enemyUnit",
    targetFilter: "ap<=0",
    sourceText:
      "Then, if you have an attacking (MF) Unit with \"Burning Gundam\" in its card name in play, choose 1 enemy Unit with 0 AP. Destroy it.",
  },
  // GD07-125 Anti Federation Group — aproximação (deferred.ts): o motor pega a 1ª carta de Unit do trash do oponente
  ...mainAndAction("GD07-125", {
    actions: [
      { op: "moveZone", target: { kind: "group", group: { kind: "firstNInTrash", count: 1, filter: { cardType: "UNIT" }, player: "opponent" } }, toZone: "deck" },
    ],
    sourceText: "【Main】/【Action】Choose 1 Unit card from your opponent's trash. Return it to the bottom of its owner's deck.",
  }),
];

// ───────────────────────────── Bases ─────────────────────────────
const BASES: EffectSpec[] = [
  baseBurst("GD07-127"),
  baseDeployShield("GD07-127"),
  // GD07-127 Lhasa Base — "that friendly Unit may recover 1 HP": a Unit que destruiu (alvo implícito da reação)
  {
    id: "GD07-127-AllyDestroyedEnemy",
    cardCode: "GD07-127",
    trigger: "Reaction:destroyedEnemyInBattle",
    reaction: { event: "destroyedEnemyInBattle", subject: "friendly", subjectFilter: "trait:Southeast Asian Battlefront", turn: "yours" },
    oncePerTurn: true,
    optional: true,
    actions: [{ op: "heal", target: { kind: "named", name: "reactionSubject" }, amount: 1 }],
    sourceText:
      "【Once per Turn】During your turn, when a friendly (Southeast Asian Battlefront) Unit destroys an enemy Unit with battle damage, that friendly Unit may recover 1 HP.",
  },
  baseBurst("GD07-130"),
  baseDeployShield("GD07-130"),
  {
    id: "GD07-130-ActivateMain",
    cardCode: "GD07-130",
    trigger: "Activate·Main",
    oncePerTurn: true,
    cost: [{ op: "rest", target: self }],
    condition: { predicate: "controllerActivatedCommandTraitThisTurn:Special Move", then: [{ op: "setActive", target }] },
    actions: [],
    targetScope: "ownResource",
    targetFilter: "rested",
    sourceText:
      "【Activate･Main】【Once per Turn】Rest this Base：If you have activated a (Special Move) Command's 【Main】/【Action】 during this turn, choose 1 of your rested Resources. Set it as active.",
  },
];

export const GD07_W14A_EFFECT_SPECS: EffectSpec[] = [...BLUE, ...GREEN, ...PURPLE, ...RED, ...WHITE, ...PILOTS, ...COMMANDS, ...BASES];
