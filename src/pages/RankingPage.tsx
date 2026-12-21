/* Ranking da ranqueada do simulador (GET /api/ranked/leaderboard): top 100 da temporada, Elo. */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Loader2, Trophy } from "lucide-react";

import { PublicShell } from "@/components/layout/PublicShell";
import { Card, CardContent } from "@/components/ui/card";
import { api, type RankedLeaderboard } from "@/lib/api";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export default function RankingPage() {
  const { tr } = useSiteLanguage();
  const [season, setSeason] = useState<string | undefined>(undefined);
  const [data, setData] = useState<RankedLeaderboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    api
      .getRankedLeaderboard(season)
      .then((r) => active && setData(r))
      .catch((e) => active && setError(e?.message || tr("Não deu para carregar o ranking.", "Couldn't load the leaderboard.")));
    return () => {
      active = false;
    };
  }, [season, tr]);

  return (
    <PublicShell breadcrumbs={[{ label: "Simulador", href: "/simulador" }, { label: "Ranking" }]}>
      <Card className="panel-cut rounded-none surface-panel">
        <CardContent className="space-y-5 p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.24em] text-primary">{tr("Simulador · Ranqueada", "Simulator · Ranked")}</p>
              <h1 className="mt-1 flex items-center gap-2 font-heading text-3xl uppercase heading-portal">
                <Trophy className="size-6 text-amber-300" aria-hidden /> Ranking
                <span className="border border-amber-400/60 px-2 py-0.5 font-mono text-xs tracking-[0.2em] text-amber-300">BETA</span>
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-soft">
                {tr(
                  "Elo da fila ranqueada: começa em 1000 e muda mais rápido nas 10 primeiras partidas. A cada temporada nova, todo mundo é puxado para perto de 1000 e o ranking anterior fica arquivado. Em beta: números e regras podem ser ajustados com o feedback da comunidade.",
                  "Ranked queue Elo: starts at 1000 and moves faster in your first 10 games. Each new season pulls everyone towards 1000 and the previous leaderboard is archived. In beta: numbers and rules may change based on community feedback.",
                )}
              </p>
            </div>
            {data && data.seasonCodes.length > 1 ? (
              <label className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-muted-portal">
                {tr("Temporada", "Season")}
                <select
                  value={data.seasonCode}
                  onChange={(e) => setSeason(e.target.value)}
                  className="field-shell h-9 px-2 text-sm normal-case tracking-normal"
                  aria-label={tr("Temporada", "Season")}
                >
                  {data.seasonCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                      {code === data.currentSeasonCode ? tr(" (atual)", " (current)") : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {error ? <p className="text-sm text-rose-300">{error}</p> : null}
          {!data && !error ? (
            <p className="flex items-center gap-2 text-sm text-muted-portal"><Loader2 className="size-4 animate-spin" /> {tr("Carregando…", "Loading…")}</p>
          ) : null}
          {data && !data.entries.length ? (
            <p className="text-sm text-muted-portal">
              {tr("Ninguém jogou a ranqueada nesta temporada ainda.", "Nobody has played ranked this season yet.")}{" "}
              <Link href="/simulador" className="text-primary hover:underline">{tr("Seja o primeiro.", "Be the first.")}</Link>{" "}
              <Link href="/articles/ranqueada-no-simulador-beta" className="text-primary hover:underline">{tr("Como funciona", "How it works")}</Link>
            </p>
          ) : null}

          {data && data.entries.length ? (
            <div className="overflow-x-auto border border-white/10">
              <table className="min-w-full text-sm" data-testid="ranking-table">
                <thead className="bg-white/5 text-left text-xs uppercase tracking-[0.16em] text-slate-400">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">{tr("Piloto", "Player")}</th>
                    <th className="px-3 py-2 text-right">Rating</th>
                    <th className="px-3 py-2 text-right">{tr("Pico", "Peak")}</th>
                    <th className="px-3 py-2 text-right">{tr("V / D / E", "W / L / D")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((e) => (
                    <tr key={e.user.id} className="border-t border-white/10">
                      <td className="px-3 py-2 font-mono text-muted-portal">{e.rank}</td>
                      <td className="px-3 py-2">
                        <Link href={`/u/${e.user.username}`} className="hover:text-primary">
                          {e.user.displayName || e.user.username}
                        </Link>
                        {e.games < 10 ? <span className="ml-2 text-[10px] uppercase text-muted-portal">{tr("provisório", "provisional")}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right font-heading text-amber-200">{e.rating}</td>
                      <td className="px-3 py-2 text-right font-mono text-muted-portal">{e.peak}</td>
                      <td className="px-3 py-2 text-right font-mono text-muted-portal">{`${e.wins} / ${e.losses} / ${e.draws}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </PublicShell>
  );
}
