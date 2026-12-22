/* "+N/−N" de rating no fim da partida ranqueada (GET /api/ranked/matches/:id).
 * O servidor conta a partida logo depois do fim de jogo, sem segurar a mesa: a tela pergunta algumas vezes até o
 * resultado aparecer. Se não aparecer a tempo, diz onde conferir em vez de inventar um número. */
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { api, type RankedMatchSummary } from "@/lib/api";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export const RANKED_POLL_MS = 700;
export const RANKED_POLL_TRIES = 8;

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");

/** `counts=false`: partida encerrada por erro do simulador, que não mexe no rating */
export function RankedMatchDelta({ matchId, counts }: { matchId: string; counts: boolean }) {
  const { tr } = useSiteLanguage();
  const [result, setResult] = useState<RankedMatchSummary | null>(null);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!counts) return;
    let alive = true;
    let timer: number | undefined;
    const ask = async (tryNumber: number) => {
      const found = await api.getRankedMatch(matchId).then((r) => r.result, () => null);
      if (!alive) return;
      if (found) setResult(found);
      else if (tryNumber >= RANKED_POLL_TRIES) setGaveUp(true);
      else timer = window.setTimeout(() => void ask(tryNumber + 1), RANKED_POLL_MS);
    };
    void ask(1);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [matchId, counts]);

  return (
    <div className="min-h-14 border border-amber-400/30 bg-amber-500/5 px-5 py-2" role="status" data-testid="ranked-match-delta">
      <p className="text-[10px] uppercase tracking-[0.2em] text-muted-portal">{tr("Ranqueada", "Ranked")}</p>
      {!counts ? (
        <p className="text-sm text-soft">{tr("Falha do simulador: esta partida não mexe no rating.", "Simulator failure: this match doesn't affect your rating.")}</p>
      ) : result ? (
        <p className="flex items-baseline justify-center gap-3 font-heading">
          <span className={cn("text-3xl", result.delta > 0 ? "text-emerald-400" : result.delta < 0 ? "text-red-400" : "text-amber-200")}>{signed(result.delta)}</span>
          <span className="text-lg text-amber-200">
            {result.before} → {result.after}
          </span>
        </p>
      ) : (
        <p className="text-sm text-muted-portal">
          {gaveUp ? tr("Seu rating aparece no ranking em instantes.", "Your rating will show on the leaderboard shortly.") : tr("Calculando rating…", "Calculating rating…")}
        </p>
      )}
    </div>
  );
}

export default RankedMatchDelta;
