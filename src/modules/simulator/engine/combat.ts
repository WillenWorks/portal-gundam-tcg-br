import type { AttackTarget, CardDef, CardInstance, CombatTrigger, GameEvent, GameState, PendingCombatReaction, PendingCombatTriggerChoice, PlayerId } from "./types";
import {
  effectiveAp,
  effectiveHp,
  effectivePilotDef,
  hasKeyword,
  isBoardConditionMet,
  isStaticAbilityActive,
  isUnconditionalAttackRelax,
  keywordValue,
  otherPlayer,
  pairedPilotFollowEvents,
  satisfiesLinkCondition,
  specPairGateOpen,
  hasTrait,
} from "./types";
import { applyEvent, applyEvents, findCard } from "./events";
import { battleDamageVictim, incomingDamage } from "./damageLayer";
import { matchesCardDefFilter } from "./effectSpec";
import { selfHealReactionEvents } from "./keywords";
import { shieldAreaEffectReduction } from "./shieldArea";

/**
 * Sequência de combate (Comprehensive Rules seção 8, ver docs/18 "Estrutura
 * de turno" → "Sequência de combate"). Cada Attack Step é conduzido passo a
 * passo, expondo uma função por decisão, pra dar pra dirigir tanto de teste
 * quanto de UI (nenhuma das duas decide "sozinha" o que acontece).
 */

function requireCombat(state: GameState) {
  if (!state.combat) throw new Error("Nenhum combate em andamento");
  return state.combat;
}

// ---------------------------------------------------------------------------
// 1. Attack Step
// ---------------------------------------------------------------------------

/**
 * Por que `attacker` NÃO pode declarar ataque agora (independente do alvo), ou
 * `null` se pode. Extraído de `declareAttack` (mesmas regras, mesmas mensagens)
 * pra que avaliadores de bot saibam "quem ainda ataca neste turno" sem duplicar
 * a regra.
 */
export function attackIneligibilityReason(state: GameState, attacker: CardInstance): string | null {
  if (attacker.zone !== "battleArea") return "Só Units na Battle Area podem atacar";
  if (attacker.owner !== state.activePlayer) return "Só o jogador ativo pode declarar ataque";
  if (attacker.rested) return "Unit rested não pode atacar";
  if (attacker.cannotAttackUntilTurn === state.turnNumber) {
    // ST04-015 Archangel 【Activate･Main】 — "It can't attack during this turn."
    return `${attacker.def.code}: esta Unit não pode atacar neste turno`;
  }
  if (state.phase !== "main") return "Ataque só pode ser declarado na Main Phase";
  // W12 — T-029 Bit / Funnel "This Unit can't … attack."
  if (attacker.def.cannotAttack) return `${attacker.def.code}: esta Unit não pode atacar`;
  // W2b (C4) — GD03-081: só ataca no turno em que uma Unit sua com o trait entrou em jogo.
  // Aproximação: conta as Units com o trait que ESTÃO em jogo e entraram neste turno.
  const restriction = attacker.def.attackRestriction;
  if (restriction?.requiresTrashCountAtLeast !== undefined && state.players[attacker.owner].trash.length < restriction.requiresTrashCountAtLeast) {
    return `${attacker.def.code}: esta Unit não pode atacar com ${restriction.requiresTrashCountAtLeast - 1} ou menos cartas no trash`;
  }
  if (restriction?.requiresFriendlyUnitWithAnyTraitDeployedThisTurn) {
    const traits = restriction.requiresFriendlyUnitWithAnyTraitDeployedThisTurn;
    const deployedThisTurn = state.players[attacker.owner].battleArea.some(
      (c) =>
        c.def.cardType === "UNIT" &&
        c.enteredZoneOnTurn === state.turnNumber &&
        traits.some((t) => hasTrait(c, t, state)),
    );
    if (!deployedThisTurn) return `${attacker.def.code}: esta Unit só pode atacar num turno em que uma Unit (${traits.join("/")}) sua entrou em jogo`;
  }
  if (state.combat) return "Já existe um combate em andamento";
  if (attacker.enteredZoneOnTurn === state.turnNumber) {
    // Comprehensive Rules 3-2-4: Unit recém-deployada não pode atacar no turno em
    // que entrou em campo — exceto se virou Link Unit ao ser pareada (3-2-6-3), ou
    // se um efeito concedeu a exceção explicitamente (GD01-066 Justice Gundam —
    // "Choose 1 of your Unit tokens. It may attack on the turn it is deployed.",
    // keyword sintética via `grantKeyword`, docs/47 Fase 3).
    const pilot = attacker.pairedPilotId ? findCard(state, attacker.pairedPilotId) : undefined;
    const isLinkUnit = pilot ? satisfiesLinkCondition(effectivePilotDef(pilot), attacker.def) : false;
    const hasDeployTurnGrant = hasKeyword(attacker, "AttackOnDeployTurn", state);
    // W8 — GD05-030/048/078: pode atacar no turno do deploy, mas só Unit inimiga descansada (`attackTargetError`)
    const vsRestedOnly = !!attacker.def.attackOnDeployTurnVsRestedUnit;
    if (!isLinkUnit && !hasDeployTurnGrant && !vsRestedOnly) {
      return "Unit recém-deployada não pode atacar no turno em que entrou em campo (Comprehensive Rules 3-2-4), exceto se for Link Unit (3-2-6-3) ou tiver a exceção concedida por efeito";
    }
  }
  return null;
}

/**
 * Motivo pelo qual `attacker` NÃO pode mirar `target` agora, ou `null` se pode — as regras de
 * ALVO do ataque (não pode mirar o jogador, provocação, Unit ativa só com relaxamento). Única fonte
 * de verdade: `declareAttack` lança com esta mensagem e a UI usa pra iluminar só alvos legais.
 */
/** keyword effects impressas no jogo (GD04-051 "with a keyword effect") */
const KEYWORD_EFFECTS = ["Repair", "Breach", "Support", "Blocker", "First Strike", "High-Maneuver", "Suppression"];

/** W12 — a Unit não pode ser escolhida como alvo de ataque agora (ST11-001 estático, ST11-014 concedido no turno) */
export function cannotBeChosenAsAttackTarget(state: GameState, unit: CardInstance): boolean {
  if (unit.cannotBeAttackTargetUntilTurn === state.turnNumber) return true;
  const rule = unit.def.cannotBeAttackTarget;
  if (!rule || !isStaticAbilityActive(state, unit, rule.condition)) return false;
  return !rule.boardCondition || isBoardConditionMet(state, unit.owner, rule.boardCondition, unit.instanceId);
}

