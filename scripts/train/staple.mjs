#!/usr/bin/env node
/*
 * Teste de staple: quanto uma carta melhora decks que NÃO foram montados em volta dela.
 *
 * Para cada carta candidata (Rare/Legend Rare, ou `--codes`), em cada deck do pool da mesma cor que ainda não a usa
 * (< 2 cópias): troca `--copies` cartas de menor contagem do mesmo tipo pela candidata. Variante e deck original
 * jogam contra o pool inteiro com as MESMAS seeds (comparação pareada); Δ = vitórias(variante) − vitórias(original).
 * Policy: heurística normal (rápida e igual dos dois lados — mede a carta, não o piloto).
 *
 *   node scripts/train/staple.mjs plan   --pool=pool.json --out=plan.json [--copies=3] [--rarity=R,LR] [--codes=GD05-110,…]
 *   node scripts/train/staple.mjs run    --plan=plan.json --shard=0/16 --games=4 --seed=1 --out=dir
 *   node scripts/train/staple.mjs report --plan=plan.json --dir=dir --out=staples.json [--md=staples.md]
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { register } from "tsx/esm/api";

register();
const ROOT = path.resolve(import.meta.dirname, "../..");
const sim = (p) => pathToFileURL(path.join(ROOT, "src/modules/simulator", p)).href;

const args = { cmd: process.argv[2] };
for (const a of process.argv.slice(3)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  if (m) args[m[1]] = m[2] ?? true;
}

const RARITY_ORDER = { Common: "C", Uncommon: "U", Rare: "R", "Legend Rare": "LR" };

/** raridade base de cada código (a impressão comum, não as paralelas +/SP) */
function rarityMap() {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "data/apitcg-gundam.json"), "utf8"));
  const cards = (Array.isArray(raw) ? raw : raw.cards ?? raw.data).filter((c) => c.type === "card");
  const out = {};
  for (const c of cards) {
    const r = RARITY_ORDER[c.attributes?.Rarity];
    if (r && c.code && !out[c.code]) out[c.code] = r;
  }
  return out;
}

const PLAYABLE = new Set(["UNIT", "PILOT", "COMMAND", "BASE"]);

async function plan() {
  const { getCardDefByCode, ALL_CARD_DEFS } = await import(sim("content/allCardDefs.ts"));
  const pool = JSON.parse(fs.readFileSync(args.pool, "utf8"));
  const copies = Number(args.copies ?? 3);
  const rarity = rarityMap();
  const wanted = new Set(String(args.rarity ?? "R,LR").split(","));
  const codes = args.codes
    ? String(args.codes).split(",")
    : Object.values(ALL_CARD_DEFS).filter((d) => PLAYABLE.has(d.cardType) && wanted.has(rarity[d.code])).map((d) => d.code);

  const decks = pool.decks.map((d) => {
    const defs = d.list.main.map((c) => getCardDefByCode(c));
    const counts = {};
    for (const c of d.list.main) counts[c] = (counts[c] ?? 0) + 1;
    return { ...d, defs, counts, colors: new Set(defs.filter((x) => x.color !== "colorless").map((x) => x.color)) };
  });

  const variants = [];
  const skipped = {};
  for (const code of codes.sort()) {
    const cand = getCardDefByCode(code);
    if (!cand || !PLAYABLE.has(cand.cardType)) continue;
    for (const [di, d] of decks.entries()) {
      if (!d.colors.has(cand.color)) continue;
      if ((d.counts[code] ?? 0) >= 2) { (skipped[code] ??= []).push(d.id); continue; }
      const add = Math.min(copies, 4 - (d.counts[code] ?? 0));
      // sai: cartas do mesmo tipo com menos cópias (slots de tech), nível mais perto da candidata; sem tipo igual, qualquer uma
      const others = Object.keys(d.counts).filter((c) => c !== code);
      const sameType = others.filter((c) => getCardDefByCode(c).cardType === cand.cardType);
      const ranked = (sameType.length ? sameType : others).sort((a, b) =>
        d.counts[a] - d.counts[b] || Math.abs((getCardDefByCode(a).level ?? 0) - (cand.level ?? 0)) - Math.abs((getCardDefByCode(b).level ?? 0) - (cand.level ?? 0)) || a.localeCompare(b));
      const main = [...d.list.main];
      const removed = [];
      for (const out of ranked) {
        while (removed.length < add && main.includes(out)) { main.splice(main.lastIndexOf(out), 1); removed.push(out); }
        if (removed.length >= add) break;
      }
      if (removed.length < add) continue;
      for (let k = 0; k < add; k++) main.push(code);
      variants.push({ code, name: cand.nameEn, rarity: rarity[code], color: cand.color, cardType: cand.cardType, deck: di, removed, main });
    }
  }
  const out = { pool: pool.decks, copies, variants, alreadyUsedBy: skipped };
  fs.writeFileSync(args.out ?? "staple-plan.json", JSON.stringify(out));
  const cands = new Set(variants.map((v) => v.code));
  console.log(`[staple] ${cands.size} cartas, ${variants.length} variantes (média ${(variants.length / Math.max(1, cands.size)).toFixed(1)} decks por carta), pool de ${decks.length} decks`);
}

