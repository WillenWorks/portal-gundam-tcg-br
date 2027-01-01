/* Nome único por série para as importações — mesma tabela do site (src/lib/seriesNames.ts). Sem banco. */
import { readFileSync } from "node:fs";

const aliases = JSON.parse(readFileSync(new URL("../src/lib/seriesAliases.json", import.meta.url), "utf8"));
const key = (name) => name.replace(/[\u2018\u2019\u201c\u201d"]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
const CANONICAL = new Map(Object.entries(aliases).flatMap(([from, to]) => [[key(from), to], [key(to), to]]));

export function normalizeSourceTitle(raw) {
  if (!raw || raw === "-") return null;
  let clean = raw.replace(/[\u2018\u2019\u201c\u201d]/g, "'").replace(/"/g, "'").trim();
  // linhas com bug de concatenação no scrape (vários títulos grudados numa carta genérica
  // tipo EX Resource/EX Base) — não dá pra confiar num valor ambíguo, melhor deixar nulo
  // e revisar manualmente do que gravar errado.
  if ((clean.match(/Mobile Suit Gundam/g) || []).length > 1 && clean.length > 55) return null;
  if (clean.startsWith("Mobile Suit Gundam Mobile Suit Gundam")) {
    clean = clean.replace("Mobile Suit Gundam Mobile Suit Gundam", "Mobile Suit Gundam").trim();
  }
  return CANONICAL.get(key(clean)) ?? clean;
}
