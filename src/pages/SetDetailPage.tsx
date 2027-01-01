/* Coleção individual v9 — hero com capa, metadados do set e grade pública de cartas com preview real. */
import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";

import { PublicShell } from "@/components/layout/PublicShell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import { usePageMeta } from "@/lib/pageMeta";
import { uploadImageProps } from "@/lib/resizedImage";
import { cardPath } from "@/lib/cardPath";
import { setSummary, setTypeLabel } from "@/lib/setLabels";
import { CARD_TYPE_OPTIONS, resolveGameColorLabelPt } from "@/lib/gundam-catalog";
import { useSiteLanguage } from "@/i18n/siteLanguage";

// "Fechada" = conteudo pre-definido e conhecido (starter deck, build box, acessorio,
// premium) -- faz sentido mostrar quantidade por carta. "Regular" = booster pack
// aleatorio (GD01, GD02, EB01...) -- quantidade por carta nao existe como conceito,
// cada pacote e um sorteio.
const cardImage = (card: any): string => card.imageSmallUrl || card.thumbUrl || card.imageUrl || "";
const isClosedSet = (setType?: string | null) => Boolean(setType) && setType !== "BOOSTER_PACK";
export default function SetDetailPage() {
  const { tr, isEn, locale } = useSiteLanguage();
  const [, params] = useRoute<{ code: string }>("/sets/:code");
  const [setData, setSetData] = useState<any | null>(null);
  usePageMeta(setData ? {
    title: `${setData.namePt || setData.nameEn} (${setData.code})`,
    description: setData.shortDescription || `Todas as cartas da coleção ${setData.code} · ${setData.namePt || setData.nameEn} de Gundam Card Game.`,
    image: setData.coverImage || null,
  } : null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!params?.code) return;
    api.getSet(params.code).then(setSetData).catch((err) => setError(err.message));
  }, [params?.code]);

  const releaseDate = setData?.releaseDate ? new Date(setData.releaseDate) : null;
  const closed = isClosedSet(setData?.setType);
  const coverCards = (setData?.cards ?? []).filter((card: any) => cardImage(card)).slice(0, 3);
  const typeLabel = (type: string) => { const option = CARD_TYPE_OPTIONS.find((o) => o.value === type); return option && !isEn ? option.label : type; };

  return (
    <PublicShell ad={Boolean(setData)} breadcrumbs={[{ label: tr("Coleções", "Sets"), href: "/sets" }, { label: setData?.code || params?.code || "Coleção" }]}>
      <div className="space-y-6">
        <Card className="panel-cut rounded-none border-primary/30 hero-surface">
          <CardContent className="p-6">
            {error ? (
              <p className="text-sm text-red-300">{error}</p>
            ) : !setData ? (
              <p className="text-sm text-slate-300">{tr("Carregando coleção...", "Loading set...")}</p>
            ) : (
              <div className="grid gap-6 lg:grid-cols-[0.72fr_1.28fr] lg:items-start">
                <div className="overflow-hidden border border-white/10 bg-slate-950/60 aspect-[16/10] dark:bg-slate-950/60 light:bg-slate-100">
                  {setData.coverImage ? (
                    <img loading="lazy" decoding="async" {...uploadImageProps(setData.coverImage, "(min-width: 1024px) 36vw, 100vw", [320, 480, 640, 960])} alt={setData.namePt || setData.nameEn} className="h-full w-full object-cover" />
                  ) : (
                    // coleção ainda sem capa (ex.: a próxima): três cartas dela no lugar de um quadro vazio
                    <div className="flex h-full items-center justify-center gap-3 p-4">
                      {coverCards.length ? coverCards.map((card: any) => (
                        <img key={card.id} loading="lazy" decoding="async" {...uploadImageProps(cardImage(card), "12vw", [320])} alt={card.nameEn} className="h-full max-h-56 w-auto min-w-0 flex-1 object-contain" />
                      )) : <span className="font-heading text-4xl uppercase text-slate-300 dark:text-slate-300 light:text-slate-700">{setData.code}</span>}
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={`rounded-none border ${closed ? "border-accent/40 bg-accent/10 text-accent" : "border-primary/40 bg-primary/10 text-primary"}`}>{setTypeLabel(setData, tr)}</Badge>
                    <Badge variant="outline" className="rounded-none border-white/15 bg-white/5 text-slate-200 dark:text-slate-200 light:text-slate-700">
                      {setData._count?.cards ?? setData.cards?.length ?? 0} {tr("cartas", "cards")}
                    </Badge>
                  </div>
                  <p className="mt-4 text-xs uppercase tracking-[0.24em] text-slate-400">{tr("Coleção", "Set")}</p>
                  <h2 className="mt-2 font-heading text-5xl uppercase leading-none">{setData.namePt || setData.nameEn}</h2>
                  <p className="mt-3 text-sm uppercase tracking-[0.18em] text-primary">{setData.code}</p>
                  <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
                    {setSummary(setData, tr)}
                  </p>
                  <div className="mt-4 grid gap-3 text-sm text-slate-300 md:grid-cols-2">
                    <div className="panel-cut border surface-strong p-3">{tr("Lançamento:", "Release:")} {releaseDate ? releaseDate.toLocaleDateString(locale, { timeZone: "UTC" }) : tr("a confirmar", "to be confirmed")}</div>
                    <div className="panel-cut border surface-strong p-3">{tr("Nome em inglês:", "English name:")} {setData.nameEn}</div>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {setData ? (
          <>
            <div className="flex flex-wrap gap-3">
              <Link href={`/cards?setCode=${setData.code}`} className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-sm uppercase tracking-[0.18em] text-white nav-hover-soft light:border-slate-400/90 light:bg-white light:text-slate-950">{tr("Filtrar no catálogo", "Filter in the catalog")}</Link>
              {setData.officialUrl ? <a href={setData.officialUrl} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-sm uppercase tracking-[0.18em] text-white nav-hover-soft light:border-slate-400/90 light:bg-white light:text-slate-950">{tr("Página oficial", "Official page")}</a> : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {setData.cards.map((card: any) => {
                const sameCodeCount = setData.cards.filter((c: any) => c.code === card.code).length;
                return (
                <Card key={card.id} className="panel-cut rounded-none surface-panel dark:text-white light:text-slate-900">
                  <CardContent className="space-y-4 p-5">
                    <div className="overflow-hidden border border-white/10 bg-slate-950/60 aspect-[3/4] dark:bg-slate-950/60 light:bg-slate-100">
                      {cardImage(card) ? (
                        <img loading="lazy" decoding="async" {...uploadImageProps(cardImage(card), "(min-width: 1280px) 20vw, (min-width: 640px) 45vw, 90vw", [320, 480, 640])} alt={card.namePt || card.nameEn} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[10px] uppercase tracking-[0.24em] text-slate-500">{tr("Sem arte", "No art")}</div>
                      )}
                    </div>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-xs uppercase tracking-[0.22em] text-slate-500">{card.code}{sameCodeCount > 1 ? ` · ${sameCodeCount} ${tr("versões", "versions")}` : ""}</p>
                        <h3 className="mt-2 line-clamp-2 min-h-[3rem] font-heading text-2xl uppercase leading-none">{card.namePt || card.nameEn}</h3>
                      </div>
                      <Badge className="rounded-none border border-primary/40 bg-primary/10 text-primary">{(isEn ? card.color : resolveGameColorLabelPt(card.color)) || "—"}</Badge>
                    </div>
                    {closed ? (
                      <p className="text-xs text-slate-500">{card.quantityInProduct != null ? tr(`${card.quantityInProduct}x nesta coleção`, `${card.quantityInProduct}x in this product`) : tr("Quantidade não informada", "Quantity not available")}</p>
                    ) : null}
                    <p className="text-sm leading-7 text-slate-300 dark:text-slate-300 light:text-slate-600">{typeLabel(card.cardType)}{card.cost != null ? ` · ${tr("custo", "cost")} ${card.cost}` : ""}{card.trait ? ` · ${card.trait.replaceAll(" | ", " / ")}` : ""}</p>
                    {card.keywordTags?.length ? (
                      <div className="flex flex-wrap gap-2">
                        {card.keywordTags.slice(0, 4).map((keyword: string) => <Badge key={keyword} variant="outline" className="rounded-none border-accent/40 bg-accent/10 text-accent">{keyword}</Badge>)}
                      </div>
                    ) : null}
                    <Link href={cardPath(card)} className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-sm uppercase tracking-[0.18em] text-white nav-hover-soft light:border-slate-400/90 light:bg-white light:text-slate-950">{tr("Ver carta", "View card")}</Link>
                  </CardContent>
                </Card>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </PublicShell>
  );
}