export function attackTargetError(state: GameState, attacker: CardInstance, target: AttackTarget): string | null {
  const defendingPlayer = otherPlayer(state.activePlayer);
  if (target === "player") {
    // ex.: ST01-009 Zowort — "This Unit can't choose the enemy player as its attack target." (docs/18, lacuna #6)
    // GD02-069 Zeta Gundam — mesma restrição, mas TEMPORÁRIA ("during this turn") — concedida via
    // grantKeyword sintético "CannotTargetPlayer" em vez de attackTargetRules (fixo na CardDef).
    if (attacker.def.attackTargetRules?.cannotTargetPlayer || hasKeyword(attacker, "CannotTargetPlayer", state)) {
      return `${attacker.def.code}: esta Unit não pode escolher o jogador inimigo como alvo de ataque`;
    }
  }
  // W8 — GD05-030/048/078: no turno do deploy (sem Link nem concessão) o alvo tem de ser Unit inimiga descansada
  if (attacker.def.attackOnDeployTurnVsRestedUnit && attacker.enteredZoneOnTurn === state.turnNumber) {
    const pilot = attacker.pairedPilotId ? findCard(state, attacker.pairedPilotId) : undefined;
    const isLinkUnit = pilot ? satisfiesLinkCondition(effectivePilotDef(pilot), attacker.def) : false;
    const restedUnit = typeof target === "object" && findCard(state, target.unitId).rested;
    if (!isLinkUnit && !hasKeyword(attacker, "AttackOnDeployTurn", state) && !restedUnit) {
      return `${attacker.def.code}: no turno em que entrou, só pode atacar Unit inimiga descansada`;
    }
  }
  // W2b (C4) — provocação: com alguma Unit inimiga "provocando", o ataque tem que mirar uma delas
  const forced = forcedAttackTargets(state, defendingPlayer, attacker);
  if (forced.length > 0 && (typeof target !== "object" || !forced.includes(target.unitId))) {
    return "Uma Unit inimiga obriga este ataque a mirar nela (\"choose this rested Unit as their attack target if possible\")";
  }
  if (typeof target === "object") {
    const targetUnit = findCard(state, target.unitId);
    if (targetUnit.owner !== defendingPlayer || targetUnit.zone !== "battleArea") {
      return "Alvo precisa ser uma Unit inimiga na Battle Area";
    }
    // W12 — ST11-001 (estático) / ST11-014 (este turno): "enemy Units can't choose this Unit as their attack target"
    if (cannotBeChosenAsAttackTarget(state, targetUnit)) {
      return `${targetUnit.def.code}: Units inimigas não podem escolher esta Unit como alvo de ataque`;
    }
    if (targetUnit.rested) {
      // sempre legal
    } else {
      // relaxamento explícito: ex. ST02-001 Wing Gundam pode escolher Unit inimiga
      // ACTIVE (não só rested), desde que seja Lv. igual ou menor ao concedido
      // (docs/18, lacuna #6, direção oposta de Zowort acima). Além do campo
      // estático `attackTargetRules`, vale também a concessão temporária de
      // ST04-011 Athrun Zala 【When Linked】 (`attackTargetRelaxUntilTurn`, só no
      // turno em que foi concedida).
      const staticRule = attacker.def.attackTargetRules?.mayTargetActiveEnemyUnit;
      const staticRuleOn = !!staticRule && (staticRule.requiresSelfApAtLeast === undefined || effectiveAp(attacker, state) >= staticRule.requiresSelfApAtLeast);
      const staticRelaxLevel = staticRuleOn ? staticRule.maxLevel : -1;
      // GD01-043/GD01-110 — a concessão temporária também pode vir por AP em
      // vez de nível ("... com 4 ou menos AP" em vez de "Lv.X ou menor");
      // `grantAttackTargetRelax` guarda qual dos dois critérios foi concedido.
      const granted =
        attacker.attackTargetRelaxUntilTurn?.turn === state.turnNumber ? attacker.attackTargetRelaxUntilTurn : undefined;
      const grantedRelaxLevel = granted?.maxLevel ?? -1;
      const relaxMaxLevel = Math.max(staticRelaxLevel, grantedRelaxLevel);
      const allowedByLevel = relaxMaxLevel >= 0 && (targetUnit.def.level ?? 0) <= relaxMaxLevel;
      const allowedByAp = granted?.maxAp !== undefined && effectiveAp(targetUnit, state) <= granted.maxAp;
      // W2b — GD03-035 (AP <= o desta Unit) / GD03-105 (inimiga sem Piloto pareado)
      const allowedBySelfAp = !!granted?.apAtMostSelf && effectiveAp(targetUnit, state) <= effectiveAp(attacker, state);
      const allowedBySelfLevel = !!granted?.levelAtMostSelf && (targetUnit.def.level ?? 0) <= (attacker.def.level ?? 0);
      const allowedUnpaired = !!granted?.unpairedOnly && !targetUnit.pairedPilotId;
      // W4 — GD04-045 "a damaged active enemy Unit"
      const allowedDamaged = !!granted?.damagedOnly && targetUnit.damage > 0;
      // W11 — EB01-066 "an active enemy Unit with <Blocker>"
      const allowedGrantedKeyword = !!granted?.keyword && hasKeyword(targetUnit, granted.keyword, state);
      // GD03-021/EB01-080 "may choose an active enemy Unit" sem nenhum critério — antes nada liberava
      const allowedUnconditional = !!granted && isUnconditionalAttackRelax(granted);
      // W5 — GD04-051 "an active enemy Unit with a keyword effect" (Piloto com trait + trash N+)
      const kwRule = attacker.def.attackTargetRules?.mayTargetActiveEnemyWithKeyword;
      const kwPilot = attacker.pairedPilotId ? findCard(state, attacker.pairedPilotId) : undefined;
      const allowedKeyword =
        !!kwRule &&
        !!kwPilot &&
        (!kwRule.pairedPilotTrait || (effectivePilotDef(kwPilot).traits ?? []).includes(kwRule.pairedPilotTrait)) &&
        (kwRule.trashAtLeast === undefined || state.players[attacker.owner].trash.length >= kwRule.trashAtLeast) &&
        KEYWORD_EFFECTS.some((k) => hasKeyword(targetUnit, k, state));
      const allowed =
        allowedByLevel ||
        allowedByAp ||
        allowedBySelfAp ||
        allowedBySelfLevel ||
        allowedUnpaired ||
        allowedDamaged ||
        allowedKeyword ||
        allowedGrantedKeyword ||
        allowedUnconditional;
      if (!allowed) {
        return "Só é possível declarar ataque contra Unit inimiga rested (exceto keyword que relaxe essa regra)";
      }
    }
  }
  return null;
}

export function declareAttack(state: GameState, attackerId: string, target: AttackTarget): GameState {
  const attacker = findCard(state, attackerId);
  const ineligible = attackIneligibilityReason(state, attacker);
  if (ineligible) throw new Error(ineligible);

  const defendingPlayer = otherPlayer(state.activePlayer);
  const targetError = attackTargetError(state, attacker, target);
  if (targetError) throw new Error(targetError);

  const events: GameEvent[] = [
    { type: "REST_CARD", instanceId: attackerId },
    {
      type: "ATTACK_DECLARED",
      attackerId,
      attackingPlayer: state.activePlayer,
      defendingPlayer,
      target,
    },
  ];
  return applyEvents(state, events);
}

/**
 * Fecha o Attack Step e entra no Block Step. Ponto de extensão futuro pra
 * efeitos 【Attack】 bespoke (autoria carta a carta, fora de escopo da Fase 1
 * ainda) — hoje só troca a fase do combate.
 */
