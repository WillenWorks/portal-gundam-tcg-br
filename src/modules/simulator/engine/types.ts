/**
 * Simulador — Fase 1: tipos do motor de partida.
 *
 * Motor puro (sem React), ver docs/18-simulador-fase1-motor-e-dsl.md.
 * Nada aqui depende de rede/Prisma/UI — só estruturas de dado e as
 * funções puras que operam sobre elas (events.ts, phases.ts, combat.ts).
 */

export type PlayerId = "A" | "B";

export const PLAYER_IDS: PlayerId[] = ["A", "B"];

export function otherPlayer(player: PlayerId): PlayerId {
  return player === "A" ? "B" : "A";
}

/**
 * As 9 zonas do motor (ver docs/18, "Modelo de zonas"). `exile` foi
 * adicionada na rodada 5 (pedido do Willen de mostrar uma "área de exílio"
 * visível no tabuleiro) — antes disso, `REMOVE_CARD_FROM_GAME` tirava a
 * carta de qualquer zona sem guardar em lugar nenhum (ela só "desaparecia").
 * Continua sendo uma zona sempre pública (igual trash), ver viewState.ts.
 */
export type Zone =
  | "deck"
  | "resourceDeck"
  | "shields"
  | "resourceArea"
  | "battleArea"
  | "baseSection"
  | "trash"
  | "exile"
  | "hand";

export type CardType = "UNIT" | "PILOT" | "COMMAND" | "BASE" | "RESOURCE";

/**
 * Dado estático de uma carta, já achatado a partir de `CardModel`
 * (ver prisma/schema.prisma e src/lib/gundam-card-effects.ts).
 * A Fase 1 consome só os campos necessários pro motor de regras — não
 * duplica o catálogo inteiro.
 */
export interface CardDef {
  code: string;
  nameEn: string;
  cardType: CardType;
  color: string;
  level?: number;
  cost?: number;
  /**
   * Lote 5 (docs/debates 2026-09-13) — "While <condição de board>, this card in
   * your hand gets cost -N" (ex. GD01-016, GD01-070). Reavaliado a cada consulta
   * de `effectiveCost`, igual ao espírito de `staticAbilities`/`effectiveAp` —
   * some sozinho quando a condição deixa de valer, sem evento de "remover buff".
   * Reusa `StaticBoardCondition` (Lote 3): a "fonte" aqui é a própria carta na
   * MÃO, nunca contada nela mesma (nem excluída à parte — não está em campo/trash).
   */
  dynamicCost?: {
    /** omitido = sempre (ex. GD04-075, só a contagem) */
    condition?: StaticBoardCondition;
    amount: number;
    perEnemyUnit?: boolean;
    /** W8 — GD05-004 "for each of your (Orb) Units in play" */
    perFriendlyUnitWithTrait?: string;
    /** W4 — GD04-075 "Reduce the cost … by the number of (UN)/(Superpower Bloc) Command cards in your trash": `amount` × contagem */
    perTrashMatching?: { cardType?: CardType; anyTrait?: string[] };
  };
  /**
   * Redução ou modificação dinâmica de Nível na mão (ex.: ST08-001 Xi Gundam).
   */
  dynamicLevel?: { condition: StaticBoardCondition; amount: number; perEnemyUnit?: boolean; perFriendlyUnitWithTrait?: string };
  /**
   * Pilot nativo (`cardType: "PILOT"`): modificador impresso de AP que a Unit
   * pareada ganha enquanto pareada (Comprehensive Rules 3-3-5, sem depender de
   * Link). Unit: AP base. Command: não usado.
   */
  ap?: number;
  hp?: number;
  traits?: string[];
  /**
   * Card Command/Pilot (Comprehensive Rules — carta com 【Command】 e 【Pilot】):
   * `cardType` é "COMMAND", mas a carta pode ser jogada como Command OU pareada
   * como Pilot. Quando pareada, ela age como um Pilot com este nome/stats (o
   * `nameEn`/`ap`/`hp` da carta seguem sendo os do lado Command). A instância
   * jogada nesse modo é marcada com `CardInstance.asPilot`. Ex.: ST01-012
   * Thoroughly Damaged → Pilot "Hayato Kobayashi" AP+0/HP+1.
   */
  pilotMode?: { pilotName: string; ap?: number; hp?: number };
  /** Ex.: ["Deploy", "Attack"] — de CardModel.triggerKeywords */
  triggerKeywords?: string[];
  /** Ex.: ["Blocker", "Repair"] — de CardModel.effectKeywords */
  effectKeywords?: string[];
  /** Ex.: ["Repair 2", "Support 1"] — de CardModel.keywordTags, já com valor extraído */
  keywordTags?: string[];
  hasBurst?: boolean;
  oncePerTurn?: boolean;
  /** true para o EX Resource / EX Base gerados no setup, não fazem parte do deck de 50+10 */
  isToken?: boolean;
  /** W2b — T-014 Ad Balloon: "This Unit can't be set as active or paired with a Pilot." */
  cannotBeSetActive?: boolean;
  cannotBePaired?: boolean;
  /** W12 — T-029 Bit / Funnel "This Unit can't be paired with a Pilot or attack." */
  cannotAttack?: boolean;
  /**
   * W12 — ST14-001 The-O "Each enemy player's rested Units with the lowest Lv. won't be set as active during the start
   * phase of their turn." Empate no menor Lv.: todas ficam (Q462); efeito que ativa fora da start phase vale (Q463).
   */
  lowestLevelEnemyRestedStayRested?: { sourceText?: string };
  /** W2c — GD03-058 "This card in your trash gets cost -1." (deploy a partir do trash pagando o custo) */
  costModifierInTrash?: number;
  /**
   * W13b — GD06-050 Legend "While you have a (ZAFT) Link Unit in play, this card in your trash gets Lv. -3 and cost -3."
   * Vale pros filtros de Lv. das buscas/deploys no trash e pro custo pago (`trashCardDef`).
   */
  trashModifier?: { level: number; cost: number; boardCondition: StaticBoardCondition; sourceText?: string };
  /** W2c — GD03-085 "When playing this card from your hand and pairing it with a Unit with \"Gundam NT-1\" in its card name, play this card as if it has 0 cost." */
  zeroCostWhenPairedWithUnitNameContains?: string;
  /**
   * W13b — GD06-086/100 "When playing this card from your hand and pairing it with a Unit with the [X] link condition /
   * a (Y) Unit that is Lv.N or higher, it gets cost -1." Só o custo (Q532/Q537: o Lv. não muda).
   */
  pairingCostReduction?: { amount: number; unitLinkPilotName?: string; unitTrait?: string; unitMinLevel?: number; sourceText?: string };
  /**
   * Link condition desta Unit (Comprehensive Rules 3-2-6) — só existe em Units,
   * nunca em Pilot/Command/Base. Não restringe o pareamento em si (qualquer Pilot
   * pode parear com qualquer Unit amiga, regra 3-3-1/3-3-4); só decide se o
   * pareamento resultante vira "Link Unit", cujo único bônus mecânico é poder
   * atacar no turno em que foi deployada (3-2-6-3), veja `isLinkUnit`.
   * `kind: "pilotName"` casa por substring no nome do Pilot pareado (regra
   * 3-2-6-4, ex. link "[Amuro Ray]"); `kind: "trait"` casa se o Pilot pareado
   * tiver algum desses traits (ex. link "(OZ) Trait").
   */
  link?: {
    kind: "pilotName" | "trait";
    values: string[];
    /** W3 — link misto "(Trinity) Trait / [Ali al-Saachez]" (GD04-045, GD05-010…): Piloto com o nome OU um destes traits. */
    orTraits?: string[];
  };
  /**
   * GD02-098 Quattro Bajeena — "This card's name is also treated as [Char Aznable]." Só
   * relevante pra `satisfiesLinkCondition` (link `kind: "pilotName"` de OUTRA carta, ex.
   * GD02-032 White Gundam `link: {"kind":"pilotName","values":["Char Aznable"]}`) — nenhum
   * outro sistema do motor lê o nome da carta por string (efeitos usam `CardDefFilter`/traits).
   */
  nameAliases?: string[];
  /**
   * W0.5 — trecho literal do texto oficial que cada campo estruturado implementa (auditoria por
   * cláusula, `content/coverage/clauseAudit.ts`). Pros campos sem `sourceText` por entrada; uma
   * cláusula contínua só conta como coberta por campo estruturado se estiver anotada (aqui ou na entrada).
   */
  structuredSourceText?: Partial<Record<keyof CardDef, string>>;

  /**
   * Modificador estático contínuo (Comprehensive Rules 10-2) — ao contrário
   * de `StatModifier` (aplicado uma vez, via evento, quando algo acontece),
   * isto é reavaliado a cada consulta de `effectiveAp`/`effectiveHp`: vale
   * enquanto a condição for verdadeira, some sozinho quando deixar de ser
   * (ex.: Pilot desparelha, Link deixa de ser satisfeito), sem precisar de
   * `CLEAR_TURN_MODIFIERS` nem de nenhum evento de "remover buff".
   * `condition` é sobre a carta que TEM esta ability (a fonte); `scope`
   * decide quem recebe o bônus:
   * - "self": a própria fonte (só faz sentido se a fonte for uma Unit).
   * - "pairedUnit": a Unit pareada com esta carta (ability definida no
   *   Pilot, ex. ST02-010 Heero Yuy — "This Unit" no texto é a Unit pareada).
   * - "allFriendlyUnits": toda Unit amiga na Battle Area do controller da
   *   fonte (ex. ST01-001 Gundam — "all your Units").
   */
  staticAbilities?: StaticAbility[];

  /**
   * Habilidade condicionada a 【During Link】 que reage a um evento de
   * combate (não é modificador de stat contínuo — ver `staticAbilities`
   * acima pra isso). Hoje só cobre "destruiu inimigo em batalha" (o único
   * gatilho usado por ST02-003/ST02-011), mas o desenho é genérico o
   * bastante pra outro gatilho futuro reaproveitar. Pode estar tanto numa
   * Unit (`condition: "duringPair"`, ex. ST02-003 Heavyarms) quanto num
   * Pilot (`condition: "duringLink"`, ex. ST02-011 Zechs — "this Unit" =
   * a Unit pareada com o Pilot que tem o campo).
   */
  combatTriggers?: CombatTrigger[];

  /**
   * GD02-001 Psycho Gundam / GD02-002 Gundam Epyon — "When one of your Units destroys an
   * enemy Unit/shield card with battle damage, [this Unit does X]." Diferente de
   * `combatTriggers`: lá "this Unit" É quem destruiu (o atacante); aqui o ATOR pode ser
   * QUALQUER Unit amiga — o listener (dono deste campo) reage ao evento de fora, sem
   * precisar ser ele mesmo o atacante. `condition` é avaliada no LISTENER (pareamento
   * dele), não no ator.
   */
  allyCombatTriggers?: AllyCombatTrigger[];

