import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { SimulatorMatchView } from "@/lib/api";
import type { PlayerId } from "@/modules/simulator/engine/types";
import { sfx } from "@/modules/simulator/audio/soundEffects";
import { SCENE_MS } from "@/modules/simulator/scene/sceneTiming";
import type { DeckDealMode } from "@/modules/simulator/ui";
import { getScaledDuration } from "@/modules/simulator/ui/animationSettings";
import { buildTurn1StagedViews, isPostSetupView } from "./stagedViews";

/**
 * Sequência de abertura da partida: iniciativa → decks → embaralhar → mão → Mulligan → escudos → EX → banners do
 * turno 1. Saiu de pages/SimulatorMatchPage.tsx sem mudança de lógica; os cenários estão em
 * pages/SimulatorMatchPage.opening.test.tsx.
 *
 * São dois hooks porque a fila de visões (`drainViewQueue`) fica no meio: ela LÊ a etapa (`useIntroStage`), e a
 * sequência (`useOpeningSequence`) toca o turno 1 com `playTurnStart`, que nasce depois da fila.
 */
export type IntroStage =
  | "field-ready"
  | "player-choice"
  | "field-highlight"
  | "deck-appear"
  | "deck-shuffle"
  | "deal-hand"
  | "hand-revealed"
  | "mulligan-decision"
  | "waiting-opponent-mulligan"
  | "mulligan-anim"
  | "deal-shields"
  | "ex-reveal"
  | "phase-banner"
  | "complete";

/** etapa atual da abertura, com a leitura e a espera que a fila de visões usa fora do render */
export function useIntroStage() {
  const [introStage, setIntroStage] = useState<IntroStage>("field-ready");
  const introStageRef = useRef(introStage);
  const introStageResolveRef = useRef<(() => void) | null>(null);

  // a fila de visões reavalia a cada etapa da abertura (ela pode passar a esperar justamente a visão que está na fila);
  // o ref muda antes de acordar a fila, que lê a etapa nova
  useEffect(() => {
    introStageRef.current = introStage;
    introStageResolveRef.current?.();
    introStageResolveRef.current = null;
  }, [introStage]);

  /** resolve na próxima troca de etapa, ou no tempo máximo dado */
  const waitForIntroStageChange = useCallback(
    (maxMs: number) =>
      Promise.race([
        new Promise<void>((resolve) => {
          const prev = introStageResolveRef.current;
          introStageResolveRef.current = () => {
            prev?.();
            resolve();
          };
        }),
        new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, maxMs))),
      ]),
    [],
  );

  return { introStage, setIntroStage, introStageRef, waitForIntroStageChange };
}

type OpeningSequenceOptions = {
  matchView: SimulatorMatchView | null;
  introStage: IntroStage;
  setIntroStage: Dispatch<SetStateAction<IntroStage>>;
  setupAnim: DeckDealMode | null;
  setSetupAnim: Dispatch<SetStateAction<DeckDealMode | null>>;
  /** cena da troca de mão do oponente em curso (`null` = nenhuma) */
  oppMulliganKey: number | null;
  phaseBannerQueue: string[];
  viewQueueRef: RefObject<SimulatorMatchView[]>;
  playTurnStart: (staged: ReturnType<typeof buildTurn1StagedViews>, viewerSeat: PlayerId) => Promise<void>;
};