export function proceedToBlockStep(state: GameState): GameState {
  const combat = requireCombat(state);
  if (combat.step !== "attack") throw new Error("Não é o Attack Step");
  if (battleParticipantGone(state)) return endBattleEarly(state); // 8-2-4
  return applyEvent(state, { type: "COMBAT_STEP_CHANGE", step: "block" });
}

function inBattleArea(state: GameState, instanceId: string): boolean {
  return state.players.A.battleArea.some((c) => c.instanceId === instanceId) || state.players.B.battleArea.some((c) => c.instanceId === instanceId);
}

/**
 * Regras 8-2-4 / 8-3-5 / 8-4-2: no fim do Attack, Block e Action Step, se o atacante ou a Unit alvo do ataque (a do
 * <Blocker>, depois do bloqueio) foi destruída ou saiu da Battle Area, a batalha vai direto ao Battle End Step.
 */
export function battleParticipantGone(state: GameState): boolean {
  const combat = state.combat;
  if (!combat || combat.damageOnly) return false;
  if (!inBattleArea(state, combat.attackerId)) return true;
  const target = combat.currentTarget;
  return target !== "player" && !inBattleArea(state, target.unitId);
}

/** 8-3-5 depois de reações ao bloqueio: se uma delas tirou atacante ou bloqueador, não há Action Step */
export function endBattleIfParticipantGone(state: GameState): GameState {
  if (state.combat?.step !== "action" || state.pendingDecision.A || state.pendingDecision.B) return state;
  return battleParticipantGone(state) ? endBattleEarly(state) : state;
}

function endBattleEarly(state: GameState): GameState {
  return resolveBattleEndStep(applyEvent(state, { type: "COMBAT_STEP_CHANGE", step: "damage" }));
}

// ---------------------------------------------------------------------------
// 2. Block Step
// ---------------------------------------------------------------------------

/** <High-Maneuver>: "opponent can't activate Blocker while this Unit attacks" */
export function canActivateBlocker(state: GameState): boolean {
  const combat = requireCombat(state);
  const attacker = findCard(state, combat.attackerId);
  return !hasKeyword(attacker, "High-Maneuver", state);
}

export function activateBlocker(state: GameState, blockerId: string): GameState {
  const combat = requireCombat(state);
  if (combat.step !== "block") {
    throw new Error("Só é possível ativar <Blocker> durante o Block Step");
  }
  if (!canActivateBlocker(state)) {
    throw new Error("<High-Maneuver>: bloqueio não pode ser ativado contra esta Unit");
  }
  const blocker = findCard(state, blockerId);
  if (blocker.owner !== combat.defendingPlayer) throw new Error("Blocker precisa pertencer a quem está defendendo");
  if (blocker.zone !== "battleArea") throw new Error("Blocker precisa estar na Battle Area");
  if (blocker.rested) throw new Error("Blocker precisa estar active pra ser ativado");
  if (!hasKeyword(blocker, "Blocker", state)) throw new Error("Essa Unit não tem <Blocker>");
  // W7 — GD05-127 "It can't activate <Blocker> during this turn" (restrição concedida, como `CannotTargetPlayer`)
  if (hasKeyword(blocker, "CannotActivateBlocker", state)) throw new Error("Essa Unit não pode ativar <Blocker> neste turno");
  if (damagedBlockerBarred(state, blocker)) throw new Error("Units danificadas não podem ativar <Blocker> contra esta Unit");

  const events: GameEvent[] = [
    { type: "REST_CARD", instanceId: blockerId },
    { type: "BLOCK_DECLARED", blockerId, newTarget: { unitId: blockerId } },
    { type: "COMBAT_STEP_CHANGE", step: "action" },
  ];
  return applyEvents(state, events);
}

/**
 * W14a — GD07-039 00 Gundam 【When Linked】 concede às suas (CB) Units, no turno: "■Damaged enemy Units can't activate
 * <Blocker> while this Unit is attacking." (keyword sintética `DamagedCannotBlock` no atacante).
 */
export function damagedBlockerBarred(state: GameState, blocker: CardInstance): boolean {
  const combat = state.combat;
  if (!combat || blocker.damage <= 0) return false;
  return hasKeyword(findCard(state, combat.attackerId), "DamagedCannotBlock", state);
}

/** Jogador em espera decide não bloquear — combate segue pro Action Step sem mudar o alvo. */
export function skipBlock(state: GameState): GameState {
  const combat = requireCombat(state);
  if (combat.step !== "block") throw new Error("Só é possível pular o Block Step durante o Block Step");
  if (battleParticipantGone(state)) return endBattleEarly(state); // 8-3-5
  return applyEvent(state, { type: "COMBAT_STEP_CHANGE", step: "action" });
}

// ---------------------------------------------------------------------------
// 3. Action Step — jogadores alternam, começando pelo jogador em espera, até
// os dois passarem em sequência (Comprehensive Rules — ver docs/18). A Fase
// 1 ainda não tem cartas 【Action】/【Activate·Action】 implementadas via DSL
// (isso é trabalho de conteúdo por carta, não do motor em si), então por
// enquanto a única ação disponível aqui é passar — mas o desenho já respeita
// o formato de prioridade alternada pra não precisar redesenhar na Fase 3.
// ---------------------------------------------------------------------------

export function passAction(state: GameState, player: PlayerId): GameState {
  const combat = requireCombat(state);
  if (combat.step !== "action") throw new Error("Não é o Action Step");
  if (combat.actionPriority !== player) throw new Error("Não é a prioridade desse jogador");

  let next = applyEvent(state, { type: "ACTION_PASS", player });
  const bothPassed = next.combat!.actionPasses.A && next.combat!.actionPasses.B;
  if (bothPassed) {
    if (battleParticipantGone(next)) return endBattleEarly(next); // 8-4-2
    next = applyEvent(next, { type: "COMBAT_STEP_CHANGE", step: "damage" });
  }
  return next;
}

// ---------------------------------------------------------------------------
// 4. Damage Step
// ---------------------------------------------------------------------------

function shieldDamageEvents(defendingPlayer: PlayerId, count: number, state: GameState): GameEvent[] {
  const shields = state.players[defendingPlayer].shields;
  if (shields.length === 0) {
    // Comprehensive Rules 1-2-2-1: recebeu dano de batalha sem shield = derrota
    return [{ type: "GAME_OVER", winner: otherPlayer(defendingPlayer), reason: "noShieldsBattleDamage" }];
  }
  return [{ type: "DAMAGE_SHIELD", player: defendingPlayer, count }];
}

/**
 * <Breach N> (glossário docs/17): N de dano na PRIMEIRA carta da área de escudo do
 * oponente — a Base, se houver (N de dano normal, destrói se chegar ao HP); senão o
 * escudo do topo (Shield tem "1 HP": cai 1, nunca N). Sem Base nem escudo o efeito
 * não ativa — NÃO é "dano de batalha no jogador sem escudo" (isso é derrota só pro
 * dano de batalha comum, `shieldDamageEvents`). `destroyedShieldAreaCard` alimenta
 * gatilhos "destrói uma carta da área de escudo com dano" (GD02-001 Psycho Gundam).
 */