  /**
   * Restrições/relaxamentos de legalidade da própria declaração de ataque
   * (Attack Step) — não são efeitos que produzem `GameEvent`, são regras de
   * "o que é permitido escolher como alvo" (ver docs/18, lacuna #6).
   */
  attackTargetRules?: {
    /** ex. ST01-009 Zowort: "This Unit can't choose the enemy player as its attack target." */
    cannotTargetPlayer?: boolean;
    /** ex. ST02-001 Wing Gundam: pode escolher Unit inimiga ACTIVE (não só rested) até este level */
    mayTargetActiveEnemyUnit?: {
      maxLevel: number;
      /** GD03-042 — "While this Unit has 5 or more AP, it may choose an active enemy Unit that is Lv.5 or lower" */
      requiresSelfApAtLeast?: number;
    };
    /** W5 — GD04-051 "【During Pair·(Vulture) Pilot】If there are 7 or more cards in your trash, this Unit may choose an active enemy Unit with a keyword effect as its attack target." */
    mayTargetActiveEnemyWithKeyword?: { pairedPilotTrait?: string; trashAtLeast?: number };
  };
  /**
   * W2b (C4) — provocação: "Enemy Units choose this rested Unit as their attack target if possible
   * when attacking." (GD03-019/074) ou "… one of your rested (Maganac Corps) Units …" (GD03-025).
   * Enquanto ativa, um ataque inimigo que PODE mirar uma dessas Units descansadas é obrigado a mirar
   * uma delas (`declareAttack`).
   */
  forcedAttackTarget?: {
    condition: StaticEffectCondition;
    boardCondition?: StaticBoardCondition;
    /** W8 — "pairedUnit": texto de Piloto, "this rested Unit" = a Unit pareada (GD05-086) */
    /** W13a — "friendlyUnitTokens": GD06-019 "one of your rested Unit tokens" */
    scope: "self" | "friendlyUnitsWithTrait" | "pairedUnit" | "friendlyUnitTokens";
    trait?: string;
    /** W8 — GD05-086 "Enemy Units other than Link Units": Link Unit atacante não é obrigada */
    exceptLinkAttackers?: boolean;
  };
  /**
   * W8 — GD05-124 White Ark: "During your turn, when you would rest a Unit with a friendly (League Militaire) Unit's
   * effect, you may rest this Base instead." Substituição no custo "Rest N of your Units" de uma Unit com o trait: a
   * Base entra no lugar de UMA das Units (FAQ Q419), e só se as N Units existirem (FAQ Q418).
   */
  restInsteadOfUnitCost?: { sourceTrait: string; sourceText?: string };
  /**
   * W8.5 — GD03-079 G-Defenser "When you rest your Base with one of your Units' effects, you may rest this Unit instead."
   * A Unit entra como alvo alternativo das habilidades de Unit que descansam a sua Base (`EffectSpec.baseRestSubstitutable`),
   * só se houver uma Base que poderia ser descansada (FAQ Q425).
   */
  restInsteadOfBase?: { sourceText?: string };
  /**
   * W9 — ST10-014 "When playing this card from your hand, you may discard 1 (G Generation) Unit card. If you do, play
   * this card as if it has 2 Lv. and cost." A carta descartada vem em `playCommand.altCostDiscardId`.
   */
  altPlayByDiscard?: { cardType: CardType; trait: string; level: number; cost: number; sourceText?: string };
  /**
   * W8.5 — GD02-073 "During your opponent's turn, the enemy Unit battling this Unit gains <First Strike>." Vale só
   * enquanto a Unit inimiga batalha com esta (FAQ Q185: se outra bloqueia, ela perde o <First Strike>).
   */
  battleOpponentGainsFirstStrike?: { sourceText?: string };
  /** W8 — GD05-030/048/078 "On the turn this Unit is deployed, it may choose a rested enemy Unit as its attack target and attack it." */
  attackOnDeployTurnVsRestedUnit?: { sourceText?: string };
  /** W2b (C4) — GD03-081: "This Unit can only attack during a turn when one of your (Superpower Bloc)/(UN) Units is deployed." */
  attackRestriction?: {
    requiresFriendlyUnitWithAnyTraitDeployedThisTurn?: string[];
    /** W4 — GD04-061 "This Unit can't attack while there are 6 or less cards in your trash." */
    requiresTrashCountAtLeast?: number;
  };
  /**
   * W12 — ST11-001 "【During Pair】While 2 or more other friendly (Marine) Units are in play, enemy Units can't choose this
   * Unit as their attack target." Barra a declaração de ataque contra esta Unit enquanto vale (`attackTargetError`).
   */
  cannotBeAttackTarget?: { condition: StaticEffectCondition; boardCondition?: StaticBoardCondition; sourceText?: string };
  /**
   * W12 — ST11-006 "If another friendly (Marine) Unit is in play at the start of your opponent's turn, during this turn,
   * when a friendly shield area card receives enemy effect damage, reduce it by 5." A condição é olhada no início do
   * turno do oponente (`computeStartPhaseEvents`) e vale o turno todo (`PlayerState.shieldAreaEffectReduction`).
   */
  shieldAreaEffectDamageReduction?: { amount: number; boardCondition?: StaticBoardCondition; sourceText?: string };
  /** W2b (C2) — GD03-070: "While this Unit is rested, friendly Shields can't receive battle damage from enemy Units." */
  protectsShieldsWhileRested?: boolean | { boardCondition: StaticBoardCondition };
  /**
   * W5 (C2) — redução/imunidade CONTÍNUA de dano recebido de inimigo, aplicada por `engine/damageLayer.ts`
   * (Damage Step e `damageUnit`). Num Piloto, protege a Unit pareada ("this Unit"); numa Base, a Base.
   */
  damageReductions?: DamageReduction[];
  /** W13b — GD06-033 ZZ "When your (AEUG) cards deal damage to enemy Units, increase the damage dealt by 1." (batalha e efeito, Q503/Q504) */
  damageBoost?: { sourceTrait: string; amount: number; sourceText?: string };
  /** W13b — GD06-037 "【During Pair】Enemy Units can't be set as active by enemy effects." (efeitos do próprio dono delas) */
  preventsEnemySelfSetActive?: { condition: StaticEffectCondition; sourceText?: string };
  /** W5 (C12) — GD04-022 "【During Link】All Units that are Lv.3 or lower other than Unit tokens are deployed rested." (dos 2 lados) */
  deploysRestedRule?: {
    maxLevel: number;
    excludeTokens?: boolean;
    duringLink?: boolean;
    sourceText?: string;
    /** W8 — GD05-026 "All enemy Units …": só Units do oponente de quem tem a regra */
    enemyOnly?: boolean;
    /** W8 — GD05-026 Lv. máximo = nº das suas Units com o texto no nome + esta Unit (substitui `maxLevel`) */
    maxLevelFromNameCount?: { nameContainsAny: string[]; plusSelf?: boolean };
  };
  /** W5 (C12) — GD04-033 "【During Link】All your Units gain (Neo Zeon)." (lido por `hasTrait`) */
  grantsTraitToFriendlyUnits?: { trait: string; duringLink?: boolean; sourceText?: string };
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-091 "During your turn, while this Unit
   * has <Breach>, it can't receive battle damage from enemy Units with 3 or less
   * AP." Proteção CONTÍNUA e INATA (sempre reavaliada, ao contrário de
   * `CombatState.unitDamageProtection` — que é uma proteção TEMPORÁRIA instalada
   * por um efeito pontual tipo ST03-014 The Blue Giant, dura só "esta batalha").
   */
  innateDamageProtection?: {
    maxAttackerAp?: number;
    /** GD02-006 Forbidden Gundam — "can't receive battle damage from enemy Units that are Lv.2 or lower" (nível do atacante, não AP). Mesma convenção OR de `CombatState.unitDamageProtection` — basta UM dos dois bater. */
    maxAttackerLevel?: number;
    /** ex. "Breach" — a Unit só está protegida enquanto tiver esta keyword agora (própria ou concedida). */
    requiresOwnKeyword?: string;
    /** "During your turn" — só vale enquanto for o turno do CONTROLLER da Unit (não do atacante). */
    duringYourTurnOnly?: boolean;
    /** W2b — GD03-020 "can't receive enemy battle damage" (de qualquer atacante) */
    unconditional?: boolean;
    /** W2b — GD03-020 "While you have a Unit with \"Ad Balloon\" in its card name in play" */
    boardCondition?: StaticBoardCondition;
    /** W14a — GD07-033 "from enemy Units with <Blocker> that are Lv.4 or lower": o atacante/bloqueador precisa ter a keyword */
    attackerHasKeyword?: string;
    /** W14a — GD07-097 (Piloto) "while this Unit is (Southeast Asian Battlefront)": trait da Unit protegida */
    requiresOwnTrait?: string;
  };
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-090 "【During Link】This Unit's AP can't be
   * reduced by enemy effects." Autorado num PILOT (Duo Maxwell) — "this Unit" é a Unit
   * PAREADA (mesma convenção de GD01-087/089/092/096/091), por isso `effectiveAp`/`effectiveHp`
   * procuram este campo tanto na própria Unit quanto no Pilot pareado com ela.
   */
  innateStatReductionImmunity?: {
    stat: StatKey;
    /** "During Link" — só vale enquanto a Unit satisfizer a link condition com o Pilot pareado (não só "During Pair"). */
    duringLinkOnly?: boolean;
  };
  /**
   * GD02-064 Gundam Leopard — "During your turn, while there are 7 or more cards in your
   * trash, this Unit can't receive effect damage from enemy Commands." Checado direto no
   * case "damageUnit" de `effectSpec.ts` (não em combat.ts — não é dano de BATALHA).
   */
  innateEffectDamageProtection?: {
    fromCardType: CardType;
    duringYourTurnOnly?: boolean;
    requiresTrashCountAtLeast?: number;
  };
  /**
   * GD02-009 Calamity Gundam — "【Once per Turn】When this Unit's AP is reduced by an enemy
   * effect, choose 1 rested enemy Unit. Deal 2 damage to it." Checado no case "modifyStat" de
   * `effectSpec.ts`. Sem sistema de escolha real pra reação (não passa pelo dispatcher normal)
   * — auto-mira a 1ª Unit inimiga rested legal.
   */
  onApReducedByEnemy?: { oncePerTurn?: boolean; reactDamage: number };
  /** GD02-010 Raider Gundam — "【Once per Turn】When this Unit receives enemy effect damage, draw 1." Checado no case "damageUnit" de `effectSpec.ts`. */
  onEffectDamageReceived?: { oncePerTurn?: boolean };
  /**
   * GD02-022 G-Exes — "【Once per Turn】When you place an EX Resource, choose 1 of your (AGE
   * System) Units. It gains <Breach 2> during this turn." Checado no case "spawnToken" de
   * `effectSpec.ts` (só quando o token é o EX Resource). Sem escolha real — auto-mira a 1ª
   * Unit amiga legal com `requiresTargetTrait`.
   */
  onExResourcePlaced?: { oncePerTurn?: boolean; grantKeyword: string; requiresTargetTrait?: string; sourceText?: string };
  /**
   * GD02-085 Four Murasame — "【During Link】【Once per Turn】During your turn, when this Unit
   * recovers HP, if you have 4 or less cards in your hand, draw 1." Checado nos 3 pontos que
   * geram `HEAL_UNIT` (Repair automático em `keywords.ts`, primitiva "heal" em `effectSpec.ts`,
   * `allyCombatTriggerEvents` em `combat.ts`) — "this Unit" já é o próprio dono do campo (não
   * precisa resolver Pilot->Unit pareada, ao contrário de outros campos "this Unit").
   */
  onSelfHeal?: {
    duringLinkOnly?: boolean;
    /** W14a — GD07-007 "【During Pair】【Once per Turn】During your turn, when this Unit recovers HP, draw 1." */
    duringPairOnly?: boolean;
    oncePerTurn?: boolean;
    requiresHandCountAtMost?: number;
    drawAmount?: number;
    /** W11 — EB01-004 "choose 1 rested enemy Unit. Deal 1 damage to it." (alvo escolhido pelo motor — ver deferred.ts) */
    damageRestedEnemy?: number;
    sourceText?: string;
  };
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-046 "【During Pair･(Coordinator) Pilot】【Once per
   * Turn】When you use this Unit's <Support> to increase a (ZAFT) Unit's AP, set this Unit as
   * active." Reage ao ATO de ativar a PRÓPRIA `<Support>` (não é um trigger de carta comum tipo
   * Deploy/Attack/Destroyed) — checado direto em `activateSupport` (keywords.ts).
   */
  onSupportUsed?: {
    /** ex. "Coordinator" — o Pilot pareado precisa ter este trait. */
    requiresPairedPilotTrait?: string;
    /** ex. "ZAFT" — o ALVO do Support (quem ganha o AP) precisa ter este trait. */
    requiresTargetTrait?: string;
    oncePerTurn?: boolean;
  };
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-002 "When playing this card from your hand,
   * you may destroy 1 of your Link Units with 'Unicorn Mode' in its card name that is
   * Lv.5. If you do, play this card as if it has 0 Lv. and cost." Deploy ALTERNATIVO,
   * validado em `deployCard` (deploy.ts) via `DeployOptions.sacrificeInstanceId` — a
   * Unit sacrificada precisa satisfazer Link (pareada + `satisfiesLinkCondition`) E
   * bater com `nameContains`/`level`. Ausente = carta não tem esse modo (deploy normal
   * sempre paga custo/nível de verdade).
   */
  alternateDeploySacrifice?: {
    /** substring literal do `nameEn` da Unit sacrificada (ex. "Unicorn Mode"). */
    nameContains: string;
    /** nível EXATO exigido da Unit sacrificada. */
    level: number;
  };
  /**
   * Custos e condições alternativas de deploy (GD01/GD03).
   * Permite invocar sem pagar custo/nível normais ao cumprir o requisito especificado
   * (descarte da mão, sacrifício por traço ou nível, ou retorno à mão).
   */
  alternateDeploy?: {
    kind: "sacrifice" | "discard" | "bounce";
    nameContains?: string;
    level?: number;
    trait?: string;
    requiresLink?: boolean;
    discardCount?: number;
  };
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-065 "【During Pair】【Once per Turn】When
   * you pair a Pilot with this Unit or one of your white Units, choose 1 enemy Unit.
   * It gets AP-2 during this turn." "this Unit or one of your white Units" colapsa
   * pra "a Unit recém-pareada é branca" (a própria fonte JÁ é branca) — por isso só
   * precisa de `requiresPairedUnitColor`, não 2 fontes separadas. Reage a QUALQUER
   * `PAIR_CARDS` do CONTROLLER (não só quando a própria fonte é pareada) — ver
   * `collectNewPairings`/`dispatchAnyPairingFromEffect` (abilityDispatch.ts),
   * despachados como `EffectSpec.trigger: "AnyPairing"`. `CardDef.oncePerTurn`
   * (campo já existente) cobre o "Once per Turn" — mesmo mecanismo genérico de
   * `dispatchTrigger` usado por qualquer outro trigger.
   */
  onAnyPairing?: {
    /** ausente = reage a QUALQUER cor pareada; presente = só reage se a Unit recém-pareada tiver esta cor. */
    requiresPairedUnitColor?: string;
  };
}

export type StaticEffectCondition = "duringPair" | "duringLink" | "always";
/** "allUnits" (W11 — EB01-042 "all Units gain <Blocker>"): Units dos 2 lados */
export type StaticEffectScope = "self" | "pairedUnit" | "allFriendlyUnits" | "allUnits";

/**
 * Gate adicional de condição de BOARD (não de pareamento) pra `StaticAbility`
 * — Lote 3 (docs/debates 2026-09-13). Reavaliado a cada consulta, junto de
 * `condition`; `"always"` + isto é o caso comum (GD01-019/076/081).
 */
/**
 * Gatilho que ficou esperando porque um gatilho anterior do MESMO evento pausou pra decisão
 * (ex.: 【When Paired】 → 【When Linked】 no mesmo pareamento, CR 13-2-9/13-2-10). Sem isto o
 * `return` na pausa perdia o 【When Linked】. `resolveAbility`/`resolveTriggerOrder` drenam a fila.
 */
export interface QueuedTrigger {
  owner: PlayerId;
  trigger: string;
  /** W7 (C10) — quem decide, quando não é o dono (continuação decidida pelo oponente) */
  decider?: PlayerId;
  sources: Array<{ code: string; instanceId: string; implicitTargets?: Record<string, string[]> }>;
}

export type StaticBoardCondition =
  /** W7 (C10) — GD05-041 "During a turn where your opponent has discarded due to one of your effects" */
  | { kind: "opponentDiscardedByYourEffectThisTurn" }
  /** W7 — GD05-068 "When you activate a (Special Move) Command's 【Main】/【Action】, this Unit gains … during this turn" */
  | { kind: "activatedCommandWithTraitThisTurn"; trait: string }
  /** GD01-019 G-Sky Easy — "While 4 or more enemy Units are in play, ...". */
  | { kind: "enemyUnitCountAtLeast"; n: number }
  /** GD01-076 Zaku II Kai — "While there are 4 or more Command cards in your trash, ...". */
  | { kind: "trashCardTypeCountAtLeast"; cardType: CardType; n: number }
  /** GD01-081 Gundam Aerial — "While you have another (Triple Ship Alliance) Unit in play, ..." ("outra" = exclui a própria fonte). */
  | { kind: "friendlyOtherUnitTraitCountAtLeast"; trait: string; n: number }
  /**
   * GD01-063 Duel Gundam — "while this Unit is battling an enemy Unit that is
   * Lv.2 or lower, ...". Precisa de `excludeInstanceId` = a PRÓPRIA fonte (não
   * "excluir da contagem" como nos outros kinds — aqui é "quem eu sou", pra
   * achar o lado oposto do combate atual). Sem `state.combat`, ou se a fonte
   * não é nenhum dos 2 lados do combate atual, é `false`.
   */
  | { kind: "battlingEnemyLevelAtMost"; maxLevel: number }
  /** ST08-001 Xi Gundam: "While you have no Units that are Lv.6 or higher in play" */
  | { kind: "noUnitLevelAtLeast"; maxLevel: number }
  /** ST07-004 Gundam Virtue / ST07-007 Kyrios: "While you have a (CB) Pilot in play" */
  | { kind: "friendlyUnitWithTraitCountAtLeast"; trait: string; cardType?: CardType; n: number }
  /** GD02-053 Gundam X — "while there are 7 or more cards in your trash" (contagem simples, qualquer tipo — versão StaticAbility de `controllerTrashCountAtLeast`). */
  | { kind: "trashCountAtLeast"; n: number }
  /** W7 — GD05-037/091 "While an enemy player has 7 or more cards in their trash" */
  | { kind: "enemyTrashCountAtLeast"; n: number }
  /** GD02-072 Hyaku-Shiki — "while a friendly white Base is in play" (versão StaticAbility do predicate `controllerHasBaseColor`). */
  | { kind: "baseColorInPlay"; color: string }
  /** GD02-023/031/124 — "while you are Lv.7 or higher" (nível do jogador = Resources em campo, igual ao predicate `controllerLevelAtLeast`). */
  | { kind: "controllerLevelAtLeast"; n: number }
  /** GD02-034 — 【During Pair･Red Pilot】: cor do Piloto pareado com a fonte. */
  | { kind: "pairedPilotColorIs"; color: string }
  /** GD02-033 — "while another friendly (Zeon) Link Unit is in play". */
  | { kind: "friendlyOtherLinkUnitTraitCountAtLeast"; trait: string; n: number }
  /** W14a — GD07-006 "While you have a (Mafty) Link Unit in play" (sem "another": a própria fonte conta) */
  | { kind: "friendlyLinkUnitTraitCountAtLeast"; trait: string; n: number }
  /** GD03-082 — "While you have 2 or more (Superpower Bloc)/(UN) Units in play" (OR entre traits, só Units). */
  | { kind: "friendlyUnitWithAnyTraitCountAtLeast"; traits: string[]; n: number }
  /** GD03-045 — "While you have a Unit token in play". */
  | { kind: "friendlyUnitTokenInPlay" }
  /** GD03-093 — "While no enemy Base is in play". */
  | { kind: "noEnemyBase" }
  /** GD03-020 — "While you have a Unit with \"Ad Balloon\" in its card name in play". */
  | { kind: "friendlyUnitNameContains"; text: string }
  /** W2c — GD03-068 "While a friendly Base is in play". */
  | { kind: "friendlyBaseInPlay" }
  /** W4 — GD04-013 "While this Unit is rested" (a própria fonte, via `excludeInstanceId`) */
  | { kind: "selfRested" }
  /** W5 — GD04-123/ST07-015 "While you have a rested (Zeon) Unit in play" */
  | { kind: "friendlyRestedUnitWithTrait"; trait: string }
  /** W4 — GD04-037 "While you have a red (Super Soldier) Pilot in play" (Piloto pareado em campo) */
  | { kind: "friendlyPilotInPlay"; trait: string; color?: string; notColor?: string }
  /** W8 — GD05-067 "While a rested enemy Unit is in play" */
  | { kind: "enemyRestedUnitInPlay" }
  /** W4 — GD04-039 "If there are 8 or more (Neo Zeon) cards in your trash" */
  | { kind: "trashTraitCountAtLeast"; trait: string; n: number; /** W13a — GD06-052/060 "(Zeon) Unit cards" */ cardType?: CardType }
  /** W13a — GD06-064 "While an enemy Unit that is Lv.5 or higher is in play" */
  | { kind: "enemyUnitLevelAtLeast"; n: number }
  /** W13a — GD06-030 "While you have 3 or more other (Ghingnham Fleet)/(Long-Range Weapon) Units in play" (exclui a fonte) */
  | { kind: "friendlyOtherUnitWithAnyTraitCountAtLeast"; traits: string[]; n: number }
  /** W2c — GD03-037 "while this Unit is battling an enemy Unit with a 【Destroyed】 effect" (`triggerKeywords` da inimiga). */
  | { kind: "battlingEnemyHasTrigger"; trigger: string }
  /** GD03-033 — 【During Pair･(ZAFT) Pilot】: trait do Piloto pareado com a fonte. */
  | { kind: "pairedPilotHasTrait"; trait: string }
  /** GD02-090 — "while you have another Unit with <High-Maneuver> in play". */
  | { kind: "friendlyOtherUnitWithKeywordCountAtLeast"; keyword: string; n: number }
  /** W11 — EB01-055/058 "If there are 2 or more enemy players": o simulador é 1v1 (1 jogador inimigo) */
  | { kind: "enemyPlayerCountAtLeast"; n: number }
  /** W11 — EB01-037 "while this Unit is battling an enemy Unit with <Blocker>" (a própria fonte, via `excludeInstanceId`) */
  | { kind: "battlingEnemyHasKeyword"; keyword: string }
  /** W13b — GD06-037 "while this Unit is battling a damaged enemy Unit" (Q509: deixa de valer se ela se recupera) */
  | { kind: "battlingEnemyDamaged" }
  /** W11 — EB01-025 "While your opponent has an EX Resource" */
  | { kind: "opponentHasExResource" }
  /** W11 — EB01-063 "If there are 2 or more other rested Units in play" (os 2 lados; exclui a fonte e, num Piloto, a Unit pareada) */
  | { kind: "otherRestedUnitCountAtLeast"; n: number }
  /** W11 — EB01-049 "While a friendly (G Generation) Unit with <Blocker> is in play" (a própria fonte conta) */
  | { kind: "friendlyUnitWithTraitAndKeyword"; trait: string; keyword: string }
  /** W14b — GD07-105 Nigel Garrett "While this Unit's AP is increased by an effect" (num Piloto, a Unit pareada) */
  | { kind: "selfUnitApIncreasedByEffect" };

