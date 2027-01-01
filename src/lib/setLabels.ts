/* Rótulos das coleções para o público (os valores do banco são códigos: BOOSTER_PACK, STARTER_DECK…). */
import type { Translate } from "@/i18n/siteLanguageCore";

type SetLike = { code: string; nameEn?: string | null; setType?: string | null; releaseDate?: string | Date | null; shortDescription?: string | null; _count?: { cards?: number } | null };

/** Tokens e recursos promocionais: vêm como "OTHER" no banco. */
const PROMO_CODES = new Set(["EXBP", "EXRP", "RP", "GCG-PR"]);

export function setTypeLabel(set: Pick<SetLike, "code" | "setType">, tr: Translate): string {
  switch (set.setType) {
    case "BOOSTER_PACK": return "Booster";
    case "STARTER_DECK": return "Starter Deck";
    case "ACCESSORIES": return tr("Acessório", "Accessory");
    case "PREMIUM_BANDAI": return "Premium Bandai";
    default: return PROMO_CODES.has(set.code) ? tr("Promocional", "Promo") : tr("Produto especial", "Special product");
  }
}

const isUpcoming = (set: SetLike, now: Date) => !!set.releaseDate && new Date(set.releaseDate).getTime() > now.getTime();

/** Texto da coleção; sem descrição cadastrada, uma frase com o que se sabe dela. */
export function setSummary(set: SetLike, tr: Translate, now = new Date()): string {
  if (set.shortDescription?.trim()) return set.shortDescription;
  const kind = setTypeLabel(set, tr);
  if (isUpcoming(set, now)) {
    return tr(
      `${kind} ainda não lançado. As cartas entram aqui conforme a Bandai as revela, com o texto em português.`,
      `${kind} not released yet. Cards are added here as Bandai reveals them.`,
    );
  }
  return tr(`${kind} de Gundam Card Game: todas as cartas, com efeito em português e regras de cada uma.`, `Gundam Card Game ${kind}: every card, with its text and rulings.`);
}

/** Mais novas primeiro (a próxima coleção no topo); sem data, no fim; empate pelo código. */
export function sortSetsByRelease<T extends SetLike>(sets: readonly T[]): T[] {
  const time = (set: T) => (set.releaseDate ? new Date(set.releaseDate).getTime() : -Infinity);
  return [...sets].sort((a, b) => time(b) - time(a) || a.code.localeCompare(b.code));
}
