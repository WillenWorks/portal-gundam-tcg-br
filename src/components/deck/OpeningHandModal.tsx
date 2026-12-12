import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import gundamCardBack from "@/assets/gundam-card-back.png";
import { buildDeckPopulation, shuffleDraw } from "@/lib/deck-sampling";
import { earliestPlayableTurn, evaluateOpeningHandAgainstDeck, scoreOpeningHand, type HandVerdict } from "@/lib/opening-hand-score";
import { useSiteLanguage, type Localized } from "@/i18n/siteLanguage";

export interface OpeningHandCard {
  id: string;
  name?: string;
  namePt?: string;
  imageUrl?: string | null;
  imageMediumUrl?: string | null;
  cost?: number;
  level?: number | null;
  type?: string | null;
  cardType?: string | null;
  quantity: number;
  section?: string;
}

export { buildDeckPopulation, shuffleDraw };

const VERDICT_STYLE: Record<HandVerdict, { label: Localized; className: string }> = {
  MULLIGAN: { label: { pt: "Sugestão: Mulligan", en: "Suggestion: Mulligan" }, className: "text-red-400" },
  SITUACIONAL: { label: { pt: "Sugestão: situacional", en: "Suggestion: situational" }, className: "text-amber-400/90" },
  MANTER: { label: { pt: "Sugestão: Manter", en: "Suggestion: Keep" }, className: "text-emerald-400" },
};

interface OpeningHandModalProps {
  open: boolean;
  onClose: () => void;
  cards: OpeningHandCard[];
}

