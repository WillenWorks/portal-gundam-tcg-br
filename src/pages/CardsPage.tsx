/* Catálogo público de cartas — filtros compostos via /api/cards, estado sincronizado com a URL, paginado. */
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Copy, HelpCircle, CheckCircle2, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";

import { PublicShell } from "@/components/layout/PublicShell";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ParallaxHeroBanner } from "@/components/catalog/ParallaxHeroBanner";
import { CardPlayabilityBadge } from "@/components/catalog/CardPlayabilityBadge";
import { SetPlayabilityProgress } from "@/components/catalog/SetPlayabilityProgress";
import { api, type CardFilters } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CARD_TYPE_OPTIONS, GAME_COLOR_HEX } from "@/lib/gundam-catalog";
import { MultiSelectFilter } from "@/components/catalog/MultiSelectFilter";
import { normalizeRarityLabel, groupRaritiesByLabel, expandRarityFilter } from "@/lib/rarityLabels";
import { useCardLanguage } from "@/i18n";
import { useSiteLanguage } from "@/i18n/siteLanguage";
import { cardPath } from "@/lib/cardPath";

const cardTypeLabel = (value?: string | null) => CARD_TYPE_OPTIONS.find((item) => item.value === value)?.label || value || "—";

// Cores distintas por categoria de raridade -- leitura instantânea de valor da carta
// sem precisar ler o texto do badge (Scryfall/Limitless style).
const RARITY_BADGE_STYLE: Record<string, string> = {
  Common: "border-slate-400/40 bg-slate-400/10 text-slate-300",
  Uncommon: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  Rare: "border-sky-400/40 bg-sky-400/10 text-sky-300",
  "Super Rare": "border-violet-400/40 bg-violet-400/10 text-violet-300",
  "Legend Rare": "border-amber-400/40 bg-amber-400/10 text-amber-300",
  Secret: "border-rose-400/40 bg-rose-400/10 text-rose-300",
  Promo: "border-cyan-400/40 bg-cyan-400/10 text-cyan-300",
};
const DEFAULT_RARITY_STYLE = "border-white/20 bg-white/5 text-slate-300";

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 9999] as const;
const DEFAULT_PAGE_SIZE = 20;

const defaultFilters: CardFilters = {
  q: "",
  color: "",
  cardType: "",
  series: "",
  trait: "",
  keyword: "",
  setCode: "",
  rarity: "",
  playability: "",
  sort: "code_asc",
};

// Lê os filtros da query da URL (?color=Blue) -- é ali que qualquer link com filtro embutido
// (clique numa cor/série/trait/coleção/raridade em outra página) deixa o valor.
function readFiltersFromLocation(): { filters: CardFilters; page: number; pageSize: number } {
  const params = new URLSearchParams(window.location.search);
  return {
    filters: {
      q: params.get("q") ?? "",
      color: params.get("color") ?? "",
      cardType: params.get("cardType") ?? "",
      series: params.get("series") ?? "",
      trait: params.get("trait") ?? "",
      keyword: params.get("keyword") ?? "",
      setCode: params.get("setCode") ?? "",
      rarity: normalizeRarityLabel(params.get("rarity") ?? "") || (params.get("rarity") ?? ""),
      playability: params.get("playability") ?? "",
      sort: params.get("sort") ?? "code_asc",
    },
    page: Number(params.get("page")) || 1,
    pageSize: Number(params.get("pageSize")) || DEFAULT_PAGE_SIZE,
  };
}

function buildHash(basePath: string, filters: CardFilters, page: number, pageSize: number) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  if (page > 1) params.set("page", String(page));
  if (pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(pageSize));
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

// O link de busca copiado é a mesma URL que o app produz ao navegar (caminho + query).
function buildShareUrl(basePath: string, filters: CardFilters, page: number, pageSize: number) {
  return `${window.location.origin}${buildHash(basePath, filters, page, pageSize)}`;
}