/**
 * ST02-013/GD02-106/GD06-106 — "During this battle, your shield area cards can't receive damage from enemy Units that
 * are Lv.N or lower / with N or less AP": vale pra Base e escudos, no dano de batalha e no <Breach> (ruling Q539).
 */
function shieldAreaProtectedFrom(state: GameState, attacker: CardInstance): boolean {
  const protection = state.combat?.shieldProtection;
  if (!protection) return false;
  return (
    (protection.maxAttackerLevel !== undefined && (attacker.def.level ?? 0) <= protection.maxAttackerLevel) ||
    (protection.maxAttackerAp !== undefined && effectiveAp(attacker, state) <= protection.maxAttackerAp)
  );
}

function breachEvents(
  attacker: CardInstance,
  defendingPlayer: PlayerId,
  state: GameState,
): { events: GameEvent[]; destroyedShieldAreaCard: boolean } {
  const rawBreach = keywordValue(attacker, "Breach", state);
  // W12 — ST11-006: o dano do <Breach> é reduzido pela proteção da área de escudo (ruling Q431)
  const breachValue = rawBreach === null ? null : rawBreach - shieldAreaEffectReduction(state, defendingPlayer);
  if (breachValue === null || breachValue <= 0) return { events: [], destroyedShieldAreaCard: false };
  // W13b — ruling Q539: "your shield area cards can't receive damage from enemy Units …" barra também o <Breach>
  if (shieldAreaProtectedFrom(state, attacker)) return { events: [], destroyedShieldAreaCard: false };
  const base = state.players[defendingPlayer].baseSection[0];
  if (base) {
    // W13b — o <Breach> é dano de efeito da Unit: passa pela camada de dano (GD06-098 protege a Base de Units de Lv. até o seu)
    const hit = incomingDamage(state, base, breachValue, { kind: "effect", controller: attacker.owner, sourceId: attacker.instanceId });
    if (hit.amount <= 0) return { events: [], destroyedShieldAreaCard: false };
    const events: GameEvent[] = [{ type: "DAMAGE_BASE", instanceId: base.instanceId, amount: hit.amount, consume: hit.consume }];
    const destroyed = base.damage + hit.amount >= effectiveHp(base, state);
    if (destroyed) events.push({ type: "DESTROY_CARD", instanceId: base.instanceId });
    return { events, destroyedShieldAreaCard: destroyed };
  }
  if (state.players[defendingPlayer].shields.length === 0) return { events: [], destroyedShieldAreaCard: false };
  return { events: [{ type: "DAMAGE_SHIELD", player: defendingPlayer, count: 1 }], destroyedShieldAreaCard: true };
}

/**
 * GD01-091 Chang Wufei (Pilot) — autorado num PILOT, mas "this Unit" no texto
 * é a Unit PAREADA (mesma convenção de GD01-087/089/092/096, Lote 3) — por
 * isso `CardDef.innateDamageProtection` é procurado tanto na própria Unit
 * quanto no Pilot pareado com ela, nunca só num dos dois.
 */
/** W2b (C4) — Units descansadas do defensor que "provocam" agora (ver `CardDef.forcedAttackTarget`). */
export function forcedAttackTargets(state: GameState, defendingPlayer: PlayerId, attacker?: CardInstance): string[] {
  const side = state.players[defendingPlayer];
  const out = new Set<string>();
  const attackerIsLink = !!attacker?.pairedPilotId && satisfiesLinkCondition(effectivePilotDef(findCard(state, attacker.pairedPilotId)), attacker.def);
  for (const card of side.battleArea) {
    const rule = card.def.forcedAttackTarget;
    if (!rule) continue;
    if (rule.exceptLinkAttackers && attackerIsLink) continue;
    if (rule.condition === "duringPair" && !specPairGateOpen(state, card, { duringPair: true })) continue;
    if (rule.condition === "duringLink" && !specPairGateOpen(state, card, { duringLink: true })) continue;
    if (rule.boardCondition && !isBoardConditionMet(state, card.owner, rule.boardCondition, card.instanceId)) continue;
    const paired = rule.scope === "pairedUnit" && card.pairedUnitId ? side.battleArea.find((u) => u.instanceId === card.pairedUnitId) : undefined;
    const pool =
      rule.scope === "self"
        ? [card]
        : rule.scope === "pairedUnit"
          ? (paired ? [paired] : [])
          : rule.scope === "friendlyUnitTokens"
            ? side.battleArea.filter((u) => u.def.cardType === "UNIT" && !!u.def.isToken)
            : side.battleArea.filter((u) => u.def.cardType === "UNIT" && !!rule.trait && hasTrait(u, rule.trait, state));
    for (const unit of pool) if (unit.def.cardType === "UNIT" && unit.rested) out.add(unit.instanceId);
  }
  // W5 — GD04-107 "all enemy Units must choose that Unit as their attack target" (keyword sintética, este turno)
  for (const unit of side.battleArea) {
    if (unit.def.cardType === "UNIT" && unit.rested && hasKeyword(unit, "ForcedAttackTarget", state)) out.add(unit.instanceId);
  }
  return [...out];
}

/** Proteção inata (`CardDef.innateDamageProtection`) de `unit` contra o dano de batalha de `opponent`. */
function innateProtectsFrom(unit: CardInstance, opponent: CardInstance, state: GameState): boolean {
  const innate = findInnateDamageProtection(unit, state);
  if (!innate) return false;
  if (innate.duringYourTurnOnly && unit.owner !== state.activePlayer) return false;
  if (innate.requiresOwnKeyword && !hasKeyword(unit, innate.requiresOwnKeyword, state)) return false;
  if (innate.requiresOwnTrait && !hasTrait(unit, innate.requiresOwnTrait, state)) return false;
  if (innate.attackerHasKeyword && !hasKeyword(opponent, innate.attackerHasKeyword, state)) return false;
  if (innate.boardCondition && !isBoardConditionMet(state, unit.owner, innate.boardCondition, unit.instanceId)) return false;
  if (innate.unconditional) return true;
  const opponentAp = effectiveAp(opponent, state);
  return (
    (innate.maxAttackerAp !== undefined && opponentAp <= innate.maxAttackerAp) ||
    (innate.maxAttackerLevel !== undefined && (opponent.def.level ?? 0) <= innate.maxAttackerLevel)
  );
}

function findInnateDamageProtection(unit: CardInstance, state: GameState): CardDef["innateDamageProtection"] {
  if (unit.def.innateDamageProtection) return unit.def.innateDamageProtection;
  if (unit.pairedPilotId) return findCard(state, unit.pairedPilotId).def.innateDamageProtection;
  return undefined;
}

/**
 * Habilidades condicionadas a 【During Pair】/【During Link】 que reagem a
 * "esta Unit destrói um inimigo em batalha" (docs/18, lacuna #2 estendida) —
 * ex. ST02-003 Gundam Heavyarms (During Pair: dano em grupo) e ST02-011
 * Zechs Merquise (During Link: draw). Só dispara pro lado que causou a
 * destruição (o atacante — CR: "during your turn" nunca é satisfeito pelo
 * defensor, já que quem defende nunca é o jogador ativo). Procura o gatilho
 * tanto na própria Unit (`attacker.def`) quanto no Pilot pareado com ela
 * (`CombatTrigger` pode viver nos dois lados — ver `CardDef.combatTriggers`).
 */
