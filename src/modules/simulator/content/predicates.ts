import type { EffectContext, PredicateResolver, TargetFilterResolver } from "../engine/effectSpec";
import { findCard } from "../engine/events";
import { TOKEN_EX_RESOURCE_CODE } from "../engine/setup";
import {
  effectiveAp,
  effectiveHp,
  effectivePilotDef,
  hasKeyword,
  hasTrait,
  isActingAsPilot,
  otherPlayer,
  satisfiesLinkCondition,
  type CardInstance,
  type GameState,
} from "../engine/types";

/**
 * `PredicateResolver` canônico pros predicados de `condition` já usados nos
 * EffectSpec reais de ST01/ST02 (docs/18, passo 3). Até agora só existe 1
 * família de predicado em uso — `pairedPilotHasTrait:<trait>` (ST01-002
 * Gundam MA Form, 【When Paired】) — mas isso ficava reimplementado ad-hoc
 * dentro de cada arquivo de teste que precisava disparar esse EffectSpec
 * (`st01VsSt02Match.test.ts`). Extraído aqui pra ser a MESMA função usada
 * pelos testes e pelo dispatcher real do servidor (`server/matchStore.ts`),
 * em vez de arriscar duas implementações divergentes do mesmo predicado.
 *
 * Novos predicados (se/quando aparecerem em cartas futuras) entram aqui,
 * não em mais um resolver local duplicado.
 */
