import type {
  CardDef,
  CardInstance,
  DamageConsumption,
  GameEvent,
  GameState,
  PlayerId,
  PlayerState,
  Zone,
} from "./types";
import { effectiveHp, entersRestedByRule, isActingAsPilot } from "./types";
import { createRng, shuffleInPlace } from "./rng";
import { renumberByPosition } from "./setup";

function instantiateToken(state: GameState, owner: PlayerId, def: CardDef, zone: Zone, rested: boolean): CardInstance {
  const instance: CardInstance = {
    instanceId: `${owner}-${state.nextInstanceSeq}`,
    def,
    owner,
    zone,
    rested,
    damage: 0,
    statModifiers: [],
    keywordGrants: [],
    usedKeywordsThisTurn: [],
    enteredZoneOnTurn: state.turnNumber,
  };
  state.nextInstanceSeq += 1;
  return instance;
}

/** Acha uma carta em qualquer zona de qualquer jogador. Lança se não achar. */
export function findCard(state: GameState, instanceId: string): CardInstance {
  for (const player of Object.values(state.players)) {
    const found = findCardIn(player, instanceId);
    if (found) return found;
  }
  throw new Error(`Card instance not found: ${instanceId}`);
}

function findCardIn(player: PlayerState, instanceId: string): CardInstance | undefined {
  const zones: Zone[] = [
    "deck",
    "resourceDeck",
    "shields",
    "resourceArea",
    "battleArea",
    "baseSection",
    "trash",
    "exile",
    "hand",
  ];
  for (const zone of zones) {
    const card = player[zone].find((c) => c.instanceId === instanceId);
    if (card) return card;
  }
  return undefined;
}

function zoneArray(player: PlayerState, zone: Zone): CardInstance[] {
  return player[zone];
}

/**
 * Quando uma carta pareada é BOUNÇADA de volta pra mão (`MOVE_CARD` toZone
 * "hand"), o OUTRO lado do pareamento fica com uma referência solta
 * (`pairedPilotId`/`pairedUnitId` apontando pra uma carta que não está mais em
 * campo) se não for limpo também — achado ao autorar o bounce de GD01
 * (nenhuma carta ST01-04 bounça uma Unit/Pilot pareado, então o gap nunca foi
 * exercido).
 *
 * Chamado SÓ quando `toZone === "hand"` — cheguei a chamar pra QUALQUER saída
 * de campo (inclusive "trash"), mas isso muda o golden master de ST02
 * (`pnpm gundam:golden`, ST02_vs_ST02_seed5 diverge): a regra de "mais de 6
 * Units na Battle Area" (rules management, docs/27) manda o excesso pro trash
 * via `MOVE_CARD` — DE PROPÓSITO, pra não contar como "destroyed" — e isso
 * acontece no jogo normal (sem GD01 envolvido). Limpar o pareamento ali também
 * seria mais correto, mas é uma mudança de comportamento de ST01-04 que exige
 * revisão e `--update` do golden master à parte, fora do escopo desta wave —
 * ver docs/47 §11 (Classe D, "Pilot segue Unit" já é um gap conhecido e
 * deliberadamente não fechado). Restrito a "hand" cobre exatamente as cartas
 * de bounce da GD01 (todas usam `toZone: "hand"`) sem reabrir aquele gap.
 */
function unpairCounterpart(player: PlayerState, card: CardInstance): void {
  if (card.pairedPilotId) {
    const pilot = player.battleArea.find((c) => c.instanceId === card.pairedPilotId);
    if (pilot) pilot.pairedUnitId = undefined;
  }
  if (card.pairedUnitId) {
    const unit = player.battleArea.find((c) => c.instanceId === card.pairedUnitId);
    if (unit) unit.pairedPilotId = undefined;
  }
}

