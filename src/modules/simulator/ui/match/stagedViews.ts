/* Visões intermediárias da virada de turno (saíram de pages/SimulatorMatchPage.tsx, sem mudança de lógica). */
import type { SimulatorMatchView } from "@/lib/api";
import type { CardInstance } from "@/modules/simulator/engine/types";
import type { ViewGameState, ViewPlayerState } from "@/modules/simulator/engine/viewState";
import { isHidden } from "./viewCards";

/**
 * View já saiu da preparação (mulligan). `Phase` não tem valor "setup" — a
 * preparação é só o período com mulligan pendente em algum assento.
 */
export function isPostSetupView(view: ViewGameState): boolean {
  return view.pendingDecision.A?.kind !== "mulligan" && view.pendingDecision.B?.kind !== "mulligan";
}

/**
 * Banners de encerramento do turno anterior, mostrados na virada de turno. O
 * turno só muda depois que o Action Step da End Phase terminou com os dois
 * jogadores passando (`passEndPhaseAction` -> `END_END_PHASE_ACTION_STEP` ->
 * `finishEndPhaseAndAdvance`), então "FIM DE TURNO" aqui é fato público — o
 * cliente não precisa (nem pode) saber se o oponente tinha jogada. Se a view
 * anterior já estava na End Phase, "FASE DE AÇÕES" já foi anunciada pelo
 * efeito da End Phase; senão (auto-pass dos dois resolvido inteiro no
 * servidor numa resposta só) ela é anunciada aqui, antes do fim.
 */
export function endOfTurnBanners(prevView: ViewGameState): string[] {
  const actionStepAlreadyAnnounced = prevView.phase === "end" || prevView.endPhaseAction !== null;
  return actionStepAlreadyAnnounced ? ["FIM DE TURNO"] : ["FASE DE AÇÕES", "FIM DE TURNO"];
}

/** visão intermediária de animação: o menu do motor é do estado final, então nenhuma jogada fica disponível nela */
export function heldFromMenu(mv: SimulatorMatchView): Pick<SimulatorMatchView, "legalMenu"> {
  return mv.legalMenu ? { legalMenu: { active: false, entries: [], passes: [] } } : {};
}

