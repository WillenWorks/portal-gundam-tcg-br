import { useCallback, useRef, useState } from "react";

/**
 * Fila dos banners de fase da mesa ("FASE DE AÇÕES", "FIM DE TURNO", começo de turno…), mostrados um por vez.
 * Saiu de pages/SimulatorMatchPage.tsx sem mudança de lógica.
 *
 * A fila é lida pela espera (`waitForPhaseBanners`) logo depois de enfileirar: o ref muda NA HORA. Atualizar dentro
 * do updater do setState deixava o ref vazio até o React renderizar, e a espera liberava sem banner nenhum (os
 * banners do começo de turno tocavam por cima das fases — spec simulador-cadencia-de-mesa, P3).
 */
export function usePhaseBannerQueue() {
  const [phaseBannerQueue, setPhaseBannerQueue] = useState<string[]>([]);
  const phaseBannerQueueRef = useRef<string[]>([]);
  const phaseBannerResolveRef = useRef<(() => void) | null>(null);

  const enqueuePhaseBanners = useCallback((banners: string[]) => {
    const next = [...phaseBannerQueueRef.current, ...banners];
    phaseBannerQueueRef.current = next;
    setPhaseBannerQueue(next);
  }, []);

  /** resolve quando a fila esvazia (ou no timeout de segurança, proporcional à fila, pra nunca travar) */
  const waitForPhaseBanners = useCallback(() => {
    if (phaseBannerQueueRef.current.length === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const prev = phaseBannerResolveRef.current;
      phaseBannerResolveRef.current = () => {
        prev?.();
        resolve();
      };
      const safetyMs = Math.max(3500, phaseBannerQueueRef.current.length * 1200);
      setTimeout(resolve, safetyMs);
    });
  }, []);

  /** há banner na fila AGORA (lido do ref, não do estado renderizado) */
  const hasQueuedPhaseBanners = useCallback(() => phaseBannerQueueRef.current.length > 0, []);

  /** término do banner da frente: tira da fila e, se esvaziou, libera quem estava esperando */
  const handlePhaseBannerDone = useCallback(() => {
    const next = phaseBannerQueueRef.current.slice(1);
    phaseBannerQueueRef.current = next;
    setPhaseBannerQueue(next);
    if (next.length === 0) {
      phaseBannerResolveRef.current?.();
      phaseBannerResolveRef.current = null;
    }
  }, []);

  return { phaseBannerQueue, enqueuePhaseBanners, waitForPhaseBanners, hasQueuedPhaseBanners, handlePhaseBannerDone };
}