export const defaultPredicateResolver: PredicateResolver = (predicate, ctx: EffectContext) => {
  // Composição E lógico entre 2+ predicados simples (ex.: GD01-050 Anksha —
  // "If this Unit has 5 or more AP and it is attacking an enemy Unit, ..." ->
  // "selfApAtLeast:5;attackingEnemyUnit"). Mesma convenção do target filter
  // composto em `defaultTargetFilterResolver`.
  if (predicate.includes(";")) {
    return predicate.split(";").every((clause) => defaultPredicateResolver(clause, ctx));
  }
  // GD01-050 LaGOWE — 【Attack】"... it is attacking an enemy Unit, ...".
  // GD03-069 — "at the end of the turn when this Unit is paired with a Pilot": o Piloto entrou neste turno.
  // GD03-129 — "you may rest this Base. If you do": só dá pra pagar com a fonte ativa.
  if (predicate === "selfIsActive") return !findCard(ctx.state, ctx.sourceInstanceId).rested;
  // W2b — reações de combate: a Unit inimiga da batalha ainda está em jogo / o nível dela
  // W2c — GD03-092/094 "Place the top N cards of your deck into your trash. If you placed a (X) card
  // with this effect, …": as N do topo AGORA são exatamente as que o `millToTrash` vai moer.
  // W14a — GD07-062 "If you place a (Zeon) Unit card with this effect": o topo tem uma carta de UNIT com o trait (lido ANTES do mill)
  const topOfDeckUnitHasAnyTrait = predicate.match(/^topOfDeckUnitHasAnyTrait:(\d+):(.+)$/);
  if (topOfDeckUnitHasAnyTrait) {
    const n = Number(topOfDeckUnitHasAnyTrait[1]);
    const traits = topOfDeckUnitHasAnyTrait[2].split(",");
    return ctx.state.players[ctx.controller].deck
      .slice(0, n)
      .some((c) => c.def.cardType === "UNIT" && traits.some((t) => hasTrait(c, t, ctx.state)));
  }
  // W14a — GD07-064 "If a damaged enemy Unit is in play"
  if (predicate === "enemyDamagedUnitInPlay") {
    return ctx.state.players[otherPlayer(ctx.controller)].battleArea.some((c) => c.def.cardType === "UNIT" && c.damage > 0);
  }
  // W14a — GD07-122 "if you have an attacking (MF) Unit with \"Burning Gundam\" in its card name in play"
  const attackingUnitNameContains = predicate.match(/^controllerAttackingUnitNameContains:(.+)$/);
  if (attackingUnitNameContains) {
    const combat = ctx.state.combat;
    if (!combat) return false;
    const attacker = findCard(ctx.state, combat.attackerId);
    return attacker.owner === ctx.controller && attacker.zone === "battleArea" && attacker.def.nameEn.includes(attackingUnitNameContains[1]);
  }
  const topOfDeckHasAnyTrait = predicate.match(/^topOfDeckHasAnyTrait:(\d+):(.+)$/);
  if (topOfDeckHasAnyTrait) {
    const n = Number(topOfDeckHasAnyTrait[1]);
    const traits = topOfDeckHasAnyTrait[2].split(",");
    return ctx.state.players[ctx.controller].deck.slice(0, n).some((c) => traits.some((t) => hasTrait(c, t, ctx.state)));
  }
  // W2c — GD03-084 "Then, if it is a (Jupitris) Unit": o alvo escolhido tem o trait.
  const chosenHasTrait = predicate.match(/^chosenHasTrait:(.+):(.+)$/);
  if (chosenHasTrait) {
    const id = ctx.targets[chosenHasTrait[1]]?.[0];
    return !!id && hasTrait(findCard(ctx.state, id), chosenHasTrait[2], ctx.state);
  }
  // W3 — GD04-003/118 "If you have 3 or more (League Militaire) Units in play" (conta a própria fonte).
  const controllerUnitCountWithAnyTrait = predicate.match(/^controllerUnitCountWithAnyTraitAtLeast:(.+):(\d+)$/);
  if (controllerUnitCountWithAnyTrait) {
    const traits = controllerUnitCountWithAnyTrait[1].split(",");
    const count = ctx.state.players[ctx.controller].battleArea.filter(
      (c) => c.def.cardType === "UNIT" && traits.some((t) => hasTrait(c, t, ctx.state)),
    ).length;
    return count >= Number(controllerUnitCountWithAnyTrait[2]);
  }
  // W4 — GD04-060/GD03-062 "If you deploy this Unit from your trash".
  if (predicate === "selfDeployedFromTrash") {
    return findCard(ctx.state, ctx.sourceInstanceId).enteredFromZone === "trash";
  }
  // W4 — GD04-044 "If you are attacking a damaged enemy Unit".
  if (predicate === "attackingDamagedEnemyUnit") {
    const target = ctx.state.combat?.originalTarget;
    if (typeof target !== "object" || target === null) return false;
    const unit = ctx.state.players.A.battleArea.concat(ctx.state.players.B.battleArea).find((c) => c.instanceId === target.unitId);
    return !!unit && unit.damage > 0;
  }
  // W4 — GD04-039 "If it has <Repair>": o alvo escolhido tem a keyword.
  const chosenHasKeyword = predicate.match(/^chosenHasKeyword:(.+):(.+)$/);
  if (chosenHasKeyword) {
    const id = ctx.targets[chosenHasKeyword[1]]?.[0];
    return !!id && hasKeyword(findCard(ctx.state, id), chosenHasKeyword[2], ctx.state);
  }
  // W4 — GD04-071 "If an enemy (CB) Unit is in play".
  const enemyUnitWithTrait = predicate.match(/^enemyUnitWithTraitInPlay:(.+)$/);
  if (enemyUnitWithTrait) {
    const opponent = ctx.state.players[ctx.controller === "A" ? "B" : "A"];
    return opponent.battleArea.some((c) => c.def.cardType === "UNIT" && hasTrait(c, enemyUnitWithTrait[1], ctx.state));
  }
  // W5 — GD04-126 "from an enemy Unit with 3 or less AP" (a Unit que causou o dano de batalha)
  const victimApAtMost = predicate.match(/^battleVictimApAtMost:(\d+)$/);
  if (victimApAtMost) {
    const id = ctx.targets.battleVictim?.[0];
    return !!id && effectiveAp(findCard(ctx.state, id), ctx.state) <= Number(victimApAtMost[1]);
  }
  // W7 — GD05-053 "If this Unit is destroyed by one of your (Neo Zeon) card's effects" (alvo implícito `destroyedBy`)
  const destroyedByOwnTrait = predicate.match(/^selfDestroyedByOwnEffectWithTrait:(.+)$/);
  if (destroyedByOwnTrait) {
    const sourceId = ctx.targets.destroyedBy?.[0];
    if (!sourceId) return false;
    const source = findCard(ctx.state, sourceId);
    return source.owner === ctx.controller && hasTrait(source, destroyedByOwnTrait[1], ctx.state);
  }
  // W7 — GD05-129 "If one of your Units has been destroyed by one of your (Neo Zeon) card's effects during this turn"
  const ownDestroyedThisTurn = predicate.match(/^controllerUnitDestroyedByOwnTraitEffectThisTurn:(.+)$/);
  if (ownDestroyedThisTurn) {
    const mark = ctx.state.players[ctx.controller].ownUnitDestroyedByOwnEffectOnTurn;
    return !!mark && mark.turn === ctx.state.turnNumber && mark.traits.includes(ownDestroyedThisTurn[1]);
  }
  // W8 — GD05-126 "If you have a Unit with \"Gundam Aerial\" in its card name that is Lv.5 or higher in play"
  const unitNameLevel = predicate.match(/^controllerUnitNameContainsLevelAtLeast:(.+):(\d+)$/);
  if (unitNameLevel) {
    return ctx.state.players[ctx.controller].battleArea.some(
      (c) => c.def.cardType === "UNIT" && c.def.nameEn.includes(unitNameLevel[1]) && (c.def.level ?? 0) >= Number(unitNameLevel[2]),
    );
  }
  // W7 — GD05-089 "If you have activated a (Special Move) Command card's 【Main】/【Action】 during this turn"
  const activatedTrait = predicate.match(/^controllerActivatedCommandTraitThisTurn:(.+)$/);
  if (activatedTrait) {
    const mark = ctx.state.players[ctx.controller].commandTraitsActivatedOnTurn;
    return !!mark && mark.turn === ctx.state.turnNumber && mark.traits.includes(activatedTrait[1]);
  }
  // W7 — GD05-002 "You may discard 2" só é oferecido com 2+ cartas na mão (sem isso o "If you do" nunca se cumpre)
  const handAtLeast = predicate.match(/^controllerHandCountAtLeast:(\d+)$/);
  if (handAtLeast) return ctx.state.players[ctx.controller].hand.length >= Number(handAtLeast[1]);
  // W5 — GD04-035 "if you have 3 or less cards in your hand"
  const handAtMost = predicate.match(/^controllerHandCountAtMost:(\d+)$/);
  if (handAtMost) return ctx.state.players[ctx.controller].hand.length <= Number(handAtMost[1]);
  // W5 (C6) — GD04-106/108 "If you use an EX Resource to play this card"
  if (predicate === "selfPaidWithEx") {
    return findCard(ctx.state, ctx.sourceInstanceId).paidWithExOnTurn === ctx.state.turnNumber;
  }
  // W4 — GD04-086 "If you have no EX Resources"
  const exAtMost = predicate.match(/^controllerExResourceCountAtMost:(\d+)$/);
  if (exAtMost) {
    return ctx.state.players[ctx.controller].resourceArea.filter((r) => r.def.code === TOKEN_EX_RESOURCE_CODE).length <= Number(exAtMost[1]);
  }
  // W4 — GD04-074 "You may pay ①": há recurso ativo pra pagar.
  const activeResources = predicate.match(/^controllerActiveResourceCountAtLeast:(\d+)$/);
  if (activeResources) {
    return ctx.state.players[ctx.controller].resourceArea.filter((r) => !r.rested).length >= Number(activeResources[1]);
  }
  // W2c — GD03-117 "If 1 to 4 enemy Units are in play".
  const enemyUnitCountAtMost = predicate.match(/^enemyUnitCountAtMost:(\d+)$/);
  if (enemyUnitCountAtMost) {
    const opponent = ctx.state.players[ctx.controller === "A" ? "B" : "A"];
    return opponent.battleArea.filter((c) => c.def.cardType === "UNIT").length <= Number(enemyUnitCountAtMost[1]);
  }
  // GD07-055 【Destroyed】 — "If this is a Link Unit" (era Link Unit quando foi destruída)
  if (predicate === "destroyedWasLinkUnit") return (ctx.targets.destroyedLinkUnit ?? []).length > 0;
  if (predicate === "battleVictimInPlay") {
    const id = ctx.targets.battleVictim?.[0];
    return !!id && findCard(ctx.state, id).zone === "battleArea";
  }
  // W6 — GD05-050 "an enemy Unit … that has no paired Pilot"
  if (predicate === "battleVictimUnpaired") {
    const id = ctx.targets.battleVictim?.[0];
    return !!id && !findCard(ctx.state, id).pairedPilotId;
  }
  // W6 — GD05-109 "if it is paired with a Pilot that is Lv.3 or lower" (o Piloto do alvo escolhido)
  const chosenPairedPilotLevel = predicate.match(/^chosenPairedPilotLevelAtMost:(.+):(\d+)$/);
  if (chosenPairedPilotLevel) {
    const id = ctx.targets[chosenPairedPilotLevel[1]]?.[0];
    const pilotId = id ? findCard(ctx.state, id).pairedPilotId : undefined;
    return !!pilotId && (findCard(ctx.state, pilotId).def.level ?? 0) <= Number(chosenPairedPilotLevel[2]);
  }
  // W6 — GD05-110 "if you have a Unit with \"Master Gundam\" in its card name in play"
  const controllerUnitNameContains = predicate.match(/^controllerUnitNameContainsInPlay:(.+)$/);
  if (controllerUnitNameContains) {
    return ctx.state.players[ctx.controller].battleArea.some(
      (c) => c.def.cardType === "UNIT" && !c.pairedUnitId && c.def.nameEn.includes(controllerUnitNameContains[1]),
    );
  }
  const battleVictimLevelAtMost = predicate.match(/^battleVictimLevelAtMost:(\d+)$/);
  if (battleVictimLevelAtMost) {
    const id = ctx.targets.battleVictim?.[0];
    return !!id && (findCard(ctx.state, id).def.level ?? 0) <= Number(battleVictimLevelAtMost[1]);
  }
  // GD03-125 — "that friendly Unit may recover 2 HP": a Unit do evento ainda está em jogo
  if (predicate === "reactionSubjectInPlay") {
    const id = ctx.targets.reactionSubject?.[0];
    return !!id && findCard(ctx.state, id).zone === "battleArea";
  }
  if (predicate === "selfPairedThisTurn") {
    const self = findCard(ctx.state, ctx.sourceInstanceId);
    const pilot = self.pairedPilotId ? findCard(ctx.state, self.pairedPilotId) : undefined;
    return !!pilot && pilot.enteredZoneOnTurn === ctx.state.turnNumber;
  }
  if (predicate === "attackingEnemyUnit") {
    const target = ctx.state.combat?.originalTarget;
    return typeof target === "object" && target !== null;
  }
  // GD01-059 Zee Zulu — 【Attack】"If you are attacking the enemy player, ...".
  if (predicate === "attackingPlayer") {
    return ctx.state.combat?.originalTarget === "player";
  }
  const pairedPilotHasTrait = predicate.match(/^pairedPilotHasTrait:(.+)$/);
  if (pairedPilotHasTrait) {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    if (!source.pairedPilotId) return false;
    const pilot = findCard(ctx.state, source.pairedPilotId);
    return hasTrait(pilot, pairedPilotHasTrait[1], ctx.state);
  }
  // GD01-044 Kshatriya — 【When Paired･(Cyber-Newtype)/(Newtype) Pilot】 — OR entre traits
  // (mesma convenção de vírgula de `controllerTrashUnitCountWithAnyTraitAtLeast`).
  const pairedPilotHasAnyTrait = predicate.match(/^pairedPilotHasAnyTrait:(.+)$/);
  if (pairedPilotHasAnyTrait) {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    if (!source.pairedPilotId) return false;
    const pilot = findCard(ctx.state, source.pairedPilotId);
    const traits = pairedPilotHasAnyTrait[1].split(",");
    return traits.some((t) => hasTrait(pilot, t, ctx.state));
  }
  // GD03-101 A Healthy Curiosity — "if there are 2 or more cards with \"A Healthy Curiosity\" in their card name in your trash".
  const controllerTrashCardCountNamedAtLeast = predicate.match(/^controllerTrashCardCountNamedAtLeast:(.+):(\d+)$/);
  if (controllerTrashCardCountNamedAtLeast) {
    const name = controllerTrashCardCountNamedAtLeast[1];
    const min = Number(controllerTrashCardCountNamedAtLeast[2]);
    return ctx.state.players[ctx.controller].trash.filter((c) => c.def.nameEn.includes(name)).length >= min;
  }
  // ST02-016 Corsica Base — "if ... a card with 'Corsica Base' in its card name is in your trash".
  const cardInTrashNamed = predicate.match(/^cardInTrashNamed:(.+)$/);
  if (cardInTrashNamed) {
    return ctx.state.players[ctx.controller].trash.some((c) => c.def.nameEn.includes(cardInTrashNamed[1]));
  }
  // ST04-006 Aegis Gundam — 【Attack】"If this Unit has 5 or more AP, ...".
  const selfApAtLeast = predicate.match(/^selfApAtLeast:(\d+)$/);
  if (selfApAtLeast) {
    return effectiveAp(findCard(ctx.state, ctx.sourceInstanceId), ctx.state) >= Number(selfApAtLeast[1]);
  }
  // ST04-009 Miguel's Ginn — 【Destroyed】"If you have another Link Unit in play, draw 1."
  // "another" = qualquer Link Unit amiga na Battle Area que NÃO seja a fonte.
  if (predicate === "controllerHasOtherLinkUnit") {
    const owner = ctx.state.players[ctx.controller];
    return owner.battleArea.some((u) => u.instanceId !== ctx.sourceInstanceId && u.def.cardType === "UNIT" && isPairedLinkUnit(ctx.state, u));
  }
  // GD01-007 Noin's Aries — 【Destroyed】"If you have another (OZ) Unit in play, draw 1."
  const controllerOtherUnitWithTrait = predicate.match(/^controllerOtherUnitWithTrait:(.+)$/);
  if (controllerOtherUnitWithTrait) {
    const owner = ctx.state.players[ctx.controller];
    return owner.battleArea.some(
      (u) => u.instanceId !== ctx.sourceInstanceId && u.def.cardType === "UNIT" && hasTrait(u, controllerOtherUnitWithTrait[1], ctx.state),
    );
  }
  // GD01-047 Shamblo — 【Attack】"If 2 or more other rested friendly Units are in play, ...".
  // W10 — EB01: "this Unit is rested", "2 or more OTHER rested Units in play" (dos dois lados, Q310/Q317),
  // "destroyed with battle damage" (morreu no Damage Step), "a friendly Unit with <X> is in play"
  if (predicate === "selfIsRested") return findCard(ctx.state, ctx.sourceInstanceId).rested;
  // W12 — ST13-012 "while this Unit is attacking" (num Piloto, a Unit pareada)
  if (predicate === "selfIsAttacking") {
    const self = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!self && ctx.state.combat?.attackerId === self.instanceId;
  }
  if (predicate === "duringDamageStep") return ctx.state.combat?.step === "damage";
  const otherRestedUnitsInPlayAtLeast = predicate.match(/^otherRestedUnitsInPlayAtLeast:(\d+)$/);
  if (otherRestedUnitsInPlayAtLeast) {
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    const all = [...ctx.state.players.A.battleArea, ...ctx.state.players.B.battleArea];
    return all.filter((u) => u.def.cardType === "UNIT" && u.rested && u.instanceId !== selfUnit?.instanceId).length >= Number(otherRestedUnitsInPlayAtLeast[1]);
  }
  const controllerUnitWithKeywordInPlay = predicate.match(/^controllerUnitWithKeywordInPlay:(.+)$/);
  if (controllerUnitWithKeywordInPlay) {
    return ctx.state.players[ctx.controller].battleArea.some((u) => u.def.cardType === "UNIT" && hasKeyword(u, controllerUnitWithKeywordInPlay[1], ctx.state));
  }
  // W9 — ST10-011 "If 2 or more rested Units are in play" (dos dois lados, FAQ Q307)
  // W12 — ST12-009/012 "If there is a player with 3 or less Shields": qualquer jogador (Q442/Q444), sem contar a Base (Q443/Q445)
  const anyPlayerShieldsAtMost = predicate.match(/^anyPlayerShieldsAtMost:(\d+)$/);
  if (anyPlayerShieldsAtMost) {
    const n = Number(anyPlayerShieldsAtMost[1]);
    return ctx.state.players.A.shields.length <= n || ctx.state.players.B.shields.length <= n;
  }
  // W12 — ST12-009 "choose 1 Unit card that is Lv.6 or higher from your trash" (existe alguma)
  const trashUnitLevelAtLeast = predicate.match(/^controllerTrashUnitLevelAtLeast:(\d+)$/);
  if (trashUnitLevelAtLeast) {
    return ctx.state.players[ctx.controller].trash.some((c) => c.def.cardType === "UNIT" && (c.def.level ?? 0) >= Number(trashUnitLevelAtLeast[1]));
  }
  // W12 — ST14-014 "If there are 4 or more Command cards in your trash"
  const trashTypeCount = predicate.match(/^controllerTrashCardTypeCountAtLeast:(.+):(\d+)$/);
  if (trashTypeCount) {
    return ctx.state.players[ctx.controller].trash.filter((c) => c.def.cardType === trashTypeCount[1]).length >= Number(trashTypeCount[2]);
  }
  // W12 — ST14-015 "if you have not set one of your Resources as active with an effect this turn" (negado no spec)
  if (predicate === "controllerSetResourceActiveByEffectThisTurn") {
    return ctx.state.players[ctx.controller].resourceSetActiveByEffectOnTurn === ctx.state.turnNumber;
  }
  // W12 — ST12-016 "If a friendly Unit paired with a Pilot has destroyed an enemy Unit with battle damage this turn"
  if (predicate === "pairedUnitDestroyedEnemyInBattleThisTurn") {
    return ctx.state.players[ctx.controller].pairedUnitDestroyedEnemyInBattleOnTurn === ctx.state.turnNumber;
  }
  // W11 — EB01-040/044 "If there are 2 or more enemy players": o simulador é 1v1
  const enemyPlayerCountAtLeast = predicate.match(/^enemyPlayerCountAtLeast:(\d+)$/);
  if (enemyPlayerCountAtLeast) return 1 >= Number(enemyPlayerCountAtLeast[1]);
  // W11 — EB01-023/078 "If it is …, they may reveal it": o jogador não revelou (a carta segue no topo)
  if (predicate === "noReveal") return (ctx.targets.reveal ?? []).length === 0;
  // W11 — EB01-050 "If you placed a card that is Lv.3 or higher with this effect" (a carta do topo do trash)
  const trashTopLevelAtLeast = predicate.match(/^controllerTrashTopLevelAtLeast:(\d+)$/);
  if (trashTopLevelAtLeast) {
    const trash = ctx.state.players[ctx.controller].trash;
    return (trash[trash.length - 1]?.def.level ?? 0) >= Number(trashTopLevelAtLeast[1]);
  }
  // W11 — EB01-003 "If this effect rested 3 or more Units": Units ativas antes do "rest all Units"
  const activeUnitsInPlayAtLeast = predicate.match(/^activeUnitsInPlayAtLeast:(\d+)$/);
  if (activeUnitsInPlayAtLeast) {
    const all = [...ctx.state.players.A.battleArea, ...ctx.state.players.B.battleArea];
    return all.filter((u) => u.def.cardType === "UNIT" && !u.rested).length >= Number(activeUnitsInPlayAtLeast[1]);
  }
  const restedUnitsInPlayAtLeast = predicate.match(/^restedUnitsInPlayAtLeast:(\d+)$/);
  if (restedUnitsInPlayAtLeast) {
    const all = [...ctx.state.players.A.battleArea, ...ctx.state.players.B.battleArea];
    return all.filter((u) => u.def.cardType === "UNIT" && u.rested).length >= Number(restedUnitsInPlayAtLeast[1]);
  }
  const controllerOtherRestedUnitCountAtLeast = predicate.match(/^controllerOtherRestedUnitCountAtLeast:(\d+)$/);
  if (controllerOtherRestedUnitCountAtLeast) {
    const owner = ctx.state.players[ctx.controller];
    const count = owner.battleArea.filter(
      (u) => u.instanceId !== ctx.sourceInstanceId && u.def.cardType === "UNIT" && u.rested,
    ).length;
    return count >= Number(controllerOtherRestedUnitCountAtLeast[1]);
  }
  // GD01-097 Guel Jeturk — 【Activate･Main】"If your opponent has 8 or more cards in their hand, ...".
  const opponentHandCountAtLeast = predicate.match(/^opponentHandCountAtLeast:(\d+)$/);
  if (opponentHandCountAtLeast) {
    return ctx.state.players[otherPlayer(ctx.controller)].hand.length >= Number(opponentHandCountAtLeast[1]);
  }
  // GD01-098 Elan Ceres — 【Activate･Action】"If an enemy Unit with 1 or less AP is in play, ...".
  const enemyUnitExistsWithApAtMost = predicate.match(/^enemyUnitExistsWithApAtMost:(\d+)$/);
  if (enemyUnitExistsWithApAtMost) {
    const opponent = ctx.state.players[otherPlayer(ctx.controller)];
    return opponent.battleArea.some(
      (u) => u.def.cardType === "UNIT" && effectiveAp(u, ctx.state) <= Number(enemyUnitExistsWithApAtMost[1]),
    );
  }
  // GD01-125 Zanzibar — 【Deploy】"Then, if it is your turn, you may deploy ...".
  if (predicate === "isControllersTurn") {
    return ctx.state.activePlayer === ctx.controller;
  }
  // GD01-130 13th Tactical Testing Sector — 【Activate･Main】"If a friendly (Academy) Unit is in play, ...".
  const controllerUnitWithTraitInPlay = predicate.match(/^controllerUnitWithTraitInPlay:(.+)$/);
  if (controllerUnitWithTraitInPlay) {
    const owner = ctx.state.players[ctx.controller];
    return owner.battleArea.some((u) => u.def.cardType === "UNIT" && hasTrait(u, controllerUnitWithTraitInPlay[1], ctx.state));
  }
  // ST06-014 Clan Battle — 【Activate･Main】"If a friendly (Clan) Link Unit is in play, ...".
  const controllerLinkUnitWithTraitInPlay = predicate.match(/^controllerLinkUnitWithTraitInPlay:(.+)$/);
  if (controllerLinkUnitWithTraitInPlay) {
    const owner = ctx.state.players[ctx.controller];
    return owner.battleArea.some((u) => u.def.cardType === "UNIT" && hasTrait(u, controllerLinkUnitWithTraitInPlay[1], ctx.state) && isPairedLinkUnit(ctx.state, u));
  }
  // ST03-011 Char Aznable — 【Attack】"if it is a Link Unit" — a fonte é o Pilot,
  // "this Unit" é a Unit pareada com ele.
  if (predicate === "sourcePairedUnitIsLinkUnit") {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    if (source.def.cardType === "UNIT") return isPairedLinkUnit(ctx.state, source);
    if (!source.pairedUnitId) return false;
    return isPairedLinkUnit(ctx.state, findCard(ctx.state, source.pairedUnitId));
  }
  // ST04-012 Striker Pack — "If you have no (X) Unit tokens in play, ...".
  const noTokenWithTrait = predicate.match(/^noControllerUnitTokenWithTrait:(.+)$/);
  if (noTokenWithTrait) {
    const owner = ctx.state.players[ctx.controller];
    return !owner.battleArea.some((c) => c.def.isToken && c.def.cardType === "UNIT" && hasTrait(c, noTokenWithTrait[1], ctx.state));
  }
  // ST04-001 Aile Strike Gundam — 【When Paired･Lv.4 or Higher Pilot】.
  const pairedPilotLevelAtLeast = predicate.match(/^pairedPilotLevelAtLeast:(\d+)$/);
  if (pairedPilotLevelAtLeast) {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    if (!source.pairedPilotId) return false;
    const pilot = findCard(ctx.state, source.pairedPilotId);
    return (effectivePilotDef(pilot).level ?? 0) >= Number(pairedPilotLevelAtLeast[1]);
  }
  // GD01-038 Adzam — 【Deploy】"If 5 or more enemy Units are in play, ...".
  const enemyUnitCountAtLeast = predicate.match(/^enemyUnitCountAtLeast:(\d+)$/);
  if (enemyUnitCountAtLeast) {
    const opponent = ctx.state.players[otherPlayer(ctx.controller)];
    return opponent.battleArea.filter((c) => c.def.cardType === "UNIT").length >= Number(enemyUnitCountAtLeast[1]);
  }
  // GD01-001 Gundam — 【When Paired】"If you have 2 or more other Units in play, draw 1."
  // ("other" = qualquer Unit amiga na Battle Area que não seja a própria fonte).
  const controllerOtherUnitCountAtLeast = predicate.match(/^controllerOtherUnitCountAtLeast:(\d+)$/);
  if (controllerOtherUnitCountAtLeast) {
    const owner = ctx.state.players[ctx.controller];
    const count = owner.battleArea.filter((c) => c.instanceId !== ctx.sourceInstanceId && c.def.cardType === "UNIT").length;
    return count >= Number(controllerOtherUnitCountAtLeast[1]);
  }
  // GD01-073 Sword Strike Gundam — 【During Link】【Attack】"...". A fonte É a Unit
  // (diferente de `sourcePairedUnitIsLinkUnit`, que é pro caso do Pilot ter o campo).
  if (predicate === "selfIsLinkUnit") {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    return isPairedLinkUnit(ctx.state, source);
  }
  // GD01-082 Gundam Aerial (Mirasoul Flight Unit) — 【During Pair】【Activate･Action】"...".
  // Mais simples que `selfIsLinkUnit`: só checa se a Unit fonte tem Pilot pareado agora.
  if (predicate === "selfIsPaired") {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    return !!source.pairedPilotId;
  }
  // GD01-023 Char's Gelgoog — 【Activate･Main】"If a Pilot is not paired with this Unit, ...".
  if (predicate === "selfNotPaired") {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    return !source.pairedPilotId;
  }
  // GD01-027 Big Zam — 【Deploy】"If there are 10 or more (Zeon)/(Neo Zeon) Unit
  // cards in your trash, ...". Traits em lista separada por vírgula (OR entre
  // eles, não AND — "(Zeon)/(Neo Zeon)" no texto oficial é uma cor com 2 nomes
  // de trait possíveis, nunca as 2 ao mesmo tempo na mesma carta).
  // GD02-061 Hyakuri — "3 or more (Teiwaz)/(Tekkadan) CARDS in your trash" (qualquer tipo, OR entre traits).
  const controllerTrashCardCountWithAnyTraitAtLeast = predicate.match(/^controllerTrashCardCountWithAnyTraitAtLeast:(.+):(\d+)$/);
  if (controllerTrashCardCountWithAnyTraitAtLeast) {
    const traits = controllerTrashCardCountWithAnyTraitAtLeast[1].split(",");
    return (
      ctx.state.players[ctx.controller].trash.filter((c) => traits.some((t) => hasTrait(c, t, ctx.state))).length >=
      Number(controllerTrashCardCountWithAnyTraitAtLeast[2])
    );
  }
  // GD02-003 Gundam Mk-II (Titans) — 【During Pair･Lv.3 or Lower Pilot】: nível do Piloto que ESTAVA pareado.
  const formerPairedPilotLevelAtMost = predicate.match(/^formerPairedPilotLevelAtMost:(\d+)$/);
  if (formerPairedPilotLevelAtMost) {
    const pilotId = ctx.targets.formerPairedPilot?.[0];
    return !!pilotId && (findCard(ctx.state, pilotId).def.level ?? 0) <= Number(formerPairedPilotLevelAtMost[1]);
  }
  const controllerTrashUnitCountWithAnyTraitAtLeast = predicate.match(/^controllerTrashUnitCountWithAnyTraitAtLeast:(.+):(\d+)$/);
  if (controllerTrashUnitCountWithAnyTraitAtLeast) {
    const traits = controllerTrashUnitCountWithAnyTraitAtLeast[1].split(",");
    const min = Number(controllerTrashUnitCountWithAnyTraitAtLeast[2]);
    const count = ctx.state.players[ctx.controller].trash.filter(
      (c) => c.def.cardType === "UNIT" && traits.some((t) => hasTrait(c, t, ctx.state)),
    ).length;
    return count >= min;
  }
  // ST05-012 McGillis Fareed — 【When Paired】"If you have 2 or more other
  // (Gjallarhorn)/(Tekkadan) Units in play, ...". Mesma convenção de OR entre
  // traits de `controllerTrashUnitCountWithAnyTraitAtLeast`, só que na Battle
  // Area (não no trash) e excluindo a própria fonte ("other").
  const controllerOtherUnitCountWithAnyTraitAtLeast = predicate.match(/^controllerOtherUnitCountWithAnyTraitAtLeast:(.+):(\d+)$/);
  if (controllerOtherUnitCountWithAnyTraitAtLeast) {
    const traits = controllerOtherUnitCountWithAnyTraitAtLeast[1].split(",");
    const min = Number(controllerOtherUnitCountWithAnyTraitAtLeast[2]);
    const owner = ctx.state.players[ctx.controller];
    // W14a — num Piloto ("this Unit" = a pareada), "other Units" também não conta a Unit pareada (mesma regra E12 das condições de board)
    const source = owner.battleArea.find((c) => c.instanceId === ctx.sourceInstanceId);
    const pairedUnitId = source?.def.cardType === "PILOT" ? source.pairedUnitId : undefined;
    const count = owner.battleArea.filter(
      (c) =>
        c.instanceId !== ctx.sourceInstanceId &&
        c.instanceId !== pairedUnitId &&
        c.def.cardType === "UNIT" &&
        traits.some((t) => hasTrait(c, t, ctx.state)),
    ).length;
    return count >= min;
  }
  // GD01-095 Dearka Elthman — "Discard 1. If you do, draw 1." Lote 5 (docs/debates
  // 2026-09-13): "if you do" = a escolha nomeada `<key>` (já resolvida ANTES de
  // `resolveEffectSpec` rodar, pela camada de decisão) não veio vazia — não é
  // "resultado de uma primitiva anterior" de verdade, é a MESMA escolha que a
  // primitiva vai consumir (ex.: `discardNamed` com `name:"discard"` — se a mão
  // tava vazia, `handDiscard.legalHandIds` já teria sido `[]`, então a escolha
  // também é `[]`; "if you do" == "se a escolha não é vazia").
  const chosenNonEmpty = predicate.match(/^chosenNonEmpty:(.+)$/);
  if (chosenNonEmpty) return (ctx.targets[chosenNonEmpty[1]] ?? []).length > 0;
  // GD01-003 — "Choose 12 cards from your trash... If you do, ...". Diferente de
  // `chosenNonEmpty` (checa uma ESCOLHA já feita): aqui não há escolha de jogador, só
  // estado de board ANTES da própria primitiva `returnTrashToDeckAndShuffle` rodar
  // (avaliado antes por causa da ordem cost->condition->actions de resolveEffectSpec).
  const controllerTrashCountAtLeast = predicate.match(/^controllerTrashCountAtLeast:(\d+)$/);
  if (controllerTrashCountAtLeast) {
    return ctx.state.players[ctx.controller].trash.length >= Number(controllerTrashCountAtLeast[1]);
  }
  // ST07-001/009 — "if there are 7 or more (CB) cards in your trash"
  const controllerTrashCardCountWithTraitAtLeast = predicate.match(/^controllerTrashCardCountWithTraitAtLeast:(.+):(\d+)$/);
  if (controllerTrashCardCountWithTraitAtLeast) {
    const trait = controllerTrashCardCountWithTraitAtLeast[1];
    const min = Number(controllerTrashCardCountWithTraitAtLeast[2]);
    const count = ctx.state.players[ctx.controller].trash.filter((c) => hasTrait(c, trait, ctx.state)).length;
    return count >= min;
  }
  // ST08-006 Penelope — 【During Pair】【Attack】"reveal 1 (Earth Federation) Unit
  // card from your hand... If you do, draw 2." Checa se existe pelo menos 1
  // Unit com o trait na mão ANTES da própria ação de revelar/mover rodar —
  // mesma ordem cost->condition->actions de `controllerTrashCountAtLeast`
  // acima. Sem escolha interativa de QUAL carta (não existe `targetScope`
  // pra mão ainda) — a ação que consome isto usa sempre a primeira que casar
  // (mesma simplificação documentada de `returnTrashToDeckAndShuffle`).
  const controllerHandHasUnitWithTrait = predicate.match(/^controllerHandHasUnitWithTrait:(.+)$/);
  if (controllerHandHasUnitWithTrait) {
    const trait = controllerHandHasUnitWithTrait[1];
    return ctx.state.players[ctx.controller].hand.some(
      (c) => c.def.cardType === "UNIT" && hasTrait(c, trait, ctx.state),
    );
  }
  // GD03-001 Gundam NT-1 — 【When Paired】"Deal 1 damage to it. When this effect
  // destroys an enemy Unit, draw 1." Mesma matemática que `damageUnit` já usa
  // pra decidir sozinho se dispara `DESTROY_CARD` (effectSpec.ts, case
  // "damageUnit": `card.damage + amount >= effectiveHp(...)`) — repetida aqui
  // pra virar um predicate de `condition`, avaliado ANTES do dano rodar
  // (mesma ordem cost->condition->actions; o resultado não muda porque é a
  // MESMA fórmula, só calculada 1x a mais).
  const namedTargetLethalDamage = predicate.match(/^namedTargetLethalDamage:(.+):(\d+)$/);
  if (namedTargetLethalDamage) {
    const targetId = ctx.targets[namedTargetLethalDamage[1]]?.[0];
    if (!targetId) return false;
    const card = findCard(ctx.state, targetId);
    return card.damage + Number(namedTargetLethalDamage[2]) >= effectiveHp(card, ctx.state);
  }
  // ST08-013 Lady Luck — "If a friendly (Mafty) Link Unit is in play"
  const controllerHasLinkUnitWithTrait = predicate.match(/^controllerHasLinkUnitWithTrait:(.+)$/);
  if (controllerHasLinkUnitWithTrait) {
    const trait = controllerHasLinkUnitWithTrait[1];
    return ctx.state.players[ctx.controller].battleArea.some(
      (u) => u.def.cardType === "UNIT" && hasTrait(u, trait, ctx.state) && isPairedLinkUnit(ctx.state, u),
    );
  }
  // ST07-010 Tieria Erde — "If it is your opponent's turn"
  if (predicate === "isOpponentTurn") {
    return ctx.state.activePlayer !== ctx.controller;
  }
  // ST07-004 Virtue / ST07-007 Kyrios — "while you have a (CB) Pilot in play"
  const controllerHasPilotWithTrait = predicate.match(/^controllerHasPilotWithTrait:(.+)$/);
  if (controllerHasPilotWithTrait) {
    const trait = controllerHasPilotWithTrait[1];
    return ctx.state.players[ctx.controller].battleArea.some(
      // Command jogada como Pilot (`asPilot`) também é "(X) Pilot in play" (E10)
      (c) => isActingAsPilot(c) && (effectivePilotDef(c).traits ?? []).includes(trait),
    );
  }
  // GD02-054 Gundam Barbatos 1st Form / GD02-095 Lafter Frankland (Pilot, "this Unit" =
  // Unit pareada) — 【Attack】"If this Unit is damaged, ...".
  if (predicate === "selfIsDamaged") {
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!selfUnit && selfUnit.damage > 0;
  }
  // GD02-081 Methuss / GD02-071 Gundam Mk-II (AEUG) — "If a friendly white Base is in play, ...".
  const controllerHasBaseColor = predicate.match(/^controllerHasBaseColor:(.+)$/);
  if (controllerHasBaseColor) {
    const color = controllerHasBaseColor[1];
    return ctx.state.players[ctx.controller].baseSection.some((b) => b.def.color === color);
  }
  // GD02-061 Hyakuri — "【When Paired･Purple Pilot】..." — cor do PILOT recém-pareado com a fonte (Unit).
  const pairedPilotColorIs = predicate.match(/^pairedPilotColorIs:(.+)$/);
  if (pairedPilotColorIs) {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    if (!source.pairedPilotId) return false;
    return findCard(ctx.state, source.pairedPilotId).def.color === pairedPilotColorIs[1];
  }
  // GD02-091 Haman Karn (Pilot) — "If this Unit is red, ..." — cor IMPRESSA da Unit
  // pareada (não da própria carta do Pilot — mesma convenção de resolveSelfUnit).
  const selfColorIs = predicate.match(/^selfColorIs:(.+)$/);
  if (selfColorIs) {
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!selfUnit && selfUnit.def.color === selfColorIs[1];
  }
  // GD02-095 Lafter Frankland (Pilot) — "If this Unit is ... Lv.5 or lower, ...".
  const selfLevelAtMost = predicate.match(/^selfLevelAtMost:(\d+)$/);
  if (selfLevelAtMost) {
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!selfUnit && (selfUnit.def.level ?? 0) <= Number(selfLevelAtMost[1]);
  }
  // GD02-037 Gundam Virsago — "If there are 3 or less enemy Shields, ...".
  const enemyShieldCountAtMost = predicate.match(/^enemyShieldCountAtMost:(\d+)$/);
  if (enemyShieldCountAtMost) {
    return ctx.state.players[otherPlayer(ctx.controller)].shields.length <= Number(enemyShieldCountAtMost[1]);
  }
  // GD02-056 Gundam X — "【During Pair･(Vulture) Pilot】【Destroyed】..." — trait do Pilot que
  // estava pareado no momento da destruição (alvo implícito "formerPairedPilot", injetado pelo
  // dispatcher em ctx.targets ANTES do DESTROY_CARD, mesmo mecanismo de GD01-005 Unicorn Gundam).
  const formerPairedPilotHasTrait = predicate.match(/^formerPairedPilotHasTrait:(.+)$/);
  if (formerPairedPilotHasTrait) {
    const pilotId = ctx.targets.formerPairedPilot?.[0];
    if (!pilotId) return false;
    return hasTrait(findCard(ctx.state, pilotId), formerPairedPilotHasTrait[1], ctx.state);
  }
  // GD02-021 Gundam AGE-1 Normal — "if you are Lv.7 or higher, ...". Nível do JOGADOR (não de
  // uma carta) = quantidade de Resources em campo, mesma fórmula de `canPayLevel` (deploy.ts).
  const controllerLevelAtLeast = predicate.match(/^controllerLevelAtLeast:(\d+)$/);
  if (controllerLevelAtLeast) {
    return ctx.state.players[ctx.controller].resourceArea.length >= Number(controllerLevelAtLeast[1]);
  }
  // GD02-003 Gundam Mk-II (Titans) — "【During Pair･Lv.3 or Lower Pilot】【Destroyed】You may
  // discard 1 Unit card. If you do, return the card paired with this Unit to your hand." Precisa
  // combinar 2 gates numa só predicate pra `condition2` (nível do Pilot que estava pareado +
  // a escolha nomeada "discard" não vazia): `buildQueueEntry` (abilityDispatch.ts) monta a
  // escolha de `discardNamed` sem olhar pro `condition` que a envolve (mesmo "prompt fantasma"
  // aceito em GD02-056), então usar só `chosenNonEmpty:discard` sozinho devolveria o Piloto à
  // mão mesmo com um Pilot Lv.4+ pareado (que nem deveria oferecer esta habilidade).
  const formerPairedPilotLevelAtMostAndChosenNonEmpty = predicate.match(
    /^formerPairedPilotLevelAtMostAndChosenNonEmpty:(\d+):(.+)$/,
  );
  if (formerPairedPilotLevelAtMostAndChosenNonEmpty) {
    const [, maxLevel, key] = formerPairedPilotLevelAtMostAndChosenNonEmpty;
    const pilotId = ctx.targets.formerPairedPilot?.[0];
    if (!pilotId) return false;
    const levelOk = (findCard(ctx.state, pilotId).def.level ?? 0) <= Number(maxLevel);
    const chosenOk = (ctx.targets[key] ?? []).length > 0;
    return levelOk && chosenOk;
  }
  // GD02-098 Quattro Bajeena (Pilot) — "If this is an (AEUG) Unit, ..." — trait IMPRESSO da Unit
  // pareada (mesma convenção de selfColorIs/selfLevelAtMost).
  const selfHasTrait = predicate.match(/^selfHasTrait:(.+)$/);
  if (selfHasTrait) {
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!selfUnit && hasTrait(selfUnit, selfHasTrait[1], ctx.state);
  }
  // W13a — GD06-092 "If this is a (Phantom Pain)/(Orb) Unit" (OR, vírgula; resolve pra Unit pareada num Piloto)
  const selfHasAnyTrait = predicate.match(/^selfHasAnyTrait:(.+)$/);
  if (selfHasAnyTrait) {
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!selfUnit && selfHasAnyTrait[1].split(",").some((t) => hasTrait(selfUnit, t, ctx.state));
  }
  // W13b — GD06-080 "If you have drawn with an effect during this turn" / GD06-102 "no enemy Units have attacked this turn":
  // lidos do `eventLog` do turno atual (a compra da Draw Phase não conta) — sem estado novo no jogo
  if (predicate === "controllerDrewByEffectThisTurn" || predicate === "noEnemyAttackedThisTurn") {
    const log = ctx.state.eventLog;
    let start = log.length;
    while (start > 0 && !(log[start - 1].type === "PHASE_CHANGE" && (log[start - 1] as { phase: string }).phase === "start")) start--;
    let phase = "start";
    for (let i = start; i < log.length; i++) {
      const e = log[i];
      if (e.type === "PHASE_CHANGE") phase = e.phase;
      else if (predicate === "controllerDrewByEffectThisTurn" && e.type === "DRAW_CARD" && e.from === "deck" && e.player === ctx.controller && phase !== "draw") return true;
      else if (predicate === "noEnemyAttackedThisTurn" && e.type === "ATTACK_DECLARED" && e.attackingPlayer !== ctx.controller) return false;
    }
    return predicate === "noEnemyAttackedThisTurn";
  }
  // W13b — GD06-070 "If you have paid a total of ③ or more for your Units' effects this turn"
  const paidForUnitEffects = predicate.match(/^controllerPaidForUnitEffectsThisTurnAtLeast:(\d+)$/);
  if (paidForUnitEffects) {
    const mark = ctx.state.players[ctx.controller].paidForUnitEffectsOnTurn;
    return !!mark && mark.turn === ctx.state.turnNumber && mark.amount >= Number(paidForUnitEffects[1]);
  }
  // W13b — GD06-125 "while you have a rested (AEUG) Unit in play"
  const controllerRestedUnitWithTrait = predicate.match(/^controllerRestedUnitWithTraitInPlay:(.+)$/);
  if (controllerRestedUnitWithTrait) {
    return ctx.state.players[ctx.controller].battleArea.some((u) => u.def.cardType === "UNIT" && u.rested && hasTrait(u, controllerRestedUnitWithTrait[1], ctx.state));
  }
  // W13a — GD06-129 "If you have any Shields in play" (escudos; a Base não conta)
  const controllerShieldCountAtLeast = predicate.match(/^controllerShieldCountAtLeast:(\d+)$/);
  if (controllerShieldCountAtLeast) return ctx.state.players[ctx.controller].shields.length >= Number(controllerShieldCountAtLeast[1]);
  // W13a — GD06-008 "If a friendly (Earth Federation) Base is in play"
  const controllerBaseWithTrait = predicate.match(/^controllerBaseWithTraitInPlay:(.+)$/);
  if (controllerBaseWithTrait) {
    return (ctx.state.players[ctx.controller].baseSection ?? []).some((b) => hasTrait(b, controllerBaseWithTrait[1], ctx.state));
  }
  // W13a — GD06-023 "If you increase a Link Unit's AP with this effect": o alvo escolhido é Link Unit
  const chosenIsLinkUnit = predicate.match(/^chosenIsLinkUnit:(.+)$/);
  if (chosenIsLinkUnit) {
    const id = ctx.targets[chosenIsLinkUnit[1]]?.[0];
    return !!id && isPairedLinkUnit(ctx.state, findCard(ctx.state, id));
  }
  // W13a — GD06-123 "you have a (Neo Zeon) Unit paired with a Pilot that is Lv.3 or lower in play"
  const unitTraitPairedPilotLevelAtMost = predicate.match(/^controllerUnitWithTraitPairedPilotLevelAtMost:(.+):(\d+)$/);
  if (unitTraitPairedPilotLevelAtMost) {
    const side = ctx.state.players[ctx.controller].battleArea;
    return side.some((u) => {
      if (u.def.cardType !== "UNIT" || !u.pairedPilotId || !hasTrait(u, unitTraitPairedPilotLevelAtMost[1], ctx.state)) return false;
      const pilot = side.find((p) => p.instanceId === u.pairedPilotId);
      return !!pilot && (effectivePilotDef(pilot).level ?? 0) <= Number(unitTraitPairedPilotLevelAtMost[2]);
    });
  }
  // W6 — ST09-003 "If there are 5 or more purple cards in your trash" (qualquer tipo de carta)
  const trashColorCount = predicate.match(/^controllerTrashColorCountAtLeast:(.+):(\d+)$/);
  if (trashColorCount) {
    return ctx.state.players[ctx.controller].trash.filter((c) => c.def.color === trashColorCount[1]).length >= Number(trashColorCount[2]);
  }
  // GD02-111 Decisive Last Resort — "Choose 6 purple Unit cards from your trash. Exile them...".
  // Checado ANTES da própria primitiva `firstNInTrash` rodar (mesma ordem cost->condition->actions
  // de controllerTrashCountAtLeast acima) — "if you do" == havia 6+ cartas elegíveis na lixeira.
  const controllerTrashUnitColorCountAtLeast = predicate.match(/^controllerTrashUnitColorCountAtLeast:(.+):(\d+)$/);
  if (controllerTrashUnitColorCountAtLeast) {
    const color = controllerTrashUnitColorCountAtLeast[1];
    const min = Number(controllerTrashUnitColorCountAtLeast[2]);
    const count = ctx.state.players[ctx.controller].trash.filter(
      (c) => c.def.cardType === "UNIT" && c.def.color === color,
    ).length;
    return count >= min;
  }
  return false;
};

