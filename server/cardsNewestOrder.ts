type NewestRow = { code: string; createdAt: Date };

const utcDay = (date: Date) => date.toISOString().slice(0, 10);

/** Dia de cadastro mais novo primeiro e, dentro do dia, código crescente: as LR da coleção abrem a lista. */
export function sortNewestFirstByCode<T extends NewestRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => utcDay(b.createdAt).localeCompare(utcDay(a.createdAt)) || a.code.localeCompare(b.code));
}

/** Lançamento de cada coleção pelo código (GD07, ST11…). `null` = cadastrada sem data (pré-venda), conta como a mais nova. */
export type SetReleaseDates = Map<string, Date | null>;

const codePrefix = (code: string) => code.split("-")[0] ?? code;
const cardNumber = (code: string) => Number(/-(\d+)/.exec(code)?.[1] ?? -1);
// mesma data de lançamento (GD02 e ST06, EB01 e ST10): booster antes de extra antes de starter
const productRank = (prefix: string) => (/^GD\d/.test(prefix) ? 0 : /^EB\d/.test(prefix) ? 1 : /^ST\d/.test(prefix) ? 2 : 3);

function releaseTime(prefix: string, dates: SetReleaseDates): number {
  if (!dates.has(prefix)) return Number.NEGATIVE_INFINITY; // token, recurso e EX sem coleção própria: no fim
  const date = dates.get(prefix);
  return date ? date.getTime() : Number.POSITIVE_INFINITY;
}

/**
 * Ordem padrão do banco de cartas: a coleção mais nova primeiro e, dentro dela, o número da carta decrescente
 * (GD07-130 … GD07-001, depois a coleção anterior). Coleção sai do prefixo do código, não da impressão exibida,
 * para uma reimpressão não puxar a carta original para a frente.
 */
export function sortLatestSetFirst<T extends { code: string }>(rows: T[], dates: SetReleaseDates): T[] {
  return [...rows].sort((a, b) => {
    const pa = codePrefix(a.code);
    const pb = codePrefix(b.code);
    const ta = releaseTime(pa, dates);
    const tb = releaseTime(pb, dates);
    if (ta !== tb) return tb > ta ? 1 : -1;
    return (
      productRank(pa) - productRank(pb) ||
      pb.localeCompare(pa, "en", { numeric: true }) ||
      cardNumber(b.code) - cardNumber(a.code) ||
      a.code.localeCompare(b.code)
    );
  });
}
