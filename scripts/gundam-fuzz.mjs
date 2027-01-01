/*
 * Fuzzing de regressão do motor do simulador (docs/44, Fase 1 — §3.4).
 *
 * Roda N partidas `randomLegal` vs `randomLegal` por par de decks e falha
 * (exit != 0) se alguma achar:
 *   - crash (exceção do motor, ao aplicar ou ao enumerar);
 *   - estado ilegal (invariante violada, ninguém pode agir, decisão travada);
 *   - partida que não termina em `maxTurns`.
 *
 * Uso:
 *   node scripts/gundam-fuzz.mjs                  # 200 partidas por par, todos os pares ST01-05
 *   node scripts/gundam-fuzz.mjs --games=100
 *   node scripts/gundam-fuzz.mjs --decks=ST01,ST03   # só esse par
 *   node scripts/gundam-fuzz.mjs --seed=123          # seed base (default 1)
 *   node scripts/gundam-fuzz.mjs --maxTurns=200
 *   node scripts/gundam-fuzz.mjs --policy=heuristic          # bot heurístico dos dois lados
 *   node scripts/gundam-fuzz.mjs --policyA=heuristic --policyB=random   # heurístico vs random
 *   node scripts/gundam-fuzz.mjs --policyA=facil             # (random|heuristic|facil|mcts), default random
 *   node scripts/gundam-fuzz.mjs --policyA=mcts --rollouts=8 # MCTS (rollouts baixos p/ não demorar)
 *   node scripts/gundam-fuzz.mjs --pool=GD01,ST08 --totalGames=5000  # pairwise só nesse subconjunto, ~5000 partidas no total
 *   node scripts/gundam-fuzz.mjs --menu                # também confere, a cada jogada, o menu da tela contra o motor (checkLegalMenu)
 *   node scripts/gundam-fuzz.mjs --random=2000 --menu --leaks   # 2000 partidas com decks aleatórios de todas as coleções (um par novo por seed)
 *   node scripts/gundam-fuzz.mjs --random=300 --focus=GD07       # idem, só com decks puxados para GD07 (use o mesmo --focus pra reproduzir a seed)
 *   node scripts/gundam-fuzz.mjs --leaks               # e a visão dos dois jogadores: nada oculto identificado, decisão com o que o texto manda ver
 *
 * Reprodução de um achado: o log imprime `par + seed + ação` — rode
 * `node scripts/gundam-fuzz.mjs --decks=<par> --games=1 --seed=<seed>`.
 */

import { register } from "tsx/esm/api";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const unregister = register();

const ROOT = path.resolve(import.meta.dirname, "..");
const sim = (p) => pathToFileURL(path.join(ROOT, "src/modules/simulator", p)).href;

const { runSelfPlay } = await import(sim("engine/selfPlay.ts"));
const { buildSt01DeckList } = await import(sim("fixtures/st01Deck.ts"));
const { buildSt02DeckList } = await import(sim("fixtures/st02Deck.ts"));
const { buildSt03DeckList } = await import(sim("fixtures/st03Deck.ts"));
const { buildSt04DeckList } = await import(sim("fixtures/st04Deck.ts"));
const { buildSt05DeckList } = await import(sim("fixtures/st05Deck.ts"));
const { buildSt06DeckList } = await import(sim("fixtures/st06Deck.ts"));
const { buildSt07DeckList } = await import(sim("fixtures/st07Deck.ts"));
const { buildSt08DeckList } = await import(sim("fixtures/st08Deck.ts"));
const { buildGd01DeckList } = await import(sim("fixtures/gd01Deck.ts"));
const { META_DECKS_GD02_ERA } = await import(sim("fixtures/metaDecksGd02Era.ts"));
const { GD03_TEST_DECKS } = await import(sim("fixtures/gd03Decks.ts"));
const { GD04_TEST_DECKS } = await import(sim("fixtures/gd04Decks.ts"));
const { ST09_DECKS } = await import(sim("fixtures/st09Decks.ts"));
const { GD05_DECKS } = await import(sim("fixtures/gd05Decks.ts"));
const { ST10_TEST_DECKS } = await import(sim("fixtures/st10Decks.ts"));
const { EB01_TEST_DECKS } = await import(sim("fixtures/eb01Decks.ts"));
const { ST11_TO_14_DECKS } = await import(sim("fixtures/st11to14Decks.ts"));
const { GD06_TEST_DECKS } = await import(sim("fixtures/gd06Decks.ts"));
const { TEST_VER_DECKS } = await import(sim("fixtures/testVerDecks.ts"));
const { buildRandomDeck } = await import(sim("engine/__testkit__/randomDeck.ts"));
const { createRng } = await import(sim("engine/rng.ts"));
const { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } = await import(sim("content/index.ts"));
const { heuristicPolicy } = await import(sim("engine/bot/heuristicPolicy.ts"));
const { mctsPolicy } = await import(sim("engine/bot/mctsPolicy.ts"));
const { zeroSystemPolicy } = await import(sim("engine/bot/zeroSystemPolicy.ts"));
const { randomLegal } = await import(sim("engine/selfPlay.ts"));
const { checkLegalMenu, legalMenuFor } = await import(sim("engine/legalMenu.ts"));
const { findViewLeaks, decisionVisibilityGaps } = await import(sim("engine/viewLeaks.ts"));
const { viewStateFor, eventsSinceFor } = await import(sim("engine/viewState.ts"));

