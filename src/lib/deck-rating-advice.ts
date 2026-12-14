/* Rating (cópias por carta) e curva (nível) do deck principal, com a referência das listas de torneio.
 *
 * Nasceu do texto do instrutor para a Academia "Rating e curva" (post de 15/12/2026): a carta que precisa aparecer
 * cedo merece as 4 cópias; a carta cara e decisiva costuma ficar com 2 ou 3, para não travar a mão inicial; e quem
 * depende de uma carta só precisa de plano B para quando ela ficar presa nos escudos.
 * Os números de referência saíram de scripts/posts-avulsos/curva-estatisticas.ts (8.544 listas completas, GD01 a
 * GD06, extraídas em 14/12/2026). A análise do Zero (server/services/zeroTerminalService.ts) usa este módulo. */

export const TOURNAMENT_RATING_REFERENCE = {
  lists: 8544,
  extractedAt: "2026-12-14",
  /** cartas por lista em cada faixa de nível */
  perList: { low: 21.9, mid: 21.5, high: 6.6 },
  currentSeason: { code: "GD06", low: 20, mid: 21.5, high: 8.5 },
  /** fração das linhas de Unidade com 4 cópias, por faixa de nível (1–3, 4–5, 6+) */
  unitFourCopiesShare: { low: 0.714, mid: 0.471, high: 0.385 },
  /** cartas diferentes de nível 6+ por lista e cópias médias de cada uma */
  highLinesPerList: 2.26,
  highCopiesPerLine: 2.9,
} as const;

export const HIGH_LEVEL = 6;
export const LOW_LEVEL_MAX = 3;
export const MAX_COPIES_PER_CODE = 4;
const DECK_SIZE = 50;
const OPENING_HAND = 5;
const SHIELDS = 6;

export type RatingCard = { code: string; count: number; cardType: string; level: number; name?: string };
export type RatingAdvice = { warnings: string[]; recommendations: string[] };

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** P(ao menos `atLeast` de `successes` cartas em `draws` compras de um deck de `population`) */
export function hypergeometricAtLeast(population: number, successes: number, draws: number, atLeast: number): number {
  const total = comb(population, draws);
  if (!total) return 0;
  let p = 0;
  for (let k = atLeast; k <= Math.min(draws, successes); k++) p += (comb(successes, k) * comb(population - successes, draws - k)) / total;
  return Math.min(1, Math.max(0, p));
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const br = (v: number) => String(v).replace(".", ",");

/** Junta as linhas pelo código (o limite de 4 é por código, não por nome nem por arte). */
function byCode(cards: readonly RatingCard[]): RatingCard[] {
  const map = new Map<string, RatingCard>();
  for (const c of cards) {
    const code = c.code.toUpperCase();
    const prev = map.get(code);
    if (prev) prev.count += c.count;
    else map.set(code, { ...c, code });
  }
  return [...map.values()];
}

/** Alertas e recomendações de rating e curva para o deck principal (sem recursos nem EX). */
export function ratingCurveAdvice(cards: readonly RatingCard[]): RatingAdvice {
  const warnings: string[] = [];
  const recommendations: string[] = [];
  const lines = byCode(cards).filter((c) => c.count > 0);
  const total = lines.reduce((s, c) => s + c.count, 0);
  const population = total > 0 ? total : DECK_SIZE;
  const ref = TOURNAMENT_RATING_REFERENCE;

  const over = lines.filter((c) => c.count > MAX_COPIES_PER_CODE);
  if (over.length) {
    warnings.push(
      `Limite de cópias: ${over.map((c) => `${c.name || c.code} (${c.code}) com ${c.count}`).join(", ")}. O máximo é ${MAX_COPIES_PER_CODE} cópias por código de carta; versões com códigos diferentes contam separado.`,
    );
  }

  const high = lines.filter((c) => c.level >= HIGH_LEVEL);
  const highCards = high.reduce((s, c) => s + c.count, 0);
  if (highCards > 12) {
    const clog = hypergeometricAtLeast(population, highCards, OPENING_HAND, 2);
    warnings.push(
      `Curva pesada: ${highCards} cartas de nível ${HIGH_LEVEL}+ (nas listas de torneio a média é ${br(ref.perList.high)}; ${br(ref.currentSeason.high)} na ${ref.currentSeason.code}). A mão inicial vem com 2 ou mais delas em ${pct(clog)} das partidas.`,
    );
    recommendations.push(
      `Deixe os finalizadores caros com 2 ou 3 cópias: eles ainda aparecem ao longo da partida, mas travam menos a mão de abertura. Em torneio, as listas usam em média ${br(ref.highLinesPerList)} cartas diferentes de nível ${HIGH_LEVEL}+, com ${br(ref.highCopiesPerLine)} cópias cada.`,
    );
  }

  const highUnitsAtMax = high.filter((c) => c.cardType === "UNIT" && c.count >= MAX_COPIES_PER_CODE);
  if (highUnitsAtMax.length >= 3) {
    recommendations.push(
      `${highUnitsAtMax.length} Unidades de nível ${HIGH_LEVEL}+ estão com 4 cópias. Em torneio, só ${pct(ref.unitFourCopiesShare.high)} das Unidades dessa faixa usam 4 cópias: as demais ficam entre 1 e 3. Mantenha 4 só na peça que você precisa ver cedo.`,
    );
  }

  const lowUnitsSpread = lines.filter((c) => c.cardType === "UNIT" && c.level <= LOW_LEVEL_MAX && c.count <= 2);
  if (lowUnitsSpread.length >= 3) {
    const four = hypergeometricAtLeast(population, 4, OPENING_HAND, 1);
    const two = hypergeometricAtLeast(population, 2, OPENING_HAND, 1);
    recommendations.push(
      `${lowUnitsSpread.length} Unidades de nível 1–${LOW_LEVEL_MAX} estão com 1 ou 2 cópias. Em torneio, ${pct(ref.unitFourCopiesShare.low)} das Unidades baratas usam 4 cópias: concentre as cópias nas melhores (com 4 cópias, a carta está na mão inicial em ${pct(four)} das partidas; com 2, em ${pct(two)}).`,
    );
  }

  const singles = lines.filter((c) => c.count === 1);
  if (singles.length >= 4) {
    const inShields = SHIELDS / population;
    recommendations.push(
      `${singles.length} cartas com 1 cópia só: cada uma tem ${pct(inShields)} de chance de ficar presa nos escudos. Se alguma é peça-chave, tenha outra carta que cumpra o mesmo papel.`,
    );
  }

  return { warnings, recommendations };
}