/** unidades de trabalho: (variante|base do deck, oponente, partida). Seeds dependem só de (deck, oponente, partida) → pareadas. */
function units(p, games) {
  const decksUsed = [...new Set(p.variants.map((v) => v.deck))].sort((a, b) => a - b);
  const list = [];
  const push = (v, deck) => { for (let o = 0; o < p.pool.length; o++) for (let g = 0; g < games; g++) list.push({ v, deck, o, g }); };
  for (const d of decksUsed) push(-1, d);
  p.variants.forEach((v, i) => push(i, v.deck));
  return list;
}

async function run() {
  const { createGame } = await import(sim("engine/setup.ts"));
  const { actionOwner, enumerateLegalActions } = await import(sim("engine/legalActions.ts"));
  const { applyPlayerAction } = await import(sim("engine/actions.ts"));
  const { viewStateFor } = await import(sim("engine/viewState.ts"));
  const { createRng } = await import(sim("engine/rng.ts"));
  const { heuristicPolicy } = await import(sim("engine/bot/heuristicPolicy.ts"));
  const { getCardDefByCode } = await import(sim("content/allCardDefs.ts"));
  const { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } = await import(sim("content/index.ts"));
  const RES = { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };
  const p = JSON.parse(fs.readFileSync(args.plan, "utf8"));
  const games = Number(args.games ?? 4);
  const [si, sn] = String(args.shard ?? "0/1").split("/").map(Number);
  const seed0 = Number(args.seed ?? 1);
  const policy = heuristicPolicy({ level: "normal" });
  const build = (codes) => codes.map((c) => getCardDefByCode(c));
  const all = units(p, games);
  const mine = all.map((u, k) => ({ ...u, k })).filter((u) => u.k % sn === si);
  const results = [];
  const t0 = Date.now();
  for (const u of mine) {
    const deckList = u.v < 0 ? p.pool[u.deck].list.main : p.variants[u.v].main;
    const me = { main: build(deckList), resources: build(p.pool[u.deck].list.resources) };
    const opp = { main: build(p.pool[u.o].list.main), resources: build(p.pool[u.o].list.resources) };
    const seed = (seed0 * 1000003 + ((u.deck * 131 + u.o) * 64 + u.g)) >>> 0;
    const meIsA = u.g % 2 === 0;
    let state = createGame(meIsA ? me : opp, meIsA ? opp : me, { seed, firstPlayer: seed % 2 ? "B" : "A", interactiveMulligan: true });
    const rng = createRng(seed ^ 0x9e3779b9);
    for (let step = 0; step < 6000 && !state.gameOver && state.turnNumber <= 40; step++) {
      const owner = actionOwner(state);
      if (!owner) break;
      const legal = enumerateLegalActions(state, owner, ALL_EFFECT_SPECS, RES);
      if (legal.length === 0) break;
      state = applyPlayerAction(state, owner, policy(viewStateFor(state, owner), legal, rng), ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver);
    }
    const winner = state.gameOver?.winner;
    const score = winner == null ? 0.5 : (winner === "A") === meIsA ? 1 : 0;
    results.push([u.v, u.deck, u.o, u.g, score]);
    if (results.length % 500 === 0) console.log(`[staple] shard ${si}: ${results.length}/${mine.length}`);
  }
  fs.mkdirSync(args.out ?? "staple-data", { recursive: true });
  fs.writeFileSync(path.join(args.out ?? "staple-data", `shard-${si}.json`), JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), results }));
  console.log(`[staple] shard ${si}: ${results.length} partidas em ${Math.round((Date.now() - t0) / 1000)} s`);
}