/**
 * Gate adicional de condição sobre a carta RECEPTORA do bônus (o alvo de
 * `scope`, não a fonte) — Lote 3. Cobre tanto auto-condição (GD01-054, scope
 * "self") quanto aura de Pilot condicionada à própria Unit pareada (GD01-087/
 * 089/092/096, scope "pairedUnit" — "this Unit" no texto do Pilot é a Unit
 * pareada, não o Pilot).
 */
export type StaticTargetCondition =
  | { kind: "apAtLeast"; n: number }
  | { kind: "colorIs"; color: string }
  | { kind: "traitIs"; trait: string }
  | { kind: "hasKeyword"; keyword: string }
  /** ST05-001/002 — "While this Unit is damaged" (auto-referente, scope: "self"). `damage > 0`. */
  | { kind: "isDamaged" }
  /** W2c — GD03-061 "While this Unit has 1 HP" (HP restante) */
  | { kind: "remainingHpAtMost"; n: number }
  /** W2c — GD03-126 "All friendly Unit tokens" */
  | { kind: "isToken" }
  /** GD02-124 — "all friendly green (Earth Federation) Units": todas as condições juntas. */
  | { kind: "allOf"; conditions: StaticTargetCondition[] }
  /** W8 — GD05-088 "Units with \"Gundam Lfrith\" or \"Gundnode\" in their card name" */
  | { kind: "nameContainsAny"; texts: string[] }
  /** W11 — EB01-036/088 "Units that are Lv.3" (nível impresso exato) */
  | { kind: "levelIs"; n: number }
  /** W12 — ST11-002 "friendly (Marine) Units with 2 or less HP" (HP efetivo, não o restante) */
  | { kind: "hpAtMost"; n: number };

export interface StaticAbility {
  /** trecho literal do texto oficial que esta entrada implementa — a auditoria por cláusula (content/coverage/clauseAudit.ts) casa por ele */
  sourceText?: string;
  condition: StaticEffectCondition;
  scope: StaticEffectScope;
  /** Concede bônus de STAT. Mutuamente exclusivo com `keyword` (uma StaticAbility concede um OU outro; carta com os 2 usa 2 entradas). */
  stat?: StatKey;
  amount?: number;
  /** Concede KEYWORD (ex. `<Blocker>`, `<Breach 3>`) em vez de bônus de stat — Lote 3. Nome BASE só (ex. "Breach"), mesma convenção de `CardDef.effectKeywords`; valor numérico (se houver) vai em `keywordValue`. */
  keyword?: string;
  /** Valor numérico da keyword concedida por `keyword`, ex. 3 pra "<Breach 3>". Omitido = keyword sem valor (ex. "<Blocker>"). */
  keywordValue?: number;
  /** ex. ST01-001 Gundam: "During Pair, DURING YOUR TURN, all your Units get AP+1" — só vale enquanto for o turno do controller da fonte. Omitido/false = vale sempre (ex. ST02-010 Heero Yuy, sem essa qualificação no texto). */
  duringYourTurnOnly?: boolean;
  boardCondition?: StaticBoardCondition;
  targetCondition?: StaticTargetCondition;
  /** GD02-053 Gundam X — "all your OTHER (Vulture) Units get AP+2" — exclui a própria fonte do scope `allFriendlyUnits` (que por padrão a inclui). */
  excludeSelf?: boolean;
  /** W8 — GD05-088 "This Unit and all your Units with …": a Unit pareada já tem a entrada própria, não soma 2× */
  excludePairedUnit?: boolean;
  /** W2c — GD03-126 "during your opponent's turn" (espelho de `duringYourTurnOnly`) */
  duringOpponentTurnOnly?: boolean;
  /**
   * W2c (C7) — o bônus é `amount` × contagem, reavaliada a cada consulta. GD03-089: "Increase this
   * Unit's AP by an amount equal to the number of (Cyclops Team) Pilot cards/Command cards with unique
   * names in your trash."
   */
  amountFrom?:
    | { kind: "trashUniqueNames"; cardTypes: CardType[]; trait: string }
    /** W4 — GD04-034 "AP+2 for each of your rested (CB) Units" */
    | { kind: "friendlyRestedUnitsWithTrait"; trait: string }
    /** W8 — GD05-006 "as the number of (Calamity War) Unit tokens you have in play" */
    | { kind: "friendlyTokensWithTrait"; trait: string }
    /** W8 — GD05-051 "by an amount equal to the amount of damage it has received" (a própria fonte) */
    | { kind: "selfDamage" }
    /** W13a — GD06-003 "by an amount equal to the number of cards in your hand" */
    | { kind: "controllerHandCount" };
  /** W8 — valor da keyword concedida pela contagem de `amountFrom` (GD05-006 <Repair> = nº de tokens) */
  keywordValueFromAmount?: boolean;
}

/**
 * Condição de um `CombatTrigger`. `"duringPair"`/`"duringLink"` são as mesmas
 * de `StaticAbility`; `"always"` é pra cláusula de combate que o texto oficial
 * NÃO prende a estar pareada/em Link (ex. ST03-001 Sinanju — "During your turn,
 * when this Unit destroys an enemy shield area card with battle damage ...").
 */
export type CombatTriggerCondition = StaticEffectCondition | "always";

export interface CombatTrigger {
  /** trecho literal do texto oficial que esta entrada implementa — a auditoria por cláusula (content/coverage/clauseAudit.ts) casa por ele */
  sourceText?: string;
  condition: CombatTriggerCondition;
  /**
   * `destroyEnemyInBattle` — "esta Unit destruiu uma Unit inimiga em batalha"
   * (ST02-003/ST02-011). `destroyEnemyShieldInBattle` — "esta Unit destruiu uma
   * carta da shield area inimiga com dano de batalha" (ST03-001 Sinanju), só no
   * ataque direto ao jogador que consome shield (não Breach).
   */
  on: "destroyEnemyInBattle" | "destroyEnemyShieldInBattle";
  /** Lote 5 (docs/debates 2026-09-13) — filtra `destroyEnemyInBattle` pra só disparar se a Unit inimiga destruída ERA Link Unit no momento da destruição (checado ANTES do DESTROY_CARD limpar o pareamento). Ex.: GD01-094 Yzak Jule. */
  requiresLinkUnitEnemy?: boolean;
  /** GD02-093 Olba Frost — "when this Unit destroys an enemy Unit paired with a (Newtype) Pilot ...". Mais frouxo que `requiresLinkUnitEnemy`: só exige que a Unit destruída estivesse PAREADA (não satisfazendo Link) com um Pilot que tenha o trait dado — checado ANTES do DESTROY_CARD, mesma convenção. */
  requiresEnemyPairedPilotTrait?: string;
  /** Lote 5 — "【Once per Turn】" na cláusula de combate (não existe em nenhum CombatTrigger anterior). Marcado via CardInstance.usedKeywordsThisTurn com uma chave sintética (`combatTrigger:<on>`), mesmo mecanismo de <Support>/<Repair> "Once per Turn". */
  oncePerTurn?: boolean;
  action:
    | { kind: "draw"; amount: number }
    /** `hasKeyword`: GD03-029 — "deal 2 damage to all enemy Units with <Blocker>". */
    | { kind: "damageAllEnemyUnits"; amount: number; maxLevel?: number; hasKeyword?: string }
    /**
     * ST03-001 Sinanju — "choose 1 enemy Unit. Deal 2 damage to it". Escolha
     * REAL do jogador (docs/47 Fase 6) — pausa via `combat.pendingTriggerChoices`
     * + `PendingDecision.abilityResolution` quando há ≥1 alvo legal.
     */
    | { kind: "damageChosenEnemyUnit"; amount: number }
    /**
     * ST05-011 Akihiro Altland — "choose 1 (Tekkadan) Unit card that is Lv.2 or
     * lower from your trash. Add it to your hand." (docs/47 Fase 6). Mesmo shape
     * de `CardDefFilter` (effectSpec.ts) — duplicado aqui de propósito: types.ts
     * é a camada base, effectSpec.ts já importa DELE, então importar `CardDefFilter`
     * pra cá criaria import circular. Mantenha os campos em sync se um mudar.
     */
    | { kind: "retrieveFromTrash"; filter: CombatTriggerTrashFilter }
    /** ST07-005 Gundam Dynames — "this Unit recovers 2 HP" (a própria Unit que destruiu). */
    | { kind: "healSelf"; amount: number };
}

/** Ver `CardDef.allyCombatTriggers` — mesmo `on`/`condition`/`oncePerTurn` de `CombatTrigger`, mas o alvo da `action` é sempre o LISTENER (dono deste campo), nunca escolha de jogador — por isso o vocabulário de `action` é menor (sem os 2 kinds que pausam pra escolha). */
export interface AllyCombatTrigger {
  /** trecho literal do texto oficial que esta entrada implementa — a auditoria por cláusula (content/coverage/clauseAudit.ts) casa por ele */
  sourceText?: string;
  condition: CombatTriggerCondition;
  on: CombatTrigger["on"];
  /** GD02-001 Psycho Gundam — "one of your (Titans) Units destroys ...". Sem isto, qualquer Unit amiga conta. */
  requiresActorTrait?: string;
  /** GD02-001 Psycho Gundam — "【During Pair･(Cyber-Newtype) Pilot】" — o Pilot pareado com o LISTENER precisa ter este trait (não é sobre o ator). Só faz sentido com `condition: "duringPair"`. */
  requiresPairedPilotTrait?: string;
  oncePerTurn?: boolean;
  action: { kind: "heal"; amount: number } | { kind: "setActive" };
}

/** Ver nota em `CombatTrigger.action` ("retrieveFromTrash") — mesmo shape de `CardDefFilter`. */
export interface CombatTriggerTrashFilter {
  cardType?: CardDef["cardType"];
  anyTrait?: string[];
  maxLevel?: number;
  minLevel?: number;
}

/**
 * docs/47 Fase 6 — gatilho de combate (`damageChosenEnemyUnit`/`retrieveFromTrash`)
 * que precisa de escolha REAL do jogador, capturado em `combat.pendingTriggerChoices`
 * no fim do Damage Step (`combatTriggerEvents`/`resolveDamageStep`, combat.ts) e
 * convertido em `PendingDecision.abilityResolution` por `actions.ts` (`passAction`/
 * `resolveBurstDecision`), DEPOIS de Burst e Destroyed já terem resolvido — mesma
 * ordem (Burst → Destroyed → esta escolha → Battle End) já usada pros outros 2.
 * Sobrevive a `combat` (limpo só em `COMBAT_ENDED`, mesmo espírito de
 * `shieldProtection`/`unitDamageProtection`).
 */
export interface PendingCombatTriggerChoice {
  sourceInstanceId: string;
  action: Extract<CombatTrigger["action"], { kind: "damageChosenEnemyUnit" | "retrieveFromTrash" }>;
  /** enemy Unit ids (`damageChosenEnemyUnit`) OU trash card ids (`retrieveFromTrash`) — já filtrados, prontos pra UI. */
  legalCandidates: string[];
  label: string;
}

/** código do token de EX Resource (re-exportado por setup.ts — types.ts não importa nada) */
export const TOKEN_EX_RESOURCE_CODE = "TOKEN-EX-RESOURCE";

export type StatKey = "ap" | "hp";
export type Duration = "endOfTurn" | "thisBattle" | "permanent";

export interface StatModifier {
  stat: StatKey;
  amount: number;
  duration: Duration;
  /** turno em que foi aplicado, usado pra limpar "endOfTurn" na End Phase certa */
  appliedOnTurn: number;
  /**
   * Lote 5 (docs/debates 2026-09-13) — quem CAUSOU este modificador (o controller do
   * efeito/keyword que o aplicou), não o dono da carta modificada. Opcional: ausente =
   * origem desconhecida (nunca filtrado por `innateStatReductionImmunity`, mesmo
   * comportamento de antes desta extensão). Só usado hoje pra GD01-090 distinguir
   * "reduzido por efeito INIMIGO" de "reduzido por efeito PRÓPRIO".
   */
  appliedBy?: PlayerId;
}

export interface KeywordGrant {
  keyword: string;
  duration: Duration;
  appliedOnTurn: number;
}

/** Uma cópia física de uma carta em jogo — instância runtime, não o CardDef estático. */
export interface CardInstance {
  instanceId: string;
  def: CardDef;
  owner: PlayerId;
  zone: Zone;
  rested: boolean;
  /** dano marcado (persiste até reparo ou destruição — Comprehensive Rules 5-5-2) */
  damage: number;
  /** pra Units: instanceId do Pilot pareado, se houver */
  pairedPilotId?: string;
  /**
   * W8 — GD05-089 "deploy it as an (AP3･HP3) Unit instead. (Don't treat it as a Pilot.)": a carta está em jogo como
   * Unit (`def` é a forma de Unit) e esta é a CardDef original, restaurada quando ela sai da Battle Area.
   */
  unitFormOf?: CardDef;
  /** pra Pilots: instanceId da Unit pareada, se houver */
  pairedUnitId?: string;
  /** true quando um card Command/Pilot (`def.pilotMode`) foi jogado no modo Pilot (pareado), não no modo Command. Sempre limpo ao sair da Battle Area. */
  asPilot?: boolean;
  statModifiers: StatModifier[];
  keywordGrants: KeywordGrant[];
  /** nomes de keyword [Once per Turn] já usados nesta instância, neste turno */
  usedKeywordsThisTurn: string[];
  /** turno em que entrou na zona atual — usado por regras tipo "Link ataca imediato ao ser deployada" */
  enteredZoneOnTurn: number;
  /** W4 — de que zona a carta veio ao entrar na Battle Area (GD04-060/GD03-062 "If you deploy this Unit from your trash") */
  enteredFromZone?: Zone;
  /**
   * ST04-011 Athrun Zala 【When Linked】 — "During this turn, this Unit may choose
   * an active enemy Unit that is Lv.5 or lower as its attack target." Concessão
   * TEMPORÁRIA (na Unit pareada), diferente de `CardDef.attackTargetRules`
   * (estático, ST02-001 Wing Gundam). `turn` = só vale enquanto
   * `state.turnNumber === turn`; limpo em `CLEAR_TURN_MODIFIERS`.
   */
  attackTargetRelaxUntilTurn?: {
    maxLevel?: number;
    maxAp?: number;
    /** GD03-035 — "an active enemy Unit with AP equal to or less than this Unit" (AP de agora, na declaração) */
    apAtMostSelf?: boolean;
    /** ST07-011 — "an active enemy Unit whose Lv. is equal to or lower than this Unit" */
    levelAtMostSelf?: boolean;
    /** GD03-105 — "an active enemy Unit that has no Pilot paired with it" */
    unpairedOnly?: boolean;
    /** W4 — GD04-045 "a damaged active enemy Unit" */
    damagedOnly?: boolean;
    /** W11 — EB01-066 "an active enemy Unit with <Blocker>" */
    keyword?: string;
    turn: number;
  };
  /**
   * ST04-015 Archangel 【Activate･Main】 — "It can't attack during this turn."
   * Guarda o `turnNumber` em que a proibição foi imposta; `declareAttack` barra
   * enquanto `=== state.turnNumber`. Limpo em `CLEAR_TURN_MODIFIERS`.
   */
  cannotAttackUntilTurn?: number;
  /** W12 — ST11-014 "Enemy Units can't choose it as their attack target this turn." (turno em que vale) */
  cannotBeAttackTargetUntilTurn?: number;
  /**
   * ST08-009 Jegan Ground Type-A 【Deploy】 — "It won't be set as active during
   * the start phase of your opponent's next turn." Guarda o `turnNumber` do
   * turno em que a Unit alvo NÃO deve ser destombada em `computeStartPhaseEvents`
   * (sempre "próximo turno do oponente" a partir de quem controla Jegan, ou
   * seja `state.turnNumber + 1` no momento do Deploy — ver `effectSpec.ts`
   * case `preventActivationNextTurn`). Consumido (checado com `===`) na Start
   * Phase; limpo em `CLEAR_TURN_MODIFIERS` como os campos irmãos acima.
   */
  cannotActivateUntilTurn?: number;
  /**
   * GD02-040 Gundam Ashtaron 【Deploy】 — "Choose 1 of your other (New UNE) Units. It can't
   * receive battle damage from enemy Units with 2 or less HP during this turn." Diferente de
   * `CombatState.unitDamageProtection` (só dura "esta batalha" — some com `COMBAT_ENDED`): esta
   * concessão sobrevive a MÚLTIPLAS batalhas no mesmo turno. `turn` = só vale enquanto
   * `state.turnNumber === turn`; limpo em `CLEAR_TURN_MODIFIERS`.
   */
  battleDamageImmunityUntilTurn?: { maxAttackerHp: number; turn: number };
  /** W5 (C2) — modificadores de dano concedidos por efeito (GD04-093 "next damage", 113 "this battle", 119 "this turn") */
  damageModifiers?: DamageModifier[];
  /** W5 (C6) — Command jogado pagando com EX Resource neste turno (GD04-020/085/106/108 "using an EX Resource") */
  paidWithExOnTurn?: number;
  /** W5 (C2) — GD04-087/095 "battle damage it would receive is dealt to that Unit instead" */
  battleDamageRedirect?: { toId: string; scope: "turn" | "battle"; turn: number };
}