interface CombatTriggerResult {
  events: GameEvent[];
  /** docs/47 Fase 6 — gatilhos que precisam de escolha real do jogador (não resolvidos aqui, ver `resolveDamageStep`). */
  pendingChoices: PendingCombatTriggerChoice[];
}

function combatTriggerEvents(attacker: CardInstance, state: GameState, on: CombatTrigger["on"], destroyedEnemy?: CardInstance): CombatTriggerResult {
  if (attacker.owner !== state.activePlayer) return { events: [], pendingChoices: [] }; // "during your turn" — nunca satisfeito pelo defensor
  const pilot = attacker.pairedPilotId ? findCard(state, attacker.pairedPilotId) : undefined;
  const sources = [attacker.def, ...(pilot ? [pilot.def] : [])];

  const events: GameEvent[] = [];
  const pendingChoices: PendingCombatTriggerChoice[] = [];
  for (const def of sources) {
    for (const trigger of def.combatTriggers ?? []) {
      if (trigger.on !== on) continue;
      const conditionMet =
        trigger.condition === "always"
          ? true
          : trigger.condition === "duringPair"
            ? !!pilot
            : !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), attacker.def);
      if (!conditionMet) continue;
      // GD01-094 Yzak Jule — "When an enemy Link Unit is destroyed ...". Checa ANTES
      // do DESTROY_CARD limpar o pareamento (destroyedEnemy ainda tem pairedPilotId).
      if (trigger.requiresLinkUnitEnemy) {
        const enemyPilot = destroyedEnemy?.pairedPilotId ? findCard(state, destroyedEnemy.pairedPilotId) : undefined;
        const enemyIsLinkUnit = !!destroyedEnemy && !!enemyPilot && satisfiesLinkCondition(effectivePilotDef(enemyPilot), destroyedEnemy.def);
        if (!enemyIsLinkUnit) continue;
      }
      // GD02-093 Olba Frost — "destroys an enemy Unit paired with a (Newtype) Pilot ...".
      if (trigger.requiresEnemyPairedPilotTrait) {
        const enemyPilot = destroyedEnemy?.pairedPilotId ? findCard(state, destroyedEnemy.pairedPilotId) : undefined;
        if (!enemyPilot || !hasTrait(enemyPilot, trigger.requiresEnemyPairedPilotTrait, state)) continue;
      }
      // "【Once per Turn】" — mesmo mecanismo de <Support>/<Repair>, chave sintética por `on`.
      const usageMarker = `combatTrigger:${trigger.on}`;
      if (trigger.oncePerTurn) {
        if (attacker.usedKeywordsThisTurn.includes(usageMarker)) continue;
        events.push({ type: "MARK_KEYWORD_USED", instanceId: attacker.instanceId, keyword: usageMarker });
      }

      const action = trigger.action;
      switch (action.kind) {
        case "draw": {
          const deck = state.players[attacker.owner].deck;
          for (let i = 0; i < action.amount && i < deck.length; i++) {
            events.push({ type: "DRAW_CARD", player: attacker.owner, from: "deck", instanceId: deck[i]?.instanceId ?? null });
          }
          break;
        }
        case "damageAllEnemyUnits": {
          const opponent = state.players[otherPlayer(attacker.owner)];
          for (const enemy of opponent.battleArea) {
            if (enemy.def.cardType !== "UNIT") continue;
            if (action.maxLevel !== undefined && (enemy.def.level ?? 0) > action.maxLevel) continue;
            if (action.hasKeyword && !hasKeyword(enemy, action.hasKeyword, state)) continue;
            events.push({ type: "DAMAGE_UNIT", instanceId: enemy.instanceId, amount: action.amount });
            if (enemy.damage + action.amount >= effectiveHp(enemy, state)) {
              events.push({ type: "DESTROY_CARD", instanceId: enemy.instanceId });
              events.push(...pairedPilotFollowEvents(enemy));
            }
          }
          break;
        }
        case "damageChosenEnemyUnit": {
          // docs/47 Fase 6 — escolha REAL do jogador (antes: auto-mira a 1ª Unit
          // inimiga legal, docs/43 §4). Sem alvo legal, o efeito não ativa (igual
          // a antes) — não gera pausa nenhuma.
          const opponent = state.players[otherPlayer(attacker.owner)];
          const legalCandidates = opponent.battleArea.filter((c) => c.def.cardType === "UNIT").map((c) => c.instanceId);
          if (legalCandidates.length > 0) {
            pendingChoices.push({ sourceInstanceId: attacker.instanceId, action, legalCandidates, label: def.nameEn });
          }
          break;
        }
        case "healSelf": {
          events.push({ type: "HEAL_UNIT", instanceId: attacker.instanceId, amount: action.amount });
          events.push(...selfHealReactionEvents(attacker, state));
          break;
        }
        case "retrieveFromTrash": {
          // docs/47 Fase 6 — ST05-011 Akihiro Altland.
          const legalCandidates = state.players[attacker.owner].trash
            .filter((c) => matchesCardDefFilter(c.def, action.filter))
            .map((c) => c.instanceId);
          if (legalCandidates.length > 0) {
            pendingChoices.push({ sourceInstanceId: attacker.instanceId, action, legalCandidates, label: def.nameEn });
          }
          break;
        }
      }
    }
  }
  return { events, pendingChoices };
}

/**
 * GD02-001 Psycho Gundam / GD02-002 Gundam Epyon — "When one of your Units destroys an
 * enemy Unit/shield card with battle damage, ..." — `actor` é quem destruiu (pode ser
 * QUALQUER Unit amiga, não só o listener), escaneia a Battle Area do controller ATRÁS
 * de `allyCombatTriggers` em cada carta (+ Pilot pareado) e aplica a ação em SI MESMA
 * (nunca em `actor`). Sem escolha de jogador — vocabulário de `action` é só heal/setActive.
 */
function allyCombatTriggerEvents(actor: CardInstance, state: GameState, on: CombatTrigger["on"]): GameEvent[] {
  if (actor.owner !== state.activePlayer) return []; // "during your turn"
  const events: GameEvent[] = [];
  for (const listener of state.players[actor.owner].battleArea) {
    const pilot = listener.pairedPilotId ? findCard(state, listener.pairedPilotId) : undefined;
    const sources = [listener.def, ...(pilot ? [pilot.def] : [])];
    for (const def of sources) {
      for (const trigger of def.allyCombatTriggers ?? []) {
        if (trigger.on !== on) continue;
        if (trigger.requiresActorTrait && !hasTrait(actor, trigger.requiresActorTrait, state)) continue;
        if (trigger.requiresPairedPilotTrait && !(pilot && hasTrait(pilot, trigger.requiresPairedPilotTrait, state))) continue;
        const conditionMet =
          trigger.condition === "always"
            ? true
            : trigger.condition === "duringPair"
              ? !!pilot
              : !!pilot && satisfiesLinkCondition(effectivePilotDef(pilot), listener.def);
        if (!conditionMet) continue;
        const usageMarker = `allyCombatTrigger:${trigger.on}`;
        if (trigger.oncePerTurn) {
          if (listener.usedKeywordsThisTurn.includes(usageMarker)) continue;
          events.push({ type: "MARK_KEYWORD_USED", instanceId: listener.instanceId, keyword: usageMarker });
        }
        if (trigger.action.kind === "heal") {
          events.push({ type: "HEAL_UNIT", instanceId: listener.instanceId, amount: trigger.action.amount });
          // "when this Unit recovers HP" (GD02-085) — cura de gatilho de combate também conta
          events.push(...selfHealReactionEvents(listener, state));
        } else {
          events.push({ type: "SET_ACTIVE", instanceId: listener.instanceId });
        }
      }
    }
  }
  return events;
}

