/* Leitura de cartas na visão do jogador (saiu de pages/SimulatorMatchPage.tsx, sem mudança de lógica). */
import { effectivePilotDef, hasKeyword, satisfiesLinkCondition, type CardInstance, type GameState, type PlayerId } from "@/modules/simulator/engine/types";
import type { HiddenCard, ViewCardInstance, ViewGameState } from "@/modules/simulator/engine/viewState";

export function isHidden(card: ViewCardInstance): card is HiddenCard {
  return "hidden" in card && (card as HiddenCard).hidden === true;
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** <High-Maneuver> do atacante (inclusive o que vem do Piloto/link) — muda o som da declaração */
export function hasHighManeuverInView(view: ViewGameState, instanceId: string): boolean {
  const card = findPublicCard(view, instanceId);
  return Boolean(card && hasKeyword(card, "High-Maneuver", view as unknown as GameState));
}

/** o Piloto pareado satisfaz o link da Unit (som de Link em vez de Pair) */
export function isLinkedInViews(views: readonly ViewGameState[], pilotId: string, unitId: string): boolean {
  const find = (id: string) => views.map((v) => findPublicCard(v, id)).find((c) => c !== null) ?? null;
  const pilot = find(pilotId);
  const unit = find(unitId);
  return Boolean(pilot && unit && satisfiesLinkCondition(effectivePilotDef(pilot), unit.def));
}

export function findPublicCard(view: ViewGameState, instanceId: string): CardInstance | null {
  for (const pid of ["A", "B"] as PlayerId[]) {
    const player = view.players[pid];
    for (const zone of ["battleArea", "baseSection", "resourceArea", "trash", "exile"] as const) {
      const found = player[zone].find((c) => c.instanceId === instanceId);
      if (found && !isHidden(found)) return found as CardInstance;
    }
  }
  return null;
}