/**
 * W5 (C2) — todas as cartas falam de dano "from an enemy": só dano cujo controlador é o oponente
 * do dono do alvo é afetado. `amount` reduz; `immune` zera.
 */
export interface DamageReduction {
  amount?: number;
  immune?: boolean;
  /** omitido = qualquer dano; "effect" = "receives effect damage"; "battle" = "battle damage" */
  kind?: "battle" | "effect";
  oncePerTurn?: boolean;
  /** 【During Link】 — a Unit protegida é Link Unit (com o Piloto dono do texto, se for de Piloto) */
  duringLink?: boolean;
  /** W11 — EB01-025 【During Pair】: a Unit protegida tem Piloto pareado */
  duringPair?: boolean;
  /** "If/While …" sobre o board do dono do alvo */
  boardCondition?: StaticBoardCondition;
  /** "from enemy Units that are Lv.N or lower" — a FONTE do dano (atacante ou carta do efeito) */
  sourceMaxLevel?: number;
  /** "from enemy Units" — a fonte é uma Unit */
  sourceUnitOnly?: boolean;
  /** W12 — ST14-006 "from an enemy Unit with AP equal to or less than it" (AP de agora dos dois) */
  sourceApAtMostSelf?: boolean;
  /** "other than Unit tokens" */
  sourceNotToken?: boolean;
  /** GD04-088 "When this Unit is blocked by an enemy Unit that is Lv.N or lower" — só o dano dessa batalha */
  whenBlockedByMaxLevel?: number;
  /**
   * W8 — redução de OUTRA carta sobre Units amigas (GD05-084 Piloto: "your (League Militaire) Unit tokens"; GD05-123
   * Base: "friendly (Orb) Units"). A carta que tem o texto só precisa estar em jogo; `targetCondition` filtra a Unit.
   */
  aura?: {
    targetCondition?: StaticTargetCondition;
    /** W13b — GD06-098 "friendly Bases can't receive damage …": a aura protege as Bases amigas (não as Units) */
    bases?: boolean;
  };
  /** W13b — GD06-098 【During Link】 de quem tem o texto (a Unit dele, num Piloto), não do alvo protegido */
  holderLinked?: boolean;
  /** W13b — GD06-098 "While this Unit is rested" (a Unit de quem tem o texto) */
  holderUnitRested?: boolean;
  /** W13b — GD06-098 "enemy Units whose Lv. are equal to or lower than this Unit" (a Unit de quem tem o texto) */
  sourceLevelAtMostHolderUnit?: boolean;
  /** W8 — GD05-123 "can't receive 2 or less … damage": imune quando o dano é ≤ N (acima disso, nada muda) */
  immuneIfAtMost?: number;
  /** W8 — GD05-123 "During your opponent's turn" (turno do oponente do dono da Unit) */
  duringOpponentTurnOnly?: boolean;
  sourceText?: string;
}

export interface DamageModifier {
  amount?: number;
  /** W14b — GD07-102 "increase the next damage it receives by 1" (soma ao dano antes das reduções) */
  increase?: number;
  immune?: boolean;
  kind?: "battle" | "effect";
  /** "from an enemy" (sem isso, qualquer dano — GD04-093 "the next damage it receives") */
  enemyOnly?: boolean;
  /** "from enemy Units" — a fonte é uma Unit (ou Piloto pareado, cujo texto é da Unit) */
  sourceUnitOnly?: boolean;
  /** ST06-013 "from enemy Units that are Lv.2 or lower" */
  sourceMaxLevel?: number;
  /** W13b — GD06-093 "from an enemy Unit whose Lv. is equal to or lower than it" (Lv. da Unit que recebe) */
  sourceLevelAtMostTarget?: boolean;
  /** "next" = só o próximo dano deste turno; "battle" = até o fim da batalha atual; "turn" = este turno */
  scope: "next" | "turn" | "battle";
  turn: number;
}

/** W5 — gatilho atrasado armado por `grantDelayedReaction` (vale só no turno `turn`) */
export interface DelayedReaction {
  specId: string;
  /** a carta que armou (fonte do efeito quando ele dispara) */
  sourceId: string;
  /** só eventos desta carta ("When it destroys …") */
  subjectId?: string;
  turn: number;
  /** W12 — ST12-014 "It gains the following effect during this battle": some no fim da batalha */
  battleOnly?: boolean;
}

/** W5 (C2) — o que um dano consome ao ser aplicado (calculado em `incomingDamage`, aplicado no evento) */
export interface DamageConsumption {
  /** marcadores 1×/turno (`usedKeywordsThisTurn`) por carta — a Unit ou o Piloto dono do texto */
  markers?: Array<{ instanceId: string; marker: string }>;
  /** o alvo gastou os modificadores "next" */
  dropNext?: boolean;
}

/**
 * Comprehensive Rules 3-2-6: a Unit vira "Link Unit" quando o Pilot pareado
 * satisfaz a link condition dela. Não tem efeito em pareamento (isso é livre,
 * 3-3-1/3-3-4) — só decide se a Unit ganha a exceção de atacar no turno em
 * que foi deployada (3-2-6-3, ver `combat.ts`/`declareAttack`).
 */
/** true se esta instância age como Pilot: `cardType: "PILOT"` nativo, ou card Command/Pilot jogado no modo Pilot. */
export function isActingAsPilot(card: CardInstance): boolean {
  return card.def.cardType === "PILOT" || card.asPilot === true;
}

/**
 * `CardDef` "efetivo" de uma carta agindo como Pilot. Um card Command/Pilot
 * jogado no modo Pilot (`asPilot`) responde pelo nome/stats/tipo do bloco
 * 【Pilot】 (`def.pilotMode`) — relevante pra link condition (3-2-6-4) e efeitos
 * que citam um "specified pilot". Pilot nativo devolve o próprio `def`.
 */
export function effectivePilotDef(pilot: CardInstance): CardDef {
  if (pilot.asPilot && pilot.def.pilotMode) {
    return {
      ...pilot.def,
      cardType: "PILOT",
      nameEn: pilot.def.pilotMode.pilotName,
      ap: pilot.def.pilotMode.ap,
      hp: pilot.def.pilotMode.hp,
    };
  }
  return pilot.def;
}

/**
 * Modificador de AP/HP que um Pilot pareado concede à Unit (Comprehensive
 * Rules 3-3-5): enquanto pareada, a Unit ganha o AP/HP impresso do Pilot, sem
 * depender de Link. Pilot nativo usa `def.ap`/`def.hp`; um card Command/Pilot
 * no modo Pilot (`asPilot`) usa o bloco `def.pilotMode`.
 */
export function pilotStatModifier(pilot: CardInstance, stat: StatKey): number {
  if (pilot.asPilot && pilot.def.pilotMode) {
    return (stat === "ap" ? pilot.def.pilotMode.ap : pilot.def.pilotMode.hp) ?? 0;
  }
  if (pilot.def.cardType === "PILOT") {
    return (stat === "ap" ? pilot.def.ap : pilot.def.hp) ?? 0;
  }
  return 0;
}

export type AttackTargetRelaxCriteria = Omit<NonNullable<CardInstance["attackTargetRelaxUntilTurn"]>, "turn">;

/** concessão "may choose an active enemy Unit" sem nenhum critério (GD03-021, EB01-080) */
export function isUnconditionalAttackRelax(c: AttackTargetRelaxCriteria): boolean {
  return c.maxLevel === undefined && c.maxAp === undefined && !c.apAtMostSelf && !c.levelAtMostSelf && !c.unpairedOnly && !c.damagedOnly && !c.keyword;
}

export function satisfiesLinkCondition(pilotDef: CardDef, unitDef: CardDef): boolean {
  const link = unitDef.link;
  if (!link) return false;
  if (link.kind === "pilotName") {
    const names = [pilotDef.nameEn, ...(pilotDef.nameAliases ?? [])];
    if (link.values.some((name) => names.some((candidate) => candidate.includes(name)))) return true;
    return (link.orTraits ?? []).some((trait) => (pilotDef.traits ?? []).includes(trait));
  }
  return link.values.some((trait) => (pilotDef.traits ?? []).includes(trait));
}

/** Busca só dentro da Battle Area de `owner` — pareamento (Pilot<->Unit) só existe ali, então isso evita depender de `findCard` (events.ts), que importaria de volta `types.ts` (ciclo). */
function findInBattleArea(state: GameState, owner: PlayerId, instanceId: string): CardInstance | undefined {
  return state.players[owner].battleArea.find((c) => c.instanceId === instanceId);
}

/**
 * Gate de `EffectSpec.duringPair`/`duringLink` pra qualquer gatilho (E9 — antes só o 【Destroyed】
 * olhava; GD02-057 disparava sem Piloto). Fonte fora de campo (ex. 【Destroyed】, já no trash) passa:
 * quem despacha esse caso decide pelo snapshot de antes (`DestroyedInBattle.wasPaired`).
 */
export function specPairGateOpen(state: GameState, source: CardInstance, spec: { duringPair?: boolean; duringLink?: boolean }): boolean {
  if (!spec.duringPair && !spec.duringLink) return true;
  if (source.zone !== "battleArea") return true;
  if (spec.duringLink) return isStaticAbilityActive(state, source, "duringLink");
  return isStaticAbilityActive(state, source, "duringPair");
}

export function isStaticAbilityActive(state: GameState, source: CardInstance, condition: StaticEffectCondition): boolean {
  if (condition === "always") return true;
  if (condition === "duringPair") {
    if (source.def.cardType === "UNIT") return !!source.pairedPilotId;
    if (isActingAsPilot(source)) return !!source.pairedUnitId;
    return false;
  }
  // duringLink: precisa achar o outro lado do pareamento e checar satisfiesLinkCondition (3-2-6)
  if (source.def.cardType === "UNIT" && source.pairedPilotId) {
    const pilot = findInBattleArea(state, source.owner, source.pairedPilotId);
    return !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), source.def);
  }
  if (isActingAsPilot(source) && source.pairedUnitId) {
    const unit = findInBattleArea(state, source.owner, source.pairedUnitId);
    return !!unit && satisfiesLinkCondition(effectivePilotDef(source), unit.def);
  }
  return false;
}

/**
 * Gate de `StaticAbility.boardCondition` (Lote 3) — condição sobre o estado do
 * board, não sobre pareamento. `excludeInstanceId` (opcional) exclui a própria
 * fonte da contagem de "outra Unit amiga com trait X" (Lote 3, ex. GD01-081);
 * omitido = não exclui ninguém (Lote 5 `CardDef.dynamicCost`, cuja "fonte" é
 * uma carta na MÃO — nunca aparece na Battle Area/trash contados, então excluir
 * seria um no-op de qualquer forma).
 */
/** a Unit `unit` é Link Unit agora (com o Piloto pareado) */
function isLinkedUnit(state: GameState, unit: CardInstance): boolean {
  if (!unit.pairedPilotId) return false;
  const pilot = [...state.players.A.battleArea, ...state.players.B.battleArea].find((c) => c.instanceId === unit.pairedPilotId);
  return !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), unit.def);
}

/**
 * W5 (C12) — trait impresso OU concedido por efeito contínuo (GD04-033 "All your Units gain (Neo Zeon)").
 * W8.5 — lido em TODO lugar que pergunta trait de carta (filtros, condições de board, custos, contagens);
 * fora da área de batalha vale só o impresso (FAQ GD04 Q335).
 */
export function hasTrait(card: CardInstance, trait: string, state?: GameState): boolean {
  if ((card.def.traits ?? []).includes(trait)) return true;
  if (!state || card.def.cardType !== "UNIT" || card.zone !== "battleArea") return false;
  return state.players[card.owner].battleArea.some(
    (c) => c.def.grantsTraitToFriendlyUnits?.trait === trait && (!c.def.grantsTraitToFriendlyUnits.duringLink || isLinkedUnit(state, c)),
  );
}

/** W5 (C12) — GD04-022: a Unit que entra agora entra descansada por regra contínua de alguma carta em jogo */
export function entersRestedByRule(state: GameState, unit: CardInstance): boolean {
  if (unit.def.cardType !== "UNIT") return false;
  return [...state.players.A.battleArea, ...state.players.B.battleArea].some((c) => {
    const rule = c.def.deploysRestedRule;
    if (!rule || c.instanceId === unit.instanceId) return false;
    if (rule.duringLink && !isLinkedUnit(state, c)) return false;
    if (rule.excludeTokens && unit.def.isToken) return false;
    if (rule.enemyOnly && unit.owner === c.owner) return false;
    const from = rule.maxLevelFromNameCount;
    const maxLevel = from
      ? state.players[c.owner].battleArea.filter(
          (u) => u.def.cardType === "UNIT" && u.instanceId !== c.instanceId && from.nameContainsAny.some((t) => u.def.nameEn.includes(t)),
        ).length + (from.plusSelf ? 1 : 0)
      : rule.maxLevel;
    return (unit.def.level ?? 0) <= maxLevel;
  });
}

