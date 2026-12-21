/* Tipos da tela de partida (saíram de pages/SimulatorMatchPage.tsx). */
import type { CardInstance } from "@/modules/simulator/engine/types";

export type PendingAction =
  | { kind: "deploy" | "command"; cardInstanceId: string; trigger?: "Main" | "Action"; sacrificeInstanceId?: string; altDiscardId?: string }
  /** 【Activate·Main】 de carta em campo (Etapa 3) — `cardInstanceId` = a carta em campo. */
  | { kind: "activateAbility"; cardInstanceId: string; abilityCost: number; abilityNeedsTarget: boolean; cardName: string };
/** Um jeito de jogar a carta em preview. Cards Command/Pilot (`def.pilotMode`) têm 2 modos ("Jogar como Comando" / "Jogar como Piloto"); o resto tem 1. */
export type HandPlayMode = { label: string; run: () => void };
/** Preview compacto aberto ao clicar numa carta da mão -- substitui o antigo botão "Jogar" minúsculo. */
export type HandPreview = { card: CardInstance; blockedReason?: string; modes: HandPlayMode[] };