/** <Breach> + o gatilho de aliados "destrói carta da área de escudo com dano" (GD02-001) quando o Breach destrói uma. */
function breachWithTriggers(attacker: CardInstance, defendingPlayer: PlayerId, state: GameState): GameEvent[] {
  const breach = breachEvents(attacker, defendingPlayer, state);
  if (!breach.destroyedShieldAreaCard) return breach.events;
  return [...breach.events, ...allyCombatTriggerEvents(attacker, state, "destroyEnemyShieldInBattle")];
}

export function resolveDamageStep(state: GameState): GameState {
  const combat = requireCombat(state);
  if (combat.step !== "damage") throw new Error("Não é o Damage Step");

  const attacker = findCard(state, combat.attackerId);
  // Sprint 2 Lote 11 (GD02-011 Moebius "【Activate･Action】Destroy this Unit: ..." —
  // ativável no PRÓPRIO Action Step do ataque) — se o atacante foi removido do campo
  // antes do Damage Step (autodestruição via efeito, não só combate), a batalha não
  // causa dano NENHUM: não existe "atacante fantasma" batendo com o AP/HP congelados
  // de quando ainda estava em campo (`effectiveAp`/`findCard` não olham zona). Sem
  // este guard, mesmo um atacante com AP efetivo 0 ainda estourava 1 Shield "de
  // graça" — a contagem de Shield quebrado por ataque desbloqueado é FIXA (1, ou 2 com
  // <Suppression>), nunca proporcional ao AP. Mesma regra pra Base: sem atacante, sem
  // dano — a batalha simplesmente não aconteceu.
  if (attacker.zone !== "battleArea") return state;
  const attackerHasFirstStrike = hasKeyword(attacker, "First Strike", state);
  const events: GameEvent[] = [];
  // docs/47 Fase 6 — acumula gatilhos de combate que precisam de escolha real
  // do jogador (`damageChosenEnemyUnit`/`retrieveFromTrash`); resolvidos DEPOIS
  // de Burst/Destroyed, não aqui (ver `combat.pendingTriggerChoices` no retorno).
  const pendingChoices: PendingCombatTriggerChoice[] = [];
  const pushTrigger = (result: CombatTriggerResult) => {
    events.push(...result.events);
    pendingChoices.push(...result.pendingChoices);
  };

  if (combat.currentTarget === "player") {
    const defendingPlayer = combat.defendingPlayer;
    const base = state.players[defendingPlayer].baseSection[0];
    // W13b — ruling Q539: a proteção da área de escudo vale também pra Base
    if (base && shieldAreaProtectedFrom(state, attacker)) {
      // a Base é a 1ª carta da área de escudo: protegida, o ataque não causa dano nenhum
    } else if (base) {
      // W5 (C2) — GD04-123/ST07-015: a Base pode reduzir/ignorar o dano de batalha
      const hit = incomingDamage(state, base, effectiveAp(attacker, state), { kind: "battle", controller: attacker.owner, sourceId: attacker.instanceId });
      events.push({ type: "DAMAGE_BASE", instanceId: base.instanceId, amount: hit.amount, consume: hit.consume });
      const projectedDamage = base.damage + hit.amount;
      if (hit.amount > 0 && projectedDamage >= effectiveHp(base, state)) {
        events.push({ type: "DESTROY_CARD", instanceId: base.instanceId });
        // A Base fica na área de escudo: destruí-la com dano de batalha conta como
        // "destroys an enemy shield area card" (ST03-001 Sinanju, GD02-001 Psycho Gundam).
        pushTrigger(combatTriggerEvents(attacker, state, "destroyEnemyShieldInBattle"));
        events.push(...allyCombatTriggerEvents(attacker, state, "destroyEnemyShieldInBattle"));
      }
    } else {
      const suppression = hasKeyword(attacker, "Suppression", state);
      // ST02-013 Peaceful Timbre — "During this battle, your shield area cards can't
      // receive damage from enemy Units that are Lv.4 or lower" (docs/18, lacuna #7).
      // W11 — EB01-055: a guarda pode ter condição ("If there are 2 or more enemy players and this Unit is rested")
      const restedGuard = state.players[defendingPlayer].battleArea.some((c) => {
        const guard = c.def.protectsShieldsWhileRested;
        if (!c.rested || !guard) return false;
        return guard === true || isBoardConditionMet(state, c.owner, guard.boardCondition, c.instanceId);
      });
      const shieldsProtected = shieldAreaProtectedFrom(state, attacker) || restedGuard;
      // Regras 8-5-2-2/8-5-2-3-1: o atacante causa dano igual ao AP; só escudo com 1+ de dano é destruído, e
      // FAQ: "a Unit with 0 AP does not deal damage" — com AP 0 (ex.: Unforeseen Incident) nem escudo nem derrota
      const dealsDamage = effectiveAp(attacker, state) > 0;
      if (!shieldsProtected && dealsDamage) {
        const hadShields = state.players[defendingPlayer].shields.length > 0;
        events.push(...shieldDamageEvents(defendingPlayer, suppression ? 2 : 1, state));
        if (hadShields) {
          // ST03-001 Sinanju — "when this Unit destroys an enemy shield area card
          // with battle damage, choose 1 enemy Unit. Deal 2 damage to it."
          pushTrigger(combatTriggerEvents(attacker, state, "destroyEnemyShieldInBattle"));
          // GD02-001 Psycho Gundam — "when one of your (Titans) Units destroys an enemy
          // shield area card with damage, this Unit recovers 2 HP" (QUALQUER Unit amiga).
          events.push(...allyCombatTriggerEvents(attacker, state, "destroyEnemyShieldInBattle"));
        }
      }
    }
  } else {
    const defender = findCard(state, combat.currentTarget.unitId);
    const defenderHasFirstStrike = hasKeyword(defender, "First Strike", state);
    const onlyAttackerFirstStrike = attackerHasFirstStrike && !defenderHasFirstStrike;
    const onlyDefenderFirstStrike = defenderHasFirstStrike && !attackerHasFirstStrike;

    const attackerAp = effectiveAp(attacker, state);
    const defenderAp = effectiveAp(defender, state);
    // W5 (C2) — GD04-087/095: quem de fato recebe o dano de batalha de cada lado (redirecionamento)
    const defVictim = battleDamageVictim(state, defender);
    const attVictim = battleDamageVictim(state, attacker);
    // ST03-014 The Blue Giant — a Unit protegida não recebe dano de batalha de
    // atacante com AP efetivo <= maxAttackerAp (o atacante ainda recebe o dele).
    const unitProt = combat.unitDamageProtection;
    const grantedProtects =
      !!unitProt &&
      unitProt.instanceId === defender.instanceId &&
      // GD02-105 Valedictorian — "can't receive battle damage from enemy Units during this
      // battle" (sem teto de AP/Level, protege de QUALQUER atacante).
      (unitProt.unconditional ||
        (unitProt.maxAttackerAp !== undefined && attackerAp <= unitProt.maxAttackerAp) ||
        (unitProt.maxAttackerLevel !== undefined && (attacker.def.level ?? 0) <= unitProt.maxAttackerLevel));
    // GD01-091 Chang Wufei (Lote 5) — proteção INATA e contínua (não instalada por
    // efeito pontual), reavaliada aqui mesmo: "During your turn, while this Unit has
    // <Breach>, it can't receive battle damage from enemy Units with 3 or less AP."
    const innateProtects = innateProtectsFrom(defender, attacker, state);
    // GD02-040 Gundam Ashtaron — "It can't receive battle damage from enemy Units with 2 or
    // less HP during this turn." (HP RESTANTE do atacante, mesma convenção do targetFilter
    // "hp<=N" — sobrevive a múltiplas batalhas no turno, ao contrário de unitDamageProtection.)
    const turnImmunity = defender.battleDamageImmunityUntilTurn;
    const turnImmunityProtects =
      !!turnImmunity && turnImmunity.turn === state.turnNumber && effectiveHp(attacker, state) - attacker.damage <= turnImmunity.maxAttackerHp;
    // W5 (C2) — redução/imunidade da camada de dano, sobre quem recebe de fato
    const toDef = incomingDamage(state, defVictim, attackerAp, { kind: "battle", controller: attacker.owner, sourceId: attacker.instanceId });
    const toAtt = incomingDamage(state, attVictim, defenderAp, { kind: "battle", controller: defender.owner, sourceId: defender.instanceId });
    // shielded = nem recebe o evento; prevented = não leva dano (inclui redução a 0, que ainda consome 1×/turno)
    const defenderShielded = grantedProtects || innateProtects || turnImmunityProtects;
    const defenderDamagePrevented = defenderShielded || toDef.amount <= 0;
    // GD01-091 também protege O PRÓPRIO ATACANTE do contra-dano do defensor — "during your
    // turn" só é satisfeito enquanto ESTA Unit ataca (defensor nunca age no seu próprio
    // turno), então a aplicação real da carta é sempre este lado, não o do defensor.
    const attackerShielded = innateProtectsFrom(attacker, defender, state);
    const attackerDamagePrevented = attackerShielded || toAtt.amount <= 0;
    const defenderWillDie = !defenderDamagePrevented && defVictim.damage + toDef.amount >= effectiveHp(defVictim, state);
    const attackerWillDie = !attackerDamagePrevented && attVictim.damage + toAtt.amount >= effectiveHp(attVictim, state);
    // 13-1-5-2 olha se quem devolveria o dano saiu de campo — com redirecionamento, quem morre pode ser outra Unit
    const defenderGone = defenderWillDie && defVictim.instanceId === defender.instanceId;
    const attackerGone = attackerWillDie && attVictim.instanceId === attacker.instanceId;
    const damageDefender = (): GameEvent => ({ type: "DAMAGE_UNIT", instanceId: defVictim.instanceId, amount: toDef.amount, consume: toDef.consume });
    const damageAttacker = (): GameEvent => ({ type: "DAMAGE_UNIT", instanceId: attVictim.instanceId, amount: toAtt.amount, consume: toAtt.consume });

    if (onlyAttackerFirstStrike) {
      if (!defenderShielded) {
        events.push(damageDefender());
      }
      if (defenderWillDie) {
        events.push({ type: "DESTROY_CARD", instanceId: defVictim.instanceId });
        events.push(...pairedPilotFollowEvents(defVictim));
        events.push(...breachWithTriggers(attacker, combat.defendingPlayer, state));
        pushTrigger(combatTriggerEvents(attacker, state, "destroyEnemyInBattle", defVictim));
        events.push(...allyCombatTriggerEvents(attacker, state, "destroyEnemyInBattle"));
      }
      // 13-1-5-2: destruiu com First Strike -> não recebe dano de volta
      if (!defenderGone) {
        if (!attackerShielded) {
          events.push(damageAttacker());
        }
        if (attackerWillDie) {
          events.push({ type: "DESTROY_CARD", instanceId: attVictim.instanceId });
          events.push(...pairedPilotFollowEvents(attVictim));
        }
      }
    } else if (onlyDefenderFirstStrike) {
      if (!attackerShielded) {
        events.push(damageAttacker());
      }
      if (attackerWillDie) {
        events.push({ type: "DESTROY_CARD", instanceId: attVictim.instanceId });
        events.push(...pairedPilotFollowEvents(attVictim));
      }
      if (!attackerGone) {
        if (!defenderShielded) {
          events.push(damageDefender());
        }
        if (defenderWillDie) {
          events.push({ type: "DESTROY_CARD", instanceId: defVictim.instanceId });
          events.push(...pairedPilotFollowEvents(defVictim));
          events.push(...breachWithTriggers(attacker, combat.defendingPlayer, state));
          pushTrigger(combatTriggerEvents(attacker, state, "destroyEnemyInBattle", defVictim));
          events.push(...allyCombatTriggerEvents(attacker, state, "destroyEnemyInBattle"));
        }
      }
    } else {
      // simultâneo — ou nenhum tem First Strike, ou os dois têm (se cancelam, ver comentário abaixo)
      if (!defenderShielded) {
        events.push(damageDefender());
      }
      if (!attackerShielded) {
        events.push(damageAttacker());
      }
      if (defenderWillDie) {
        events.push({ type: "DESTROY_CARD", instanceId: defVictim.instanceId });
        events.push(...pairedPilotFollowEvents(defVictim));
        events.push(...breachWithTriggers(attacker, combat.defendingPlayer, state));
        pushTrigger(combatTriggerEvents(attacker, state, "destroyEnemyInBattle", defVictim));
        events.push(...allyCombatTriggerEvents(attacker, state, "destroyEnemyInBattle"));
      }
      if (attackerWillDie) {
        events.push({ type: "DESTROY_CARD", instanceId: attVictim.instanceId });
        events.push(...pairedPilotFollowEvents(attVictim));
      }
      // nota: quando ambos têm <First Strike>, 13-1-5-2 não cobre o caso — tratamos
      // como dano simultâneo (nenhum dos dois "primeiro" o suficiente pra anular o
      // outro). Reavaliar se algum ruling oficial específico aparecer.
    }
  }

  const next = applyEvents(state, events);
  // W2b — reações de combate: quem causou dano de batalha a Unit inimiga / destruiu / destruiu carta
  // da área de escudo (só no ataque ao jogador — a do <Breach> não é "battle damage").
  const reactions: PendingCombatReaction[] = [];
  if (combat.currentTarget === "player") {
    const defenderSide = state.players[combat.defendingPlayer];
    const baseIds = new Set(defenderSide.baseSection.map((c) => c.instanceId));
    // W5 — GD04-126 "When this Base receives battle damage from an enemy Unit …" (o atacante vai em `battleVictim`)
    const baseHit = events.find((e) => e.type === "DAMAGE_BASE" && e.amount > 0);
    if (baseHit && baseHit.type === "DAMAGE_BASE") {
      reactions.push({ event: "damagedByEnemy", subjectId: baseHit.instanceId, owner: combat.defendingPlayer, victimId: attacker.instanceId });
    }
    const destroyedShieldArea = events.some(
      (e) => (e.type === "DAMAGE_SHIELD" && defenderSide.shields.length > 0) || (e.type === "DESTROY_CARD" && baseIds.has(e.instanceId)),
    );
    if (destroyedShieldArea) {
      reactions.push({ event: "destroyedShieldInBattle", subjectId: attacker.instanceId, owner: attacker.owner });
      reactions.push({ event: "destroyedEnemyCardWithDamage", subjectId: attacker.instanceId, owner: attacker.owner });
    }
  } else {
    // W5 — com redirecionamento, a "vítima" é quem recebeu o dano de fato
    const blockerOrTargetId = combat.currentTarget.unitId;
    const defenderId = battleDamageVictim(state, findCard(state, blockerOrTargetId)).instanceId;
    const attackerVictimId = battleDamageVictim(state, attacker).instanceId;
    const damaged = (id: string) => events.some((e) => e.type === "DAMAGE_UNIT" && e.instanceId === id && e.amount > 0);
    const destroyed = (id: string) => events.some((e) => e.type === "DESTROY_CARD" && e.instanceId === id);
    const defenderOwner = findCard(state, blockerOrTargetId).owner;
    if (damaged(defenderId)) reactions.push({ event: "battleDamageToEnemyUnit", subjectId: attacker.instanceId, owner: attacker.owner, victimId: defenderId });
    if (damaged(attackerVictimId)) reactions.push({ event: "battleDamageToEnemyUnit", subjectId: blockerOrTargetId, owner: defenderOwner, victimId: attackerVictimId });
    // W5 — "when <Unit> receives damage from an enemy" (quem recebeu o dano de batalha)
    // ruling Q361 — <Breach> que destrói carta da área de escudo conta como "damage from this Unit destroys
    // an enemy shield area card" (GD04-042)
    const defSide = state.players[combat.defendingPlayer];
    const defBaseIds = new Set(defSide.baseSection.map((c) => c.instanceId));
    const breachHitShieldArea = events.some(
      (e) => (e.type === "DAMAGE_SHIELD" && defSide.shields.length > 0) || (e.type === "DESTROY_CARD" && defBaseIds.has(e.instanceId)),
    );
    if (breachHitShieldArea) {
      reactions.push({ event: "destroyedShieldInBattle", subjectId: attacker.instanceId, owner: attacker.owner, effectDamage: true });
      reactions.push({ event: "destroyedEnemyCardWithDamage", subjectId: attacker.instanceId, owner: attacker.owner });
    }
    if (damaged(defenderId)) {
      reactions.push({ event: "damagedByEnemy", subjectId: defenderId, owner: findCard(state, defenderId).owner, victimId: attacker.instanceId });
    }
    if (damaged(attackerVictimId)) {
      reactions.push({ event: "damagedByEnemy", subjectId: attackerVictimId, owner: findCard(state, attackerVictimId).owner, victimId: blockerOrTargetId });
    }
    // W12 — "destroys an enemy Unit with (battle) damage": o Piloto pareado NA destruição vai junto (Q436 — a Unit pode ter
    // sido destruída na mesma troca); e o jogador marca "Unit pareada destruiu inimiga em batalha neste turno" (ST12-016)
    const destroyedBy = (subjectId: string, owner: PlayerId, victimId: string) => {
      const pilotId = findCard(state, subjectId).pairedPilotId;
      const base = { subjectId, owner, victimId, ...(pilotId ? { subjectPairedPilotId: pilotId } : {}) };
      reactions.push(
        { event: "destroyedEnemyInBattle", ...base },
        { event: "destroyedEnemyWithDamage", ...base },
        { event: "destroyedEnemyCardWithDamage", ...base },
      );
      if (pilotId) next.players[owner].pairedUnitDestroyedEnemyInBattleOnTurn = state.turnNumber;
    };
    if (destroyed(defenderId)) destroyedBy(attacker.instanceId, attacker.owner, defenderId);
    if (destroyed(attackerVictimId)) destroyedBy(blockerOrTargetId, defenderOwner, attackerVictimId);
  }
  // W8.5 — compra de gatilho de combate (CombatTrigger "draw", <Repair> com compra) é "draw with an effect" (ST08-011)
  for (const pid of [attacker.owner, combat.defendingPlayer]) {
    const draw = events.find((e) => e.type === "DRAW_CARD" && e.player === pid && e.from === "deck" && e.instanceId);
    if (draw && draw.type === "DRAW_CARD" && draw.instanceId) reactions.push({ event: "drewByEffect", subjectId: draw.instanceId, owner: pid });
  }
  if (reactions.length > 0 && next.combat) next.combat.pendingReactions = reactions;
  // docs/47 Fase 6 — sobrevive em `combat` (limpo só em `COMBAT_ENDED`, mesmo
  // espírito de `shieldProtection`/`unitDamageProtection`) até `actions.ts`
  // converter em `PendingDecision.abilityResolution`, DEPOIS de Burst/Destroyed.
  if (pendingChoices.length > 0 && next.combat) {
    next.combat.pendingTriggerChoices = pendingChoices;
  }
  return next;
}