/** Uma Unit é "Link Unit" se tem Pilot pareado que satisfaz a link condition (mesma regra de `isLinkUnit` em effectSpec.ts / combat.ts). */
function isPairedLinkUnit(state: GameState, unit: CardInstance): boolean {
  if (!unit.pairedPilotId) return false;
  const pilot = findCard(state, unit.pairedPilotId);
  return satisfiesLinkCondition(effectivePilotDef(pilot), unit.def);
}

/**
 * Resolve "this Unit" quando a fonte pode ser a própria Unit OU um Pilot
 * pareado com ela (texto autorado no Pilot sempre fala da Unit pareada, não
 * do Pilot — mesma convenção de `level<=self`/`sourcePairedUnitIsLinkUnit`).
 * `undefined` se a fonte é Pilot sem Unit pareada agora.
 */
function resolveSelfUnit(state: GameState, sourceInstanceId: string): CardInstance | undefined {
  const source = findCard(state, sourceInstanceId);
  if (source.def.cardType === "UNIT") return source;
  return source.pairedUnitId ? findCard(state, source.pairedUnitId) : undefined;
}

/** HP restante de verdade — HP efetivo (com buff/`During Pair`) menos o dano acumulado. Mesmo cálculo de `CardInspectorPanel`. */
function remainingHp(card: CardInstance, state: GameState): number {
  return Math.max(0, effectiveHp(card, state) - card.damage);
}