function report() {
  const p = JSON.parse(fs.readFileSync(args.plan, "utf8"));
  const dir = args.dir ?? "staple-data";
  const base = new Map();
  const vres = new Map();
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /(^|[\\/])shard-\d+\.json$/.test(f));
  let shards = 0;
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (!Array.isArray(data.results)) { console.warn(`[staple] ignorado (sem results): ${f}`); continue; }
    shards++;
    for (const [v, d, o, g, s] of data.results) {
      if (v < 0) base.set(`${d}|${o}|${g}`, s);
      else { if (!vres.has(v)) vres.set(v, []); vres.get(v).push([d, o, g, s]); }
    }
  }
  console.log(`[staple] ${shards} shards lidos de ${dir}`);
  const byCard = new Map();
  for (const [vi, rows] of vres) {
    const v = p.variants[vi];
    const diffs = rows.map(([d, o, g, s]) => s - (base.get(`${d}|${o}|${g}`) ?? NaN)).filter((x) => !Number.isNaN(x));
    if (!diffs.length) continue;
    const deckDelta = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const e = byCard.get(v.code) ?? { code: v.code, name: v.name, rarity: v.rarity, color: v.color, cardType: v.cardType, diffs: [], decks: [] };
    e.diffs.push(...diffs);
    e.decks.push({ deck: p.pool[v.deck].label, delta: +(deckDelta * 100).toFixed(1), games: diffs.length, removed: v.removed });
    byCard.set(v.code, e);
  }
  const cards = [...byCard.values()].map((e) => {
    const n = e.diffs.length;
    const mean = e.diffs.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(e.diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
    const se = sd / Math.sqrt(n);
    const helped = e.decks.filter((d) => d.delta > 0).length;
    return {
      code: e.code, name: e.name, rarity: e.rarity, color: e.color, cardType: e.cardType,
      delta: +(mean * 100).toFixed(2), ic95: [+((mean - 1.96 * se) * 100).toFixed(2), +((mean + 1.96 * se) * 100).toFixed(2)],
      games: n, decks: e.decks.length, helped, alreadyUsedBy: (p.alreadyUsedBy[e.code] ?? []).length,
      verdict: mean - 1.96 * se > 0 ? "staple" : mean + 1.96 * se < 0 ? "piora" : "neutra",
      byDeck: e.decks.sort((a, b) => b.delta - a.delta),
    };
  }).sort((a, b) => b.delta - a.delta);
  fs.writeFileSync(args.out ?? "staples.json", JSON.stringify({ copies: p.copies, cards }, null, 1));
  const row = (c) => `| ${c.code} | ${c.name} | ${c.rarity} | ${c.color} | ${c.cardType} | ${c.delta > 0 ? "+" : ""}${c.delta} (${c.ic95[0]}…${c.ic95[1]}) | ${c.helped}/${c.decks} | ${c.alreadyUsedBy} | ${c.verdict} |`;
  const head = "| carta | nome | rar. | cor | tipo | Δ vitória pp (IC95) | decks que melhoram | já usada por | veredito |\n|---|---|---|---|---|---|---|---|---|";
  const md = [
    `## Teste de staple — ${p.copies} cópias no lugar dos slots de tech, heurística normal dos dois lados`,
    "",
    `${cards.length} cartas · ${cards.filter((c) => c.verdict === "staple").length} staples (IC95 > 0) · ${cards.filter((c) => c.verdict === "piora").length} pioram`,
    "",
    "### Top 40", head, ...cards.slice(0, 40).map(row),
    "", "### Piores 15", head, ...cards.slice(-15).map(row),
  ].join("\n");
  if (args.md) fs.writeFileSync(args.md, md + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  console.log(md.split("\n").slice(0, 30).join("\n"));
}

const cmds = { plan, run, report };
if (!cmds[args.cmd]) { console.error("uso: staple.mjs plan|run|report …"); process.exit(1); }
await cmds[args.cmd]();