/** CR 3-3-6 — o Piloto pareado acompanha a Unit para `zone` (token nunca é Piloto; Command-Piloto vira carta comum) */
function movePilotAlong(player: PlayerState, pilotId: string, zone: Zone, turnNumber: number): void {
  const idx = player.battleArea.findIndex((c) => c.instanceId === pilotId);
  if (idx === -1) return;
  const [pilot] = player.battleArea.splice(idx, 1);
  pilot.zone = zone;
  pilot.enteredZoneOnTurn = turnNumber;
  pilot.enteredFromZone = undefined;
  pilot.pairedUnitId = undefined;
  pilot.asPilot = undefined;
  pilot.rested = false;
  pilot.damage = 0;
  pilot.statModifiers = [];
  pilot.keywordGrants = [];
  pilot.damageModifiers = undefined;
  pilot.battleDamageRedirect = undefined;
  player[zone].push(pilot);
}

/** zonas onde `rested` tem significado — fora delas a carta está sempre active */
const IN_PLAY_ZONES: ReadonlySet<Zone> = new Set<Zone>(["battleArea", "baseSection", "resourceArea"]);

function removeFromZone(player: PlayerState, instanceId: string): CardInstance | null {
  const zones: Zone[] = [
    "deck",
    "resourceDeck",
    "shields",
    "resourceArea",
    "battleArea",
    "baseSection",
    "trash",
    "exile",
    "hand",
  ];
  for (const zone of zones) {
    const arr = zoneArray(player, zone);
    const idx = arr.findIndex((c) => c.instanceId === instanceId);
    if (idx !== -1) {
      const [card] = arr.splice(idx, 1);
      // W8 — GD05-089: a forma de Unit só existe na Battle Area
      if (zone === "battleArea" && card.unitFormOf) {
        card.def = card.unitFormOf;
        card.unitFormOf = undefined;
      }
      return card;
    }
  }
  return null;
}

/** Clona o estado inteiro (shallow nas cartas, deep o suficiente pra nunca mutar o state anterior). */
export function cloneState(state: GameState): GameState {
  const players: GameState["players"] = { A: cloneManualPlayer(state.players.A), B: cloneManualPlayer(state.players.B) };
  return {
    ...state,
    players,
    combat: state.combat ? { ...state.combat, actionPasses: { ...state.combat.actionPasses } } : null,
    // `applyEvent` de END_PHASE_ACTION_PASS muta `.passes`/`.priority` in place —
    // sem clonar o objeto (e o `passes` aninhado), aplicar 2 ações a partir do
    // mesmo snapshot no Action Step da End Phase corromperia o snapshot original
    // (docs/46 §Achados 1). Mesmo tratamento dado a `combat.actionPasses`.
    endPhaseAction: state.endPhaseAction
      ? { ...state.endPhaseAction, passes: { ...state.endPhaseAction.passes } }
      : null,
    pendingDecision: { ...state.pendingDecision },
    eventLog: [...state.eventLog],
  };
}

function cloneManualPlayer(player: PlayerState): PlayerState {
  const cloneCard = (c: CardInstance): CardInstance => ({
    ...c,
    statModifiers: [...c.statModifiers],
    keywordGrants: [...c.keywordGrants],
    usedKeywordsThisTurn: [...c.usedKeywordsThisTurn],
  });
  return {
    id: player.id,
    deck: player.deck.map(cloneCard),
    resourceDeck: player.resourceDeck.map(cloneCard),
    shields: player.shields.map(cloneCard),
    resourceArea: player.resourceArea.map(cloneCard),
    battleArea: player.battleArea.map(cloneCard),
    baseSection: player.baseSection.map(cloneCard),
    trash: player.trash.map(cloneCard),
    exile: player.exile.map(cloneCard),
    hand: player.hand.map(cloneCard),
    // W5 — só existe quando há gatilho atrasado armado (não vira chave `undefined` no snapshot)
    ...(player.delayedReactions ? { delayedReactions: player.delayedReactions } : {}),
    ...(player.indestructibleByEnemyEffectsTurn !== undefined ? { indestructibleByEnemyEffectsTurn: player.indestructibleByEnemyEffectsTurn } : {}),
    ...(player.discardedByEnemyEffectOnTurn !== undefined ? { discardedByEnemyEffectOnTurn: player.discardedByEnemyEffectOnTurn } : {}),
    ...(player.shieldAreaEffectReduction ? { shieldAreaEffectReduction: { ...player.shieldAreaEffectReduction } } : {}),
    ...(player.pairedUnitDestroyedEnemyInBattleOnTurn !== undefined ? { pairedUnitDestroyedEnemyInBattleOnTurn: player.pairedUnitDestroyedEnemyInBattleOnTurn } : {}),
    ...(player.resourceSetActiveByEffectOnTurn !== undefined ? { resourceSetActiveByEffectOnTurn: player.resourceSetActiveByEffectOnTurn } : {}),
    ...(player.paidForUnitEffectsOnTurn ? { paidForUnitEffectsOnTurn: { ...player.paidForUnitEffectsOnTurn } } : {}),
    ...(player.commandTraitsActivatedOnTurn ? { commandTraitsActivatedOnTurn: { ...player.commandTraitsActivatedOnTurn, traits: [...player.commandTraitsActivatedOnTurn.traits] } } : {}),
    ...(player.ownUnitDestroyedByOwnEffectOnTurn ? { ownUnitDestroyedByOwnEffectOnTurn: { ...player.ownUnitDestroyedByOwnEffectOnTurn, traits: [...player.ownUnitDestroyedByOwnEffectOnTurn.traits] } } : {}),
  };
}