export function isBoardConditionMet(
  state: GameState,
  owner: PlayerId,
  cond: StaticBoardCondition,
  excludeInstanceId?: string,
): boolean {
  if (cond.kind === "enemyUnitCountAtLeast") {
    const opponent = state.players[otherPlayer(owner)];
    return opponent.battleArea.filter((c) => c.def.cardType === "UNIT").length >= cond.n;
  }
  if (cond.kind === "trashCardTypeCountAtLeast") {
    const ownerState = state.players[owner];
    return ownerState.trash.filter((c) => c.def.cardType === cond.cardType).length >= cond.n;
  }
  if (cond.kind === "battlingEnemyLevelAtMost") {
    const combat = state.combat;
    if (!combat || !excludeInstanceId) return false;
    let enemyId: string | undefined;
    if (combat.attackerId === excludeInstanceId && combat.currentTarget !== "player") enemyId = combat.currentTarget.unitId;
    else if (combat.currentTarget !== "player" && combat.currentTarget.unitId === excludeInstanceId) enemyId = combat.attackerId;
    if (!enemyId) return false;
    const enemy = state.players[otherPlayer(owner)].battleArea.find((c) => c.instanceId === enemyId);
    return !!enemy && (enemy.def.level ?? 0) <= cond.maxLevel;
  }
  if (cond.kind === "noUnitLevelAtLeast") {
    const ownerState = state.players[owner];
    return !ownerState.battleArea.some((c) => c.def.cardType === "UNIT" && (c.def.level ?? 0) >= cond.maxLevel);
  }
  if (cond.kind === "friendlyUnitWithTraitCountAtLeast") {
    const ownerState = state.players[owner];
    return (
      ownerState.battleArea.filter(
        (c) => (cond.cardType ? c.def.cardType === cond.cardType : true) && hasTrait(c, cond.trait, state),
      ).length >= cond.n
    );
  }
  if (cond.kind === "enemyTrashCountAtLeast") {
    return state.players[otherPlayer(owner)].trash.length >= cond.n;
  }
  if (cond.kind === "trashCountAtLeast") {
    return state.players[owner].trash.length >= cond.n;
  }
  if (cond.kind === "baseColorInPlay") {
    return state.players[owner].baseSection.some((b) => b.def.color === cond.color);
  }
  if (cond.kind === "friendlyUnitWithAnyTraitCountAtLeast") {
    return (
      state.players[owner].battleArea.filter(
        (c) => c.def.cardType === "UNIT" && cond.traits.some((t) => hasTrait(c, t, state)),
      ).length >= cond.n
    );
  }
  if (cond.kind === "friendlyUnitTokenInPlay") {
    return state.players[owner].battleArea.some((c) => c.def.cardType === "UNIT" && !!c.def.isToken);
  }
  if (cond.kind === "friendlyBaseInPlay") return (state.players[owner].baseSection ?? []).length > 0;
  if (cond.kind === "friendlyRestedUnitWithTrait") {
    return state.players[owner].battleArea.some((c) => c.def.cardType === "UNIT" && c.rested && hasTrait(c, cond.trait, state));
  }
  if (cond.kind === "selfRested") {
    const self = excludeInstanceId ? findInBattleArea(state, owner, excludeInstanceId) ?? state.players[owner].baseSection?.find((c) => c.instanceId === excludeInstanceId) : undefined;
    return !!self?.rested;
  }
  if (cond.kind === "friendlyPilotInPlay") {
    return state.players[owner].battleArea.some(
      (c) =>
        c.def.cardType === "PILOT" &&
        !!c.pairedUnitId &&
        hasTrait(c, cond.trait, state) &&
        (cond.color === undefined || c.def.color === cond.color) &&
        (cond.notColor === undefined || c.def.color !== cond.notColor),
    );
  }
  if (cond.kind === "enemyRestedUnitInPlay") {
    return state.players[otherPlayer(owner)].battleArea.some((c) => c.def.cardType === "UNIT" && c.rested);
  }
  if (cond.kind === "trashTraitCountAtLeast") {
    return state.players[owner].trash.filter((c) => (!cond.cardType || c.def.cardType === cond.cardType) && hasTrait(c, cond.trait, state)).length >= cond.n;
  }
  if (cond.kind === "enemyUnitLevelAtLeast") {
    return state.players[otherPlayer(owner)].battleArea.some((c) => c.def.cardType === "UNIT" && (c.def.level ?? 0) >= cond.n);
  }
  if (cond.kind === "battlingEnemyHasTrigger") {
    const combat = state.combat;
    if (!combat || !excludeInstanceId) return false;
    let enemyId: string | undefined;
    if (combat.attackerId === excludeInstanceId && combat.currentTarget !== "player") enemyId = combat.currentTarget.unitId;
    else if (combat.currentTarget !== "player" && combat.currentTarget.unitId === excludeInstanceId) enemyId = combat.attackerId;
    if (!enemyId) return false;
    const enemy = state.players[otherPlayer(owner)].battleArea.find((c) => c.instanceId === enemyId);
    return !!enemy && (enemy.def.triggerKeywords ?? []).includes(cond.trigger);
  }
  if (cond.kind === "friendlyUnitNameContains") {
    return state.players[owner].battleArea.some((c) => c.def.cardType === "UNIT" && c.def.nameEn.includes(cond.text));
  }
  if (cond.kind === "activatedCommandWithTraitThisTurn") {
    const mark = state.players[owner].commandTraitsActivatedOnTurn;
    return !!mark && mark.turn === state.turnNumber && mark.traits.includes(cond.trait);
  }
  if (cond.kind === "opponentDiscardedByYourEffectThisTurn") {
    return state.players[otherPlayer(owner)].discardedByEnemyEffectOnTurn === state.turnNumber;
  }
  if (cond.kind === "noEnemyBase") {
    return (state.players[otherPlayer(owner)].baseSection ?? []).length === 0;
  }
  if (cond.kind === "enemyPlayerCountAtLeast") return 1 >= cond.n;
  if (cond.kind === "opponentHasExResource") {
    return state.players[otherPlayer(owner)].resourceArea.some((r) => r.def.code === TOKEN_EX_RESOURCE_CODE);
  }
  if (cond.kind === "battlingEnemyHasKeyword") {
    const combat = state.combat;
    if (!combat || !excludeInstanceId || combat.currentTarget === "player") return false;
    const targetId = combat.currentTarget.unitId;
    const enemyId = combat.attackerId === excludeInstanceId ? targetId : targetId === excludeInstanceId ? combat.attackerId : undefined;
    const enemy = enemyId ? state.players[otherPlayer(owner)].battleArea.find((c) => c.instanceId === enemyId) : undefined;
    return !!enemy && hasKeyword(enemy, cond.keyword, state);
  }
  if (cond.kind === "battlingEnemyDamaged") {
    const combat = state.combat;
    if (!combat || !excludeInstanceId || combat.currentTarget === "player") return false;
    const targetId = combat.currentTarget.unitId;
    const enemyId = combat.attackerId === excludeInstanceId ? targetId : targetId === excludeInstanceId ? combat.attackerId : undefined;
    const enemy = enemyId ? state.players[otherPlayer(owner)].battleArea.find((c) => c.instanceId === enemyId) : undefined;
    return !!enemy && enemy.damage > 0;
  }
  if (cond.kind === "otherRestedUnitCountAtLeast") {
    const src = excludeInstanceId ? findInBattleArea(state, owner, excludeInstanceId) : undefined;
    const excluded = new Set([excludeInstanceId, src?.pairedUnitId].filter((id): id is string => !!id));
    return (
      [...state.players.A.battleArea, ...state.players.B.battleArea].filter(
        (c) => c.def.cardType === "UNIT" && c.rested && !excluded.has(c.instanceId),
      ).length >= cond.n
    );
  }
  if (cond.kind === "friendlyUnitWithTraitAndKeyword") {
    return state.players[owner].battleArea.some(
      (c) => c.def.cardType === "UNIT" && hasTrait(c, cond.trait, state) && hasKeyword(c, cond.keyword, state),
    );
  }
  const ownerState = state.players[owner];
  const source = excludeInstanceId ? ownerState.battleArea.find((c) => c.instanceId === excludeInstanceId) : undefined;
  if (cond.kind === "controllerLevelAtLeast") return ownerState.resourceArea.length >= cond.n;
  if (cond.kind === "pairedPilotColorIs") {
    const pilot = source?.pairedPilotId ? ownerState.battleArea.find((c) => c.instanceId === source.pairedPilotId) : undefined;
    return !!pilot && effectivePilotDef(pilot).color === cond.color;
  }
  if (cond.kind === "selfUnitApIncreasedByEffect") {
    const unitId = source && source.def.cardType !== "UNIT" ? source.pairedUnitId : source?.instanceId;
    const unit = unitId ? ownerState.battleArea.find((c) => c.instanceId === unitId) : undefined;
    return !!unit && isApIncreasedByEffect(unit, state);
  }
  if (cond.kind === "pairedPilotHasTrait") {
    const pilot = source?.pairedPilotId ? ownerState.battleArea.find((c) => c.instanceId === source.pairedPilotId) : undefined;
    return !!pilot && (effectivePilotDef(pilot).traits ?? []).includes(cond.trait);
  }
  // "outra" Unit amiga = exclui a própria fonte; fonte Pilot: a Unit pareada também não conta (E12).
  const excluded = new Set([excludeInstanceId, source?.pairedUnitId].filter((id): id is string => !!id));
  const otherUnits = ownerState.battleArea.filter((c) => !excluded.has(c.instanceId) && c.def.cardType === "UNIT");
  if (cond.kind === "friendlyLinkUnitTraitCountAtLeast") {
    return (
      ownerState.battleArea.filter((c) => {
        if (c.def.cardType !== "UNIT" || !hasTrait(c, cond.trait, state) || !c.pairedPilotId) return false;
        const pilot = ownerState.battleArea.find((p) => p.instanceId === c.pairedPilotId);
        return !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), c.def);
      }).length >= cond.n
    );
  }
  if (cond.kind === "friendlyOtherLinkUnitTraitCountAtLeast") {
    return (
      otherUnits.filter((c) => {
        if (!hasTrait(c, cond.trait, state) || !c.pairedPilotId) return false;
        const pilot = ownerState.battleArea.find((p) => p.instanceId === c.pairedPilotId);
        return !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), c.def);
      }).length >= cond.n
    );
  }
  if (cond.kind === "friendlyOtherUnitWithAnyTraitCountAtLeast") {
    return otherUnits.filter((c) => cond.traits.some((t) => hasTrait(c, t, state))).length >= cond.n;
  }
  if (cond.kind === "friendlyOtherUnitWithKeywordCountAtLeast") {
    return otherUnits.filter((c) => hasKeyword(c, cond.keyword, state)).length >= cond.n;
  }
  // friendlyOtherUnitTraitCountAtLeast
  return (
    ownerState.battleArea.filter((c) => !excluded.has(c.instanceId) && c.def.cardType === "UNIT" && hasTrait(c, cond.trait, state))
      .length >= cond.n
  );
}

/** Gate de `StaticAbility.targetCondition` (Lote 3) — condição sobre a carta RECEPTORA do bônus (o alvo de `scope`, não a fonte). */
export function isTargetConditionMet(target: CardInstance, state: GameState, cond: StaticTargetCondition): boolean {
  if (cond.kind === "nameContainsAny") return cond.texts.some((t) => target.def.nameEn.includes(t));
  if (cond.kind === "apAtLeast") return effectiveAp(target, state) >= cond.n;
  if (cond.kind === "colorIs") return target.def.color === cond.color;
  if (cond.kind === "traitIs") return hasTrait(target, cond.trait, state);
  if (cond.kind === "isDamaged") return target.damage > 0;
  if (cond.kind === "remainingHpAtMost") return effectiveHp(target, state) - target.damage <= cond.n;
  if (cond.kind === "isToken") return !!target.def.isToken;
  if (cond.kind === "allOf") return cond.conditions.every((c) => isTargetConditionMet(target, state, c));
  if (cond.kind === "levelIs") return (target.def.level ?? 0) === cond.n;
  if (cond.kind === "hpAtMost") return effectiveHp(target, state) <= cond.n;
  return hasKeyword(target, cond.keyword, state);
}

function matchesStaticScope(source: CardInstance, target: CardInstance, scope: StaticEffectScope): boolean {
  if (scope === "allFriendlyUnits") return target.def.cardType === "UNIT" && target.owner === source.owner;
  if (scope === "allUnits") return target.def.cardType === "UNIT";
  if (scope === "pairedUnit") return source.pairedUnitId === target.instanceId;
  return source.instanceId === target.instanceId; // "self"
}

function staticAmountCount(state: GameState, owner: PlayerId, from: NonNullable<StaticAbility["amountFrom"]>, source?: CardInstance): number {
  if (from.kind === "selfDamage") return source?.damage ?? 0;
  if (from.kind === "controllerHandCount") return state.players[owner].hand.length;
  if (from.kind === "friendlyTokensWithTrait") {
    return state.players[owner].battleArea.filter((c) => c.def.cardType === "UNIT" && c.def.isToken && hasTrait(c, from.trait, state)).length;
  }
  if (from.kind === "friendlyRestedUnitsWithTrait") {
    return state.players[owner].battleArea.filter((c) => c.def.cardType === "UNIT" && c.rested && hasTrait(c, from.trait, state)).length;
  }
  const names = new Set(
    state.players[owner].trash
      .filter((c) => from.cardTypes.includes(c.def.cardType) && hasTrait(c, from.trait, state))
      .map((c) => c.def.nameEn),
  );
  return names.size;
}

/** fontes de estático que podem valer para `target`: o lado do dono (Battle Area + Base) e, do lado inimigo, só quem tem escopo "allUnits" */
function staticSourcesFor(target: CardInstance, state: GameState): CardInstance[] {
  const owner = state.players[target.owner];
  // Base também tem estático (GD02-124 "all friendly green (Earth Federation) Units get AP+1")
  const sources = [...owner.battleArea, ...(owner.baseSection ?? [])];
  for (const c of state.players[otherPlayer(target.owner)].battleArea) {
    if (c.def.staticAbilities?.some((a) => a.scope === "allUnits")) sources.push(c);
  }
  return sources;
}

const apIncreaseInProgress = new Set<string>();

/**
 * W14b — GD07-105: algum efeito está aumentando o AP desta Unit agora ("AP+N" do turno/batalha ou contínuo). O AP do
 * Piloto pareado não conta: é o valor dele somado ao da Unit (CR 3-3-5), não um efeito. A trava corta o laço de um
 * bônus de AP que dependa da própria keyword concedida ("Units with <Blocker> get AP+1") — sem ela já valendo, não vale.
 */
function isApIncreasedByEffect(unit: CardInstance, state: GameState): boolean {
  if (unit.statModifiers.some((m) => m.stat === "ap" && m.amount > 0)) return true;
  if (apIncreaseInProgress.has(unit.instanceId)) return false;
  apIncreaseInProgress.add(unit.instanceId);
  try {
    return computeStaticStatBonus(unit, state, "ap", true) > 0;
  } finally {
    apIncreaseInProgress.delete(unit.instanceId);
  }
}

/** `increasesOnly`: soma só os bônus positivos (existe algum aumento?), sem abater as reduções */
function computeStaticStatBonus(target: CardInstance, state: GameState, stat: StatKey, increasesOnly = false): number {
  let bonus = 0;
  for (const source of staticSourcesFor(target, state)) {
    for (const ability of source.def.staticAbilities ?? []) {
      if (ability.stat !== stat || ability.amount === undefined) continue;
      if (!isStaticAbilityActive(state, source, ability.condition)) continue;
      if (ability.duringYourTurnOnly && source.owner !== state.activePlayer) continue;
      if (ability.duringOpponentTurnOnly && source.owner === state.activePlayer) continue;
      if (ability.boardCondition && !isBoardConditionMet(state, source.owner, ability.boardCondition, source.instanceId)) continue;
      if (ability.excludeSelf && source.instanceId === target.instanceId) continue;
      if (ability.excludePairedUnit && source.pairedUnitId === target.instanceId) continue;
      const includesTarget = matchesStaticScope(source, target, ability.scope);
      if (includesTarget && ability.targetCondition && !isTargetConditionMet(target, state, ability.targetCondition)) continue;
      if (!includesTarget) continue;
      const value = ability.amountFrom ? ability.amount * staticAmountCount(state, source.owner, ability.amountFrom, source) : ability.amount;
      if (!increasesOnly || value > 0) bonus += value;
    }
  }
  return bonus;
}

/**
 * Bônus de AP/HP do Pilot pareado (Comprehensive Rules 3-3-5 — sempre ativo
 * enquanto pareado, não depende de Link). O Pilot é resolvido a partir de
 * `state` (Battle Area do dono); a UI, que às vezes chama sem `state`, pode
 * passar o Pilot direto em `pairedPilot` (ele já o tem em mãos, ver BattleSlot).
 */
function resolvePilotStatBonus(
  card: CardInstance,
  stat: StatKey,
  state?: GameState,
  pairedPilot?: CardInstance | null,
): number {
  if (card.def.cardType !== "UNIT" || !card.pairedPilotId) return 0;
  const pilot =
    pairedPilot ??
    (state ? state.players[card.owner].battleArea.find((c) => c.instanceId === card.pairedPilotId) : undefined);
  return pilot ? pilotStatModifier(pilot, stat) : 0;
}

/**
 * `state` é opcional só pra não quebrar callers que ainda não têm acesso a
 * ele (ex. algum teste sintético isolado) — sempre que disponível, passe-o:
 * sem `state` (e sem `pairedPilot`), bônus estáticos (`staticAbilities`, ex.
 * 【During Pair】/【During Link】) e o modificador do Pilot pareado não são
 * computados, e o resultado fica incompleto.
 */
/**
 * GD01-090 Duo Maxwell (Lote 5) — "This Unit's AP can't be reduced by enemy effects.",
 * gate "During Link". Procura `innateStatReductionImmunity` tanto na própria carta
 * quanto no Pilot pareado (mesma convenção de `findInnateDamageProtection`, combat.ts).
 */
function hasStatReductionImmunity(card: CardInstance, stat: StatKey, state: GameState): boolean {
  const pilot = card.pairedPilotId ? findInBattleArea(state, card.owner, card.pairedPilotId) : undefined;
  const isLink = !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), card.def);

  const ownImmunity = card.def.innateStatReductionImmunity;
  if (ownImmunity && ownImmunity.stat === stat && (!ownImmunity.duringLinkOnly || isLink)) return true;

  const pilotImmunity = pilot?.def.innateStatReductionImmunity;
  if (pilotImmunity && pilotImmunity.stat === stat && (!pilotImmunity.duringLinkOnly || isLink)) return true;

  return false;
}