export default function CardsPage() {
  const { tr } = useSiteLanguage();
  const { isPt } = useCardLanguage();
  const [location, navigate] = useLocation();
  const basePath = useMemo(() => location.split("?")[0], [location]);
  const initial = useMemo(() => readFiltersFromLocation(), []);
  const [filters, setFilters] = useState<CardFilters>(initial.filters);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(initial.pageSize);
  const [cards, setCards] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [meta, setMeta] = useState<{ colors: string[]; cardTypes: string[]; series: string[]; traits: string[]; keywords: string[]; rarities: string[]; sets: Array<{ code: string; namePt?: string | null; nameEn: string }> }>({ colors: [], cardTypes: [], series: [], traits: [], keywords: [], rarities: [], sets: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // no celular os filtros ficam recolhidos atrás do botão "Filtros" (as cartas aparecem logo de cara)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    api.getCardFilters().then(setMeta).catch(() => undefined);
  }, []);

  // Raridade é filtrada/exibida pelo rótulo canônico (Common, Legend Rare...), mas a API
  // guarda o valor cru por impressão (C+, LR++...) -- agrupa uma vez a partir do que
  // /cards/filters devolveu e expande de volta na hora de consultar.
  const rarityGroups = useMemo(() => groupRaritiesByLabel(meta.rarities), [meta.rarities]);

  useEffect(() => {
    // `stale`: se o filtro mudar antes da resposta chegar, a resposta antiga é ignorada
    // (sem isso, uma busca lenta podia chegar depois da nova e mostrar o resultado errado)
    let stale = false;
    setLoading(true);
    setLoadError(false);
    // `playability` vai pro servidor junto dos outros filtros (paginado lá, mesmo veredito do card-status).
    const apiFilters: CardFilters = { ...filters, rarity: expandRarityFilter(filters.rarity ?? "", rarityGroups) };
    api.listCardsPage(apiFilters, { page, pageSize })
      .then((result) => {
        if (stale) return;
        setCards(result.items);
        setTotal(result.total);
        setTotalPages(result.totalPages);
      })
      .catch(() => {
        if (!stale) setLoadError(true);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [filters, page, pageSize, rarityGroups, reloadKey]);

  useEffect(() => {
    navigate(buildHash(basePath, filters, page, pageSize), { replace: true });
  }, [basePath, filters, page, pageSize, navigate]);

  const activeFilters = useMemo(
    () => Object.entries(filters).filter(([, value]) => value).length - (filters.sort ? 1 : 0),
    [filters],
  );

  const setFilter = (key: keyof CardFilters, value: string) => {
    setFilters((state) => ({ ...state, [key]: value }));
    setPage(1);
  };
  const resetFilters = () => {
    setFilters(defaultFilters);
    setPage(1);
  };

  const copySearchLink = async () => {
    await navigator.clipboard.writeText(buildShareUrl(basePath, filters, page, pageSize));
    toast.success(tr("Link da busca copiado.", "Search link copied."));
  };
  const rarityOptions = useMemo(() => Array.from(rarityGroups.keys()).sort(), [rarityGroups]);

  return (
    <PublicShell ad={total > 0}
      breadcrumbs={[{ label: tr("Cartas", "Cards") }]}
      heroBanner={
        <ParallaxHeroBanner
          image="/images/unicorn_blueprint_banner.webp"
          eyebrow={tr("Catálogo oficial", "Official catalog")}
          title={tr("Cartas", "Cards")}
          badge={loadError ? tr("Catálogo indisponível", "Catalog unavailable") : loading && total === 0 ? tr("Carregando...", "Loading...") : tr(`${total} cartas`, `${total} cards`)}
        />
      }
    >
      <div className="space-y-6">
        <Card className="panel-cut rounded-none surface-panel">
          <CardContent className="space-y-4 p-5">
            {/* Linha de Comando Principal — busca rápida & ações */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <Input
                value={filters.q ?? ""}
                onChange={(event) => setFilter("q", event.target.value)}
                placeholder={tr("Nome, código, trait, efeito ou série", "Name, code, trait, effect or series")}
                className="field-shell h-11 flex-1 text-sm light:border-slate-300/80 light:bg-white light:text-slate-900"
              />
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((open) => !open)}
                aria-expanded={mobileFiltersOpen}
                aria-controls="filtros-catalogo"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-none border border-white/15 bg-white/5 px-4 text-xs uppercase tracking-[0.18em] nav-hover-soft dark:text-white light:border-slate-400/90 light:bg-white light:text-slate-950 sm:hidden"
              >
                <SlidersHorizontal className="size-4" />
                {mobileFiltersOpen ? tr("Esconder filtros", "Hide filters") : `${tr("Filtros", "Filters")}${activeFilters > 0 ? ` (${activeFilters})` : ""}`}
              </button>
              <div className={cn("flex-wrap items-center gap-2 sm:flex", mobileFiltersOpen ? "flex" : "hidden")}>
                <button
                  type="button"
                  onClick={() => setFilter("playability", filters.playability === "apta" ? "" : "apta")}
                  className={`inline-flex h-11 items-center rounded-none border px-4 text-xs uppercase tracking-[0.18em] transition-colors ${
                    filters.playability === "apta"
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-300 font-bold"
                      : "border-white/15 bg-white/5 nav-hover-soft dark:text-white light:border-slate-400/90 light:bg-white light:text-slate-950"
                  }`}
                  title={tr("Filtrar apenas cartas 100% implementadas no simulador", "Show only cards fully implemented in the simulator")}
                >
                  <CheckCircle2 className="mr-2 size-4 text-emerald-400" />
                  {filters.playability === "apta" ? tr("Só aptas (ativo)", "Ready only (on)") : tr("Só aptas", "Ready only")}
                </button>
                <button type="button" onClick={copySearchLink} className="inline-flex h-11 items-center rounded-none border border-white/15 bg-white/5 px-4 text-xs uppercase tracking-[0.18em] nav-hover-soft dark:text-white light:border-slate-400/90 light:bg-white light:text-slate-950"><Copy className="mr-2 size-4" />{tr("Copiar busca", "Copy search")}</button>
                <button type="button" onClick={resetFilters} className="inline-flex h-11 items-center rounded-none border border-white/15 bg-white/5 px-4 text-xs uppercase tracking-[0.18em] nav-hover-soft dark:text-white light:border-slate-400/90 light:bg-white light:text-slate-950">{tr("Limpar filtros", "Clear filters")}</button>
                <Badge variant="outline" className="h-11 rounded-none border-white/20 px-3 text-slate-300 dark:text-slate-300 light:border-slate-300/80 light:text-slate-700">{activeFilters > 0 ? tr(`${activeFilters} filtros ativos`, `${activeFilters} active filters`) : tr("sem filtros extras", "no extra filters")}</Badge>
                <Badge className="h-11 rounded-none border border-accent/40 bg-accent/10 px-3 text-accent">{total} {tr("resultados", "results")}</Badge>
                {filters.keyword ? (
                  <Link
                    href={`/rules?relatedKeyword=${encodeURIComponent(filters.keyword)}`}
                    className="inline-flex h-11 items-center gap-1.5 rounded-none border border-primary/40 bg-primary/10 px-3 text-xs uppercase tracking-[0.16em] text-primary transition hover:bg-primary/20"
                    title={tr(`Abrir regra de ${filters.keyword} no Glossário`, `Open ${filters.keyword} rule in Glossary`)}
                  >
                    <HelpCircle className="size-3.5" />
                    <span>{tr(`Glossário: ${filters.keyword}`, `Glossary: ${filters.keyword}`)}</span>
                  </Link>
                ) : null}
              </div>
            </div>

            {/* Barra de Parâmetros Principais */}
            <div id="filtros-catalogo" className={cn("gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-4", mobileFiltersOpen ? "grid" : "hidden")}>
              <MultiSelectFilter label={tr("Cores", "Colors")} options={meta.colors} value={filters.color ?? ""} onChange={(v) => setFilter("color", v)} />
              <select value={filters.cardType ?? ""} onChange={(event) => setFilter("cardType", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900"><option value="">{tr("Todos os tipos", "All types")}</option>{meta.cardTypes.map((item) => <option key={item} value={item}>{cardTypeLabel(item)}</option>)}</select>
              <select value={filters.setCode ?? ""} onChange={(event) => setFilter("setCode", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900"><option value="">{tr("Todas as coleções", "All sets")}</option>{meta.sets.map((item) => <option key={item.code} value={item.code}>{item.code} · {isPt ? (item.namePt || item.nameEn) : (item.nameEn || item.namePt)}</option>)}</select>
              <select value={filters.rarity ?? ""} onChange={(event) => setFilter("rarity", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900"><option value="">{tr("Todas as raridades", "All rarities")}</option>{rarityOptions.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            </div>

            {/* Barra de Parâmetros de Lore, Simulador & Ordenação */}
            <div className={cn("gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-6", mobileFiltersOpen ? "grid" : "hidden")}>
              <select value={filters.series ?? ""} onChange={(event) => setFilter("series", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900"><option value="">{tr("Todas as séries", "All series")}</option>{meta.series.map((item) => <option key={item} value={item}>{item}</option>)}</select>
              <MultiSelectFilter label="Traits" options={meta.traits} value={filters.trait ?? ""} onChange={(v) => setFilter("trait", v)} />
              <select value={filters.keyword ?? ""} onChange={(event) => setFilter("keyword", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900"><option value="">{tr("Todas as keywords", "All keywords")}</option>{meta.keywords.map((item) => <option key={item} value={item}>{item}</option>)}</select>
              <select value={filters.playability ?? ""} onChange={(event) => setFilter("playability", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900">
                <option value="">{tr("Status no simulador", "Simulator status")}</option>
                <option value="apta">{tr("Apenas aptas (100%)", "Ready only (100%)")}</option>
                <option value="revisao">{tr("Em revisão no motor", "Under review")}</option>
                <option value="fora">{tr("Fora do simulador", "Not in simulator")}</option>
              </select>
              <select value={filters.sort ?? "code_asc"} onChange={(event) => setFilter("sort", event.target.value)} className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900"><option value="code_asc">{tr("Ordenar por código", "Sort by code")}</option><option value="created_desc">{tr("Últimas cadastradas", "Newest")}</option><option value="name_asc">{tr("Ordenar por nome", "Sort by name")}</option><option value="cost_asc">{tr("Menor custo", "Lowest cost")}</option><option value="cost_desc">{tr("Maior custo", "Highest cost")}</option></select>
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-slate-400">
                <span className="shrink-0">{tr("Por página", "Per page")}</span>
                <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="h-10 w-full rounded-none border border-white/15 bg-slate-950/70 px-2 text-sm text-white light:border-slate-300/80 light:bg-white light:text-slate-900">
                  {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size === 9999 ? tr("Todas", "All") : size}</option>)}
                </select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Painel com progresso de implementação por set no motor */}
        <SetPlayabilityProgress />

        {loading ? <p className="text-sm text-slate-400 dark:text-slate-400 light:text-slate-600">{tr("Carregando catálogo...", "Loading catalog...")}</p> : null}
        {loadError && !loading ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100 light:text-amber-900">
            <span>{tr("Não foi possível carregar as cartas agora. Pode ser uma instabilidade momentânea.", "Couldn't load the cards right now. It may be a temporary issue.")}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
              {tr("Tentar de novo", "Try again")}
            </Button>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8 4xl:grid-cols-10">
          {cards.map((card) => {
            const cardName = isPt ? (card.namePt || card.nameEn) : (card.nameEn || card.namePt);
            const traitText = (card.traits || []).join(", ") || card.trait || "";
            const seriesText = card.series || card.sourceTitle || "";
            const rarityLabel = card.rarity ? normalizeRarityLabel(card.rarity) : "";
            return (
              <div key={card.id} className="group">
                <Link href={cardPath(card)} className="relative block aspect-[63/88] w-full overflow-hidden border border-white/15 bg-slate-950/60 transition-all duration-200 group-hover:scale-[1.03] group-hover:border-primary/60">
                  {card.imageMediumUrl || card.imageUrl ? (
                    <img src={card.imageMediumUrl || card.imageUrl} alt={cardName} className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-center text-[10px] uppercase tracking-[0.2em] text-slate-600">{tr("Sem arte", "No art")}</div>
                  )}
                  {/* Selo A3: Status no simulador no canto superior esquerdo */}
                  <div className="absolute left-1 top-1 z-10 flex flex-col items-start gap-1">
                    <CardPlayabilityBadge code={card.code} size="xs" />
                  </div>
                  <div className="absolute right-1 top-1 flex flex-col items-end gap-1">
                    {rarityLabel ? <span className={`rounded-none border px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-[0.06em] backdrop-blur-sm ${RARITY_BADGE_STYLE[rarityLabel] ?? DEFAULT_RARITY_STYLE}`}>{rarityLabel}</span> : null}
                    {card.color ? (
                      <span className="rounded-none border bg-slate-950/85 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-[0.06em] text-white" style={{ borderColor: `${GAME_COLOR_HEX[card.color] ?? "#94a3b8"}80` }}>{card.color}</span>
                    ) : null}
                    {card.printCount > 1 ? <span className="rounded-none border border-accent/40 bg-slate-950/85 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-[0.06em] text-accent">{card.printCount} artes</span> : null}
                  </div>
                </Link>
                <div className="mt-1.5 space-y-0.5 px-0.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-slate-500">{card.code}</p>
                  <p className="line-clamp-2 min-h-[2.2em] text-[13px] font-semibold leading-tight text-white dark:text-white light:text-slate-900">{cardName}</p>
                  {traitText || seriesText ? (
                    <button
                      type="button"
                      onClick={() => setFilter(traitText ? "trait" : "series", traitText ? (card.traits?.[0] || card.trait) : seriesText)}
                      title={tr(`Filtrar por ${traitText || seriesText}`, `Filter by ${traitText || seriesText}`)}
                      className="block truncate text-left text-[11px] text-slate-500 transition hover:text-primary hover:underline"
                    >
                      {traitText || seriesText}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 light:border-slate-300/60">
            <p className="text-xs uppercase tracking-[0.18em] text-slate-400">{tr(`Página ${page} de ${totalPages}`, `Page ${page} of ${totalPages}`)}</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="rounded-none border-white/20 light:border-slate-400/90" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{tr("Anterior", "Previous")}</Button>
              <Button variant="outline" size="sm" className="rounded-none border-white/20 light:border-slate-400/90" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>{tr("Próxima", "Next")}</Button>
            </div>
          </div>
        ) : null}
      </div>
    </PublicShell>
  );
}
