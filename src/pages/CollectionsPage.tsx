/* Coleções v9 — capa local, status temporal e leitura mais forte para catálogo real com boosters e starters. */
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";

import { PublicShell } from "@/components/layout/PublicShell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ParallaxHeroBanner } from "@/components/catalog/ParallaxHeroBanner";
import { api } from "@/lib/api";
import { uploadImageProps } from "@/lib/resizedImage";
import { setSummary, setTypeLabel, sortSetsByRelease } from "@/lib/setLabels";
import { useSiteLanguage } from "@/i18n/siteLanguage";

type SetRow = {
  id: string;
  code: string;
  namePt?: string | null;
  nameEn: string;
  releaseDate?: string | null;
  _count?: { cards: number };
  coverImage?: string | null;
  setType?: string;
  shortDescription?: string | null;
};

export default function CollectionsPage() {
  const [sets, setSets] = useState<SetRow[]>([]);
  const { tr, locale } = useSiteLanguage();
  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    api.listSets().then((rows: SetRow[]) => setSets(sortSetsByRelease(rows))).catch(() => undefined);
  }, []);

  return (
    <PublicShell ad
      breadcrumbs={[{ label: tr("Coleções & Produtos", "Sets & Products") }]}
      heroBanner={
        <ParallaxHeroBanner
          image="/images/gundam_hangar_deploy_banner.webp"
          eyebrow={tr("Coleções oficiais", "Official sets")}
          title={tr("Coleções & Produtos", "Sets & Products")}
          badge={tr(`${sets.length} coleções catalogadas`, `${sets.length} sets cataloged`)}
        />
      }
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {sets.map((set) => {
          const release = set.releaseDate ? new Date(set.releaseDate) : null;
          const isFuture = release ? release.getTime() > today.getTime() : false;
          const totalCards = set._count?.cards ?? 0;

          return (
            <Card key={set.id} className="panel-cut rounded-none surface-panel dark:text-white light:text-slate-900">
              <CardContent className="space-y-4 p-4">
                <div className="overflow-hidden border border-white/10 bg-slate-950/60 aspect-[16/8] dark:bg-slate-950/60 light:bg-slate-100">
                  {set.coverImage ? (
                    <img loading="lazy" decoding="async" {...uploadImageProps(set.coverImage, "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw", [320, 480, 640, 960])} alt={set.namePt || set.nameEn} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                      <span className="text-[10px] uppercase tracking-[0.28em] text-slate-500">{isFuture ? tr("Capa em breve", "Cover coming soon") : setTypeLabel(set, tr)}</span>
                      <span className="font-heading text-3xl uppercase text-slate-300 dark:text-slate-300 light:text-slate-700">{set.code}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-[0.22em] text-slate-500">{set.code} · {setTypeLabel(set, tr)}</p>
                    <h3 className="mt-2 font-heading text-2xl uppercase leading-none">{set.namePt || set.nameEn}</h3>
                  </div>
                  <Badge className="rounded-none border border-primary/40 bg-primary/10 text-primary">{tr(`${totalCards} cartas`, `${totalCards} cards`)}</Badge>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="rounded-none border-white/15 bg-white/5 text-slate-300 dark:text-slate-300 light:text-slate-700">
                    {release ? `${isFuture ? tr("Lança em", "Releases") : tr("Lançada em", "Released")} ${release.toLocaleDateString(locale, { timeZone: "UTC" })}` : tr("Data a confirmar", "Date to be confirmed")}
                  </Badge>
                  {isFuture ? <Badge variant="outline" className="rounded-none border-accent/40 bg-accent/10 text-accent">{tr("Prévia", "Preview")}</Badge> : null}
                </div>

                <p className="text-sm leading-7 text-slate-300 dark:text-slate-300 light:text-slate-600">
                  {setSummary(set, tr, today)}
                </p>

                <div className="flex flex-wrap gap-3">
                  <Link href={`/cards?setCode=${encodeURIComponent(set.code)}`} className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-sm uppercase tracking-[0.18em] transition hover:bg-white/10 dark:text-white light:text-slate-900">
                    {tr("Ver cartas", "View cards")}
                  </Link>
                  <Link href={`/sets/${set.code}`} className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-sm uppercase tracking-[0.18em] transition hover:bg-white/10 dark:text-white light:text-slate-900">
                    {tr("Abrir coleção", "Open set")}
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </PublicShell>
  );
}