export function OpeningHandModal({ open, onClose, cards }: OpeningHandModalProps) {
  const { tr } = useSiteLanguage();
  const [hand, setHand] = useState<OpeningHandCard[]>([]);
  // Teste de mão livre: o deck inteiro é embaralhado uma vez; a mão inicial são as 5
  // primeiras e "Comprar 1" pega a próxima do topo, sem repetir cartas.
  const [library, setLibrary] = useState<OpeningHandCard[]>([]);
  const [drawn, setDrawn] = useState<OpeningHandCard[]>([]);
  const [revealCount, setRevealCount] = useState(0);
  const [round, setRound] = useState(0);

  const mainRows = useMemo(() => {
    return cards.filter((c) => !c.section || c.section === "main");
  }, [cards]);

  const population = useMemo(() => buildDeckPopulation(mainRows), [mainRows]);

  const draw = () => {
    const shuffled = shuffleDraw(population, population.length);
    const opening = Math.min(5, shuffled.length);
    setHand(shuffled.slice(0, opening));
    setLibrary(shuffled.slice(opening));
    setDrawn([]);
    setRound((r) => r + 1);
  };

  const drawOne = () => {
    if (!library.length) return;
    setDrawn((current) => [...current, library[0]]);
    setLibrary((current) => current.slice(1));
  };

  useEffect(() => {
    if (open) draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!hand.length) return;
    setRevealCount(0);
    let i = 0;
    const timer = window.setInterval(() => {
      i += 1;
      setRevealCount(i);
      if (i >= hand.length) window.clearInterval(timer);
    }, 320);
    return () => window.clearInterval(timer);
  }, [round, hand.length]);

  // Nota de Abertura real (custo + nível + tipo) e comparação estatística contra o
  // próprio deck -- ver src/lib/opening-hand-score.ts pro motivo de não usar mais só
  // "custo <= 1" pra decidir se a mão é jogável no T1.
  const handBreakdown = useMemo(() => scoreOpeningHand(hand), [hand]);
  const done = revealCount >= hand.length;
  const verdict = useMemo(() => (done && hand.length ? evaluateOpeningHandAgainstDeck(hand, mainRows) : null), [done, hand, mainRows]);

  if (!open) return null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-3xl max-h-[92vh] overflow-y-auto border-white/10 bg-slate-950 text-white shadow-2xl">
        <div className="border-b border-white/10 pb-3">
          <p className="text-xs font-mono uppercase tracking-[0.2em] text-primary">{tr("Diretriz Tática OZ · Simulação de Curva", "Curve Simulation")}</p>
          <DialogTitle className="font-heading text-2xl uppercase tracking-wider text-white">{tr("Simulador de Mão Inicial (Draw)", "Opening Hand Simulator")}</DialogTitle>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            {tr("5 cartas sorteadas do deck principal embaralhado. \"Comprar 1 carta\" puxa a próxima do topo, para testar os primeiros turnos; \"Nova mão\" embaralha tudo de novo (nova partida ou Mulligan).", "5 cards drawn from the shuffled main deck. \"Draw 1 card\" takes the next card from the top to test the first turns; \"New hand\" reshuffles everything (new game or Mulligan).")}
          </p>
        </div>

        {population.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-400">{tr("O deck principal não possui cartas para sortear.", "The main deck has no cards to draw.")}</p>
        ) : (
          <>
            <div className="flex flex-wrap justify-center gap-3 py-6">
              {hand.map((card, index) => {
                const revealed = index < revealCount;
                const image = card.imageMediumUrl || card.imageUrl;
                const earliestTurn = earliestPlayableTurn(card);
                const isEarlyBoardCard = ["UNIT", "BASE"].includes((card.type || card.cardType || "").toUpperCase()) && earliestTurn <= 2;
                return (
                  <motion.div
                    key={`${round}-${index}`}
                    initial={{ opacity: 0, y: 24, scale: 0.88 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: index * 0.08, duration: 0.28, ease: "easeOut" }}
                    className="h-[196px] w-[140px] shrink-0"
                    style={{ perspective: 800 }}
                  >
                    <motion.div
                      className="relative h-full w-full rounded-md shadow-md"
                      animate={{ rotateY: revealed ? 180 : 0 }}
                      transition={{ duration: 0.38, ease: "easeInOut", delay: revealed ? index * 0.08 : 0 }}
                      style={{ transformStyle: "preserve-3d" }}
                    >
                      <div className="absolute inset-0 overflow-hidden rounded-md border border-primary/30 bg-slate-900" style={{ backfaceVisibility: "hidden" }}>
                        <img loading="lazy" decoding="async" src={gundamCardBack} alt="" className="h-full w-full object-cover" />
                      </div>
                      <div className="absolute inset-0 overflow-hidden rounded-md border border-white/15 bg-slate-950/80" style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
                        {image ? <img loading="lazy" decoding="async" src={image} alt={card.namePt || card.name || tr("Carta", "Card")} className="h-full w-full object-cover" /> : null}
                        <span
                          className={`absolute left-1 top-1 rounded-none border px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-[0.08em] ${
                            isEarlyBoardCard ? "border-emerald-400/60 bg-emerald-950/80 text-emerald-300" : "border-white/20 bg-slate-950/80 text-slate-400"
                          }`}
                        >
                          T{Math.max(earliestTurn, 1)} · {(card.type || card.cardType || "?").slice(0, 4)}
                        </span>
                      </div>
                    </motion.div>
                  </motion.div>
                );
              })}
            </div>

            {drawn.length ? (
              <div className="border-t border-white/10 pb-4 pt-3">
                <p className="mb-2 text-[11px] uppercase tracking-[0.18em] text-slate-500">
                  {tr(`Compradas depois da mão inicial · ${drawn.length}`, `Drawn after the opening hand · ${drawn.length}`)}
                </p>
                <div className="flex flex-wrap gap-2">
                  {drawn.map((card, index) => {
                    const image = card.imageMediumUrl || card.imageUrl;
                    return (
                      <motion.div
                        key={`${round}-extra-${index}`}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className="relative h-[126px] w-[90px] shrink-0 overflow-hidden rounded-md border border-white/15 bg-slate-950/80"
                        title={card.namePt || card.name || undefined}
                      >
                        {image ? <img loading="lazy" decoding="async" src={image} alt={card.namePt || card.name || tr("Carta", "Card")} className="h-full w-full object-cover" /> : (
                          <span className="flex h-full items-center justify-center p-1 text-center text-[10px] text-slate-400">{card.namePt || card.name}</span>
                        )}
                        <span className="absolute left-1 top-1 rounded-none border border-white/20 bg-slate-950/80 px-1 py-0.5 text-[9px] font-mono text-slate-300">+{index + 1}</span>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
              <div className="text-xs text-slate-300">
                {done && verdict ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-white">{tr("Nota de Abertura", "Opening Score")}: {handBreakdown.score}/100</span>
                    <span className="text-slate-500">
                      ({tr("média do deck", "deck average")}: {verdict.deckMeanScore} · {tr("percentil", "percentile")} {verdict.percentile})
                    </span>
                    <span className={`font-semibold ${VERDICT_STYLE[verdict.verdict].className}`}>{tr(VERDICT_STYLE[verdict.verdict].label)}</span>
                    <span className="w-full text-[11px] text-slate-500">
                      {tr(`${handBreakdown.earlyUnitCount} Unidade(s) e ${handBreakdown.earlyBoardCount - handBreakdown.earlyUnitCount} Base(s) jogável(is) até o T2`, `${handBreakdown.earlyUnitCount} Unit(s) and ${handBreakdown.earlyBoardCount - handBreakdown.earlyUnitCount} Base(s) playable by T2`)}
                      {handBreakdown.supportOnlyCount ? tr(` · ${handBreakdown.supportOnlyCount} Piloto/Comando sem desenvolvimento de campo próprio`, ` · ${handBreakdown.supportOnlyCount} Pilot/Command with no board of its own`) : ""}
                    </span>
                  </div>
                ) : (
                  <span className="animate-pulse text-cyan-400">{tr("Embaralhando e comprando cartas...", "Shuffling and drawing...")}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-500">{tr(`${library.length} no deck`, `${library.length} left in deck`)}</span>
                <Button variant="outline" className="border-white/20 text-xs uppercase tracking-wider" onClick={drawOne} disabled={!done || !library.length}>
                  {tr("Comprar 1 carta", "Draw 1 card")}
                </Button>
                <Button variant="outline" className="border-white/20 text-xs uppercase tracking-wider" onClick={draw}>
                  {tr("Nova mão (Mulligan)", "New hand (Mulligan)")}
                </Button>
                <Button variant="ghost" className="text-xs uppercase tracking-wider text-slate-400 hover:text-white" onClick={onClose}>
                  {tr("Fechar", "Close")}
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
