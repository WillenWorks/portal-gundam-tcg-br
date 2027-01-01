import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import aliases from "./seriesAliases.json" with { type: "json" };
import { canonicalSeriesName, movedSeriesSlug } from "./seriesNames.ts";
import { GUNDAM_SERIES_CATALOG } from "@/components/home/GundamSeriesShowcase";
import { normalizeSourceTitle } from "../../prisma/series-names.mjs";

const official = JSON.parse(readFileSync(new URL("../../data/gcg-official-cards.json", import.meta.url), "utf8")) as { cards: Array<{ sourceTitle: string }> };
const titles = [...new Set(official.cards.map((card) => card.sourceTitle))].filter((title) => title && title !== "-");

describe("um nome por série", () => {
  it("as grafias do site oficial viram o nome usado no site", () => {
    expect(canonicalSeriesName("Mobile Suit Gundam SEED DESTINY")).toBe("Mobile Suit Gundam SEED Destiny");
    expect(canonicalSeriesName("Mobile Suit Z Gundam")).toBe("Mobile Suit Zeta Gundam");
    expect(canonicalSeriesName("∀ Gundam")).toBe("Turn A Gundam");
    expect(canonicalSeriesName("Mobile Suit Gundam: Char’s Counterattack")).toBe("Mobile Suit Gundam Char's Counterattack");
    expect(canonicalSeriesName("  Mobile Suit  Gundam SEED ")).toBe("Mobile Suit Gundam SEED");
  });

  it("nenhum título oficial sobra escrito de dois jeitos, e as importações gravam o mesmo nome do site", () => {
    const names = [...new Set(titles.map((title) => normalizeSourceTitle(title) as string | null).filter((name): name is string => !!name))];
    const plain = names.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, ""));
    expect(new Set(plain).size).toBe(names.length);
    for (const name of names) expect(canonicalSeriesName(name)).toBe(name);
  });

  it("os atalhos da home apontam para o nome que as cartas têm", () => {
    for (const series of GUNDAM_SERIES_CATALOG) expect(canonicalSeriesName(series.dbName)).toBe(series.dbName);
  });

  it("a migration 0046 usa a mesma tabela", () => {
    const sql = readFileSync(new URL("../../prisma/migrations/0046_series_e_keywords_unicas/migration.sql", import.meta.url), "utf8");
    const block = sql.slice(sql.indexOf('INSERT INTO "_serie"'), sql.indexOf('UPDATE "CardModel"'));
    const rows = Object.fromEntries([...block.matchAll(/\('((?:[^']|'')+)', '((?:[^']|'')+)'\)/g)].map((m) => [m[1].replaceAll("''", "'"), m[2].replaceAll("''", "'")]));
    expect(rows).toEqual(Object.fromEntries(Object.entries(aliases).map(([from, to]) => [from.toLowerCase(), to])));
  });

  it("endereço antigo de série repetida leva para o atual", () => {
    expect(movedSeriesSlug("mobile-suit-z-gundam")).toBe("mobile-suit-zeta-gundam");
    expect(movedSeriesSlug("mobile-suit-gundam-seed")).toBeNull();
    expect(movedSeriesSlug("constructor")).toBeNull();
  });
});
