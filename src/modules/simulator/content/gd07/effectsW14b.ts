import type { EffectSpec } from "../../engine/effectSpec";

/**
 * GD07 (Blazing Fist) — W14b, PRÉVIA: as 22 cartas reveladas entre 21 e 31/12/2026, conferidas nas imagens oficiais.
 * Texto em `data/gcg-official-cards.json` (`preview: true`). Sem FAQ oficial ainda — onde o texto deixa dúvida, o
 * comentário diz a leitura adotada. GD07-081 não tem efeito; GD07-083/105 e o <Repair 2> da GD07-022 são contínuos
 * (`staticAbilities` no CardDef). A GD07-025 fica de fora até o texto completo ser revelado.
 */

const target = { kind: "named", name: "target" } as const;
const targets = { kind: "namedGroup", name: "target" } as const;
const self = { kind: "self" } as const;
const pairedUnit = { kind: "pairedUnit" } as const;

const pilotBurst = (code: string): EffectSpec => ({
  id: `${code}-Burst`,
  cardCode: code,
  trigger: "Burst",
  actions: [{ op: "moveZone", target: self, toZone: "hand" }],
  sourceText: "【Burst】Add this card to your hand.",
});

// ───────────────────────────── Units ─────────────────────────────
const BLUE: EffectSpec[] = [
  {
    id: "GD07-004-Attack",
    cardCode: "GD07-004",
    trigger: "Attack",
    actions: [{ op: "modifyStat", target: targets, stat: "ap", amount: 1, duration: "endOfTurn" }],
    targetScope: "friendlyUnit",
    targetCount: { min: 2, max: 2 },
    sourceText: "【Attack】Choose 2 of your Units. They get AP+1 during this turn.",
  },
  {
    id: "GD07-011-Attack",
    cardCode: "GD07-011",
    trigger: "Attack",
    duringLink: true,
    actions: [{ op: "moveZone", target, toZone: "hand" }],
    targetScope: "enemyUnit",
    targetFilter: "hp<=2",
    sourceText: "【During Link】【Attack】Choose 1 enemy Unit with 2 or less HP. Return it to its owner's hand.",
  },
  {
    id: "GD07-018-Attack",
    cardCode: "GD07-018",
    trigger: "Attack",
    actions: [{ op: "heal", target, amount: 1 }],
    targetScope: "friendlyUnit",
    targetFilter: "trait:A-Laws",
    sourceText: "【Attack】Choose 1 of your (A-Laws) Units. It recovers 1 HP.",
  },
];

const GREEN: EffectSpec[] = [
  {
    id: "GD07-021-Destroyed",
    cardCode: "GD07-021",
    trigger: "Destroyed",
    duringPair: true,
    optional: true,
    actions: [
      { op: "lookAtTopFilterReveal", player: "controller", count: 3, filter: { cardType: "PILOT", anyTrait: ["Southeast Asian Battlefront"] } },
    ],
    sourceText:
      "【During Pair】【Destroyed】Look at the top 3 cards of your deck. You may reveal 1 (Southeast Asian Battlefront) Pilot card among them and add it to your hand. Return the remaining cards randomly to the bottom of your deck.",
  },
  {
    id: "GD07-022-Deploy",
    cardCode: "GD07-022",
    trigger: "Deploy",
    actions: [{ op: "grantAttackTargetRelax", target, maxLevel: 6 }],
    targetScope: "friendlyUnit",
    targetFilter: "trait:AGE System",
    sourceText: "【Deploy】Choose 1 of your (AGE System) Units. During this turn, it may choose an active enemy Unit that is Lv.6 or lower as its attack target.",
  },
  {
    id: "GD07-024-WhenLinked",
    cardCode: "GD07-024",
    trigger: "When Linked",
    optional: true,
    actions: [
      { op: "lookAtTopFilterReveal", player: "controller", count: 3, maxReveal: 2, filter: { cardType: "UNIT", anyTrait: ["AGE System"] } },
    ],
    sourceText:
      "【When Linked】Look at the top 3 cards of your deck. You may reveal 1 to 2 (AGE System) Unit cards among them and add them to your hand. Return the remaining cards randomly to the bottom of your deck.",
  },
  {
    id: "GD07-036-Attack",
    cardCode: "GD07-036",
    trigger: "Attack",
    condition: {
      predicate: "pairedPilotHasTrait:Asuno Family",
      then: [{ op: "damageUnit", target: { kind: "group", group: { kind: "allEnemyUnits", hasKeyword: "Blocker" } }, amount: 2 }],
    },
    actions: [],
    sourceText: "【During Pair･(Asuno Family) Pilot】【Attack】Deal 2 damage to all enemy Units with <Blocker>.",
  },
];