/** avança a abertura: temporizadores das etapas, fim das animações de preparação e espera do Mulligan do oponente */
export function useOpeningSequence({
  matchView,
  introStage,
  setIntroStage,
  setupAnim,
  setSetupAnim,
  oppMulliganKey,
  phaseBannerQueue,
  viewQueueRef,
  playTurnStart,
}: OpeningSequenceOptions) {
  // fim da abertura: a mesa do turno 1 e os banners dele
  const startTurnOneBanners = useCallback(() => {
    const postSetupView = viewQueueRef.current.find((item) => isPostSetupView(item.view)) ?? matchView;
    setIntroStage("phase-banner");
    if (!postSetupView) {
      setIntroStage("complete");
      return;
    }
    void playTurnStart(buildTurn1StagedViews(postSetupView), postSetupView.seat).finally(() => setIntroStage("complete"));
  }, [matchView, playTurnStart, setIntroStage, viewQueueRef]);

  // Temporizadores automáticos das etapas sequenciais da abertura
  useEffect(() => {
    if (!matchView || introStage === "complete") return;

    if (introStage === "field-ready") {
      const t = setTimeout(() => {
        setIntroStage("player-choice");
      }, getScaledDuration(SCENE_MS.opening.fieldReady));
      return () => clearTimeout(t);
    }

    if (introStage === "field-highlight") {
      sfx.playNewtypeFlash();
      const t = setTimeout(() => {
        setIntroStage("deck-appear");
      }, getScaledDuration(SCENE_MS.opening.fieldHighlight));
      return () => clearTimeout(t);
    }

    if (introStage === "deck-appear") {
      sfx.playDeploy();
      const t = setTimeout(() => {
        setIntroStage("deck-shuffle");
        setSetupAnim("shuffle");
      }, getScaledDuration(SCENE_MS.opening.deckAppear));
      return () => clearTimeout(t);
    }

    if (introStage === "hand-revealed") {
      const t = setTimeout(() => {
        setIntroStage("mulligan-decision");
      }, getScaledDuration(SCENE_MS.opening.handRevealed));
      return () => clearTimeout(t);
    }

    // EX Base (e EX Resource de quem joga em 2º) aparecem depois dos escudos; então o turno 1 é anunciado
    if (introStage === "ex-reveal") {
      const t = setTimeout(() => startTurnOneBanners(), getScaledDuration(SCENE_MS.opening.exReveal));
      return () => clearTimeout(t);
    }
  }, [introStage, matchView, startTurnOneBanners, setIntroStage, setSetupAnim]);

  // Callback de término de animações de setup/abertura
  const handleSetupAnimDone = useCallback(() => {
    setSetupAnim(null);
    if (introStage === "deck-shuffle") {
      setIntroStage("deal-hand");
      setSetupAnim("deal-hand");
    } else if (introStage === "deal-hand") {
      setIntroStage("hand-revealed");
    } else if (introStage === "mulligan-anim") {
      // a preparação fecha quando os dois decidiram; o efeito abaixo segue para os escudos assim que a visão chegar
      setIntroStage("waiting-opponent-mulligan");
    } else if (introStage === "deal-shields") {
      setIntroStage("ex-reveal");
    }
  }, [introStage, setIntroStage, setSetupAnim]);

  // Sincronização de Mulligan: quando o oponente conclui o mulligan dele,
  // se o jogador local estava em waiting-opponent-mulligan, avança para deal-shields
  useEffect(() => {
    if (introStage !== "waiting-opponent-mulligan" || !matchView) return;
    // só segue com a preparação fechada (ninguém com Mulligan pendente): quem começa decide primeiro, e a pendência do
    // oponente só nasce depois da minha decisão — olhar só a dele fazia a abertura seguir sem esperar o bot.
    // A troca de mão do oponente termina antes dos escudos saírem.
    if (isPostSetupView(matchView.view) && oppMulliganKey === null) {
      setIntroStage("deal-shields");
      setSetupAnim("deal-shields");
    }
  }, [introStage, matchView, oppMulliganKey, setIntroStage, setSetupAnim]);

  // Recuperação de segurança: se a partida já está em andamento avançado (Turno 2+, sem mulligan ativo nem animação em curso),
  // garante que os controles do jogador fiquem liberados caso a máquina de estados tenha ficado desincronizada (ex: reconexão).
  useEffect(() => {
    if (!matchView || introStage === "complete") return;
    const v = matchView.view;
    const hasMulligan = v.pendingDecision.A?.kind === "mulligan" || v.pendingDecision.B?.kind === "mulligan";
    if (!hasMulligan && v.turnNumber > 1 && setupAnim === null && phaseBannerQueue.length === 0) {
      const t = setTimeout(() => {
        setIntroStage("complete");
      }, 1200);
      return () => clearTimeout(t);
    }
  }, [matchView, introStage, setupAnim, phaseBannerQueue, setIntroStage]);

  return { handleSetupAnimDone };
}
