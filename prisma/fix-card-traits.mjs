/**
 * Acerta as traits do catálogo (CardModel e todas as impressões Card) pelo texto oficial em data/gcg-official-cards.json.
 * O filtro de trait do banco de cartas compara a trait exata, então grafia errada some do filtro:
 *   - trait faltando (GD01-083 sem Academy, ST04-010 sem Coordinator, GD02-105 sem Zeon/Newtype);
 *   - grafia antiga (Battleship → Warship; Cyber Newtype / CyberNewtype → Cyber-Newtype);
 *   - "-" gravado como trait em carta sem trait (virava opção do filtro).
 * Carta fora do arquivo oficial (coleção nova, ainda em spoiler) só passa pelos apelidos e perde o "-".
 * Quando o oficial não tem trait e o banco tem, não apaga: só relata (pode ser falha da raspagem).
 *
 *   node prisma/fix-card-traits.mjs            # simulação (não grava)
 *   node prisma/fix-card-traits.mjs --apply    # grava
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const APPLY = process.argv.includes("--apply");

export const TRAIT_ALIASES = new Map([
  ["Cyber Newtype", "Cyber-Newtype"],
  ["CyberNewtype", "Cyber-Newtype"],
  ["Battleship", "Warship"],
]);

export function cleanTraits(traits) {
  const out = [];
  for (const raw of traits ?? []) {
    const trimmed = String(raw ?? "").trim().replace(/^\((.*)\)$/, "$1").trim();
    if (!trimmed || trimmed === "-") continue;
    const name = TRAIT_ALIASES.get(trimmed) ?? trimmed;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

const sameList = (a, b) => a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * current: { traits, trait } gravado; official: traits oficiais da carta ou undefined (carta fora do arquivo).
 * Devolve { traits, trait, note } quando precisa gravar, { keep, note } quando só relata, ou null quando já está certo.
 */
export function planTraitFix(current, official) {
  const now = current.traits ?? [];
  const cleaned = cleanTraits(now);
  let target = cleaned;
  if (official !== undefined) {
    const off = cleanTraits(official);
    if (off.length || !cleaned.length) target = off;
    else return { keep: true, note: `oficial sem trait, banco com [${cleaned.join(", ")}] — conferir à mão` };
  }
  const trait = target.length ? target.join(" | ") : null;
  if (sameList(now, target) && (current.trait ?? null) === trait) return null;
  return { traits: target, trait, note: `[${now.join(", ")}] → [${target.join(", ")}]` };
}

async function loadOfficialTraits() {
  const raw = JSON.parse(await readFile(fileURLToPath(new URL("../data/gcg-official-cards.json", import.meta.url)), "utf8"));
  return new Map((raw.cards ?? []).filter((card) => !card.preview).map((card) => [card.code, card.traits ?? []]));
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const official = await loadOfficialTraits();
    const select = { id: true, code: true, trait: true, traits: true };
    const [models, prints] = await Promise.all([
      prisma.cardModel.findMany({ where: { isActive: true }, select, orderBy: { code: "asc" } }),
      prisma.card.findMany({ where: { isActive: true }, select, orderBy: { code: "asc" } }),
    ]);
    console.log(`${APPLY ? "APLICANDO" : "SIMULAÇÃO (nada é gravado)"} — ${models.length} modelos, ${prints.length} impressões, ${official.size} cartas no arquivo oficial`);
    let changed = 0;
    const reported = new Set();
    for (const [label, rows, table] of [["modelo", models, prisma.cardModel], ["impressão", prints, prisma.card]]) {
      for (const row of rows) {
        const plan = planTraitFix(row, official.get(row.code));
        if (!plan) continue;
        if (plan.keep) {
          if (!reported.has(row.code)) console.log(`  ${row.code}: ${plan.note}`);
          reported.add(row.code);
          continue;
        }
        console.log(`  ${row.code} (${label}): ${plan.note}`);
        changed += 1;
        if (APPLY) await table.update({ where: { id: row.id }, data: { traits: plan.traits, trait: plan.trait } });
      }
    }
    console.log(APPLY ? `${changed} registro(s) corrigido(s).` : `${changed} registro(s) a corrigir. Para gravar: node prisma/fix-card-traits.mjs --apply`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
