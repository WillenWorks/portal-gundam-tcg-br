import type { CardInstance, GameEvent, GameState, PlayerId } from "./types";
import { effectiveHp, effectivePilotDef, hasKeyword, hasTrait, keywordValue, otherPlayer, satisfiesLinkCondition } from "./types";
import { applyEvents, findCard } from "./events";
import { incomingDamage } from "./damageLayer";

/**
 * Keywords oficiais que não fazem parte da sequência de combate (essas
 * ficam em combat.ts: Blocker, First Strike, High-Maneuver, Breach,
 * Suppression). Aqui: Support (ação de Main Phase) e Repair (gatilho de End
 * Phase). 【Once per Turn】 é tratado como uma trava genérica reaproveitada
 * pelas duas.
 *
 * Ver docs/18 "Keywords oficiais → mapeamento pra DSL".
 */

/** <Support N>: [Activate·Main], rest, +N AP em outra Unit amiga neste turno. */
export function activateSupport(state: GameState, sourceId: string, targetId: string): GameState {
  if (state.phase !== "main") throw new Error("<Support> só pode ser ativado na Main Phase");
  if (state.combat) throw new Error("<Support> não pode ser ativado durante um combate");

  const source = findCard(state, sourceId);
  const target = findCard(state, targetId);

  if (source.owner !== state.activePlayer) throw new Error("Só o jogador ativo pode ativar <Support>");
  if (source.zone !== "battleArea") throw new Error("<Support> só pode ser ativado por Unit na Battle Area");
  if (source.rested) throw new Error("Unit rested não pode ativar <Support>");
  if (!hasKeyword(source, "Support", state)) throw new Error("Essa Unit não tem <Support>");
  if (targetId === sourceId) throw new Error("<Support> precisa mirar em outra Unit amiga");
  if (target.owner !== state.activePlayer || target.zone !== "battleArea") {
    throw new Error("<Support> só pode mirar em outra Unit amiga na Battle Area");
  }
  if (source.def.oncePerTurn && source.usedKeywordsThisTurn.includes("Support")) {
    throw new Error("【Once per Turn】: <Support> dessa instância já foi usado neste turno");
  }

  const amount = keywordValue(source, "Support", state) ?? 0;
  const events: GameEvent[] = [
    { type: "REST_CARD", instanceId: sourceId },
    {
      type: "MODIFY_STAT",
      instanceId: targetId,
      modifier: { stat: "ap", amount, duration: "endOfTurn", appliedOnTurn: state.turnNumber, appliedBy: source.owner },
    },
  ];
  if (source.def.oncePerTurn) {
    events.push({ type: "MARK_KEYWORD_USED", instanceId: sourceId, keyword: "Support" });
  }

  // GD01-046 Buster Gundam (Lote 5) — usar o PRÓPRIO <Support> (com Pilot/alvo certos) reativa
  // a própria fonte, cancelando o "custo" de rest que a REST_CARD acima acabou de aplicar.
  const onSupportUsed = source.def.onSupportUsed;
  if (onSupportUsed) {
    const pilot = source.pairedPilotId ? findCard(state, source.pairedPilotId) : undefined;
    const pilotOk = !onSupportUsed.requiresPairedPilotTrait || (!!pilot && (effectivePilotDef(pilot).traits ?? []).includes(onSupportUsed.requiresPairedPilotTrait));
    const targetOk = !onSupportUsed.requiresTargetTrait || hasTrait(target, onSupportUsed.requiresTargetTrait, state);
    const usageMarker = "onSupportUsed";
    const alreadyUsed = !!onSupportUsed.oncePerTurn && source.usedKeywordsThisTurn.includes(usageMarker);
    if (pilotOk && targetOk && !alreadyUsed) {
      events.push({ type: "SET_ACTIVE", instanceId: sourceId });
      if (onSupportUsed.oncePerTurn) events.push({ type: "MARK_KEYWORD_USED", instanceId: sourceId, keyword: usageMarker });
    }
  }

  return applyEvents(state, events);
}

/**
 * <Repair N>: no fim do turno, cura N HP (acumula, sem limite descrito nas
 * regras além do HP máximo — `HEAL_UNIT` já não deixa dano ficar negativo).
 * Roda pra Units/Bases do jogador ativo — quem tem <Repair> some o próprio
 * dano no fim do turno em que controla a carta.
 */