/** Filtra `statModifiers` pro cálculo de `effectiveAp`/`effectiveHp`: some reduções (amount < 0) de origem INIMIGA quando a Unit tem imunidade ativa pra esse stat. */
function applicableStatModifiers(card: CardInstance, stat: StatKey, state?: GameState): StatModifier[] {
  const immune = state ? hasStatReductionImmunity(card, stat, state) : false;
  return card.statModifiers.filter((m) => {
    if (m.stat !== stat) return false;
    if (immune && m.amount < 0 && m.appliedBy && m.appliedBy !== card.owner) return false;
    return true;
  });
}

export function effectiveAp(card: CardInstance, state?: GameState, pairedPilot?: CardInstance | null): number {
  const base = card.def.ap ?? 0;
  const bonus = applicableStatModifiers(card, "ap", state).reduce((sum, m) => sum + m.amount, 0);
  const staticBonus = state ? computeStaticStatBonus(card, state, "ap") : 0;
  const pilotBonus = resolvePilotStatBonus(card, "ap", state, pairedPilot);
  return Math.max(0, base + bonus + staticBonus + pilotBonus);
}

export function effectiveHp(card: CardInstance, state?: GameState, pairedPilot?: CardInstance | null): number {
  const base = card.def.hp ?? 0;
  const bonus = applicableStatModifiers(card, "hp", state).reduce((sum, m) => sum + m.amount, 0);
  const staticBonus = state ? computeStaticStatBonus(card, state, "hp") : 0;
  const pilotBonus = resolvePilotStatBonus(card, "hp", state, pairedPilot);
  return Math.max(0, base + bonus + staticBonus + pilotBonus);
}

/**
 * Custo efetivo de deploy/jogada de `def` (Lote 5) — aplica `def.dynamicCost`
 * se a condição de board estiver satisfeita agora. `state` opcional, mesmo
 * espírito de `effectiveAp`/`effectiveHp`: sem ele, o desconto não é visto
 * (fallback pro custo impresso).
 */
export function effectiveCost(def: CardDef, state?: GameState, controller?: PlayerId): number {
  const base = def.cost ?? 0;
  if (!def.dynamicCost || !state || !controller) return base;
  const met = !def.dynamicCost.condition || isBoardConditionMet(state, controller, def.dynamicCost.condition);
  if (!met) return base;
  const perTrash = def.dynamicCost.perTrashMatching;
  if (perTrash) {
    const count = state.players[controller].trash.filter(
      (c) =>
        (perTrash.cardType === undefined || c.def.cardType === perTrash.cardType) &&
        (perTrash.anyTrait === undefined || perTrash.anyTrait?.some((t) => hasTrait(c, t, state))),
    ).length;
    return Math.max(0, base + def.dynamicCost.amount * count);
  }
  if (def.dynamicCost.perEnemyUnit) {
    const enemyCount = state.players[otherPlayer(controller)].battleArea.filter((c) => c.def.cardType === "UNIT").length;
    return Math.max(0, base + def.dynamicCost.amount * enemyCount);
  }
  if (def.dynamicCost.perFriendlyUnitWithTrait) {
    return Math.max(0, base + def.dynamicCost.amount * friendlyUnitsWithTrait(state, controller, def.dynamicCost.perFriendlyUnitWithTrait));
  }
  return Math.max(0, base + def.dynamicCost.amount);
}

/**
 * W2c — custo de JOGAR `def` da mão, considerando o pareamento escolhido (GD03-085: custo 0 ao
 * parear com Unit cujo nome contém o texto). Sem pareamento = `effectiveCost`.
 */
export function effectiveDeployCost(def: CardDef, state: GameState, controller: PlayerId, pairWithUnitId?: string): number {
  const text = def.zeroCostWhenPairedWithUnitNameContains;
  if (text && pairWithUnitId) {
    const unit = state.players[controller].battleArea.find((c) => c.instanceId === pairWithUnitId);
    if (unit && unit.def.nameEn.includes(text)) return 0;
  }
  const red = def.pairingCostReduction;
  if (red && pairWithUnitId) {
    const unit = state.players[controller].battleArea.find((c) => c.instanceId === pairWithUnitId);
    const matches =
      !!unit &&
      (!red.unitLinkPilotName || (unit.def.link?.kind === "pilotName" && unit.def.link.values.includes(red.unitLinkPilotName))) &&
      (!red.unitTrait || hasTrait(unit, red.unitTrait, state)) &&
      (red.unitMinLevel === undefined || (unit.def.level ?? 0) >= red.unitMinLevel);
    if (matches) return Math.max(0, effectiveCost(def, state, controller) - red.amount);
  }
  return effectiveCost(def, state, controller);
}

/**
 * Nível efetivo de deploy de `def` — aplica `def.dynamicLevel` se a condição
 * estiver satisfeita (ex.: ST08-001 Xi Gundam).
 */
export function effectiveLevel(def: CardDef, state?: GameState, controller?: PlayerId): number {
  const base = def.level ?? 0;
  if (!def.dynamicLevel || !state || !controller) return base;
  const met = isBoardConditionMet(state, controller, def.dynamicLevel.condition);
  if (!met) return base;
  if (def.dynamicLevel.perEnemyUnit) {
    const enemyCount = state.players[otherPlayer(controller)].battleArea.filter((c) => c.def.cardType === "UNIT").length;
    return Math.max(0, base + def.dynamicLevel.amount * enemyCount);
  }
  if (def.dynamicLevel.perFriendlyUnitWithTrait) {
    return Math.max(0, base + def.dynamicLevel.amount * friendlyUnitsWithTrait(state, controller, def.dynamicLevel.perFriendlyUnitWithTrait));
  }
  return Math.max(0, base + def.dynamicLevel.amount);
}

/** W8 — Units do jogador em jogo com o trait (impresso ou concedido) — GD05-004 "for each of your (Orb) Units in play" */
function friendlyUnitsWithTrait(state: GameState, player: PlayerId, trait: string): number {
  return state.players[player].battleArea.filter((c) => c.def.cardType === "UNIT" && hasTrait(c, trait, state)).length;
}

/** Acha a 1ª `StaticAbility.keyword` ativa de alguma fonte na Battle Area de `card` que concede `keyword` (Lote 3) — mesmas regras de gate de `computeStaticStatBonus`; base pra `hasKeyword`/`keywordValue`. */
function findActiveStaticKeywordAbility(card: CardInstance, keyword: string, state: GameState): StaticAbility | undefined {
  for (const source of staticSourcesFor(card, state)) {
    for (const ability of source.def.staticAbilities ?? []) {
      if (ability.keyword !== keyword) continue;
      if (!isStaticAbilityActive(state, source, ability.condition)) continue;
      if (ability.duringYourTurnOnly && source.owner !== state.activePlayer) continue;
      if (ability.duringOpponentTurnOnly && source.owner === state.activePlayer) continue;
      if (ability.boardCondition && !isBoardConditionMet(state, source.owner, ability.boardCondition, source.instanceId)) continue;
      if (!matchesStaticScope(source, card, ability.scope)) continue;
      if (ability.targetCondition && !isTargetConditionMet(card, state, ability.targetCondition)) continue;
      return ability;
    }
  }
  return undefined;
}

/**
 * `state` é opcional só pra não quebrar callers que ainda não têm acesso a
 * ele — sem `state`, keywords concedidas por `StaticAbility` (Lote 3, ex.
 * 【During Pair】/condição de board/aura de Pilot) não são vistas, mesmo
 * limite documentado em `effectiveAp` acima.
 */
/** "Breach" casa "Breach" e "Breach 3" (não "Breacher") */
function keywordNameMatches(text: string, keyword: string): boolean {
  // caminho quente (bot/MCTS): sem alocação — igualdade, ou o nome seguido de espaço + valor
  return text === keyword || (text.length > keyword.length && text.charCodeAt(keyword.length) === 32 && text.startsWith(keyword));
}

export function hasKeyword(card: CardInstance, keyword: string, state?: GameState): boolean {
  const fromDef = card.def.effectKeywords?.includes(keyword) ?? false;
  // auditoria A27 — concessão com valor ("Breach 3") também é <Breach>
  const fromGrant = card.keywordGrants.some((g) => keywordNameMatches(g.keyword, keyword));
  const fromStatic = state ? findActiveStaticKeywordAbility(card, keyword, state) !== undefined : false;
  const fromBattleOpponent = keyword === "First Strike" && !!state && battleOpponentGrantsFirstStrike(card, state);
  return fromDef || fromGrant || fromStatic || fromBattleOpponent;
}

/** W8.5 — GD02-073: a Unit que batalha com esta, no turno do dono desta, ganha <First Strike> (FAQ Q185) */
function battleOpponentGrantsFirstStrike(card: CardInstance, state: GameState): boolean {
  const combat = state.combat;
  if (!combat || combat.currentTarget === "player") return false;
  const targetId = combat.currentTarget.unitId;
  const opponentId = combat.attackerId === card.instanceId ? targetId : targetId === card.instanceId ? combat.attackerId : null;
  if (!opponentId) return false;
  const opponent = [...state.players.A.battleArea, ...state.players.B.battleArea].find((c) => c.instanceId === opponentId);
  return !!opponent?.def.battleOpponentGainsFirstStrike && opponent.owner !== card.owner && state.activePlayer !== opponent.owner;
}

/**
 * Extrai o valor numérico de uma keyword tipo "Repair 2" -> 2. Retorna null
 * se a keyword não existir. Checa `keywordGrants` (concedida em tempo de
 * jogo, ex. `<Breach 3>` de um EffectSpec via GRANT_KEYWORD) antes de
 * `def.keywordTags` (estático, da definição da carta) — sem isso, uma
 * keyword numérica concedida dinamicamente teria `hasKeyword` retornando
 * true mas `keywordValue` nunca achando o valor real (caía no fallback "0"
 * por não olhar `keywordGrants" — bug encontrado ao autorar ST02-012
 * "Simultaneous Fire", que concede `<Breach 3>` via Main).
 */
export function keywordValue(card: CardInstance, keyword: string, state?: GameState): number | null {
  // auditoria A27 — CR 13-1-2-5 / 13-1-1-2 / 13-1-3-2 (rulings Q52/Q57/Q58): cópias de <Breach>/<Repair>/<Support>
  // SOMAM os valores (<Breach 2> + <Breach 3> = <Breach 5>). Antes valia só a 1ª concessão e o impresso era ignorado.
  const valueOf = (text: string) => {
    const match = text.match(/(-?\d+)/);
    return match ? Number(match[1]) : 0;
  };
  let found = false;
  let total = 0;
  for (const g of card.keywordGrants) {
    if (!keywordNameMatches(g.keyword, keyword)) continue;
    found = true;
    total += valueOf(g.keyword);
  }
  const tag = card.def.keywordTags?.find((t) => keywordNameMatches(t, keyword));
  if (tag) {
    found = true;
    total += valueOf(tag);
  }
  const staticAbility = state ? findActiveStaticKeywordAbility(card, keyword, state) : undefined;
  if (staticAbility && state) {
    found = true;
    total += staticAbility.keywordValueFromAmount && staticAbility.amountFrom
      ? staticAmountCount(state, card.owner, staticAbility.amountFrom, card)
      : (staticAbility.keywordValue ?? 0);
  }
  if (found) return total;
  return hasKeyword(card, keyword, state) ? 0 : null;
}

export type Phase = "start" | "draw" | "resource" | "main" | "end";

export const PHASE_ORDER: Phase[] = ["start", "draw", "resource", "main", "end"];

export type CombatStep = "attack" | "block" | "action" | "damage" | "battleEnd";

export type AttackTarget = "player" | { unitId: string };

/**
 * Decisão interativa pendente de UM jogador (docs/19, Sessão 2). O motor
 * puro PAUSA e escreve isto em `GameState.pendingDecision[player]` quando
 * chega num ponto que exige escolha real de quem está jogando (ativar Burst
 * de uma shield quebrada, ordenar gatilhos simultâneos, escolher alvo de uma
 * habilidade). Enquanto `pendingDecision[player]` não for `null`, é a vez
 * DAQUELE jogador resolver — nenhuma outra ação avança o estado. O
 * `server/matchStore.ts` lê isto em `decisionOwner()` pra saber de quem é o
 * relógio; o `viewState` repassa pros dois lados (o oponente vê que há uma
 * decisão pendente, mas o conteúdo só embute `instanceId`/carta já pública).
 */
/**
 * Uma Unit que saiu da Battle Area pro trash durante um Damage Step (morte de
 * batalha, Breach letal, combatTrigger letal). `wasPaired`/`wasLinkUnit`/
 * `formerPairedPilotId` são capturados ANTES do `DESTROY_CARD` (a Unit perde
 * `pairedPilotId` ao ir pro trash) — habilita o gate 【During Pair】【Destroyed】
 * (ST04-009 Miguel's Ginn) e, respectivamente, 【During Link】【Destroyed】 +
 * "Return this Unit's paired Pilot..." (GD01-005 Unicorn Gundam) — Lote 5
 * (docs/debates 2026-09-13). `formerPairedPilotId` é o instanceId do Pilot que
 * estava pareado no momento da destruição (pode já ter ido pro trash também,
 * via `pairedPilotFollowEvents`/CR 3-3-6 — o efeito ainda encontra a carta por
 * instanceId em qualquer zona).
 */
export interface DestroyedInBattle {
  instanceId: string;
  owner: PlayerId;
  wasPaired: boolean;
  wasLinkUnit?: boolean;
  formerPairedPilotId?: string;
  /** W8.5 — Piloto destruído junto com a Unit: a Unit com que estava pareado ("this Unit" do texto do Piloto, GD03-099) */
  formerPairedUnitId?: string;
  /** W7 — destruída por um EFEITO: quem o controlava e a carta de origem ("destroyed by one of your (Neo Zeon) card's effects") */
  byEffect?: { controller: PlayerId; sourceId: string };
}