const menuOpts = { predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };

/** `--menu`/`--leaks`: checagens extras a cada jogada (a 1ª que falhar vira achado da partida) */
function checkState(state, seat) {
  if (args.menu) {
    const problem = checkLegalMenu(state, seat, ALL_EFFECT_SPECS, menuOpts);
    if (problem) return problem;
  }
  if (args.leaks) {
    for (const viewer of ["A", "B"]) {
      const view = viewStateFor(state, viewer);
      const eventsSince = eventsSinceFor(state, Math.max(0, state.eventLog.length - 60), viewer);
      const leak = findViewLeaks(state, viewer, { view, legalMenu: legalMenuFor(state, viewer, ALL_EFFECT_SPECS, menuOpts), eventsSince })[0];
      if (leak) return `vazamento para ${viewer}: ${leak.path} (${leak.instanceId})`;
      const gap = decisionVisibilityGaps(state, view)[0];
      if (gap) return `decisão de ${viewer}: ${gap}`;
    }
  }
  return null;
}

/** `random` (default) | `heuristic` | `facil` | `mcts` | `zero_system` | `treize` — resolve o nome pra uma Policy do self-play. */
function resolvePolicy(name, rollouts) {
  if (!name || name === "random") return randomLegal;
  if (name === "heuristic" || name === "normal") return heuristicPolicy({ level: "normal" });
  if (name === "facil") return heuristicPolicy({ level: "facil" });
  if (name === "zero_system" || name === "zero" || name === "adaptive") return zeroSystemPolicy({ persona: "adaptive" });
  if (name === "amuro") return zeroSystemPolicy({ persona: "amuro" });
  if (name === "char") return zeroSystemPolicy({ persona: "char" });
  if (name === "heero") return zeroSystemPolicy({ persona: "heero" });
  if (name === "treize") return zeroSystemPolicy({ persona: "treize" });
  if (name === "mcts") {
    return mctsPolicy({
      rollouts,
      specs: ALL_EFFECT_SPECS,
      predicateResolver: defaultPredicateResolver,
      targetFilterResolver: defaultTargetFilterResolver,
    });
  }
  console.error(`Policy desconhecida: ${name}. Válidas: random, heuristic, facil, mcts, zero_system, amuro, char, heero, treize`);
  process.exit(2);
}

