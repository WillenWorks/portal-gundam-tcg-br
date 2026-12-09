import type { CardInstance, GameState, PlayerId } from "../types";
import type { LegalAction } from "../legalActions";

/**
 * Valor de uma escolha de descarte da mão (`handDiscard` de 【When Paired】/【Deploy】 "Draw 1. Then, discard 1.").
 * Sem isto todas as cartas empatavam e o bot descartava ao acaso — jogava fora a Master Gundam no Domon em vez da
 * Special Move que ele ativaria de graça.
 *
 * - descartar carta com o traço que rende efeito extra (`rewardTrait`) é o melhor;
 * - entre as demais, descarta a que menos falta faz: Units de nível alto pesam mais que Commands e Pilotos.
 */
export const DISCARD_REWARD_BONUS = 25;

/** quanto vale manter a carta na mão (escala da pontuação das policies; só a ordem importa) */
export function handKeepValue(card: CardInstance): number {
  const def = card.def;
  const level = def.level ?? 0;
  if (def.cardType === "UNIT") return 4 + level + ((def.ap ?? 0) + (def.hp ?? 0)) / 2;
  if (def.cardType === "PILOT") return 3 + level / 2;
  if (def.cardType === "BASE") return 2;
  return 2 + level / 2; // COMMAND
}

/**
 * Ajuste de pontuação de um `resolveAbility` pelas cartas que ele descarta. 0 quando nenhuma resolução é um
 * descarte da mão — a pontuação de alvo continua com a policy.
 */
export function discardChoiceScore(state: GameState, me: PlayerId, action: Extract<LegalAction, { kind: "resolveAbility" }>): number {
  const pending = state.pendingDecision[me];
  if (pending?.kind !== "abilityResolution") return 0;
  const hand = state.players[me].hand;
  let score = 0;
  for (const r of action.resolutions) {
    if (!r.activate) continue;
    const discard = pending.queue.find((q) => q.specId === r.specId)?.handDiscard;
    if (!discard) continue;
    for (const id of r.targetIds) {
      const card = hand.find((c) => c.instanceId === id);
      if (!card) continue;
      score -= handKeepValue(card);
      if (discard.rewardTrait && (card.def.traits ?? []).includes(discard.rewardTrait)) score += DISCARD_REWARD_BONUS;
    }
  }
  return score;
}