/**
 * Aplica um único GameEvent sobre o estado, devolvendo um novo GameState
 * (nunca muta o argumento). Efeitos/regras de mais alto nível (phases.ts,
 * combat.ts, keywords.ts) computam listas de GameEvent e usam
 * `applyEvents` — eles nunca mexem em `players`/`combat` diretamente.
 */
export function applyEvent(prev: GameState, event: GameEvent): GameState {
  const state = cloneState(prev);
  state.eventLog.push(event);

  switch (event.type) {
    case "PHASE_CHANGE": {
      state.phase = event.phase;
      return state;
    }
    case "TURN_CHANGE": {
      state.turnNumber = event.turnNumber;
      state.activePlayer = event.activePlayer;
      return state;
    }
    case "DRAW_CARD": {
      const player = state.players[event.player];
      const source = player[event.from];
      const card = source.shift();
      if (card) {
        // deck -> Hand (Draw Phase); resourceDeck -> Resource Area direto, não passa pela mão (Resource Phase)
        const toZone = event.from === "deck" ? "hand" : "resourceArea";
        card.zone = toZone;
        card.enteredZoneOnTurn = state.turnNumber;
        player[toZone].push(card);
      }
      return state;
    }
    case "MOVE_CARD": {
      const owner = findCardOwner(state, event.instanceId);
      const player = state.players[owner];
      const card = removeFromZone(player, event.instanceId);
      if (!card) return state;

      // Token que deixa as zonas ativas de jogo (battleArea/baseSection/resourceArea)
      // é expurgado para `exile` (Comprehensive Rules v1.8.0), nunca vai para hand, deck, trash ou shields.
      const targetZone = (card.def.isToken && event.toZone !== "battleArea" && event.toZone !== "baseSection" && event.toZone !== "resourceArea")
        ? "exile"
        : event.toZone;

      const fromZone = card.zone;
      card.zone = targetZone;
      card.enteredZoneOnTurn = state.turnNumber;
      // W4 — "If you deploy this Unit from your trash" (GD04-060, GD03-062)
      card.enteredFromZone = targetZone === "battleArea" ? fromZone : undefined;
      // BUG-G0HZHQ — carta que entra em campo vinda de fora de jogo (mão, trash…) entra active; antes herdava o
      // `rested` de quando saiu de campo. W5 (C12) — GD04-022 "… are deployed rested" (a carta já está na zona nova pra checagem)
      if ((targetZone === "battleArea" || targetZone === "baseSection") && !IN_PLAY_ZONES.has(fromZone)) card.rested = false;
      if (targetZone === "battleArea" && fromZone !== "battleArea" && entersRestedByRule(state, card)) card.rested = true;
      // CR 3-3-6 — Unit pareada que sai da Battle Area leva o Piloto para o MESMO lugar (mão, deck, trash…).
      // Antes o par era desfeito e o Piloto ficava sozinho na Battle Area (violando 3-3-3).
      const followingPilotId = fromZone === "battleArea" && targetZone !== "battleArea" && !isActingAsPilot(card) ? card.pairedPilotId : undefined;
      if (targetZone !== "battleArea" && targetZone !== "baseSection") {
        // Piloto que sai sozinho (ex. GD04-001/099 devolvendo o Piloto): a Unit fica sem par
        unpairCounterpart(player, card);
        // sair de campo limpa buffs/pareamento — zonas fora de jogo não carregam estado de combate
        card.statModifiers = [];
        card.keywordGrants = [];
        card.damage = 0;
        card.pairedPilotId = undefined;
        card.pairedUnitId = undefined;
        card.attackTargetRelaxUntilTurn = undefined;
        card.cannotAttackUntilTurn = undefined;
        card.cannotBeAttackTargetUntilTurn = undefined;
        card.damageModifiers = undefined;
        card.battleDamageRedirect = undefined;
      }
      if (!IN_PLAY_ZONES.has(targetZone)) {
        card.rested = false;
      }
      player[targetZone].push(card);
      if (followingPilotId) movePilotAlong(player, followingPilotId, targetZone, state.turnNumber);
      return state;
    }
    case "REST_CARD": {
      findCard(state, event.instanceId).rested = true;
      return state;
    }
    case "SET_ACTIVE": {
      const card = findCard(state, event.instanceId);
      if (card.def.cannotBeSetActive) return state; // T-014 Ad Balloon
      card.rested = false;
      return state;
    }
    case "DAMAGE_UNIT": {
      const card = findCard(state, event.instanceId);
      card.damage += event.amount;
      applyDamageConsumption(state, card, event.consume);
      return state;
    }
    case "HEAL_UNIT": {
      const card = findCard(state, event.instanceId);
      card.damage = Math.max(0, card.damage - event.amount);
      return state;
    }
    case "DAMAGE_BASE": {
      const card = findCard(state, event.instanceId);
      card.damage += event.amount;
      applyDamageConsumption(state, card, event.consume);
      return state;
    }
    case "GRANT_DAMAGE_MODIFIER": {
      const card = findCard(state, event.instanceId);
      card.damageModifiers = [...(card.damageModifiers ?? []), event.modifier];
      return state;
    }
    case "ADD_DELAYED_REACTION": {
      const player = state.players[event.player];
      player.delayedReactions = [...(player.delayedReactions ?? []), event.entry];
      return state;
    }
    case "MARK_COMMAND_PAYMENT": {
      findCard(state, event.instanceId).paidWithExOnTurn = event.withEx ? event.turn : undefined;
      return state;
    }
    case "SET_BATTLE_DAMAGE_REDIRECT": {
      findCard(state, event.instanceId).battleDamageRedirect = event.redirect;
      return state;
    }
    case "DESTROY_CARD": {
      const owner = findCardOwner(state, event.instanceId);
      const player = state.players[owner];
      const card = removeFromZone(player, event.instanceId);
      if (!card) return state;
      // W2c (GD03-110 "Destroy it" num Piloto pareado): a Unit fica em campo, sem Piloto. (Unit
      // destruída → o Piloto segue por evento próprio, `pairedPilotFollowEvents`; não mexe nisso.)
      if (card.pairedUnitId) {
        const unit = player.battleArea.find((c) => c.instanceId === card.pairedUnitId);
        if (unit) unit.pairedPilotId = undefined;
      }
      card.rested = false;
      card.damage = 0;
      card.statModifiers = [];
      card.keywordGrants = [];
      card.pairedPilotId = undefined;
      card.pairedUnitId = undefined;
      card.asPilot = undefined;
      card.attackTargetRelaxUntilTurn = undefined;
      card.cannotAttackUntilTurn = undefined;
      card.damageModifiers = undefined;
      card.battleDamageRedirect = undefined;
      // Token que deixa o campo é REMOVIDO DO JOGO, não vai pro trash
      // (Comprehensive Rules — EX Base, EX Resource, tokens de Unit). Vai pra
      // zona `exile`, igual REMOVE_CARD_FROM_GAME.
      if (card.def.isToken) {
        card.zone = "exile";
        player.exile.push(card);
        return state;
      }
      card.zone = "trash";
      // se destruir uma Unit com Pilot pareado, o Pilot também vai pro trash (ver combat.ts)
      player.trash.push(card);
      return state;
    }
    // "Removido do jogo" — diferente de DESTROY_CARD, a carta não vai pro trash, vai pra
    // zona `exile` (área de exílio, sempre pública — rodada 5, pedido do Willen de ter essa
    // zona visível no tabuleiro em vez da carta só "sumir"). Hoje usado só pelo EX Resource
    // (regra oficial: "When an EX Resource is used to pay a cost, that EX Resource is
    // removed from the game", ver deploy.ts/payCostEvents), mas o evento é genérico o
    // bastante pra qualquer token/carta que precise do mesmo destino no futuro.
    case "REMOVE_CARD_FROM_GAME": {
      const owner = findCardOwner(state, event.instanceId);
      const player = state.players[owner];
      const card = removeFromZone(player, event.instanceId);
      if (!card) return state;
      card.zone = "exile";
      card.rested = false;
      card.damage = 0;
      card.statModifiers = [];
      card.keywordGrants = [];
      card.pairedPilotId = undefined;
      card.pairedUnitId = undefined;
      card.asPilot = undefined;
      card.attackTargetRelaxUntilTurn = undefined;
      card.cannotAttackUntilTurn = undefined;
      card.damageModifiers = undefined;
      card.battleDamageRedirect = undefined;
      player.exile.push(card);
      return state;
    }
    case "DAMAGE_SHIELD": {
      const player = state.players[event.player];
      for (let i = 0; i < event.count && player.shields.length > 0; i++) {
        const shield = player.shields.shift()!;
        shield.zone = "trash";
        shield.rested = false;
        player.trash.push(shield);
      }
      return state;
    }
    case "MODIFY_STAT": {
      findCard(state, event.instanceId).statModifiers.push(event.modifier);
      return state;
    }
    case "GRANT_KEYWORD": {
      findCard(state, event.instanceId).keywordGrants.push(event.grant);
      return state;
    }
    case "CLEAR_TURN_MODIFIERS": {
      for (const player of Object.values(state.players)) {
        if (player.delayedReactions) {
          const left = player.delayedReactions.filter((d) => d.turn > event.turnNumber);
          player.delayedReactions = left.length ? left : undefined;
        }
        for (const zone of ["battleArea", "baseSection"] as const) {
          for (const card of player[zone]) {
            card.statModifiers = card.statModifiers.filter(
              (m) => !(m.duration === "endOfTurn" && m.appliedOnTurn <= event.turnNumber),
            );
            card.keywordGrants = card.keywordGrants.filter(
              (g) => !(g.duration === "endOfTurn" && g.appliedOnTurn <= event.turnNumber),
            );
            card.usedKeywordsThisTurn = [];
            // flags de turno instaladas por efeito (Athrun Zala / Archangel)
            if (card.attackTargetRelaxUntilTurn && card.attackTargetRelaxUntilTurn.turn <= event.turnNumber) {
              card.attackTargetRelaxUntilTurn = undefined;
            }
            if (card.cannotAttackUntilTurn !== undefined && card.cannotAttackUntilTurn <= event.turnNumber) {
              card.cannotAttackUntilTurn = undefined;
            }
            if (card.cannotBeAttackTargetUntilTurn !== undefined && card.cannotBeAttackTargetUntilTurn <= event.turnNumber) {
              card.cannotBeAttackTargetUntilTurn = undefined;
            }
            if (card.cannotActivateUntilTurn !== undefined && card.cannotActivateUntilTurn <= event.turnNumber) {
              card.cannotActivateUntilTurn = undefined;
            }
            if (card.battleDamageImmunityUntilTurn && card.battleDamageImmunityUntilTurn.turn <= event.turnNumber) {
              card.battleDamageImmunityUntilTurn = undefined;
            }
            if (card.damageModifiers) {
              const left = card.damageModifiers.filter((m) => m.turn > event.turnNumber);
              card.damageModifiers = left.length ? left : undefined;
            }
            if (card.battleDamageRedirect && card.battleDamageRedirect.turn <= event.turnNumber) card.battleDamageRedirect = undefined;
          }
        }
      }
      return state;
    }
    case "MARK_KEYWORD_USED": {
      findCard(state, event.instanceId).usedKeywordsThisTurn.push(event.keyword);
      return state;
    }
    case "MARK_OWN_UNIT_DESTROYED_BY_OWN_EFFECT": {
      const player = state.players[event.player];
      const prev = player.ownUnitDestroyedByOwnEffectOnTurn;
      const traits = prev && prev.turn === event.turn ? [...new Set([...prev.traits, ...event.traits])] : [...event.traits];
      player.ownUnitDestroyedByOwnEffectOnTurn = { turn: event.turn, traits };
      return state;
    }
    case "MARK_COMMAND_TRAITS_ACTIVATED": {
      const player = state.players[event.player];
      const prev = player.commandTraitsActivatedOnTurn;
      const traits = prev && prev.turn === event.turn ? [...new Set([...prev.traits, ...event.traits])] : [...event.traits];
      player.commandTraitsActivatedOnTurn = { turn: event.turn, traits };
      return state;
    }
    case "DISCARD_TO_HAND_LIMIT": {
      const player = state.players[event.player];
      if (event.byEnemyEffectTurn !== undefined && event.instanceIds.length > 0) player.discardedByEnemyEffectOnTurn = event.byEnemyEffectTurn;
      for (const id of event.instanceIds) {
        const card = removeFromZone(player, id);
        if (card) {
          card.zone = "trash";
          player.trash.push(card);
        }
      }
      return state;
    }
    case "PAIR_CARDS": {
      // Comprehensive Rules 3-3-1/5-9: Pilot é jogado direto pareado com uma
      // Unit amiga na Battle Area — não existe Pilot despareado em campo.
      const pilot = findCard(state, event.pilotId);
      const unit = findCard(state, event.unitId);
      pilot.pairedUnitId = event.unitId;
      unit.pairedPilotId = event.pilotId;
      // card Command/Pilot jogado no modo Pilot (ver CardDef.pilotMode)
      if (event.asPilotMode) pilot.asPilot = true;
      return state;
    }
    case "ATTACK_DECLARED": {
      state.combat = {
        step: "attack",
        attackerId: event.attackerId,
        attackingPlayer: event.attackingPlayer,
        defendingPlayer: event.defendingPlayer,
        originalTarget: event.target,
        currentTarget: event.target,
        actionPasses: { A: false, B: false },
        actionPriority: event.defendingPlayer,
      };
      return state;
    }
    case "SET_INDESTRUCTIBLE_BY_ENEMY_EFFECTS": {
      state.players[event.player].indestructibleByEnemyEffectsTurn = event.turn;
      return state;
    }
    case "SET_SHIELD_AREA_EFFECT_REDUCTION": {
      const player = state.players[event.player];
      const current = player.shieldAreaEffectReduction?.turn === event.turn ? player.shieldAreaEffectReduction.amount : 0;
      player.shieldAreaEffectReduction = { turn: event.turn, amount: current + event.amount };
      return state;
    }
    case "MARK_PAID_FOR_UNIT_EFFECT": {
      const player = state.players[event.player];
      const current = player.paidForUnitEffectsOnTurn?.turn === event.turn ? player.paidForUnitEffectsOnTurn.amount : 0;
      player.paidForUnitEffectsOnTurn = { turn: event.turn, amount: current + event.amount };
      return state;
    }
    case "MARK_RESOURCE_SET_ACTIVE_BY_EFFECT": {
      state.players[event.player].resourceSetActiveByEffectOnTurn = event.turn;
      return state;
    }
    case "PREVENT_BEING_ATTACK_TARGET": {
      findCard(state, event.instanceId).cannotBeAttackTargetUntilTurn = event.turn;
      return state;
    }
    case "ATTACK_TARGET_CHANGED": {
      if (state.combat) state.combat.currentTarget = { unitId: event.unitId };
      return state;
    }
    case "BLOCK_DECLARED": {
      if (state.combat) {
        state.combat.currentTarget = event.newTarget;
        state.combat.blockerUsedBy = event.blockerId;
      }
      return state;
    }
    case "ACTION_PASS": {
      if (state.combat) {
        state.combat.actionPasses[event.player] = true;
        const bothPassed = state.combat.actionPasses.A && state.combat.actionPasses.B;
        if (!bothPassed) {
          state.combat.actionPriority = event.player === "A" ? "B" : "A";
        }
      }
      return state;
    }
    case "COMBAT_STEP_CHANGE": {
      if (state.combat) {
        state.combat.step = event.step;
        if (event.step === "action") {
          state.combat.actionPasses = { A: false, B: false };
          state.combat.actionPriority = state.combat.defendingPlayer;
        }
      }
      return state;
    }
    case "BEGIN_DAMAGE_ONLY_BATTLE": {
      state.combat = {
        step: "damage",
        damageOnly: true,
        attackerId: event.attackerId,
        attackingPlayer: event.attackingPlayer,
        defendingPlayer: event.defendingPlayer,
        originalTarget: { unitId: event.targetId },
        currentTarget: { unitId: event.targetId },
        actionPasses: { A: true, B: true },
        actionPriority: event.defendingPlayer,
      };
      return state;
    }
    case "DEPLOY_AS_UNIT": {
      const owner = findCardOwner(state, event.instanceId);
      const player = state.players[owner];
      const card = removeFromZone(player, event.instanceId);
      if (!card) return state;
      const original = card.def;
      card.unitFormOf = original;
      card.def = { ...original, cardType: "UNIT", ap: event.ap, hp: event.hp, pilotMode: undefined, link: undefined };
      card.zone = "battleArea";
      card.rested = false;
      card.enteredZoneOnTurn = state.turnNumber;
      player.battleArea.push(card);
      return state;
    }
    case "COMBAT_ENDED": {
      state.combat = null;
      return state;
    }
    case "BEGIN_END_PHASE_ACTION_STEP": {
      state.endPhaseAction = { passes: { A: false, B: false }, priority: event.priority };
      return state;
    }
    case "END_PHASE_ACTION_PASS": {
      if (state.endPhaseAction) {
        state.endPhaseAction.passes[event.player] = true;
        const bothPassed = state.endPhaseAction.passes.A && state.endPhaseAction.passes.B;
        if (!bothPassed) {
          state.endPhaseAction.priority = event.player === "A" ? "B" : "A";
        }
      }
      return state;
    }
    case "ACTION_STEP_ACTED": {
      const other = event.player === "A" ? "B" : "A";
      if (state.combat?.step === "action") {
        state.combat.actionPasses = { A: false, B: false };
        state.combat.actionPriority = other;
      } else if (state.endPhaseAction) {
        state.endPhaseAction.passes = { A: false, B: false };
        state.endPhaseAction.priority = other;
      }
      return state;
    }
    case "END_END_PHASE_ACTION_STEP": {
      state.endPhaseAction = null;
      return state;
    }
    case "GAME_OVER": {
      state.gameOver = { winner: event.winner, reason: event.reason };
      return state;
    }
    case "CARD_PLAYED":
    case "ABILITY_ACTIVATED":
    case "MULLIGAN_RESOLVED":
      // narração: só entra no log
      return state;
    case "SPAWN_TOKEN": {
      // Nenhuma checagem de limite de zona (máx. 6 Units/1 Base) aqui de propósito —
      // mesma limitação já aceita pro `moveZone self->baseSection` dos Burst de Base
      // (docs/18): a primitiva de criação é genérica, quem autora o EffectSpec é
      // responsável por só usá-la onde a regra realmente permite.
      const player = state.players[event.player];
      player[event.zone].push(instantiateToken(state, event.player, event.def, event.zone, event.rested ?? false));
      return state;
    }
    case "MOVE_WITHIN_DECK": {
      const owner = findCardOwner(state, event.instanceId);
      const deck = state.players[owner].deck;
      const idx = deck.findIndex((c) => c.instanceId === event.instanceId);
      if (idx === -1) return state;
      const [card] = deck.splice(idx, 1);
      if (event.position === "top") deck.unshift(card);
      else deck.push(card);
      return state;
    }
    case "RETURN_TRASH_TO_DECK_SHUFFLE": {
      const player = state.players[event.player];
      for (const id of event.instanceIds) {
        const idx = player.trash.findIndex((c) => c.instanceId === id);
        if (idx === -1) continue;
        const [card] = player.trash.splice(idx, 1);
        card.zone = "deck";
        player.deck.push(card);
      }
      shuffleInPlace(player.deck, createRng(state.seed ^ state.eventLog.length));
      // as cartas voltaram da lixeira (públicas): sem isto o id delas apontaria a posição no deck embaralhado
      renumberByPosition(player.deck);
      return state;
    }
    case "SET_SHIELD_PROTECTION": {
      if (state.combat) {
        state.combat.shieldProtection = { maxAttackerLevel: event.maxAttackerLevel, maxAttackerAp: event.maxAttackerAp };
      }
      return state;
    }
    case "SET_UNIT_DAMAGE_PROTECTION": {
      if (state.combat) {
        state.combat.unitDamageProtection = {
          instanceId: event.instanceId,
          maxAttackerAp: event.maxAttackerAp,
          maxAttackerLevel: event.maxAttackerLevel,
          unconditional: event.unconditional,
        };
      }
      return state;
    }
    case "GRANT_ATTACK_TARGET_RELAX": {
      findCard(state, event.instanceId).attackTargetRelaxUntilTurn = {
        maxLevel: event.maxLevel,
        maxAp: event.maxAp,
        apAtMostSelf: event.apAtMostSelf,
        levelAtMostSelf: event.levelAtMostSelf,
        unpairedOnly: event.unpairedOnly,
        damagedOnly: event.damagedOnly,
        keyword: event.keyword,
        turn: event.turn,
      };
      return state;
    }
    case "GRANT_BATTLE_DAMAGE_IMMUNITY_UNTIL_TURN": {
      findCard(state, event.instanceId).battleDamageImmunityUntilTurn = { maxAttackerHp: event.maxAttackerHp, turn: event.turn };
      return state;
    }
    case "SET_CANNOT_ATTACK": {
      findCard(state, event.instanceId).cannotAttackUntilTurn = event.turn;
      return state;
    }
    case "SET_CANNOT_ACTIVATE": {
      findCard(state, event.instanceId).cannotActivateUntilTurn = event.turn;
      return state;
    }
    case "SET_PENDING_DECISION": {
      state.pendingDecision[event.player] = event.decision;
      return state;
    }
    case "CLEAR_PENDING_DECISION": {
      state.pendingDecision[event.player] = null;
      return state;
    }
    default:
      return state;
  }
}