const DECKS = {
  ST01: buildSt01DeckList,
  ST02: buildSt02DeckList,
  ST03: buildSt03DeckList,
  ST04: buildSt04DeckList,
  ST05: buildSt05DeckList,
  ST06: buildSt06DeckList,
  ST07: buildSt07DeckList,
  ST08: buildSt08DeckList,
  GD01: buildGd01DeckList,
  // W0.4 — decks meta da era GD02 (GD02 + ST06), chave curta = id sem o prefixo "META-".
  ...Object.fromEntries(Object.values(META_DECKS_GD02_ERA).map((d) => [d.id.replace(/^META-/, ""), d.build])),
  // W2c — decks de teste do GD03 (set fechado)
  ...Object.fromEntries(Object.values(GD03_TEST_DECKS).map((d) => [d.id, d.build])),
  // W5 — decks de teste do GD04 (set fechado)
  ...Object.fromEntries(Object.values(GD04_TEST_DECKS).map((d) => [d.id, d.build])),
  // W6 — receitas oficiais do ST09 (set fechado)
  ...Object.fromEntries(Object.values(ST09_DECKS).map((d) => [d.id, d.build])),
  // W8 — receitas oficiais do GD05 (set fechado)
  ...Object.fromEntries(Object.values(GD05_DECKS).map((d) => [d.id, d.build])),
  // W9 — decks de teste do ST10 (set fechado)
  ...Object.fromEntries(Object.values(ST10_TEST_DECKS).map((d) => [d.id, d.build])),
  // W11 — decks de teste do EB01 (set fechado)
  ...Object.fromEntries(Object.values(EB01_TEST_DECKS).map((d) => [d.id, d.build])),
  // W12 — receitas oficiais do ST11–ST14 (sets fechados)
  ...Object.fromEntries(Object.values(ST11_TO_14_DECKS).map((d) => [d.id, d.build])),
  // W13b — decks de teste do GD06 (set fechado)
  ...Object.fromEntries(Object.values(GD06_TEST_DECKS).map((d) => [d.id, d.build])),
  // decks "Test ver." (fixos no modo contra o bot)
  ...Object.fromEntries(Object.values(TEST_VER_DECKS).map((d) => [d.id, d.build])),
};

/** `--random`: deck novo a cada seed e lado, puxando para uma coleção por vez */
const RANDOM_DECK = "ALEATORIO";
let RANDOM_FOCUS = ["GD07", "GD06", "ST14", "GD05", "EB01", "GD04", "ST13", "GD03", "GD02", "GD01", "ST10"];
DECKS[RANDOM_DECK] = (seed, side) => buildRandomDeck(createRng(seed * 2 + side), RANDOM_FOCUS[(seed + side) % RANDOM_FOCUS.length]);

function parseArgs(argv) {
  const args = {
    games: 200,
    totalGames: null,
    seed: 1,
    maxTurns: 200,
    decks: null,
    pool: null,
    policyA: "random",
    policyB: "random",
    rollouts: 8,
    menu: false,
    leaks: false,
  };
  for (const a of argv) {
    if (a === "--menu") args.menu = true;
    if (a === "--leaks") args.leaks = true;
    const m = a.match(/^--([^=]+)=(.*)$/);
    if (!m) continue;
    const [, k, v] = m;
    if (k === "games") args.games = Number(v);
    else if (k === "totalGames") args.totalGames = Number(v);
    else if (k === "random") Object.assign(args, { games: Number(v), decks: [RANDOM_DECK, RANDOM_DECK] });
    else if (k === "focus") RANDOM_FOCUS = v.split(",").map((s) => s.trim().toUpperCase());
    else if (k === "seed") args.seed = Number(v);
    else if (k === "rollouts") args.rollouts = Number(v);
    else if (k === "maxTurns") args.maxTurns = Number(v);
    else if (k === "decks") args.decks = v.split(",").map((s) => s.trim().toUpperCase());
    else if (k === "pool") args.pool = v.split(",").map((s) => s.trim().toUpperCase());
    else if (k === "policy") args.policyA = args.policyB = v.trim().toLowerCase();
    else if (k === "policyA") args.policyA = v.trim().toLowerCase();
    else if (k === "policyB") args.policyB = v.trim().toLowerCase();
  }
  return args;
}

function allPairs(keys) {
  const out = [];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i; j < keys.length; j++) out.push([keys[i], keys[j]]);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const deckKeys = Object.keys(DECKS).filter((k) => k !== RANDOM_DECK);