// ---------------------------------------------------------------------------
// 5. Battle End Step
// ---------------------------------------------------------------------------

export function resolveBattleEndStep(state: GameState): GameState {
  const combat = requireCombat(state);
  if (combat.step !== "damage") throw new Error("Precisa resolver o Damage Step antes");
  const next = applyEvent(state, { type: "COMBAT_STEP_CHANGE", step: "battleEnd" });

  // limpa modificadores "thisBattle" nos dois lados
  for (const playerId of ["A", "B"] as PlayerId[]) {
    const player = next.players[playerId];
    for (const zone of ["battleArea", "baseSection"] as const) {
      for (const card of player[zone]) {
        card.statModifiers = card.statModifiers.filter((m) => m.duration !== "thisBattle");
        card.keywordGrants = card.keywordGrants.filter((g) => g.duration !== "thisBattle");
        // W5 (C2) — modificadores/redirecionamento "during this battle"
        if (card.damageModifiers) {
          const left = card.damageModifiers.filter((m) => m.scope !== "battle");
          card.damageModifiers = left.length ? left : undefined;
        }
        if (card.battleDamageRedirect?.scope === "battle") card.battleDamageRedirect = undefined;
      }
    }
    // W12 — ST12-014: gatilho concedido "during this battle"
    if (player.delayedReactions?.some((d) => d.battleOnly)) {
      const left = player.delayedReactions.filter((d) => !d.battleOnly);
      player.delayedReactions = left.length ? left : undefined;
    }
  }

  return applyEvent(next, { type: "COMBAT_ENDED" });
}