export function applyEvents(state: GameState, events: GameEvent[]): GameState {
  return events.reduce(applyEvent, state);
}

export function findCardOwner(state: GameState, instanceId: string) {
  for (const player of Object.values(state.players)) {
    if (findCardIn(player, instanceId)) return player.id;
  }
  throw new Error(`Card instance not found: ${instanceId}`);
}

/** Uma Unit/Base é destruída quando dano marcado >= HP efetivo (Comprehensive Rules 5-5-2). */
export function isLethallyDamaged(card: CardInstance, state?: GameState): boolean {
  return card.damage >= effectiveHp(card, state);
}

/** W5 (C2) — aplica o que o dano consumiu (ver `engine/damageLayer.ts`) */
function applyDamageConsumption(state: GameState, target: CardInstance, consume: DamageConsumption | undefined): void {
  if (!consume) return;
  for (const { instanceId, marker } of consume.markers ?? []) {
    const holder = findCard(state, instanceId);
    if (!holder.usedKeywordsThisTurn.includes(marker)) holder.usedKeywordsThisTurn.push(marker);
  }
  if (consume.dropNext && target.damageModifiers) {
    const left = target.damageModifiers.filter((m) => m.scope !== "next");
    target.damageModifiers = left.length ? left : undefined;
  }
}