let pairs;
if (args.decks) {
  const [a, b = a] = args.decks;
  if (!DECKS[a] || !DECKS[b]) {
    console.error(`Deck desconhecido em --decks=${args.decks.join(",")}. Válidos: ${deckKeys.join(", ")}`);
    process.exit(2);
  }
  pairs = [[a, b]];
} else if (args.pool) {
  const invalid = args.pool.filter((k) => !DECKS[k]);
  if (invalid.length > 0) {
    console.error(`Deck(s) desconhecido(s) em --pool=${args.pool.join(",")}: ${invalid.join(", ")}. Válidos: ${deckKeys.join(", ")}`);
    process.exit(2);
  }
  pairs = allPairs(args.pool);
} else {
  pairs = allPairs(deckKeys);
}

// --totalGames reparte o total pedido igualmente entre os pares resultantes (mínimo 1/par) —
// sobrepõe --games. Existe pra pedir "rode N partidas no total" sem calcular pares na mão.
if (args.totalGames !== null) {
  args.games = Math.max(1, Math.round(args.totalGames / pairs.length));
}

const policyA = resolvePolicy(args.policyA, args.rollouts);
const policyB = resolvePolicy(args.policyB, args.rollouts);

console.log(
  `[gundam:fuzz] ${pairs.length} par(es) x ${args.games} partidas (seed base ${args.seed}, maxTurns ${args.maxTurns}, policy A/B ${args.policyA}/${args.policyB})`,
);

const findings = [];
let totalGames = 0;
let wins = { A: 0, B: 0, none: 0 };
let totalTurns = 0;
const started = Date.now();

for (const [a, b] of pairs) {
  let pairFindings = 0;
  for (let g = 0; g < args.games; g++) {
    const seed = args.seed + g;
    totalGames++;
    let result;
    try {
      result = runSelfPlay({
        deckA: DECKS[a](seed, 0),
        deckB: DECKS[b](seed, 1),
        seed,
        maxTurns: args.maxTurns,
        specs: ALL_EFFECT_SPECS,
        predicateResolver: defaultPredicateResolver,
        targetFilterResolver: defaultTargetFilterResolver,
        policyA,
        policyB,
        ...(args.menu || args.leaks ? { checkState } : {}),
      });
    } catch (err) {
      findings.push({ pair: `${a}x${b}`, seed, kind: "throw", detail: err?.stack ?? String(err) });
      pairFindings++;
      continue;
    }

    totalTurns += result.turns;
    if (result.winner === "A") wins.A++;
    else if (result.winner === "B") wins.B++;
    else wins.none++;

    if (result.crashed) {
      findings.push({
        pair: `${a}x${b}`,
        seed,
        kind: "crash",
        detail: `turn ${result.crashed.turn} | action ${JSON.stringify(result.crashed.action)} | ${result.crashed.error}`,
        stack: result.crashed.stack,
      });
      pairFindings++;
    } else if (result.illegalState) {
      findings.push({ pair: `${a}x${b}`, seed, kind: "illegalState", detail: result.illegalState });
      pairFindings++;
    } else if (result.winner === null) {
      findings.push({
        pair: `${a}x${b}`,
        seed,
        kind: "unfinished",
        detail: `não terminou em ${args.maxTurns} turnos (${result.actionsPlayed} ações)`,
      });
      pairFindings++;
    }
  }
  const tag = pairFindings === 0 ? "ok" : `${pairFindings} ACHADO(S)`;
  console.log(`[gundam:fuzz]   ${a} x ${b}: ${tag}`);
}

const elapsed = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  `[gundam:fuzz] ${totalGames} partidas em ${elapsed}s | vitórias A/B/nenhum: ${wins.A}/${wins.B}/${wins.none} | média ${(totalTurns / totalGames).toFixed(1)} turnos`,
);

if (findings.length > 0) {
  console.error(`\n[gundam:fuzz] ${findings.length} ACHADO(S):`);
  for (const f of findings) {
    console.error(`  - [${f.kind}] ${f.pair} seed=${f.seed}: ${f.detail}`);
    if (f.stack) console.error(`      ${f.stack.split("\n").slice(0, 5).join("\n      ")}`);
    console.error(
      `      repro: node scripts/gundam-fuzz.mjs --decks=${f.pair.replace("x", ",")} --games=1 --seed=${f.seed}`,
    );
  }
  unregister();
  process.exit(1);
}

console.log("[gundam:fuzz] 0 achados — motor estável para os pares testados.");
unregister();
