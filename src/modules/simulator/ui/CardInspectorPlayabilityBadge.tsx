import { Link } from "wouter";
import { CheckCircle2, AlertTriangle, HelpCircle } from "lucide-react";
import { useCardPlayability } from "@/components/catalog/useCardPlayability";
import { isNonStatsCard } from "@/lib/deck-legality";
import { cn } from "@/lib/utils";
import { useSiteLanguage } from "@/i18n/siteLanguage";

export interface CardInspectorPlayabilityBadgeProps {
  code?: string;
  className?: string;
  showIcon?: boolean;
}

/**
 * Selo compacto do inspector/deckbuilder. O veredito vem SEMPRE do endpoint do A3 (`/api/simulator/card-status`,
 * mesmo critério do `isCardPlayable`), pelo cache compartilhado `useCardPlayability` — sem lista fixa de sets e
 * sem "chute" enquanto carrega (antes um set desconhecido aparecia como "Apta" se a requisição falhasse).
 */
export function CardInspectorPlayabilityBadge({
  code,
  className,
  showIcon = true,
}: CardInspectorPlayabilityBadgeProps) {
  const { tr } = useSiteLanguage();
  const { entry, isLoading } = useCardPlayability(code);

  if (!code?.trim() || isNonStatsCard({ code }) || isLoading || !entry) return null;

  const { status, missingClauses } = entry;

  if (status === "apta") {
    const temRessalva = (entry.ressalvas?.length ?? 0) > 0;
    return (
      <Link
        href="/rules"
        onClick={(e) => e.stopPropagation()}
        title={
          temRessalva
            ? tr("Apta, com ressalva: parte do texto é aproximada ou ainda não acontece no simulador", "Playable, with a caveat: part of the text is approximated or not in effect yet")
            : tr("Carta 100% implementada no motor do simulador", "Card fully implemented in the simulator engine")
        }
        className={cn(
          "inline-flex items-center gap-1 border border-emerald-400/40 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300 transition-colors hover:bg-emerald-500/20",
          className,
        )}
      >
        {showIcon ? <CheckCircle2 className="size-2.5" /> : null}
        <span>{temRessalva ? tr("Apta no simulador*", "Simulator-ready*") : tr("Apta no simulador", "Simulator-ready")}</span>
      </Link>
    );
  }

  if (status === "revisao") {
    const missingCount = missingClauses?.length ?? 0;
    const title = missingCount > 0
      ? tr(`Em revisão: ${missingCount} cláusula(s) em implementação no motor`, `Under review: ${missingCount} clause(s) still being implemented`)
      : tr("Em revisão: conjunto em implementação no motor", "Under review: set still being implemented");

    return (
      <Link
        href="/rules"
        onClick={(e) => e.stopPropagation()}
        title={title}
        className={cn(
          "inline-flex items-center gap-1 border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300 transition-colors hover:bg-amber-500/20",
          className,
        )}
      >
        {showIcon ? <AlertTriangle className="size-2.5" /> : null}
        <span>{tr("Em revisão", "Under review")}</span>
      </Link>
    );
  }

  return (
    <span
      title={tr("Carta fora do catálogo ativo do simulador", "Card not in the simulator's active catalog")}
      className={cn(
        "inline-flex items-center gap-1 border border-slate-600/40 bg-slate-800/40 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-400",
        className,
      )}
    >
      {showIcon ? <HelpCircle className="size-2.5" /> : null}
      <span>{tr("Fora do simulador", "Not in simulator")}</span>
    </span>
  );
}
