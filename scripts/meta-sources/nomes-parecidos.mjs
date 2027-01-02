/**
 * Aponta decks que parecem o mesmo com dois nomes (Egman usa a Unit principal, DigiLab o apelido da comunidade): compara a
 * lista média de cada nome da temporada e mostra os pares com muitas cópias em comum. Só sugere — quem junta é uma pessoa,
 * em src/lib/veda/archetypeGroups.json. Roda no workflow Dados do site, depois do site-export.
 *
 *   node scripts/meta-sources/nomes-parecidos.mjs --raw=meta-raw-site.json [--format=GD06]   # tabela em markdown
 */
import { register } from "tsx/esm/api";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LATEST_SEASON } from "../../src/lib/seasons.ts";

/** cópias em comum entre as listas médias / 50 */
export const MIN_SIMILARITY = 0.7;
/** com menos listas que isso a média não diz nada */
export const MIN_LISTS = 3;

/**
 * @param {Array<{ label: string | null, main: Record<string, number> }>} lists
 * @param {(list: { label: string | null, main: Record<string, number> }) => { slug: string, name: string, colors: string[] } | null} refOf
 */
export function similarNames(lists, refOf) {
  const groups = new Map();
  for (const list of lists) {
    const ref = refOf(list);
    if (!ref || !Object.keys(list.main ?? {}).length) continue;
    const g = groups.get(ref.slug) ?? { ref, lists: 0, copies: new Map() };
    g.lists += 1;
    for (const [code, n] of Object.entries(list.main)) g.copies.set(code, (g.copies.get(code) ?? 0) + n);
    groups.set(ref.slug, g);
  }
  const usable = [...groups.values()].filter((g) => g.lists >= MIN_LISTS).sort((a, b) => b.lists - a.lists);
  const pairs = [];
  for (const [i, a] of usable.entries()) {
    for (const b of usable.slice(i + 1)) {
      if ([...a.ref.colors].sort().join() !== [...b.ref.colors].sort().join()) continue;
      let common = 0;
      for (const [code, n] of a.copies) common += Math.min(n / a.lists, (b.copies.get(code) ?? 0) / b.lists);
      const similarity = common / 50;
      if (similarity >= MIN_SIMILARITY) pairs.push({ a: { ...a.ref, lists: a.lists }, b: { ...b.ref, lists: b.lists }, similarity });
    }
  }
  return pairs.sort((x, y) => y.similarity - x.similarity);
}

async function main() {
  register();
  const root = path.resolve(import.meta.dirname, "../..");
  const load = (file) => import(pathToFileURL(path.join(root, file)).href);
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? "true"]));
  const format = String(args.format ?? LATEST_SEASON);
  const raw = JSON.parse(fs.readFileSync(path.resolve(String(args.raw ?? "meta-raw-site.json")), "utf8"));
  const { archetypeColors, archetypeRef } = await load("server/vedaCore.ts");
  const { getCardDefByCode } = await load("src/modules/simulator/content/allCardDefs.ts");
  const refOf = (list) =>
    archetypeRef(list.label, archetypeColors(list.label, Object.entries(list.main).map(([code, quantity]) => ({ card: { color: getCardDefByCode(code)?.color ?? null }, quantity }))));
  const pairs = similarNames((raw.lists ?? []).filter((l) => l.format === format), refOf);
  console.log(`### Nomes parecidos (${format})\n`);
  if (!pairs.length) return console.log("Nenhum par de nomes com listas parecidas.");
  console.log("Podem ser o mesmo deck. Para juntar: `src/lib/veda/archetypeGroups.json`.\n\n| Nome | Outro nome | Cartas em comum |\n| --- | --- | --- |");
  const cell = (r) => `${r.name.replaceAll("|", "\\|")} \`${r.slug}\` (${r.lists} listas)`;
  for (const p of pairs) console.log(`| ${cell(p.a)} | ${cell(p.b)} | ${Math.round(p.similarity * 100)}% |`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