export function computeRepairEvents(state: GameState, player: PlayerId): GameEvent[] {
  const events: GameEvent[] = [];
  const owner = state.players[player];
  for (const zone of ["battleArea", "baseSection"] as const) {
    for (const card of owner[zone]) {
      const repairValue = keywordValue(card, "Repair", state);
      if (repairValue && repairValue > 0 && card.damage > 0) {
        events.push({ type: "HEAL_UNIT", instanceId: card.instanceId, amount: repairValue });
        events.push(...selfHealReactionEvents(card, state));
      }
    }
  }
  return events;
}

/**
 * GD02-085 Four Murasame — "【During Link】【Once per Turn】During your turn, when this Unit
 * recovers HP, if you have 4 or less cards in your hand, draw 1." Autorada no PILOT — "this
 * Unit" é a Unit pareada, por isso checa tanto o próprio `card.def` quanto o do Pilot pareado
 * (mesma convenção de `resolveSelfUnit`, duplicada aqui pra evitar import circular com
 * content/predicates.ts). Chamado de todo caminho que gera `HEAL_UNIT`: `computeRepairEvents`
 * (auto-heal), case "heal" de `effectSpec.ts` (efeito) e os gatilhos de combate de `combat.ts`
 * (`healSelf` em `combatTriggers` e "heal" em `allyCombatTriggers`).
 */
export function selfHealReactionEvents(card: CardInstance, state: GameState): GameEvent[] {
  const pilot = card.pairedPilotId ? state.players[card.owner].battleArea.find((c) => c.instanceId === card.pairedPilotId) : undefined;
  const reaction = card.def.onSelfHeal ?? pilot?.def.onSelfHeal;
  if (!reaction) return [];
  if (reaction.duringLinkOnly && !(pilot && satisfiesLinkCondition(effectivePilotDef(pilot), card.def))) return [];
  if (reaction.duringPairOnly && !pilot) return [];
  if (card.owner !== state.activePlayer) return []; // "during your turn"
  if (reaction.requiresHandCountAtMost !== undefined && state.players[card.owner].hand.length > reaction.requiresHandCountAtMost) return [];
  const usageMarker = "onSelfHeal";
  if (reaction.oncePerTurn && card.usedKeywordsThisTurn.includes(usageMarker)) return [];
  const events: GameEvent[] = [];
  if (reaction.damageRestedEnemy) {
    // W11 — EB01-004 "choose 1 rested enemy Unit. Deal 1 damage to it." — sem alvo, a habilidade não se gasta
    const target = pickRestedEnemyForDamage(card, state, reaction.damageRestedEnemy);
    if (!target) return [];
    if (reaction.oncePerTurn) events.push({ type: "MARK_KEYWORD_USED", instanceId: card.instanceId, keyword: usageMarker });
    const pilot = card.pairedPilotId ? findCard(state, card.pairedPilotId) : undefined;
    const sourceId = card.def.onSelfHeal ? card.instanceId : (pilot?.instanceId ?? card.instanceId);
    const hit = incomingDamage(state, target, reaction.damageRestedEnemy, { kind: "effect", controller: card.owner, sourceId });
    events.push({ type: "DAMAGE_UNIT", instanceId: target.instanceId, amount: hit.amount, consume: hit.consume });
    return events;
  }
  if (reaction.oncePerTurn) events.push({ type: "MARK_KEYWORD_USED", instanceId: card.instanceId, keyword: usageMarker });
  const deck = state.players[card.owner].deck;
  events.push({ type: "DRAW_CARD", player: card.owner, from: "deck", instanceId: deck[0]?.instanceId ?? null });
  return events;
}

/**
 * Alvo de "choose 1 rested enemy Unit. Deal N damage to it." disparado no meio do Repair (fim de turno, sem pausa
 * possível): a que o dano destrói, a de maior Lv., depois a de menos HP restante.
 */
function pickRestedEnemyForDamage(card: CardInstance, state: GameState, amount: number): CardInstance | undefined {
  const remaining = (u: CardInstance) => effectiveHp(u, state) - u.damage;
  return state.players[otherPlayer(card.owner)].battleArea
    .filter((u) => u.def.cardType === "UNIT" && u.rested)
    .sort(
      (a, b) =>
        Number(remaining(b) <= amount) - Number(remaining(a) <= amount) ||
        (b.def.level ?? 0) - (a.def.level ?? 0) ||
        remaining(a) - remaining(b),
    )[0];
}

export function runRepairStep(state: GameState, player: PlayerId): GameState {
  return applyEvents(state, computeRepairEvents(state, player));
}