export function buildTurnStagedViews(
  prevView: ViewGameState,
  incoming: SimulatorMatchView,
): {
  viewAnnounced: SimulatorMatchView;
  viewRecovery: SimulatorMatchView;
  viewDraw: SimulatorMatchView;
  viewMain: SimulatorMatchView;
} {
  const active = incoming.view.activePlayer;
  const prevActivePlayer = prevView.players[active];
  const incomingActivePlayer = incoming.view.players[active];

  // 1. viewAnnounced: mantém as unidades descansadas (rested) e mão/deck do turno anterior
  const viewAnnounced: SimulatorMatchView = {
    ...incoming,
    ...heldFromMenu(incoming),
    view: {
      ...incoming.view,
      phase: "start",
      players: {
        ...incoming.view.players,
        [active]: {
          ...incomingActivePlayer,
          battleArea: prevActivePlayer.battleArea,
          baseSection: prevActivePlayer.baseSection,
          resourceArea: prevActivePlayer.resourceArea,
          hand: prevActivePlayer.hand,
          deck: prevActivePlayer.deck,
          counts: {
            ...incomingActivePlayer.counts,
            hand: prevActivePlayer.counts.hand,
            deck: prevActivePlayer.counts.deck,
            resourceDeck: prevActivePlayer.counts.resourceDeck,
            resourceArea: prevActivePlayer.counts.resourceArea,
          },
        },
      },
    },
  };

  // 2. viewRecovery: unidades destombam (rested: false), mas a mão/deck continuam antes da compra
  const viewRecovery: SimulatorMatchView = {
    ...incoming,
    ...heldFromMenu(incoming),
    view: {
      ...incoming.view,
      phase: "start",
      players: {
        ...incoming.view.players,
        [active]: {
          ...incomingActivePlayer,
          battleArea: prevActivePlayer.battleArea.map((c) => (isHidden(c) ? c : { ...c, rested: false })),
          baseSection: prevActivePlayer.baseSection.map((c) => (isHidden(c) ? c : { ...c, rested: false })),
          resourceArea: prevActivePlayer.resourceArea.map((c) => (isHidden(c) ? c : { ...c, rested: false })),
          hand: prevActivePlayer.hand,
          deck: prevActivePlayer.deck,
          counts: {
            ...incomingActivePlayer.counts,
            hand: prevActivePlayer.counts.hand,
            deck: prevActivePlayer.counts.deck,
            resourceDeck: prevActivePlayer.counts.resourceDeck,
            resourceArea: prevActivePlayer.counts.resourceArea,
          },
        },
      },
    },
  };

  // 3. viewDraw: mão recebe a carta recém-comprada de incomingView, deck decrementa
  const viewDraw: SimulatorMatchView = {
    ...incoming,
    ...heldFromMenu(incoming),
    view: {
      ...incoming.view,
      phase: "draw",
      players: {
        ...incoming.view.players,
        [active]: {
          ...incomingActivePlayer,
          battleArea: prevActivePlayer.battleArea.map((c) => (isHidden(c) ? c : { ...c, rested: false })),
          baseSection: prevActivePlayer.baseSection.map((c) => (isHidden(c) ? c : { ...c, rested: false })),
          resourceArea: prevActivePlayer.resourceArea.map((c) => (isHidden(c) ? c : { ...c, rested: false })),
          hand: incomingActivePlayer.hand,
          deck: incomingActivePlayer.deck,
          counts: {
            ...incomingActivePlayer.counts,
            resourceDeck: prevActivePlayer.counts.resourceDeck,
            resourceArea: prevActivePlayer.counts.resourceArea,
          },
        },
      },
    },
  };

  // 4. viewMain: visão completa pós-recursos e Main Phase
  const viewMain = incoming;

  return { viewAnnounced, viewRecovery, viewDraw, viewMain };
}

export function buildTurn1StagedViews(current: SimulatorMatchView): {
  viewAnnounced: SimulatorMatchView;
  viewRecovery: SimulatorMatchView;
  viewDraw: SimulatorMatchView;
  viewMain: SimulatorMatchView;
} {
  const active = current.view.activePlayer;
  const pState = current.view.players[active];
  const handBeforeDraw = pState.hand.slice(0, 5);
  const countsBeforeDraw = {
    ...pState.counts,
    hand: Math.min(5, pState.counts.hand),
    deck: pState.counts.deck + (pState.hand.length > 5 ? 1 : 0),
  };

  const viewBeforeDraw: SimulatorMatchView = {
    ...current,
    ...heldFromMenu(current),
    view: {
      ...current.view,
      phase: "start",
      players: {
        ...current.view.players,
        [active]: {
          ...pState,
          hand: handBeforeDraw,
          counts: countsBeforeDraw,
        },
      },
    },
  };

  // o recurso posto neste turno só aparece na Resource Phase (o EX Resource já estava na mesa)
  const withoutPlacedResource = (p: ViewPlayerState): ViewPlayerState => {
    const resourceArea = p.resourceArea.filter((c) => isHidden(c) || (c as CardInstance).def.isToken);
    return { ...p, resourceArea, counts: { ...p.counts, resourceArea: resourceArea.length, resourceDeck: p.counts.resourceDeck + (p.resourceArea.length - resourceArea.length) } };
  };
  const viewBeforeResource = (v: SimulatorMatchView): SimulatorMatchView => ({
    ...v,
    view: { ...v.view, players: { ...v.view.players, [active]: withoutPlacedResource(v.view.players[active]) } },
  });

  const viewDraw: SimulatorMatchView = {
    ...current,
    ...heldFromMenu(current),
    view: {
      ...current.view,
      phase: "draw",
    },
  };

  return {
    viewAnnounced: viewBeforeResource(viewBeforeDraw),
    viewRecovery: viewBeforeResource(viewBeforeDraw),
    viewDraw: viewBeforeResource(viewDraw),
    viewMain: current,
  };
}