const RED: EffectSpec[] = [
  ...(["Deploy", "Destroyed"] as const).map(
    (trigger): EffectSpec => ({
      id: `GD07-043-${trigger}`,
      cardCode: "GD07-043",
      trigger,
      actions: [{ op: "damageUnit", target, amount: 1 }],
      targetScope: "enemyUnit",
      targetFilter: "ap<=5",
      sourceText: "【Deploy】/【Destroyed】Choose 1 enemy Unit with 5 or less AP. Deal 1 damage to it.",
    }),
  ),
  {
    id: "GD07-047-Deploy",
    cardCode: "GD07-047",
    trigger: "Deploy",
    optional: true,
    condition: { predicate: "chosenNonEmpty:discard", then: [{ op: "draw", player: "controller", n: 1 }] },
    actions: [{ op: "discardNamed", player: "controller", name: "discard", n: 1 }],
    sourceText: "【Deploy】You may discard 1. If you do, draw 1.",
  },
  {
    id: "GD07-054-Attack",
    cardCode: "GD07-054",
    trigger: "Attack",
    actions: [{ op: "damageUnit", target, amount: 1 }],
    targetScope: "enemyUnit",
    targetFilter: "undamaged",
    sourceText: "【Attack】Choose 1 undamaged enemy Unit. Deal 1 damage to it.",
  },
];

const PURPLE: EffectSpec[] = [
  // "If this is a Link Unit": o estado dela na destruição (o Piloto já saiu quando o efeito resolve)
  {
    id: "GD07-055-Destroyed",
    cardCode: "GD07-055",
    trigger: "Destroyed",
    optional: true,
    condition: { predicate: "chosenNonEmpty:discard", then: [{ op: "draw", player: "controller", n: 1 }] },
    condition2: { predicate: "chosenNonEmpty:discard;destroyedWasLinkUnit", then: [{ op: "draw", player: "controller", n: 1 }] },
    actions: [{ op: "discardNamed", player: "controller", name: "discard", n: 1 }],
    sourceText:
      "【Destroyed】You may discard 1. If you do, draw 1. If this is a Link Unit, increase the number of cards drawn with this effect to 2.",
  },
  {
    id: "GD07-055-WhenLinked",
    cardCode: "GD07-055",
    trigger: "When Linked",
    actions: [{ op: "grantDelayedReaction", specId: "GD07-055-Granted", subject: self }],
    sourceText: "【When Linked】This Unit gains the following effect during this turn:",
  },
  {
    id: "GD07-055-Granted",
    cardCode: "GD07-055",
    trigger: "Delayed:destroyedShieldInBattle",
    reaction: { event: "destroyedShieldInBattle", subject: "self", battleDamageOnly: true },
    actions: [{ op: "destroy", target }],
    targetScope: "enemyUnit",
    targetFilter: "damage>=2",
    sourceText:
      "■When this Unit destroys an enemy shield area card with battle damage, choose 1 enemy Unit with 2 or more damage. Destroy it.",
  },
  // O "If you place a (Vagan) card" olha as 2 do topo antes do mill; a escolha vem depois, com as cartas já no trash.
  // Sem Unit inimiga pra escolher, nenhum dano acontece (nem nesta Unit).
  {
    id: "GD07-060-WhenPaired",
    cardCode: "GD07-060",
    trigger: "When Paired",
    condition: {
      predicate: "topOfDeckHasAnyTrait:2:Vagan",
      then: [
        { op: "millToTrash", player: "controller", count: 2 },
        { op: "thenTrigger", trigger: "Then:1" },
      ],
      else: [{ op: "millToTrash", player: "controller", count: 2 }],
    },
    actions: [],
    sourceText: "【When Paired】Place the top 2 cards of your deck into your trash.",
  },
  {
    id: "GD07-060-Then",
    cardCode: "GD07-060",
    trigger: "Then:1",
    actions: [
      { op: "damageUnit", target: self, amount: 1 },
      { op: "damageUnit", target, amount: 1 },
    ],
    targetScope: "enemyUnit",
    sourceText: "If you place a (Vagan) card with this effect, choose 1 enemy Unit. Deal 1 damage to this Unit and that Unit.",
  },
];

