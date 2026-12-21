import { useEffect, useMemo, useRef, useState } from "react";
import { Database, ExternalLink, Info, ShieldCheck, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { MetagameProvenance, TournamentProvenanceItem } from "@/lib/api";
import { TOURNAMENT_TIER_OPTIONS } from "@/lib/gundam-catalog";

export const SOURCE_LABEL: Record<"report" | "system", string> = {
  report: "Torneio reportado",
  system: "Evento no site",
};

const tierLabel = (tier?: string | null) =>
  TOURNAMENT_TIER_OPTIONS.find((t) => t.value === tier)?.label || tier || "Torneio Registrado";

function formatDatePtBr(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const d = new Date(raw);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch {
    return null;
  }
}

function formatPeriod(start?: string | null, end?: string | null): string | null {
  const s = formatDatePtBr(start);
  const e = formatDatePtBr(end);
  if (s && e) {
    if (s === e) return `em ${s}`;
    return `de ${s} a ${e}`;
  }
  if (s) return `a partir de ${s}`;
  if (e) return `até ${e}`;
  return null;
}

export interface DataSourceNoteProps {
  provenance?: MetagameProvenance | null;
  totalDecks?: number;
  totalTournaments?: number;
  startDate?: string | null;
  endDate?: string | null;
  tournaments?: TournamentProvenanceItem[];
  labelPrefix?: string;
  weightNote?: string;
  className?: string;
  variant?: "inline" | "badge" | "card" | "banner";
  archetypeName?: string;
}

export function DataSourceNote({
  provenance,
  totalDecks: directDecks,
  totalTournaments: directTournaments,
  startDate: directStart,
  endDate: directEnd,
  tournaments: directTournamentsList,
  labelPrefix = "Baseado em",
  weightNote,
  className = "",
  variant = "inline",
  archetypeName,
}: DataSourceNoteProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedTier, setSelectedTier] = useState<string>("ALL");
  const [filterMode, setFilterMode] = useState<"all" | "latest2">("latest2");
  const [pageSize, setPageSize] = useState<number>(12);
  const [visibleCount, setVisibleCount] = useState<number>(12);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const decksCount = provenance?.totalDecks ?? directDecks ?? 0;
  // o `[]` novo a cada render recalculava os dois useMemo que dependem da lista
  const tourneysList = useMemo(() => provenance?.tournaments ?? directTournamentsList ?? [], [provenance?.tournaments, directTournamentsList]);
  const tournamentsCount = provenance?.totalTournaments ?? directTournaments ?? tourneysList.length;
  const start = provenance?.startDate ?? directStart ?? null;
  const end = provenance?.endDate ?? directEnd ?? null;
  const periodText = formatPeriod(start, end);

  // Ordena por data decrescente (mais recentes primeiro)
  const sortedTournaments = useMemo(() => {
    return [...tourneysList].sort((a, b) => {
      const dateA = a.date ? new Date(a.date).getTime() : 0;
      const dateB = b.date ? new Date(b.date).getTime() : 0;
      return dateB - dateA;
    });
  }, [tourneysList]);

  // Aplica filtro por loja (últimos 2 por loja/organizador), tier e busca
  const filteredTournaments = useMemo(() => {
    const storeCount = new Map<string, number>();

    return sortedTournaments.filter((t) => {
      if (selectedTier !== "ALL" && t.tier !== selectedTier) return false;

      if (filterMode === "latest2") {
        const key = (t.organizer || t.name || "geral").toLowerCase().trim();
        const current = storeCount.get(key) || 0;
        if (current >= 2) return false;
        storeCount.set(key, current + 1);
      }

      if (!search.trim()) return true;
      const term = search.toLowerCase();
      const name = (t.name || "").toLowerCase();
      const org = (t.organizer || "").toLowerCase();
      const tier = tierLabel(t.tier).toLowerCase();
      return name.includes(term) || org.includes(term) || tier.includes(term);
    });
  }, [sortedTournaments, search, selectedTier, filterMode]);

  // Reseta a paginação ao mudar filtros
  useEffect(() => {
    setVisibleCount(pageSize);
  }, [search, selectedTier, filterMode, pageSize]);

  // Infinite Scroll via IntersectionObserver
  useEffect(() => {
    if (!open) return;
    if (typeof IntersectionObserver === "undefined") return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + pageSize, filteredTournaments.length));
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, pageSize, filteredTournaments.length]);

  const displayedTournaments = useMemo(() => {
    return filteredTournaments.slice(0, visibleCount);
  }, [filteredTournaments, visibleCount]);

  const summaryText = useMemo(() => {
    if (decksCount === 0 && tournamentsCount === 0) {
      return "Amostragem em processamento para este recorte.";
    }
    const decksLabel = `${decksCount} ${decksCount === 1 ? "lista" : "listas"}`;
    const tourneysLabel = `${tournamentsCount} ${tournamentsCount === 1 ? "torneio" : "torneios"}`;
    const periodPart = periodText ? ` (${periodText})` : "";
    return `${labelPrefix} ${decksLabel} de ${tourneysLabel}${periodPart}`;
  }, [decksCount, tournamentsCount, periodText, labelPrefix]);

  const availableTiers = useMemo(() => {
    const set = new Set<string>();
    tourneysList.forEach((t) => {
      if (t.tier) set.add(t.tier);
    });
    return Array.from(set);
  }, [tourneysList]);

  return (
    <>
      {variant === "inline" && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-none border dark:border-primary/20 light:border-slate-300 dark:bg-slate-950/60 light:bg-slate-50 px-3 py-2 text-xs dark:text-slate-300 light:text-slate-700 panel-cut ${className}`}>
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Database className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">{summaryText}</span>
            </div>
            {weightNote && (
              <span className="text-[11px] dark:text-slate-400 light:text-slate-500 pl-5">{weightNote}</span>
            )}
          </div>
          {tournamentsCount > 0 ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOpen(true)}
              className="h-6 shrink-0 rounded-none border-primary/30 bg-primary/10 px-2 text-[11px] font-mono uppercase tracking-wider text-primary hover:bg-primary/20 hover:text-white"
            >
              Ver {tournamentsCount} {tournamentsCount === 1 ? "torneio" : "torneios"}
            </Button>
          ) : null}
        </div>
      )}

      {variant === "badge" && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`inline-flex items-center gap-1.5 rounded-none border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-mono text-primary uppercase tracking-wider hover:bg-primary/20 hover:border-primary transition-colors ${className}`}
        >
          <Database className="size-3 text-accent" />
          <span>{summaryText}</span>
        </button>
      )}

      {variant === "banner" && (
        <Card className={`panel-cut rounded-none border-primary/30 hero-surface ${className}`}>
          <CardContent className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.2em] font-mono text-primary">
                  <ShieldCheck className="size-3.5 text-accent" />
                  Transparência de Metagame & Proveniência
                </p>
                <p className="font-heading text-lg sm:text-xl uppercase dark:text-white light:text-slate-900">{summaryText}</p>
                <p className="text-xs dark:text-slate-400 light:text-slate-600 max-w-2xl">{weightNote}</p>
              </div>

              {tournamentsCount > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOpen(true)}
                  className="rounded-none border-primary/40 bg-primary/10 text-xs font-mono uppercase tracking-wider text-primary hover:bg-primary/20 hover:text-white"
                >
                  <Database className="mr-1.5 size-3.5" />
                  Inspecionar {tournamentsCount} {tournamentsCount === 1 ? "torneio" : "torneios"}
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto rounded-none dark:border-white/15 dark:bg-slate-950 dark:text-white light:border-slate-300 light:bg-white light:text-slate-900 panel-cut p-6">
          <DialogHeader className="p-0 text-left">
            <div className="flex items-center gap-2 text-xs uppercase font-mono tracking-[0.2em] text-primary">
              <Database className="size-4 text-accent" />
              <span>Proveniência e Origem dos Dados Competitivos</span>
            </div>
            <DialogTitle className="mt-1 font-heading text-2xl uppercase dark:text-white light:text-slate-900">
              {archetypeName ? `Torneios do Arquétipo: ${archetypeName}` : "Torneios e Eventos Analisados"}
            </DialogTitle>
            <p className="mt-1 text-xs dark:text-slate-400 light:text-slate-600">
              Rastreabilidade de cada número: apenas listas travadas em eventos com snapshots imutáveis compõem as estatísticas.
            </p>
          </DialogHeader>

          {/* Cards de Resumo da Amostra */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="panel-cut border dark:border-white/10 dark:bg-slate-900/60 light:border-slate-200 light:bg-slate-50 p-3">
              <p className="text-[10px] font-mono uppercase tracking-[0.16em] dark:text-slate-500 light:text-slate-500">Listas Analisadas</p>
              <p className="mt-1 font-heading text-2xl dark:text-white light:text-slate-900">{decksCount}</p>
            </div>
            <div className="panel-cut border dark:border-white/10 dark:bg-slate-900/60 light:border-slate-200 light:bg-slate-50 p-3">
              <p className="text-[10px] font-mono uppercase tracking-[0.16em] dark:text-slate-500 light:text-slate-500">Torneios Únicos</p>
              <p className="mt-1 font-heading text-2xl text-primary">{tournamentsCount}</p>
            </div>
            <div className="panel-cut border dark:border-white/10 dark:bg-slate-900/60 light:border-slate-200 light:bg-slate-50 p-3 sm:col-span-2">
              <p className="text-[10px] font-mono uppercase tracking-[0.16em] dark:text-slate-500 light:text-slate-500">Período Competitivo</p>
              <p className="mt-1 font-heading text-lg dark:text-slate-200 light:text-slate-800 truncate">{periodText || "Histórico consolidado"}</p>
            </div>
          </div>
          {provenance?.bySource ? (
            <p className="text-xs dark:text-slate-400 light:text-slate-600" data-testid="provenance-by-source">
              Listas por fonte: <strong className="dark:text-slate-200 light:text-slate-800">{provenance.bySource.report}</strong> de torneios reportados ·{" "}
              <strong className="dark:text-slate-200 light:text-slate-800">{provenance.bySource.system}</strong> de eventos rodados no site
            </p>
          ) : null}

          <div className="flex items-start gap-2 rounded-none border border-accent/20 dark:bg-accent/5 light:bg-accent/10 p-3 text-xs dark:text-slate-300 light:text-slate-700">
            <Info className="size-4 shrink-0 text-accent mt-0.5" />
            <p className="leading-relaxed">
              <strong>Critério de Relevância:</strong> {weightNote} Cada entrada representa uma decklist real submetida e congelada na conclusão da rodada.
            </p>
          </div>

          {/* Filtro, Agrupamento e Busca nos Torneios */}
          {tourneysList.length > 2 && (
            <div className="space-y-2.5 pt-2 border-t dark:border-white/10 light:border-slate-200 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-wider dark:text-slate-400 light:text-slate-600">Visualização:</span>
                  <div className="inline-flex border dark:border-white/15 light:border-slate-300 panel-cut p-0.5">
                    <button
                      type="button"
                      onClick={() => setFilterMode("latest2")}
                      className={`px-2 py-1 text-[10px] uppercase font-bold transition-colors ${
                        filterMode === "latest2"
                          ? "bg-primary text-slate-950 font-bold"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      Últimos 2 por loja
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode("all")}
                      className={`px-2 py-1 text-[10px] uppercase font-bold transition-colors ${
                        filterMode === "all"
                          ? "bg-primary text-slate-950 font-bold"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      Todos por data
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="text-[11px] uppercase tracking-wider dark:text-slate-400 light:text-slate-600">Por página:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="h-7 border dark:border-white/15 dark:bg-slate-900 px-2 text-[11px] rounded-none text-primary font-bold"
                  >
                    <option value={12}>12</option>
                    <option value={24}>24</option>
                    <option value={48}>48</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Input
                    placeholder="Buscar torneio ou organizador..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-8 rounded-none dark:border-white/15 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-500 light:border-slate-300 light:bg-white light:text-slate-900 light:placeholder:text-slate-400 text-xs"
                  />
                </div>

                {availableTiers.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      variant={selectedTier === "ALL" ? "default" : "outline"}
                      onClick={() => setSelectedTier("ALL")}
                      className="h-8 rounded-none text-[10px] font-mono uppercase px-2"
                    >
                      Todos
                    </Button>
                    {availableTiers.map((tier) => (
                      <Button
                        key={tier}
                        size="sm"
                        variant={selectedTier === tier ? "default" : "outline"}
                        onClick={() => setSelectedTier(tier)}
                        className="h-8 rounded-none text-[10px] font-mono uppercase px-2"
                      >
                        {tier === "LARGE_OFFICIAL" ? "Regionais/Majors" : tier === "SMALL_OFFICIAL" ? "Lojas" : tier}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Lista de Torneios com Carregamento Híbrido (Infinite Scroll + manual) */}
          <div className="space-y-2.5 max-h-[42vh] overflow-y-auto pr-1">
            {displayedTournaments.length === 0 ? (
              <p className="py-6 text-center text-xs dark:text-slate-500 light:text-slate-500 font-mono">
                Nenhum torneio encontrado com os filtros atuais.
              </p>
            ) : (
              displayedTournaments.map((t, idx) => (
                <div
                  key={t.id || idx}
                  className="panel-cut border dark:border-white/10 dark:bg-slate-900/60 light:border-slate-200 light:bg-slate-50 p-3 transition-colors hover:border-primary/40 dark:hover:bg-slate-900/90 light:hover:bg-slate-100"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className="rounded-none border border-primary/40 bg-primary/10 text-primary text-[10px] font-mono uppercase">
                          {tierLabel(t.tier)}
                        </Badge>
                        {t.source ? (
                          <Badge
                            className={`rounded-none border text-[10px] font-mono uppercase ${
                              t.source === "system"
                                ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                                : "border-slate-400/40 bg-slate-400/10 dark:text-slate-300 light:text-slate-700"
                            }`}
                          >
                            {SOURCE_LABEL[t.source]}
                          </Badge>
                        ) : null}
                        {t.date && (
                          <span className="text-[11px] font-mono dark:text-slate-400 light:text-slate-600">
                            {formatDatePtBr(t.date)}
                          </span>
                        )}
                      </div>

                      <h4 className="font-heading text-base uppercase dark:text-white light:text-slate-900 truncate">{t.name}</h4>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs dark:text-slate-400 light:text-slate-600">
                        {t.organizer && (
                          <span>
                            Organizador: <strong className="dark:text-slate-200 light:text-slate-800">{t.organizer}</strong>
                          </span>
                        )}
                        {t.playerCount ? (
                          <span className="flex items-center gap-1 font-mono">
                            <Users className="size-3 dark:text-slate-400 light:text-slate-600" />
                            {t.playerCount} jogadores
                          </span>
                        ) : null}
                        {t.deckCount ? (
                          <Badge variant="outline" className="dark:border-white/15 light:border-slate-300 text-[10px] font-mono text-accent">
                            {t.deckCount} {t.deckCount === 1 ? "deck no recorte" : "decks no recorte"}
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    {t.sourceUrl && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 rounded-none border-primary/30 bg-primary/10 text-[11px] font-mono uppercase text-primary hover:bg-primary/20 hover:text-white"
                        asChild
                      >
                        <a href={t.sourceUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="mr-1 size-3" />
                          Fonte Oficial
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
            {displayedTournaments.length < filteredTournaments.length && (
              <div className="pt-2 text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleCount((prev) => Math.min(prev + pageSize, filteredTournaments.length))}
                  className="rounded-none text-xs font-mono uppercase border-primary/40 text-primary hover:bg-primary/20"
                >
                  Carregar mais torneios ({displayedTournaments.length} de {filteredTournaments.length})
                </Button>
              </div>
            )}
            <div ref={sentinelRef} className="h-4 w-full" />
          </div>

          <div className="flex justify-end pt-3 border-t dark:border-white/10 light:border-slate-200">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              className="rounded-none dark:border-white/15 light:border-slate-300 text-xs uppercase"
            >
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
