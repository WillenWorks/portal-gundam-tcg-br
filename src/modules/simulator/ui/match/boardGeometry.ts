/* Pontos de tela usados pelas animações da mesa (saíram de pages/SimulatorMatchPage.tsx, sem mudança de lógica). */
import type { PlayerId } from "@/modules/simulator/engine/types";
import type { ViewGameState } from "@/modules/simulator/engine/viewState";
import type { TravelPoint } from "@/modules/simulator/ui/CardTravel";

/** centro (viewport px) de um `DOMRect`, ou `null`. */
export function rectCenter(r: DOMRect | null): { x: number; y: number } | null {
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

export function deckCenter(r: DOMRect | null, mirrored = false): { x: number; y: number } | null {
  if (!r) return null;
  const x = r.left + r.width / 2;
  const y = mirrored ? r.top + r.height * 0.2 : r.bottom - r.height * 0.2;
  return { x, y };
}

/** centro da primeira carta de escudo dentro da trilha ShieldRail */
export function shieldRailCenter(r: DOMRect | null): { x: number; y: number } | null {
  if (!r) return null;
  const cardH = Math.round(r.width * (88 / 63));
  return {
    x: r.left + r.width / 2,
    y: r.top + cardH / 2,
  };
}

/** centro da carta central da mão dentro da prateleira HandFan */
export function handCenter(r: DOMRect | null, cardW?: number | null): { x: number; y: number } | null {
  if (!r) return null;
  const w = cardW && cardW > 0 ? cardW : 84;
  const cardH = Math.round(w * (88 / 63));
  return {
    x: r.left + r.width / 2,
    y: r.bottom - 4 - cardH / 2,
  };
}

/** ponto à direita da última carta da mão (onde a carta comprada entra); sem cartas, o meio da mão */
export function handLandingPoint(cardW: number | null | undefined): TravelPoint | null {
  if (typeof document === "undefined") return null;
  const cards = document.querySelectorAll("[data-hand-card]");
  const last = cards[cards.length - 1];
  if (!last) return null;
  const r = last.getBoundingClientRect();
  const w = cardW && cardW > 0 ? cardW : r.width;
  return { x: r.right + w * 0.55, y: r.top + r.height / 2 };
}

/** âncora da zona onde a carta está na mesa mostrada (de onde ela sai quando vai para a mão) */
export function zoneAnchorOf(view: ViewGameState, instanceId: string, fallbackOwner: PlayerId): string | null {
  for (const pid of ["A", "B"] as PlayerId[]) {
    const p = view.players[pid];
    if (p.trash.some((c) => c.instanceId === instanceId)) return `trashStation:${pid}`;
    if (p.exile.some((c) => c.instanceId === instanceId)) return `exileStation:${pid}`;
    if (p.shields.some((c) => c.instanceId === instanceId)) return `shieldRail:${pid}`;
    if (p.deck.some((c) => c.instanceId === instanceId)) return `deckStation:${pid}`;
  }
  return `deckStation:${fallbackOwner}`;
}

/** centro da carta da minha mão (a jogada sai dela) */
export function handCardPoint(instanceId: string): TravelPoint | null {
  if (typeof document === "undefined") return null;
  const el = document.querySelector(`[data-hand-card="${CSS.escape(instanceId)}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** borda direita de uma faixa (mão do oponente, linha de recursos): onde a carta nova entra */
export function rightEdgeOf(r: DOMRect | null): TravelPoint | null {
  if (!r) return null;
  return { x: r.right, y: r.top + r.height / 2 };
}
