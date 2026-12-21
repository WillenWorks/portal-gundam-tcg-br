/* Taxa de vitória da carta por arquétipo do adversário (GET /api/cards/:id/stats → byOpponent).
 * Só eventos rodados no site entram: torneio reportado não registra contra quem cada partida foi. */
import type { CardOpponentArchetypeRow } from "@/lib/api";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export function CardMatchupTable({ rows, totalMatches }: { rows: CardOpponentArchetypeRow[]; totalMatches: number }) {
  const { tr } = useSiteLanguage();
  if (!rows.length) return null;

  return (
    <div className="space-y-2" data-testid="card-matchup-table">
      <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{tr("Contra cada arquétipo", "Against each archetype")}</p>
      <div className="overflow-x-auto border border-white/10 light:border-slate-300/80">
        <table className="min-w-full text-xs">
          <thead className="bg-white/5 text-left uppercase tracking-[0.14em] text-slate-500 light:bg-slate-100">
            <tr>
              <th className="px-3 py-2 font-medium">{tr("Adversário", "Opponent")}</th>
              <th className="px-3 py-2 text-right font-medium">{tr("V / E / D", "W / D / L")}</th>
              <th className="px-3 py-2 text-right font-medium">{tr("Vitória", "Win rate")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.archetype} className="border-t border-white/10 light:border-slate-200">
                <td className="px-3 py-2 dark:text-slate-200 light:text-slate-800">{r.archetype}</td>
                <td className="px-3 py-2 text-right font-mono text-slate-400">{tr(`${r.wins}V ${r.draws}E ${r.losses}D`, `${r.wins}W ${r.draws}D ${r.losses}L`)}</td>
                <td className="px-3 py-2 text-right font-heading">
                  {r.winRate == null ? (
                    <span className="text-slate-500" title={tr("Menos de 3 partidas: amostra pequena demais para porcentagem", "Fewer than 3 matches: sample too small for a percentage")}>—</span>
                  ) : (
                    <span className={r.winRate >= 55 ? "text-emerald-300" : r.winRate <= 45 ? "text-rose-300" : "dark:text-white light:text-slate-900"}>{r.winRate}%</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] leading-5 text-slate-500">
        {tr(
          `${totalMatches} partida${totalMatches === 1 ? "" : "s"} de eventos rodados no site, com o adversário identificado. Torneios reportados não entram aqui porque só registram o placar total. Porcentagem a partir de 3 partidas.`,
          `${totalMatches} match${totalMatches === 1 ? "" : "es"} from events run on the site, with a known opponent. Reported tournaments aren't included because they only record the total score. Percentage from 3 matches up.`,
        )}
      </p>
    </div>
  );
}

export default CardMatchupTable;
