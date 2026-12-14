/* Estatísticas de curva e de cópias das listas de torneio (Veda System), para o post da Academia sobre rating e
 * curva de custo. Só leitura; imprime números agregados em JSON (nada de jogador, só arquétipos e médias).
 * Roda na VPS pela tarefa "post-avulso-estatisticas" do workflow "Manutenção da VPS". */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const MAIN_TYPES = new Set(["UNIT", "PILOT", "COMMAND", "COMMAND_PILOT", "BASE"]);

type Line = { code: string; qty: number; level: number; cost: number; type: string };
type Deck = { season: string; archetype: string | null; top8: boolean; lines: Line[] };

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const levelBucket = (l: number) => (l <= 3 ? "baixa" : l <= 5 ? "media" : "alta");

async function load(): Promise<Deck[]> {
  const entries = await prisma.tournamentEntry.findMany({
    where: { deckSnapshotId: { not: null } },
    select: {
      archetype: true,
      placement: true,
      tournament: { select: { season: true, seasonRef: { select: { code: true } } } },
      deckSnapshot: { select: { items: { select: { quantity: true, section: true, card: { select: { code: true, cardType: true, level: true, cost: true } } } } } },
    },
  });
  const decks: Deck[] = [];
  for (const e of entries) {
    const byCode = new Map<string, Line>();
    for (const it of e.deckSnapshot?.items ?? []) {
      if ((it.section || "main") !== "main" || !MAIN_TYPES.has(it.card.cardType)) continue;
      const prev = byCode.get(it.card.code);
      if (prev) prev.qty += it.quantity;
      else byCode.set(it.card.code, { code: it.card.code, qty: it.quantity, level: it.card.level ?? 0, cost: it.card.cost ?? 0, type: it.card.cardType });
    }
    const lines = [...byCode.values()];
    const total = lines.reduce((s, l) => s + l.qty, 0);
    if (total !== 50 || lines.some((l) => l.qty > 4)) continue; // só listas completas e legais
    decks.push({ season: e.tournament.seasonRef?.code ?? e.tournament.season ?? "?", archetype: e.archetype, top8: e.placement != null && e.placement <= 8, lines });
  }
  return decks;
}

function summarize(decks: Deck[]) {
  const n = decks.length || 1;
  const perLevel: Record<string, number> = {};
  const perCost: Record<string, number> = {};
  const copies: Record<string, Record<string, number>> = { baixa: {}, media: {}, alta: {} };
  const unitCopies: Record<string, Record<string, number>> = { baixa: {}, media: {}, alta: {} };
  let highLines = 0;
  let highCards = 0;
  let distinct = 0;
  let fourOfLines = 0;
  let highestUnitAt4 = 0;
  for (const d of decks) {
    distinct += d.lines.length;
    let maxUnitLevel = 0;
    for (const l of d.lines) {
      const lv = l.level >= 7 ? "7+" : String(l.level);
      const co = l.cost >= 6 ? "6+" : String(l.cost);
      perLevel[lv] = (perLevel[lv] ?? 0) + l.qty;
      perCost[co] = (perCost[co] ?? 0) + l.qty;
      const b = levelBucket(l.level);
      copies[b][l.qty] = (copies[b][l.qty] ?? 0) + 1;
      if (l.type === "UNIT") {
        unitCopies[b][l.qty] = (unitCopies[b][l.qty] ?? 0) + 1;
        maxUnitLevel = Math.max(maxUnitLevel, l.level);
      }
      if (l.qty === 4) fourOfLines++;
      if (l.level >= 6) {
        highLines++;
        highCards += l.qty;
      }
    }
    const top = d.lines.filter((l) => l.type === "UNIT" && l.level === maxUnitLevel);
    if (top.some((l) => l.qty === 4)) highestUnitAt4++;
  }
  const avg = (rec: Record<string, number>) => Object.fromEntries(Object.entries(rec).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([k, v]) => [k, round(v / n, 2)]));
  const share = (rec: Record<string, number>) => {
    const t = Object.values(rec).reduce((s, v) => s + v, 0) || 1;
    return { linhas: t, ...Object.fromEntries([1, 2, 3, 4].map((q) => [`${q}x`, round(((rec[q] ?? 0) / t) * 100)])) };
  };
  const bucketCards = (b: string) => round(decks.reduce((s, d) => s + d.lines.filter((l) => levelBucket(l.level) === b).reduce((x, l) => x + l.qty, 0), 0) / n, 1);
  return {
    listas: decks.length,
    cartasPorNivel: avg(perLevel),
    cartasPorCusto: avg(perCost),
    cartasPorFaixa: { "nivel 1-3": bucketCards("baixa"), "nivel 4-5": bucketCards("media"), "nivel 6+": bucketCards("alta") },
    copiasPorFaixa_todas: { "nivel 1-3": share(copies.baixa), "nivel 4-5": share(copies.media), "nivel 6+": share(copies.alta) },
    copiasPorFaixa_unidades: { "nivel 1-3": share(unitCopies.baixa), "nivel 4-5": share(unitCopies.media), "nivel 6+": share(unitCopies.alta) },
    nomesDiferentesPorLista: round(distinct / n, 1),
    linhas4xPorLista: round(fourOfLines / n, 1),
    nivel6mais: { linhasPorLista: round(highLines / n, 2), cartasPorLista: round(highCards / n, 2), copiasMediasPorLinha: round(highCards / (highLines || 1), 2) },
    listasComUnidadeMaisAltaEm4x: `${round((highestUnitAt4 / n) * 100)}%`,
  };
}

const decks = await load();
const seasons = [...new Set(decks.map((d) => d.season))].sort();
const current = (await prisma.season.findFirst({ where: { isCurrent: true }, select: { code: true } }))?.code ?? seasons[seasons.length - 1];
const out: Record<string, unknown> = {
  temporadaAtual: current,
  geral: summarize(decks),
  temporadaAtualTudo: summarize(decks.filter((d) => d.season === current)),
  temporadaAtualTop8: summarize(decks.filter((d) => d.season === current && d.top8)),
  porTemporada: Object.fromEntries(seasons.map((s) => [s, (() => { const x = summarize(decks.filter((d) => d.season === s)); return { listas: x.listas, cartasPorFaixa: x.cartasPorFaixa, nivel6mais: x.nivel6mais }; })()])),
};
// arquétipos mais jogados da temporada atual: média de cartas baixas e altas e cópias das unidades de nível 6+
const cur = decks.filter((d) => d.season === current && d.archetype);
const byArch = new Map<string, Deck[]>();
for (const d of cur) byArch.set(d.archetype!, [...(byArch.get(d.archetype!) ?? []), d]);
out.arquetipos = [...byArch.entries()]
  .sort((a, b) => b[1].length - a[1].length)
  .slice(0, 10)
  .map(([name, ds]) => {
    const s = summarize(ds);
    return { arquetipo: name, listas: ds.length, cartasPorFaixa: s.cartasPorFaixa, nivel6mais: s.nivel6mais, cartasPorNivel: s.cartasPorNivel };
  });
console.log("ESTATISTICAS_JSON_INICIO");
console.log(JSON.stringify(out, null, 1));
console.log("ESTATISTICAS_JSON_FIM");
await prisma.$disconnect();
