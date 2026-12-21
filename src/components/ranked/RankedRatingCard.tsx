/* Rating da própria conta na ranqueada (GET /api/ranked/me) — mostrado no lobby da Arena. */
import { Trophy } from "lucide-react";
import { Link } from "wouter";
import type { RankedMe } from "@/lib/api";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export function RankedRatingCard({ me }: { me: RankedMe | null }) {
  const { tr } = useSiteLanguage();
  if (!me) return null;
  return (
    <div className="flex items-center justify-between gap-3 border border-amber-400/30 bg-amber-500/5 px-3 py-2 text-xs" data-testid="ranked-rating-card">
      <div className="flex items-center gap-2">
        <Trophy className="size-4 text-amber-300" aria-hidden />
        <span className="uppercase tracking-[0.18em] text-muted-portal">{tr("Ranqueada", "Ranked")} · {me.seasonCode}</span>
      </div>
      <div className="flex items-center gap-3 font-mono">
        <span className="font-heading text-lg text-amber-200">{me.rating}</span>
        {me.provisional ? (
          <span className="text-muted-portal" title={tr("O rating muda mais rápido nas 10 primeiras partidas da temporada", "Rating moves faster in your first 10 games of the season")}>
            {tr(`provisório · ${me.games}/10`, `provisional · ${me.games}/10`)}
          </span>
        ) : (
          <span className="text-muted-portal">{me.rank ? `#${me.rank}` : "—"}</span>
        )}
        <span className="text-muted-portal">{tr(`${me.wins}V ${me.losses}D`, `${me.wins}W ${me.losses}L`)}</span>
        <Link href="/ranking" className="text-primary underline-offset-2 hover:underline">
          {tr("Ranking", "Leaderboard")}
        </Link>
      </div>
    </div>
  );
}

export default RankedRatingCard;
