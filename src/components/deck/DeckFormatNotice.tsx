/* Aviso de rotação no deckbuilder (src/lib/format-rotation.ts): lista as cartas do deck fora do formato da
 * temporada atual. Só aviso — o deck continua salvo e jogável na casual; a fila ranqueada e eventos que
 * exigem o formato recusam. Sem rotação configurada, não aparece. */
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { formatIssues, hasRotation, type FormatCard, type FormatRule } from "@/lib/format-rotation";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export function DeckFormatNotice({ cards, rule: ruleProp }: { cards: FormatCard[]; rule?: FormatRule | null }) {
  const { tr } = useSiteLanguage();
  const [fetched, setFetched] = useState<FormatRule | null>(null);
  useEffect(() => {
    if (ruleProp !== undefined) return;
    let active = true;
    api.getCurrentFormat().then((r) => active && setFetched(r)).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ruleProp]);
  const rule = ruleProp !== undefined ? ruleProp : fetched;
  const issues = useMemo(() => formatIssues(cards, rule), [cards, rule]);

  if (!hasRotation(rule) || !issues.length) return null;
  const label = rule!.seasonName || rule!.seasonCode || "";

  return (
    <div className="mt-4 border border-amber-400/30 bg-amber-500/10 p-4" role="status" data-testid="deck-format-notice">
      <p className="text-xs uppercase tracking-[0.2em] text-amber-300">
        {tr("Fora do formato", "Out of format")} · {label} · {issues.length}
      </p>
      <p className="mt-2 text-sm leading-6 text-amber-200/90">
        {tr(
          `Coleções legais: ${rule!.legalSetCodes.join(", ")}. Este deck não entra na fila ranqueada nem em eventos que exigem o formato atual; a casual e o treino continuam liberados.`,
          `Legal sets: ${rule!.legalSetCodes.join(", ")}. This deck can't enter the ranked queue or events that require the current format; casual and practice still work.`,
        )}
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {issues.map((i) => (
          <li key={i.code} className="border border-amber-400/30 px-1.5 py-0.5 font-mono text-[11px] text-amber-100" title={i.name ?? undefined}>
            {i.code}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default DeckFormatNotice;
