/* Um nome só por série. O site oficial escreve a mesma obra de mais de um jeito ("SEED DESTINY", "Z Gundam", "∀ Gundam")
 * e cada importação gravava o seu: o filtro repetia a série e cada opção trazia só uma parte das cartas.
 * `seriesAliases.json` também é lido pelas importações (prisma/series-names.mjs). */
import aliases from "./seriesAliases.json" with { type: "json" };

const key = (name: string) => name.replace(/[\u2018\u2019\u201c\u201d"]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
const CANONICAL = new Map(Object.entries(aliases).flatMap(([from, to]) => [[key(from), to], [key(to), to]] as const));

/** Nome usado no site para a série; nome desconhecido volta como veio (sem espaços sobrando). */
export function canonicalSeriesName(name: string): string {
  return CANONICAL.get(key(name)) ?? name.replace(/\s+/g, " ").trim();
}

/** Páginas de série que existiam com o nome repetido: /series/<antigo> leva para /series/<atual>. */
const SERIES_SLUG_MOVED: Record<string, string> = {
  "mobile-suit-z-gundam": "mobile-suit-zeta-gundam",
  "mobile-suit-gundam-uc": "mobile-suit-gundam-unicorn",
  gundam: "turn-a-gundam",
};

export function movedSeriesSlug(slug: string): string | null {
  return Object.hasOwn(SERIES_SLUG_MOVED, slug) ? SERIES_SLUG_MOVED[slug] : null;
}
