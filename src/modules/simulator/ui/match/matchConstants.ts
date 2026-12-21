/* Constantes da tela de partida (saíram de pages/SimulatorMatchPage.tsx, sem mudança de valor). */
import type { Localized } from "@/i18n/siteLanguage";
import type { DeckDealMode } from "@/modules/simulator/ui";

export const PHASE_LABEL: Record<string, Localized> = {
  start: { pt: "Manutenção", en: "Start" },
  draw: { pt: "Compra", en: "Draw" },
  resource: { pt: "Recurso", en: "Resource" },
  main: { pt: "Principal", en: "Main" },
  end: { pt: "Final", en: "End" },
};
/** Espelha `ABANDON_THRESHOLD_MS` do servidor (matchStore.ts) -- só usado aqui pra habilitar o botão na hora certa; quem decide de verdade é sempre o servidor. */
export const ABANDON_THRESHOLD_MS = 180_000;
/** chave do alvo do 【Burst】 no mapa de alvos clicáveis do tabuleiro (não colide com specId, que tem o código da carta) */
export const BURST_TARGET_KEY = "burst";
/** Retrato + tela pequena: em vez de girar o board via CSS (bugava toque/overflow),
 *  mostramos o `RotateDevicePrompt` pedindo o modo paisagem (Sprint 4). */
export const PORTRAIT_QUERY = "(max-width: 900px) and (orientation: portrait)";
/** A partir daqui há folga lateral pras asas (inspetor de carta + log). */
export const WIDE_QUERY = "(min-width: 1400px)";
/** faixa "mobile" — solta a trava de 16:9 do canvas (o tabuleiro usa toda a
 *  área entre o topo e o `ActionDock` em vez de sobrar espaço e encolher). */
export const MOBILE_QUERY = "(max-width: 1023px)";
/** Rota pra onde "Sair"/fim de jogo devolvem o jogador (a "Minha Área" do portal, com o shell/nav normal). */
export const EXIT_ROUTE = "/portal";
/** Ao encerrar a partida (fim de jogo por qualquer motivo), o jogador é levado de volta ao site depois disso. */
export const GAME_OVER_REDIRECT_MS = 8_000;
/** "Nova leva de correções" (item 3, plano v2) — rede de segurança da fila de
 *  reprodução de views: se uma animação (lunge de ataque, revelação de Burst)
 *  nunca chamar seu callback de conclusão por causa de algum bug, a fila força
 *  o avanço pro próximo item em vez de travar a partida pra sempre. NÃO é
 *  escalada por `getScaledDuration` — é uma rede de segurança contra bug, não
 *  uma duração de animação de verdade (não deve variar com a velocidade
 *  escolhida pelo jogador). */
export const VIEW_QUEUE_ITEM_TIMEOUT_MS = 5_000;

/** Frente 4 (feedback Willen 4ª rodada) — rótulos da `DeckDealAnimation` ligada
 *  ao fluxo real (compra inicial / mulligan / montagem de escudos). */
export const SETUP_ANIM_LABEL: Record<DeckDealMode, Localized> = {
  shuffle: { pt: "Embaralhando…", en: "Shuffling…" },
  "deal-hand": { pt: "Comprando a mão inicial…", en: "Drawing the opening hand…" },
  mulligan: { pt: "Refazendo a mão (Mulligan)…", en: "Redrawing the hand (Mulligan)…" },
  "deal-shields": { pt: "Montando os escudos…", en: "Setting up shields…" },
  "single-draw": { pt: "Comprando…", en: "Drawing…" },
};