/**
 * `TargetFilterResolver` canônico (V0, docs/25) — mesmo espírito do
 * `defaultPredicateResolver` acima, só que resolvido POR CANDIDATO em vez de
 * pelo `EffectContext` inteiro. 3 famílias em uso hoje pelas cartas reais de
 * ST01/ST02 — `hp<=N` (Guntank/Amuro Ray/Siege Ploy), `level<=N` (Aerial
 * Score Six) e `rested` (Thoroughly Damaged, Suletta Mercury). Novo filtro
 * (carta futura) entra aqui, nunca como um hack local na UI.
 */
export const defaultTargetFilterResolver: TargetFilterResolver = (filter, candidate, ctx) => {
  // W2c — "… If <condição>, choose … instead" (GD03-109/114): `cond(<predicado>|<filtro se sim>|<filtro se não>)`.
  // Avaliado ANTES da composição por ";" (os ramos podem ter ";"). Filtro vazio = qualquer candidato.
  const conditional = filter.match(/^cond\(([^|]+)\|([^|]*)\|([^|]*)\)$/);
  if (conditional) {
    const source = ctx.sourceInstanceId ? findCard(ctx.state, ctx.sourceInstanceId) : undefined;
    const holds =
      !!source &&
      defaultPredicateResolver(conditional[1], {
        state: ctx.state,
        controller: source.owner,
        sourceInstanceId: source.instanceId,
        turnNumber: ctx.state.turnNumber,
        targets: ctx.targets ?? {},
      });
    const branch = holds ? conditional[2] : conditional[3];
    return branch === "" || defaultTargetFilterResolver(branch, candidate, ctx);
  }
  // Composição E lógico entre 2+ filtros simples (ex.: GD01-049 Blitz Gundam —
  // "1 of your (ZAFT) Units with 5 or more AP" -> "trait:ZAFT;ap>=5"). Cada
  // cláusula usa as MESMAS regras abaixo — nenhum operador novo, só "todas
  // as cláusulas precisam passar".
  if (filter.includes(";")) {
    return filter.split(";").every((clause) => defaultTargetFilterResolver(clause, candidate, ctx));
  }

  const hpAtMost = filter.match(/^hp<=(\d+)$/);
  if (hpAtMost) return remainingHp(candidate, ctx.state) <= Number(hpAtMost[1]);

  // GD01-122 Covert Operative — "Choose 1 enemy Unit with 2 or less HP... If you have a
  // Link Unit in play, choose 1 enemy Unit with 4 or less HP instead." Lote 5 (docs/debates
  // 2026-09-13): o LIMITE do filtro muda por condição de board — precisa de sourceInstanceId
  // (dono do efeito) pra checar se O CONTROLLER tem Link Unit em campo agora.
  const hpAtMostConditionalLink = filter.match(/^hp<=conditionalLinkUnit:(\d+):(\d+)$/);
  if (hpAtMostConditionalLink) {
    if (!ctx.sourceInstanceId) return false;
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    const controllerHasLinkUnit = ctx.state.players[source.owner].battleArea.some(
      (u) => u.def.cardType === "UNIT" && isPairedLinkUnit(ctx.state, u),
    );
    const threshold = Number(hpAtMostConditionalLink[controllerHasLinkUnit ? 2 : 1]);
    return remainingHp(candidate, ctx.state) <= threshold;
  }

  const levelAtMost = filter.match(/^level<=(\d+)$/);
  if (levelAtMost) return (candidate.def.level ?? 0) <= Number(levelAtMost[1]);

  // ST04-006 Aegis Gundam — "enemy Unit that is Lv.5 or higher".
  const levelAtLeast = filter.match(/^level>=(\d+)$/);
  if (levelAtLeast) return (candidate.def.level ?? 0) >= Number(levelAtLeast[1]);

  // ST03-015 Rewloola — "enemy Unit with 5 or less AP".
  const apAtMost = filter.match(/^ap<=(\d+)$/);
  if (apAtMost) return effectiveAp(candidate, ctx.state) <= Number(apAtMost[1]);

  // ST04-015 Archangel — "friendly Unit with <Blocker>". `hasKeyword` (não só
  // `effectKeywords ?? []`/`keywordGrants`) também enxerga concessão via
  // `staticAbilities` (ex. Sinanju 【During Pair】<High-Maneuver>) — achado ao
  // fechar deferred.ts ST03-001/GD01-001 (docs/47).
  const hasKw = filter.match(/^hasKeyword:(.+)$/);
  if (hasKw) return hasKeyword(candidate, hasKw[1], ctx.state);

  // GD01-049 Blitz Gundam — "1 of your (ZAFT) Units with 5 or more AP" (trait, sempre em composição com outro filtro via ";").
  const traitMatch = filter.match(/^trait:(.+)$/);
  if (traitMatch) return hasTrait(candidate, traitMatch[1], ctx.state);

  // GD03-021 Gundam Deathscythe Hell — "1 of your (Operation Meteor)/(G Team) Units" (OR, vírgula).
  const anyTraitMatch = filter.match(/^anyTrait:(.+)$/);
  if (anyTraitMatch) {
    const traits = anyTraitMatch[1].split(",");
    return traits.some((t) => hasTrait(candidate, t, ctx.state));
  }
  // W5 — GD04-021 "one of your Units with \"Gundam Lfrith\" in its card name"
  const nameContains = filter.match(/^nameContains:(.+)$/);
  if (nameContains) return candidate.def.nameEn.includes(nameContains[1]);
  // W5 — GD04-033 "When this Unit or …": o candidato é a própria fonte
  if (filter === "isSelf") return candidate.instanceId === ctx.sourceInstanceId;

  // GD01-049 Blitz Gundam — companion do filtro de trait acima.
  const apAtLeast = filter.match(/^ap>=(\d+)$/);
  if (apAtLeast) return effectiveAp(candidate, ctx.state) >= Number(apAtLeast[1]);

  if (filter === "rested") return candidate.rested;

  // GD01-103/112 — "1/2 active friendly/enemy Unit(s)" (o oposto de "rested").
  if (filter === "active") return !candidate.rested;

  // ST05-001 Gundam Barbatos 4th Form — 【Deploy】"Choose 1 of your OTHER Units."
  // Exclui a própria fonte do pool de `friendlyUnit` (que por padrão a inclui).
  if (filter === "notSelf") return ctx.sourceInstanceId ? candidate.instanceId !== ctx.sourceInstanceId : true;
  // GD02-089 Lalah Sune (Pilot) — "Choose 1 of your OTHER (Zeon) Link Units": exclui a Unit da fonte
  // (a pareada, quando a fonte é Pilot) — `notSelf` compararia com o próprio Pilot.
  if (filter === "notSelfUnit") {
    if (!ctx.sourceInstanceId) return true;
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !selfUnit || candidate.instanceId !== selfUnit.instanceId;
  }

  // GD01-066 Justice Gundam — "Choose 1 of your (Triple Ship Alliance) Unit TOKENS."
  // Sempre em composição com `trait:X` via ";" (o texto nunca restringe só por token).
  if (filter === "isToken") return candidate.def.isToken === true;

  // ST05-015 Isaribi — 【Activate･Main】"Choose 1 of your damaged Units."
  if (filter === "damaged") return candidate.damage > 0;

  // GD01-101 Deep Devotion — "1 friendly Link Unit".
  if (filter === "linkUnit") return isPairedLinkUnit(ctx.state, candidate);

  // W7 — GD05-112 "(MF) Units without <Breach>": `not(<filtro>)`
  const notFilter = filter.match(/^not\((.+)\)$/);
  if (notFilter) return !defaultTargetFilterResolver(notFilter[1], candidate, ctx);
  // W4 — GD04-063 "that is Lv.1 or lower or has 1 or less AP": `or(<filtro>|<filtro>)`
  const orFilter = filter.match(/^or\(([^|]+)\|([^|]+)\)$/);
  if (orFilter) return defaultTargetFilterResolver(orFilter[1], candidate, ctx) || defaultTargetFilterResolver(orFilter[2], candidate, ctx);
  // W4 — GD04-091 "1 undamaged enemy Unit"
  if (filter === "undamaged") return candidate.damage === 0;
  // GD07-055 — "1 enemy Unit with 2 or more damage" (contadores de dano, não o HP que sobra)
  const damageAtLeast = filter.match(/^damage>=(\d+)$/);
  if (damageAtLeast) return candidate.damage >= Number(damageAtLeast[1]);
  // W7 (C10) — GD05-049 "each choose 1 of their non-battling Units" (fora do combate atual)
  if (filter === "notBattling") {
    const combat = ctx.state.combat;
    if (!combat) return true;
    return combat.attackerId !== candidate.instanceId && (combat.currentTarget === "player" || combat.currentTarget.unitId !== candidate.instanceId);
  }
  // W2c — GD03-073 "1 enemy Unit battling this Unit" (a fonte é um dos 2 lados do combate atual)
  if (filter === "battlingSelf") {
    const combat = ctx.state.combat;
    if (!combat || !ctx.sourceInstanceId) return false;
    const self = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    if (!self) return false;
    const target = combat.currentTarget;
    if (combat.attackerId === self.instanceId) return target !== "player" && target.unitId === candidate.instanceId;
    return target !== "player" && target.unitId === self.instanceId && combat.attackerId === candidate.instanceId;
  }
  // W2c — GD03-102 "1 of your … Units battling an enemy Unit"
  // W11 — EB01-033 "1 other Unit that is being attacked"
  if (filter === "beingAttacked") {
    const target = ctx.state.combat?.currentTarget;
    return !!target && target !== "player" && target.unitId === candidate.instanceId;
  }
  if (filter === "battlingUnit") {
    const combat = ctx.state.combat;
    if (!combat || combat.currentTarget === "player") return false;
    return combat.attackerId === candidate.instanceId || combat.currentTarget.unitId === candidate.instanceId;
  }
  // W2c — GD03-110 "an enemy Unit" com Piloto pareado
  if (filter === "paired") return !!candidate.pairedPilotId;

  // GD03-115 — "1 friendly Unit paired with an (X-Rounder) Pilot".
  // W5 (C6) — GD04-020/085 "a (X) Command card using an EX Resource" (o Command do evento)
  if (filter === "paidWithEx") return candidate.paidWithExOnTurn === ctx.state.turnNumber;
  // W4 — GD04-004 "pair a Pilot with one of your blue Units": o candidato é o Piloto, a cor é da Unit
  // W7 — GD05-127 "When a friendly (Phantom Pain) Unit links": o Piloto do evento pareou e formou Link com Unit do trait
  const pairedUnitLinkWithTrait = filter.match(/^pairedUnitLinkWithTrait:(.+)$/);
  if (pairedUnitLinkWithTrait) {
    if (!candidate.pairedUnitId) return false;
    const unit = findCard(ctx.state, candidate.pairedUnitId);
    return hasTrait(unit, pairedUnitLinkWithTrait[1], ctx.state) && isPairedLinkUnit(ctx.state, unit);
  }
  const pairedUnitColor = filter.match(/^pairedUnitColor:(.+)$/);
  if (pairedUnitColor) {
    return !!candidate.pairedUnitId && findCard(ctx.state, candidate.pairedUnitId).def.color === pairedUnitColor[1];
  }
  const pairedPilotTrait = filter.match(/^pairedPilotTrait:(.+)$/);
  if (pairedPilotTrait) {
    const pilot = candidate.pairedPilotId ? findCard(ctx.state, candidate.pairedPilotId) : undefined;
    return !!pilot && (effectivePilotDef(pilot).traits ?? []).includes(pairedPilotTrait[1]);
  }

  // W7 — GD05-002 "1 enemy Unit with the lowest Lv." (Lv. impresso; empate: qualquer uma das menores)
  if (filter === "lowestLevel") {
    const side = ctx.state.players[candidate.owner].battleArea.filter((c) => c.def.cardType === "UNIT");
    return (candidate.def.level ?? 0) === Math.min(...side.map((c) => c.def.level ?? 0));
  }

  // GD03-049 — "1 enemy Unit with the lowest HP" (HP restante; empate: qualquer uma das menores)
  if (filter === "lowestHp") {
    const side = ctx.state.players[candidate.owner].battleArea.filter((c) => c.def.cardType === "UNIT");
    const min = Math.min(...side.map((c) => remainingHp(c, ctx.state)));
    return remainingHp(candidate, ctx.state) === min;
  }

  // GD03-075 Super Gundam — "1 enemy Unit with no paired Pilot".
  if (filter === "unpaired") return !candidate.pairedPilotId;

  // GD01-093 Marida Cruz — "enemy Unit whose Lv. is equal to or lower than THIS Unit"
  // (relativo à própria fonte, não um número literal — precisa de `ctx.sourceInstanceId`).
  // A ability é autorada no PILOT ("During Link"), mas "this Unit" no texto é a Unit
  // PAREADA (quem ataca de verdade) — se a fonte já é Unit, usa ela mesma.
  // GD03-002 The-O — "whose Lv. is equal to or lower than that Unit" (a Unit do gatilho reativo, W2a).
  if (filter === "level<=reactionSubject") {
    const subjectId = ctx.targets?.reactionSubject?.[0];
    if (!subjectId) return false;
    return (candidate.def.level ?? 0) <= (findCard(ctx.state, subjectId).def.level ?? 0);
  }

  // W8.5 — GD03-099 (【Destroyed】 do Piloto): "equal to or lower than this Unit" = a Unit com que estava pareado (FAQ Q243)
  if (filter === "level<=formerPairedUnit") {
    const unitId = ctx.targets?.formerPairedUnit?.[0];
    if (!unitId) return false;
    return (candidate.def.level ?? 0) <= (findCard(ctx.state, unitId).def.level ?? 0);
  }

  // W7 (C9) — GD03-113 "…whose Lv. is equal to or lower than the Unit rested with this ability" (alvo do passo anterior)
  if (filter === "level<=previousTarget") {
    const previousId = ctx.targets?.previousTarget?.[0];
    if (!previousId) return false;
    return (candidate.def.level ?? 0) <= (findCard(ctx.state, previousId).def.level ?? 0);
  }

  if (filter === "level<=self") {
    if (!ctx.sourceInstanceId) return false;
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    if (!selfUnit) return false;
    return (candidate.def.level ?? 0) <= (selfUnit.def.level ?? 0);
  }

  // GD01-069 Strike Rouge — "1 of your rested white Units with <Blocker>" (cor impressa da carta, não trait).
  const colorMatch = filter.match(/^color:(.+)$/);
  if (colorMatch) return candidate.def.color === colorMatch[1];

  // ST06-007 Ortega's Rick Dom — "Choose 1 of your other (Clan) Units" (exclui a própria fonte).
  if (filter === "isNotSelf") {
    return ctx.sourceInstanceId !== undefined && candidate.instanceId !== ctx.sourceInstanceId;
  }

  // ST08-001 Xi Gundam — "Choose 1 enemy Unit with the highest Lv."
  if (filter === "highestLevel") {
    const enemyUnits = ctx.state.players[candidate.owner].battleArea.filter((u) => u.def.cardType === "UNIT");
    const maxLevel = Math.max(...enemyUnits.map((u) => u.def.level ?? 0), 0);
    return (candidate.def.level ?? 0) === maxLevel;
  }

  // GD02-118 Heart Set on Revenge — "enemy Unit ... battling a friendly Unit with <Blocker>".
  // O candidato precisa ser um dos 2 lados do combate ATUAL, com o outro lado sendo uma Unit
  // AMIGA (do controller do efeito) com a keyword dada (mesmo padrão de excludeInstanceId de
  // `battlingEnemyLevelAtMost`, só que aqui o candidato JÁ É "quem eu sou" — a fonte do olhar).
  // W8 — GD05-119 "enemy Unit that is battling one of your Units that is Lv.5 or higher"
  const battlingFriendlyLevelAtLeast = filter.match(/^battlingFriendlyLevelAtLeast:(\d+)$/);
  if (battlingFriendlyLevelAtLeast) {
    const combat = ctx.state.combat;
    if (!combat || combat.currentTarget === "player" || !ctx.sourceInstanceId) return false;
    let opposingId: string | undefined;
    if (combat.attackerId === candidate.instanceId) opposingId = combat.currentTarget.unitId;
    else if (combat.currentTarget.unitId === candidate.instanceId) opposingId = combat.attackerId;
    if (!opposingId) return false;
    const opposing = findCard(ctx.state, opposingId);
    return opposing.owner === findCard(ctx.state, ctx.sourceInstanceId).owner && (opposing.def.level ?? 0) >= Number(battlingFriendlyLevelAtLeast[1]);
  }
  // W13a — GD06-112 "1 enemy Unit battling a friendly (AEUG) Unit"
  const battlingFriendlyHasTrait = filter.match(/^battlingFriendlyHasTrait:(.+)$/);
  if (battlingFriendlyHasTrait) {
    const combat = ctx.state.combat;
    if (!combat || combat.currentTarget === "player" || !ctx.sourceInstanceId) return false;
    let opposingId: string | undefined;
    if (combat.attackerId === candidate.instanceId) opposingId = combat.currentTarget.unitId;
    else if (combat.currentTarget.unitId === candidate.instanceId) opposingId = combat.attackerId;
    if (!opposingId) return false;
    const opposing = findCard(ctx.state, opposingId);
    return opposing.owner === findCard(ctx.state, ctx.sourceInstanceId).owner && hasTrait(opposing, battlingFriendlyHasTrait[1], ctx.state);
  }
  // W13a — GD06-092 "1 enemy Unit whose AP is equal to or less than this Unit" (num Piloto, a Unit pareada)
  if (filter === "ap<=selfUnit") {
    if (!ctx.sourceInstanceId) return false;
    const selfUnit = resolveSelfUnit(ctx.state, ctx.sourceInstanceId);
    return !!selfUnit && effectiveAp(candidate, ctx.state) <= effectiveAp(selfUnit, ctx.state);
  }
  // W14a — GD07-111 "Choose 1 of your Units battling an enemy Unit with <Blocker>": o candidato (amigo) batalha um inimigo com a keyword
  const battlingEnemyHasKeyword = filter.match(/^battlingEnemyHasKeyword:(.+)$/);
  if (battlingEnemyHasKeyword) {
    const combat = ctx.state.combat;
    if (!combat || combat.currentTarget === "player") return false;
    const targetId = combat.currentTarget.unitId;
    const opposingId = combat.attackerId === candidate.instanceId ? targetId : targetId === candidate.instanceId ? combat.attackerId : undefined;
    if (!opposingId) return false;
    const opposing = findCard(ctx.state, opposingId);
    return opposing.owner !== candidate.owner && opposing.zone === "battleArea" && hasKeyword(opposing, battlingEnemyHasKeyword[1], ctx.state);
  }
  const battlingFriendlyHasKeyword = filter.match(/^battlingFriendlyHasKeyword:(.+)$/);
  if (battlingFriendlyHasKeyword) {
    if (!ctx.sourceInstanceId) return false;
    const combat = ctx.state.combat;
    if (!combat) return false;
    let opposingId: string | undefined;
    if (combat.attackerId === candidate.instanceId && combat.currentTarget !== "player") opposingId = combat.currentTarget.unitId;
    else if (combat.currentTarget !== "player" && combat.currentTarget.unitId === candidate.instanceId) opposingId = combat.attackerId;
    if (!opposingId) return false;
    const controller = findCard(ctx.state, ctx.sourceInstanceId).owner;
    const opposing = findCard(ctx.state, opposingId);
    return opposing.owner === controller && hasKeyword(opposing, battlingFriendlyHasKeyword[1], ctx.state);
  }

  return false;
};