export type PendingDecision =
  | {
      kind: "burst";
      /** shield quebrada agora, com 【Burst】, aguardando ativar ou mandar pro trash */
      cardInstanceId: string;
      cardDef: CardDef;
      /** rótulos de sub-efeito quando o Burst tem modos (hoje sempre `[]` — Burst é ativar/recusar) */
      choices: string[];
      /** outras shields quebradas no MESMO Damage Step, ainda por decidir (fila FIFO) — resolvida uma por vez */
      queuedInstanceIds: string[];
      /**
       * 【Destroyed】 das Units destruídas no MESMO Damage Step (docs/44). O
       * 【Burst】 resolve primeiro (fila FIFO acima); quando ela esvazia,
       * `resolveBurstDecision` dispara estes 【Destroyed】 antes do Battle End
       * Step (CR 10-1-6-8: entre efeitos simultâneos, o 【Burst】 tem prioridade e
       * resolve primeiro). Ver
       * `collectDestroyedInBattle`/`dispatchDestroyedTriggers`.
       */
      pendingDestroyed?: DestroyedInBattle[];
    }
  | {
      kind: "triggerOrder";
      /** `trigger` = rótulo do textSectionsJson ("Deploy"/"Destroyed"/...) que o dispatcher usa; `label` = texto pra UI. */
      triggers: Array<{ instanceId: string; specId: string; trigger: string; label: string }>;
      /** gatilhos do MESMO evento que vêm depois desta decisão (ver `QueuedTrigger`) */
      queuedTriggers?: QueuedTrigger[];
    }
  | {
      /**
       * Gatilho(s) de habilidade resolvidos num momento SEPARADO da ação que os
       * disparou (【When Paired】 ao parear Piloto, 【Attack】 ao declarar ataque,
       * 【Deploy】 direcionado, …). A fila pode ter mais de 1 efeito simultâneo
       * (When Paired da Unit + do Piloto): o jogador escolhe a ORDEM (não é
       * cadeia, é ordenação de eventos) e, pra efeito `optional`, se ativa ou
       * pula. `needsTarget` = o efeito consome `ctx.targets.target`;
       * `targetScope` diz a categoria ampla do alvo; `legalTargets` (V0,
       * 2026-09-04) é a lista JÁ FILTRADA pelo `targetFilter` do EffectSpec
       * (HP/nível/descansada/etc.), calculada uma vez no servidor ao montar a
       * fila — a UI só lê, nunca recalcula a regra; `resolveAbility` valida
       * contra ela (não confia cegamente no que o cliente manda).
       */
      kind: "abilityResolution";
      trigger: string;
      /**
       * W7 (C9) — continuação (`Mode:<n>`/`Then:<n>`): gatilho da habilidade de origem (【Attack】, 【Destroyed】,
       * 【Main】…). A retomada do fluxo (Block Step, Damage Step, trash da Command) segue a origem, não a continuação.
       */
      parentTrigger?: string;
      /** W8 — continuação de um 【Burst】 (GD05-089): o resto da fila de 【Burst】 e os 【Destroyed】 do Damage Step */
      burstContinuation?: { queuedInstanceIds: string[]; pendingDestroyed: DestroyedInBattle[] };
      queue: Array<{
        sourceInstanceId: string;
        specId: string;
        /** `sourceText` do EffectSpec — texto pra UI. */
        label: string;
        optional: boolean;
        needsTarget: boolean;
        targetScope: "enemyUnit" | "ownResource" | "friendlyUnit" | "anyUnit" | "friendlyBase" | "friendlyUnitOrBase" | "battlingBaseOrShield" | "enemyUnitOrBase";
        /** instanceIds já legais AGORA pra este alvo (escopo + `targetFilter` aplicados) — `[]` = nenhum alvo legal, o efeito não ativa. */
        legalTargets: string[];
        /** Lote 4 (docs/debates 2026-09-13) — presente só quando `EffectSpec.targetCount` existe ("Choose 1 to 2"/"Choose 2 ..."); ausente = escolha singular de sempre. `resolveAbility` valida `resolution.targetIds.length <= max` contra isto. */
        targetCount?: { min: number; max: number };
        /**
         * ST03-010 Full Frontal 【When Paired】 — "You may deploy 1 (Neo Zeon)/(Zeon)
         * Unit card Lv.4 or lower from your hand." O jogador escolhe 1 carta da
         * própria mão (não uma carta em campo, por isso não é `legalTargets`).
         * `legalHandIds` é calculado no servidor ao montar a fila (mão do
         * controller que casa o filtro trait/nível e é Unit); `resolveAbility`
         * valida contra ele. Presente só quando o spec usa `deployFromHandTriggered`.
         * A escolha viaja em `resolution.targetIds` (0 ou 1 id) e vira
         * `ctx.targets.deploy`.
         */
        handChoice?: { legalHandIds: string[]; label: string };
        /**
         * ST03-006 Char's Zaku Ⅱ 【Destroyed】 — "Look at the top 3 cards of your
         * deck. You may reveal 1 (Zeon)/(Neo Zeon) Unit card among them and add it
         * to your hand. Return the remaining cards randomly to the bottom." O dono
         * vê todas as `topCards` (instâncias embutidas — a redação de `viewState`
         * as esvazia pro oponente, já que o topo do deck é oculto); `revealableIds`
         * é o subconjunto que casa o filtro (revela 1 dessas OU nenhuma). A escolha
         * viaja em `resolution.targetIds` (0 ou 1 id) e vira `ctx.targets.reveal`.
         * "Não revelar" ainda dispara o efeito (as N cartas vão pro fundo).
         */
        deckTopReveal?: {
          topCards: CardInstance[];
          revealableIds: string[];
          count: number;
          label: string;
          /** W14b — GD07-024 "reveal 1 to 2": quantas dá pra revelar (ausente = 1) */
          max?: number;
        };
        /**
         * ST04-002 Strike Gundam 【Deploy】 "Draw 1. Then, discard 1." — o jogador
         * escolhe `n` cartas da mão pra descartar. `legalHandIds` inclui as
         * cartas que serão compradas antes do descarte (dá pra descartar a
         * recém-comprada). A escolha viaja em `resolution.targetIds` e vira
         * `ctx.targets.discard`. `discardNamed` no `effectSpec`.
         */
        handDiscard?: {
          n: number;
          legalHandIds: string[];
          cards?: CardInstance[];
          label: string;
          /** descartar carta com este traço ativa um efeito extra (GD05-097 "If you discard a (Special Move)…") */
          rewardTrait?: string;
        };
        /**
         * ST02-015 Saint Gabriel 【Deploy】 "look at the top 2 cards of your deck
         * and return 1 to the top and 1 to the bottom" — o jogador atribui cada
         * carta do topo a `slots[i].name` (o `name` do `moveWithinDeck` nomeado).
         * `resolution.targetIds[i]` → `slots[i]`. `topCards` é o topo do deck
         * (redigido a `[]` pro oponente pela `viewState`, igual `deckTopReveal`).
         */
        deckReorder?: { topCards: CardInstance[]; slots: Array<{ name: string; position: "top" | "bottom" | "trash" }>; label: string };
        /**
         * ST04-012 Striker Pack 【Main】 "deploy 1 [Sword Strike] or 1 [Launcher
         * Strike] Unit token" — escolha ENUM. `resolution.targetIds` = `[value]`
         * de uma das `options`; vira `ctx.targets[key]`. `spawnTokenChoice` no
         * `effectSpec`.
         */
        enumChoice?: {
          key: string;
          options: Array<{ value: string; label: string }>;
          label: string;
          /**
           * GD01-039 Dopp "look at the top card… return it to the top or bottom" — a carta vista, para o jogador
           * decidir sabendo o que é (redigido a `[]` pro oponente pela `viewState`, igual `deckTopReveal`).
           */
          topCards?: CardInstance[];
        };
        /**
         * Lote 5 (docs/debates 2026-09-13) — GD01-067 "Choose 1 Command card that
         * is Lv.5 or lower from your trash. Add it to your hand." Busca na
         * LIXEIRA (zona sempre visível, sem "topo N" — diferente de `deckTopReveal`).
         * `legalTrashIds` já filtrado por `CardDefFilter`; `resolveAbility` valida
         * contra ele. A escolha viaja em `resolution.targetIds` (0 ou 1 id) e vira
         * `ctx.targets.trashSearch` (ou o `name` custom do `searchTrashToHand`).
         */
        trashSearch?: { legalTrashIds: string[]; label: string };
        /**
         * W9 — "exile N … cards from your trash" com mais de N elegíveis: o jogador escolhe EXATAMENTE `count`
         * (`resolution.trashExileIds` → `ctx.targets.trashExile`). Sem escolha (bot), vale as N primeiras.
         */
        trashExile?: { legalTrashIds: string[]; count: number; label: string };
        /**
         * Lote 5 (docs/debates 2026-09-13) — GD01-005: alvo(s) IMPLÍCITO(S), calculados
         * pelo motor (não escolhidos pelo jogador), ex. `{ formerPairedPilot: [instanceId] }`
         * — o Pilot que estava pareado com a Unit destruída ANTES do `DESTROY_CARD`
         * (ver `DestroyedInBattle.formerPairedPilotId`). Mesclado em `ctx.targets` na
         * hora de resolver (`resolveAbility`), junto com a escolha real do jogador.
         */
        implicitTargets?: Record<string, string[]>;
        /**
         * docs/47 Fase 5 — 2º alvo nomeado no caminho de FILA (gatilho automático
         * pausado, ex. ST05-010 Mikazuki Augus 【When Paired】"Choose 1 of your
         * Units and 1 enemy Unit"), espelhando `EffectSpec.secondaryTarget`
         * (que até aqui só era resolvido no caminho de Command 【Main】/【Action】,
         * que já vem com `action.targets` prontos — não passa pela fila). Campo
         * IRMÃO de `legalTargets`/`targetScope` (que continuam sendo o POOL
         * PRIMÁRIO) — nunca reaproveitado entre specs, mesma convenção dos
         * demais campos de escolha aqui. A escolha viaja em
         * `resolution.secondaryTargetIds` e vira `ctx.targets[name]`.
         */
        secondaryTarget?: {
          name: string;
          targetScope: "enemyUnit" | "ownResource" | "friendlyUnit" | "anyUnit";
          legalTargets: string[];
          /** ver `EffectSpec.secondaryTarget.sequential` */
          sequential?: boolean;
          /** W8 — quantas escolher (custo "Rest N of your Units"); padrão 1 */
          count?: number;
          /** W13b — GD06-039 "with unique card names": as escolhidas têm nomes diferentes */
          uniqueNames?: boolean;
        };
        /**
         * docs/47 Fase 6 — presente só quando esta entrada da fila NÃO vem de um
         * `EffectSpec` (não tem `specId` real pra `dispatchTrigger`), mas de um
         * `PendingCombatTriggerChoice` (`CombatTrigger.action` bruto, ver types.ts).
         * `resolveAbility` (actions.ts) resolve isto compilando `action` direto
         * (`DAMAGE_UNIT`/`DESTROY_CARD`/`pairedPilotFollowEvents` pra
         * `damageChosenEnemyUnit`; `MOVE_CARD` pra `hand` pra `retrieveFromTrash`),
         * em vez de despachar um spec. `specId` da entrada é sintético
         * (`${sourceInstanceId}-combatTrigger-${on}`), só pra casar com
         * `resolution.specId` — nunca existe em `specs`.
         */
        combatTrigger?: PendingCombatTriggerChoice;
        /**
         * Custo com escolha ("Rest 1 friendly Unit：…", "Destroy 1 friendly Unit token：…") — o que vem antes do "：" é
         * CUSTO e se paga primeiro: esta etapa só escolhe a Unit do custo (`secondaryTarget`); ao confirmar, o custo é
         * pago e a escolha do efeito abre numa decisão nova, já com o tabuleiro depois do custo.
         */
        costStage?: true;
        /** etapa de efeito de uma ativação cujo custo já foi pago na etapa anterior — não se cobra de novo */
        costPaid?: true;
      }>;
      /**
       * docs/45 — 【Destroyed】 que PAUSA do OUTRO jogador, disparado no MESMO
       * evento (efeito AoE que matou Units-com-【Destroyed】-que-pausa dos dois
       * lados). FIFO: a decisão do jogador ativo resolve primeiro (esta); ao
       * fechá-la, `resolveAbility` dispara a do oponente. Mesma ideia de
       * `queuedInstanceIds`/`pendingDestroyed` do 【Burst】. Cross-player raríssimo
       * (exige 2 Char's Zaku Ⅱ, uma de cada lado, mortas por um único AoE que
       * atinge os dois — nenhuma carta ST01–ST04 faz isso).
       */
      queuedDestroyed?: { owner: PlayerId; sources: Array<{ code: string; instanceId: string }> };
      /** gatilhos do MESMO evento que vêm depois desta decisão (ver `QueuedTrigger`) */
      queuedTriggers?: QueuedTrigger[];
    }
  | {
      /**
       * Mulligan de início de partida (Comprehensive Rules 6-2 / ruling oficial:
       * "once, starting with Player One"). Sequencial: o motor seta isto pro 1º
       * jogador; ao resolver, seta pro 2º; ao resolver o 2º, coloca os 6 shields
       * de cada lado + EX Base + EX Resource e avança pra Main Phase. Sem
       * payload — a mão do próprio jogador já é visível a ele no `viewState`.
       */
      kind: "mulligan";
    }
  | {
      /**
       * Rules management (V2, docs/27 — Comprehensive Rules, "How many Units
       * can I have in my battle area at once? Six at most. If a seventh would
       * enter... you must immediately choose one already there and send it to
       * the trash — and that one isn't treated as 'destroyed'"). Achado real:
       * `deployCard` bloqueava a jogada com erro (impede a carta de ser jogada
       * — errado, mesma classe de bug do Guntank/V0) e `SPAWN_TOKEN` (White
       * Base/Corsica Base) não checava limite nenhum. Corrigido genericamente:
       * QUALQUER ação que resulte em >6 Units na Battle Area de um jogador
       * pausa e pede a escolha, nunca bloqueia a ação que causou o excesso.
       */
      kind: "zoneOverflow";
      zone: "battleArea";
      /** instanceIds das próprias Units na Battle Area agora — sempre >6 no momento em que esta decisão é criada. */
      legalTargets: string[];
    };

/** W2b — ocorrência de reação de combate (ver `ReactionEvent` em effectSpec.ts) */
export interface PendingCombatReaction {
  event:
    | "battleDamageToEnemyUnit"
    | "destroyedEnemyInBattle"
    | "destroyedShieldInBattle"
    | "damagedByEnemy"
    | "drewByEffect"
    | "destroyedEnemyWithDamage"
    | "destroyedEnemyCardWithDamage";
  /** a Unit que causou o dano / destruiu */
  subjectId: string;
  owner: PlayerId;
  /** a Unit inimiga que levou o dano / foi destruída (alvo implícito `battleVictim`) */
  victimId?: string;
  /** W12 — Piloto pareado com a Unit do evento no momento (ela pode ter sido destruída na mesma troca, Q436) */
  subjectPairedPilotId?: string;
  /** W14b — o dano foi de EFEITO (<Breach>), não de batalha: `ReactionSpec.battleDamageOnly` não reage */
  effectDamage?: boolean;
}

export interface CombatState {
  step: CombatStep;
  /** W8 — batalha iniciada por efeito só com o Damage Step (GD05-017): `applyPlayerAction` roda o dano assim que assentar */
  damageOnly?: boolean;
  attackerId: string;
  attackingPlayer: PlayerId;
  defendingPlayer: PlayerId;
  /** alvo declarado no Attack Step — jogador ou Unit inimiga rested */
  originalTarget: AttackTarget;
  /** pode mudar se <Blocker> for ativado no Block Step */
  currentTarget: AttackTarget;
  blockerUsedBy?: string;
  /** Action Step: cada jogador passa até os dois passarem em sequência */
  actionPasses: Record<PlayerId, boolean>;
  /** jogador que deve agir no Action Step agora (começa pelo jogador em espera) */
  actionPriority: PlayerId;
  /**
   * ST02-013 Peaceful Timbre: "During this battle, your shield area cards
   * can't receive damage from enemy Units that are Lv.4 or lower." Vive em
   * `combat`, não em `GameState` direto, porque dura só "esta batalha" — some
   * sozinho quando `COMBAT_ENDED` zera `state.combat` (Battle End Step), sem
   * precisar de mais nenhuma limpeza. Só protege `defendingPlayer` (o único
   * jogador cujos shields podem receber dano nesta batalha).
   */
  shieldProtection?: { maxAttackerLevel?: number; /** W13a — GD06-106 "enemy Units with 6 or less AP" */ maxAttackerAp?: number } | null;
  /**
   * ST03-014 The Blue Giant 【Action】 — "Choose 1 friendly Unit. It can't receive
   * battle damage from enemy Units with 2 or less AP during this battle." Mesma
   * ideia de `shieldProtection` (vive em `combat`, some com `COMBAT_ENDED`), mas
   * por Unit específica e condicionada ao AP EFETIVO do atacante. Só 1 Unit
   * protegida por vez (o texto escolhe 1); o atacante ainda recebe o dano dele.
   */
  unitDamageProtection?: { instanceId: string; maxAttackerAp?: number; maxAttackerLevel?: number; unconditional?: boolean } | null;
  /** W2b — reações de combate (dano de batalha / destruição) registradas no Damage Step, despachadas antes do Battle End */
  pendingReactions?: PendingCombatReaction[];
  /** docs/47 Fase 6 — ver `PendingCombatTriggerChoice`. Populado por `resolveDamageStep`, consumido e limpo por `actions.ts` ao montar a pausa. */
  pendingTriggerChoices?: PendingCombatTriggerChoice[];
}

/**
 * Action Step do fim de turno (Comprehensive Rules 7-6: a End Phase tem 4
 * passos — action step, end step, hand step, cleanup step, nessa ordem).
 * Mesma mecânica de prioridade alternada do Action Step de combate
 * (combat.ts), só que sem attacker/defender — começa pelo jogador em espera
 * (quem não é o `activePlayer`) e serve pra ativar Command 【Action】/efeitos
 * 【Activate·Action】 antes do End Step (Repair)/Hand Step (descarte)/Cleanup
 * Step (limpa modificadores) rodarem.
 */
export interface EndPhaseActionState {
  passes: Record<PlayerId, boolean>;
  /** jogador que deve agir agora (começa pelo jogador em espera, igual ao Action Step de combate) */
  priority: PlayerId;
}