const WHITE: EffectSpec[] = [
  {
    id: "GD07-076-Deploy",
    cardCode: "GD07-076",
    trigger: "Deploy",
    actions: [{ op: "modifyStat", target, stat: "ap", amount: -2, duration: "endOfTurn" }],
    targetScope: "enemyUnit",
    targetFilter: "level<=4",
    sourceText: "【Deploy】Choose 1 enemy Unit that is Lv.4 or lower. It gets AP-2 during this turn.",
  },
  // "enemy battle damage": o dano de efeito não ativa nem gasta o 【Once per Turn】; destruída na troca, não reage
  {
    id: "GD07-078-DamagedByEnemy",
    cardCode: "GD07-078",
    trigger: "Reaction:damagedByEnemy",
    reaction: { event: "damagedByEnemy", subject: "self", battleDamageOnly: true },
    duringPair: true,
    oncePerTurn: true,
    condition: { predicate: "reactionSubjectInPlay", then: [{ op: "rest", target }] },
    actions: [],
    targetScope: "enemyUnit",
    targetFilter: "level<=5",
    sourceText:
      "【During Pair】【Once per Turn】When this Unit receives enemy battle damage, if it is not destroyed, choose 1 enemy Unit that is Lv.5 or lower. Rest it.",
  },
];

// ───────────────────────────── Pilotos ─────────────────────────────
const PILOTS: EffectSpec[] = [
  ...["GD07-095", "GD07-098", "GD07-102", "GD07-104", "GD07-105"].map(pilotBurst),
  {
    id: "GD07-095-Attack",
    cardCode: "GD07-095",
    trigger: "Attack",
    actions: [{ op: "damageUnit", target, amount: 2 }],
    targetScope: "enemyUnit",
    targetFilter: "hasKeyword:Blocker;level<=self",
    sourceText: "【Attack】Choose 1 enemy Unit with <Blocker> whose Lv. is equal to or lower than this Unit. Deal 2 damage to it.",
  },
  {
    id: "GD07-098-WhenPaired",
    cardCode: "GD07-098",
    trigger: "When Paired",
    actions: [{ op: "grantDelayedReaction", specId: "GD07-098-Granted", subject: pairedUnit }],
    sourceText: "【When Paired】This Unit gains the following effect during this turn:",
  },
  {
    id: "GD07-098-Granted",
    cardCode: "GD07-098",
    trigger: "Delayed:attack",
    reaction: { event: "attack", subject: "self" },
    actions: [{ op: "damageUnit", target, amount: 1 }],
    targetScope: "enemyUnit",
    sourceText: "■【Attack】Choose 1 enemy Unit. Deal 1 damage to it.",
  },
  {
    id: "GD07-102-WhenPaired",
    cardCode: "GD07-102",
    trigger: "When Paired",
    actions: [{ op: "grantDamageModifier", target, increase: 1, scope: "next" }],
    targetScope: "enemyUnit",
    sourceText: "【When Paired】Choose 1 enemy Unit. During this turn, increase the next damage it receives by 1.",
  },
  {
    id: "GD07-104-WhenLinked",
    cardCode: "GD07-104",
    trigger: "When Linked",
    actions: [{ op: "modifyStat", target: { kind: "group", group: { kind: "allEnemyUnits" } }, stat: "ap", amount: -1, duration: "endOfTurn" }],
    sourceText: "【When Linked】All enemy Units get AP-1 during this turn.",
  },
];

// ───────────────────────────── Base ─────────────────────────────
const BASES: EffectSpec[] = [
  {
    id: "GD07-128-Burst",
    cardCode: "GD07-128",
    trigger: "Burst",
    actions: [{ op: "deployThisCard" }],
    sourceText: "【Burst】Deploy this card.",
  },
  {
    id: "GD07-128-Deploy",
    cardCode: "GD07-128",
    trigger: "Deploy",
    actions: [{ op: "addShieldToHand", player: "controller", count: 1 }],
    condition: { predicate: "isControllersTurn", then: [{ op: "grantAttackTargetRelax", target, maxLevel: 3 }] },
    targetScope: "friendlyUnit",
    targetFilter: "trait:CB",
    sourceText:
      "【Deploy】Add 1 of your Shields to your hand. Then, if it is your turn, choose 1 of your (CB) Units. During this turn, it may choose an active enemy Unit that is Lv.3 or lower as its attack target.",
  },
];

/** Booster GD07 — EffectSpecs das cartas reveladas entre 21 e 31/12/2026 (W14b, prévia). */
export const GD07_W14B_EFFECT_SPECS: EffectSpec[] = [...BLUE, ...GREEN, ...RED, ...PURPLE, ...WHITE, ...PILOTS, ...BASES];