export interface PlayerState {
  /** W5 — "During this turn, when …" armados por efeito (limpos no fim do turno) */
  delayedReactions?: DelayedReaction[];
  /** W7 (C10) — turno em que este jogador descartou por efeito do OPONENTE (GD05-041 "your opponent has discarded due to one of your effects") */
  discardedByEnemyEffectOnTurn?: number;
  /** W12 — ST11-006: redução do dano de efeito inimigo nas cartas da área de escudo deste jogador, no turno `turn` */
  shieldAreaEffectReduction?: { turn: number; amount: number };
  /** W12 — ST12-016 "If a friendly Unit paired with a Pilot has destroyed an enemy Unit with battle damage this turn" (Q453: pareada NA destruição) */
  pairedUnitDestroyedEnemyInBattleOnTurn?: number;
  /** W12 — ST14-015 "if you have not set one of your Resources as active with an effect this turn" */
  resourceSetActiveByEffectOnTurn?: number;
  /** W13b — GD06-070 total pago em efeitos de Units no turno (só registrado com uma carta que lê isso no jogo: `TRACKED_UNIT_EFFECT_PAYMENT_CODES`) */
  paidForUnitEffectsOnTurn?: { turn: number; amount: number };
  /** W7 — traits de Command cujo 【Main】/【Action】 este jogador ativou no turno (só `TRACKED_COMMAND_TRAITS`) */
  commandTraitsActivatedOnTurn?: { turn: number; traits: string[] };
  /** W7 — traits das cartas cujo efeito, controlado por ESTE jogador, destruiu uma Unit dele no turno (só `TRACKED_DESTROYER_TRAITS`) */
  ownUnitDestroyedByOwnEffectOnTurn?: { turn: number; traits: string[] };
  /**
   * GD04-101 — "During this turn, friendly Units can't be destroyed by enemy effects": turno em que vale.
   * Ruling Q287: protege só de efeitos que DESTROEM ("destroy it"); dano de efeito ainda destrói.
   */
  indestructibleByEnemyEffectsTurn?: number;
  id: PlayerId;
  deck: CardInstance[];
  resourceDeck: CardInstance[];
  shields: CardInstance[];
  resourceArea: CardInstance[];
  battleArea: CardInstance[];
  baseSection: CardInstance[];
  trash: CardInstance[];
  /** Cartas removidas do jogo (ex.: EX Resource usado pra pagar custo) — sempre pública, nunca some de vez. */
  exile: CardInstance[];
  hand: CardInstance[];
}

export interface GameOverInfo {
  /** `null` = empate: guard anti-loop (`"trigger_loop_guard"`) ou os dois sem deck na mesma verificação (`"deckOut"`, 11-2-1). */
  winner: PlayerId | null;
  /**
   * "abandonment" e "resignation" nunca são produzidas pelo motor puro — só
   * existem porque o servidor (matchStore.ts, passo 4 do docs/18) precisa
   * encerrar uma partida por um motivo que não é regra de jogo: "resignation"
   * = o jogador clicou "Desistir"; "abandonment" = W.O. por inatividade
   * (botão do oponente ou auto-forfeit AFK). Mantidas aqui, não num tipo à
   * parte no servidor, porque `GameOverInfo` já é o único formato de "fim de
   * jogo" que `ViewGameState`/a UI conhecem — criar um 2º formato só pra isso
   * duplicaria a renderização de fim de jogo no cliente sem necessidade.
   *
   * "trigger_loop_guard" — guarda anti-loop-infinito de despacho de gatilhos
   * (MAX_CASCADE_DEPTH/MAX_QUEUE_BREADTH, ver abilityDispatch.ts) estourou em
   * partida real: empate forçado, mesma resolução que TCGs físicos usam pra
   * loop determinístico sem progresso.
   */
  reason: "deckOut" | "noShieldsBattleDamage" | "abandonment" | "resignation" | "trigger_loop_guard";
}

export interface GameState {
  turnNumber: number;
  activePlayer: PlayerId;
  phase: Phase;
  combat: CombatState | null;
  /** não-nulo só durante o Action Step da End Phase (ver EndPhaseActionState) */
  endPhaseAction: EndPhaseActionState | null;
  /**
   * Decisão interativa pendente por jogador (docs/19, Sessão 2 — ver
   * `PendingDecision`). `null` pros dois = ninguém tem decisão travada.
   * No máximo um lado tem decisão pendente por vez no fluxo atual (Burst só
   * do defensor; triggerOrder/targetSelection só de quem controla o efeito).
   */
  pendingDecision: Record<PlayerId, PendingDecision | null>;
  players: Record<PlayerId, PlayerState>;
  eventLog: GameEvent[];
  gameOver: GameOverInfo | null;
  /** contador monotônico usado pra gerar instanceId determinístico (facilita teste) */
  nextInstanceSeq: number;
  /**
   * Seed do `createRng` da partida. Guardado no estado porque o RNG do
   * `createGame` morre no fim dele — mas o Mulligan interativo (Comprehensive
   * Rules 6-2) precisa RE-embaralhar o deck DEPOIS, quando o jogador decide.
   * Determinístico: `createRng(seed ^ nonce)` por jogador. Também sobrevive a
   * restart do servidor (persistência da Sprint C).
   */
  seed: number;
  /**
   * Versão do motor (git sha curto) no momento em que a partida foi criada —
   * `"dev"` fora do build de produção. A triagem de bug report (docs/44 §8.4)
   * checa isto primeiro: um report gerado por um motor antigo pode já estar
   * corrigido. Opcional pra não quebrar estados serializados antes deste campo.
   */
  engineVersion?: string;
}

// ---------------------------------------------------------------------------
// Eventos — todo efeito de estado é expresso como evento antes de ser
// aplicado (ver docs/18, "DSL de efeitos — desenho proposto"). Isso deixa o
// motor testável por comparação de eventos gerados, e serve de base pronta
// pra log/replay quando a Fase 3 precisar de histórico auditável.
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: "PHASE_CHANGE"; phase: Phase }
  | { type: "TURN_CHANGE"; turnNumber: number; activePlayer: PlayerId }
  | { type: "DRAW_CARD"; player: PlayerId; from: "deck" | "resourceDeck"; instanceId: string | null }
  | { type: "MOVE_CARD"; instanceId: string; toZone: Zone }
  | { type: "REST_CARD"; instanceId: string }
  | { type: "SET_ACTIVE"; instanceId: string }
  | { type: "DAMAGE_UNIT"; instanceId: string; amount: number; consume?: DamageConsumption }
  | { type: "HEAL_UNIT"; instanceId: string; amount: number }
  | { type: "DESTROY_CARD"; instanceId: string }
  | { type: "REMOVE_CARD_FROM_GAME"; instanceId: string }
  | { type: "DAMAGE_SHIELD"; player: PlayerId; count: number }
  | { type: "DAMAGE_BASE"; instanceId: string; amount: number; consume?: DamageConsumption }
  /** W5 (C2) */
  | { type: "GRANT_DAMAGE_MODIFIER"; instanceId: string; modifier: DamageModifier }
  /** GD04-101 — ver `PlayerState.indestructibleByEnemyEffectsTurn` */
  | { type: "SET_INDESTRUCTIBLE_BY_ENEMY_EFFECTS"; player: PlayerId; turn: number }
  /** W12 — ST11-006 (ver `PlayerState.shieldAreaEffectReduction`) */
  | { type: "SET_SHIELD_AREA_EFFECT_REDUCTION"; player: PlayerId; turn: number; amount: number }
  /** W12 — ST14-015 (ver `PlayerState.resourceSetActiveByEffectOnTurn`) */
  | { type: "MARK_RESOURCE_SET_ACTIVE_BY_EFFECT"; player: PlayerId; turn: number }
  /** W13b — GD06-070 (ver `PlayerState.paidForUnitEffectsOnTurn`) */
  | { type: "MARK_PAID_FOR_UNIT_EFFECT"; player: PlayerId; turn: number; amount: number }
  /** W12 — ST11-014 (ver `CardInstance.cannotBeAttackTargetUntilTurn`) */
  | { type: "PREVENT_BEING_ATTACK_TARGET"; instanceId: string; turn: number }
  /** auditoria A3 — ST07-013: o ataque em andamento passa a mirar esta Unit (sem ser bloqueio) */
  | { type: "ATTACK_TARGET_CHANGED"; unitId: string }
  /** W5 — ver `PlayerState.delayedReactions` */
  | { type: "ADD_DELAYED_REACTION"; player: PlayerId; entry: DelayedReaction }
  /** W5 (C6) — o Command foi pago com (ou sem) EX Resource; só sai quando muda algo (ver `playCommand`) */
  | { type: "MARK_COMMAND_PAYMENT"; instanceId: string; withEx: boolean; turn: number }
  | { type: "SET_BATTLE_DAMAGE_REDIRECT"; instanceId: string; redirect: { toId: string; scope: "turn" | "battle"; turn: number } }
  | { type: "MODIFY_STAT"; instanceId: string; modifier: StatModifier }
  | { type: "GRANT_KEYWORD"; instanceId: string; grant: KeywordGrant }
  | { type: "CLEAR_TURN_MODIFIERS"; turnNumber: number }
  | { type: "MARK_KEYWORD_USED"; instanceId: string; keyword: string }
  /** W7 — o jogador ativou o 【Main】/【Action】 de uma Command com estes traits (só os rastreados) */
  | { type: "MARK_COMMAND_TRAITS_ACTIVATED"; player: PlayerId; traits: string[]; turn: number }
  /** W7 — uma Unit do jogador foi destruída por efeito dele de uma carta com estes traits (só os rastreados) */
  | { type: "MARK_OWN_UNIT_DESTROYED_BY_OWN_EFFECT"; player: PlayerId; traits: string[]; turn: number }
  | {
      type: "DISCARD_TO_HAND_LIMIT";
      player: PlayerId;
      instanceIds: string[];
      /** W7 (C10) — descarte causado por efeito do oponente neste turno (marca `discardedByEnemyEffectOnTurn`) */
      byEnemyEffectTurn?: number;
    }
  | { type: "PAIR_CARDS"; pilotId: string; unitId: string; asPilotMode?: boolean }
  /** Cria uma instância nova em jogo a partir de um `CardDef` (token) — CR 3-1. Nunca usado no setup (setup.ts instancia direto); só por efeito de carta em tempo de jogo. */
  | { type: "SPAWN_TOKEN"; player: PlayerId; def: CardDef; zone: Zone; rested?: boolean }
  /** Reordena 1 carta dentro do próprio deck do jogador (ex.: "look at the top N, return 1 to the top and 1 to the bottom") sem trocar de zona. */
  | { type: "MOVE_WITHIN_DECK"; instanceId: string; position: "top" | "bottom" }
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-003 "Choose 12 cards from your trash. Return
   * them to their owner's deck and shuffle it." Move os `instanceIds` dados (já na lixeira
   * do PRÓPRIO `player`) pro deck e re-embaralha com `createRng(seed ^ eventLog.length)`
   * (mesmo espírito do nonce de `redrawMulliganHand`/`mulliganNonce`, mas variando por
   * EVENTO em vez de por jogador — esta carta pode ser usada mais de 1 vez no jogo).
   */
  | { type: "RETURN_TRASH_TO_DECK_SHUFFLE"; player: PlayerId; instanceIds: string[] }
  /** ST02-013 Peaceful Timbre — ver `CombatState.shieldProtection`. Não-op se não houver combate em andamento. */
  | { type: "SET_SHIELD_PROTECTION"; maxAttackerLevel?: number; maxAttackerAp?: number }
  /** ST03-014 The Blue Giant — ver `CombatState.unitDamageProtection`. Não-op fora de combate. */
  | { type: "SET_UNIT_DAMAGE_PROTECTION"; instanceId: string; maxAttackerAp?: number; maxAttackerLevel?: number; unconditional?: boolean }
  /** ST04-011 Athrun Zala — ver `CardInstance.attackTargetRelaxUntilTurn`. */
  | {
      type: "GRANT_ATTACK_TARGET_RELAX";
      instanceId: string;
      maxLevel?: number;
      maxAp?: number;
      apAtMostSelf?: boolean;
      levelAtMostSelf?: boolean;
      unpairedOnly?: boolean;
      damagedOnly?: boolean;
      keyword?: string;
      turn: number;
    }
  /** GD02-040 Gundam Ashtaron — ver `CardInstance.battleDamageImmunityUntilTurn`. */
  | { type: "GRANT_BATTLE_DAMAGE_IMMUNITY_UNTIL_TURN"; instanceId: string; maxAttackerHp: number; turn: number }
  /** ST04-015 Archangel — ver `CardInstance.cannotAttackUntilTurn`. */
  | { type: "SET_CANNOT_ATTACK"; instanceId: string; turn: number }
  /** ST08-009 Jegan Ground Type-A — ver `CardInstance.cannotActivateUntilTurn`. */
  | { type: "SET_CANNOT_ACTIVATE"; instanceId: string; turn: number }
  /** W8 — GD05-089: a carta entra na Battle Area como Unit (AP/HP dados; mantém Lv., traits e cor — FAQ Q390/Q391) */
  | { type: "DEPLOY_AS_UNIT"; instanceId: string; ap: number; hp: number }
  | { type: "ATTACK_DECLARED"; attackerId: string; attackingPlayer: PlayerId; defendingPlayer: PlayerId; target: AttackTarget }
  /**
   * W8 — GD05-017 "Begin a battle between this Unit and it and only perform the damage step" (CR 5-22-3, FAQ Q346):
   * combate já no Damage Step, sem Attack/Block/Action Step (sem 【Attack】 nem "when a Unit attacks").
   */
  | { type: "BEGIN_DAMAGE_ONLY_BATTLE"; attackerId: string; attackingPlayer: PlayerId; defendingPlayer: PlayerId; targetId: string }
  | { type: "BLOCK_DECLARED"; blockerId: string; newTarget: AttackTarget }
  | { type: "ACTION_PASS"; player: PlayerId }
  | { type: "COMBAT_STEP_CHANGE"; step: CombatStep }
  | { type: "COMBAT_ENDED" }
  | { type: "BEGIN_END_PHASE_ACTION_STEP"; priority: PlayerId }
  | { type: "END_PHASE_ACTION_PASS"; player: PlayerId }
  | { type: "END_END_PHASE_ACTION_STEP" }
  /** 9-3/9-4: o jogador com a vez ativou uma 【Action】/【Activate·Action】 — a vez passa ao oponente e os passes zeram. */
  | { type: "ACTION_STEP_ACTED"; player: PlayerId }
  /** docs/19 Sessão 2 — grava/limpa a decisão interativa pendente de um jogador (ver `PendingDecision`). */
  | { type: "SET_PENDING_DECISION"; player: PlayerId; decision: PendingDecision }
  | { type: "CLEAR_PENDING_DECISION"; player: PlayerId }
  | { type: "GAME_OVER"; winner: PlayerId | null; reason: GameOverInfo["reason"] }
  /**
   * Narração, sem efeito no estado (spec simulador-animacao-pelo-log): a carta foi jogada da mão. A tela anima a
   * partir dos eventos; sem isto "Command jogada" teria que ser deduzida de MOVE_CARD hand→trash.
   */
  | {
      type: "CARD_PLAYED";
      player: PlayerId;
      instanceId: string;
      as: "unit" | "base" | "pilot" | "command";
      trigger?: "Main" | "Action";
      /**
       * Só na transmissão (`eventsSinceFor`), nunca no log do motor: a Command que pausa para uma escolha segue na mão
       * até resolver, oculta para o oponente, mas jogar a carta é público — a tela precisa dela para anunciar.
       */
      def?: CardDef;
    }
  /** Narração, sem efeito no estado: habilidade ativada (【Activate･Main/Action】, <Support>, 【Burst】). */
  | { type: "ABILITY_ACTIVATED"; player: PlayerId; instanceId: string; trigger: string }
  /**
   * Narração, sem efeito no estado (spec simulador-cadencia-de-mesa, P1): o jogador decidiu o Mulligan. É público
   * na mesa (todos veem a mão voltar ao deck); sem isto a troca não aparece, porque as cartas da mão são renumeradas.
   */
  | { type: "MULLIGAN_RESOLVED"; player: PlayerId; redraw: boolean };

/**
 * Comprehensive Rules 3-3-6: Pilot pareado segue a Unit pro mesmo destino
 * (trash) quando ela é destruída — POR QUALQUER MOTIVO, não só combate.
 * Movida de `combat.ts` (era local/não-exportada, só usada ali) pra cá e
 * exportada: `compilePrimitive` (`effectSpec.ts`, `destroy`/`damageUnit`)
 * também precisa dela — Unit pareada morta por EFEITO fora de combate não
 * levava o Pilot junto, gap transversal fechado na revalidação (docs/47).
 */
export function pairedPilotFollowEvents(unit: CardInstance): GameEvent[] {
  if (!unit.pairedPilotId) return [];
  return [{ type: "DESTROY_CARD", instanceId: unit.pairedPilotId }];
}

/** W13b — o CardDef de uma carta NO TRASH com `trashModifier` aplicado (GD06-050: Lv./custo menores com a condição) */
export function trashCardDef(state: GameState, card: CardInstance): CardDef {
  const mod = card.def.trashModifier;
  if (!mod || card.zone !== "trash" || !isBoardConditionMet(state, card.owner, mod.boardCondition)) return card.def;
  return { ...card.def, level: Math.max(0, (card.def.level ?? 0) + mod.level), cost: Math.max(0, (card.def.cost ?? 0) + mod.cost) };
}
