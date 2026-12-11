#!/usr/bin/env node
/*
 * Onda de treino do Zero System (uma coleção por vez, acumulando: GD01 → GD02 → …).
 *
 *   node scripts/train/wave.mjs selfplay --pool=pool.json --shard=0/16 --games=4 --seed=1 [--net=campeao.json] --out=dir
 *   node scripts/train/wave.mjs fit      --data=dir --out=net.json [--epochs=8] [--init=campeao.json]
 *   node scripts/train/wave.mjs gate     --pool=pool.json --net=net.json --shard=0/16 --games=2 --seed=900 --out=gate-0.json
 *   node scripts/train/wave.mjs report   --gate=dir --out=resumo.json [--min=0.52]
 *
 * selfplay: partidas entre todos os pares do pool (fatia `shard`), gravando posições amostradas das DUAS visões com o
 *   resultado final (+1 venceu, -1 perdeu). Sem campeão, joga a heurística normal com ruído; com campeão (`--net`),
 *   metade dos assentos joga a policy de valor com exploração (iteração de especialista: o campeão gera os dados do
 *   próximo). Features quantizadas em bytes (x100) pra caber muito dado no artefato.
 * fit: MLP de valor (tfjs) → pesos no formato `ValueNet` (JSON) que o bot avalia em JS puro.
 * gate: policy de valor contra a heurística normal, assentos alternados — o portão da onda.
 * report: junta os shards do gate, taxa de vitória com intervalo de confiança, aprovado/reprovado.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { register } from "tsx/esm/api";

register();
const ROOT = path.resolve(import.meta.dirname, "../..");
const sim = (p) => pathToFileURL(path.join(ROOT, "src/modules/simulator", p)).href;

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const args = { cmd };
  for (const a of rest) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) args[m[1]] = m[2] ?? true;
  }
  return args;
}

function shardOf(spec) {
  const [i, n] = String(spec ?? "0/1").split("/").map(Number);
  if (!(n >= 1 && i >= 0 && i < n)) throw new Error(`--shard inválido: ${spec}`);
  return { i, n };
}

/** rng determinístico (mulberry32) — o plano e a amostragem não dependem do Math.random */
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function engine() {
  const { resolvePool, opts } = await import(pathToFileURL(path.join(ROOT, "scripts/lib/matchupRunner.mjs")).href);
  const setup = await import(sim("engine/setup.ts"));
  const legal = await import(sim("engine/legalActions.ts"));
  const actions = await import(sim("engine/actions.ts"));
  const view = await import(sim("engine/viewState.ts"));
  const rng = await import(sim("engine/rng.ts"));
  const features = await import(sim("engine/bot/features.ts"));
  const vocabMod = await import(sim("engine/bot/cardVocab.ts"));
  const heuristic = await import(sim("engine/bot/heuristicPolicy.ts"));
  const vp = await import(sim("engine/bot/valuePolicy.ts"));
  const levels = await import(sim("engine/bot/levelPolicies.ts"));
  const vocab = vocabMod.makeCardVocab(opts.specs);
  return { resolvePool, opts, setup, legal, actions, view, rng, features, heuristic, vp, levels, vocab };
}

/** pares (a ≤ b, espelho incluso) × partidas, com seed e assento fixos; `shard` fica com o índice i, i+n, … */
function planGames(nDecks, gamesPerPair, seed, shard) {
  const plan = [];
  let k = 0;
  for (let a = 0; a < nDecks; a++) {
    for (let b = a; b < nDecks; b++) {
      for (let g = 0; g < gamesPerPair; g++, k++) {
        if (k % shard.n !== shard.i) continue;
        plan.push({ a: g % 2 ? b : a, b: g % 2 ? a : b, seed: seed * 100003 + k });
      }
    }
  }
  return plan;
}

const MAX_TURNS = 40;
const MAX_STEPS = 6000;

/** joga uma partida; `onState(state)` é chamado antes de cada decisão. Devolve o vencedor (ou null). */
function playGame(E, deckA, deckB, seed, policyA, policyB, onState) {
  const rng = E.rng.createRng((seed ^ 0x5eed1234) >>> 0);
  let state = E.setup.createGame(deckA, deckB, { seed, firstPlayer: seed % 2 ? "B" : "A", interactiveMulligan: true });
  for (let step = 0; step < MAX_STEPS && !state.gameOver; step++) {
    if (state.turnNumber > MAX_TURNS) return null;
    const owner = E.legal.actionOwner(state);
    if (!owner) return null;
    const legal = E.legal.enumerateLegalActions(state, owner, E.opts.specs, { predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver });
    if (legal.length === 0) return null;
    onState?.(state);
    const policy = owner === "A" ? policyA : policyB;
    const action = policy(E.view.viewStateFor(state, owner), legal, rng);
    state = E.actions.applyPlayerAction(state, owner, action, E.opts.specs, E.opts.predicateResolver, E.opts.targetFilterResolver);
  }
  return state.gameOver ? state.gameOver.winner ?? null : null;
}

function loadNet(file) {
  return file ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function valuePol(E, net, explore, margin, plan, anchor) {
  // `--anchor=normal`: a jogada-âncora vem do nível do app, não da heurística pura
  const anchorPolicy = anchor ? E.levels.policyForLevel(anchor, { specs: E.opts.specs, predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver, timeBudgets: false }) : undefined;
  return E.vp.valuePolicy({ net, vocab: E.vocab, specs: E.opts.specs, predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver, explore, margin, plan, anchorPolicy, mulliganByAnchor: MULLIGAN_BY_ANCHOR });
}

/** `--mulligan-anchor`: mulligan pela âncora (a rede não avalia bem uma mão nova sorteada) */
const MULLIGAN_BY_ANCHOR = process.argv.includes("--mulligan-anchor");

/** `--plan=K [--plan-all] [--plan-margin=x] [--plan-samples=N --plan-belief]` → opções da busca de 2 jogadas da policy de valor */
function planOpts(args) {
  if (!args.plan) return undefined;
  return { candidates: Number(args.plan), margin: args["plan-margin"] === undefined ? undefined : Number(args["plan-margin"]), anyDecision: String(args["plan-all"]) === "true", veto: args["plan-veto"] === undefined || args["plan-veto"] === "false" ? false : args["plan-veto"] === "true" ? true : args["plan-veto"], samples: args["plan-samples"] === undefined ? undefined : Number(args["plan-samples"]) };
}

/**
 * `--plan-belief`: crença sobre as cartas escondidas (`beliefs.ts`). O bot conhece a própria lista; o oponente pode
 * estar com qualquer lista do mesmo formato no pool MENOS a dele de verdade (medição honesta: o bot reconhece o
 * arquétipo por listas parecidas, nunca pela lista exata).
 */
const listCache = new Map();
function mainOf(decks, i) {
  if (!listCache.has(i)) listCache.set(i, decks[i].build().main);
  return listCache.get(i);
}
function beliefFor(decks, own, opp) {
  const fmt = (id) => String(id).split(":")[0];
  const opponentLists = [];
  for (let i = 0; i < decks.length; i++) if (i !== opp && fmt(decks[i].id) === fmt(decks[opp].id)) opponentLists.push(mainOf(decks, i));
  return { ownMain: mainOf(decks, own), opponentLists };
}

/** heurística normal com ruído (ε de jogada aleatória) — dá variedade ao dataset da 1ª onda */
function noisyHeuristic(E, eps) {
  const base = E.heuristic.heuristicPolicy({ level: "normal" });
  return (view, legal, rng) => (rng() < eps ? legal[Math.floor(rng() * legal.length)] : base(view, legal, rng));
}

const Q = 100; // quantização das features: byte = round(x * Q), x em [0, 2.55]

async function selfplay(args) {
  const E = await engine();
  const decks = E.resolvePool(args.pool);
  const shard = shardOf(args.shard);
  const plan = planGames(decks.length, Number(args.games ?? 2), Number(args.seed ?? 1), shard);
  const net = loadNet(args.net);
  const sample = Number(args.sample ?? 0.15);
  const outDir = args.out ?? "wave-data";
  fs.mkdirSync(outDir, { recursive: true });
  const F = E.features.FEATURE_SIZE;
  const rows = [];
  const labels = [];
  const t0 = Date.now();
  let played = 0;
  let decided = 0;
  for (const g of plan) {
    const r = mulberry(g.seed ^ 0x9e3779b9);
    // `--mix-opp=normal`: o lado que não é a rede usa o nível do app (heurística + lookahead + planejador), não a heurística pura
    const other = () => (args["mix-opp"] ? E.levels.policyForLevel(args["mix-opp"], { specs: E.opts.specs, predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver, timeBudgets: false }) : noisyHeuristic(E, 0.05));
    const mk = () => (net && r() < 0.5 ? valuePol(E, net, 0.1, args.margin === undefined ? undefined : Number(args.margin), planOpts(args), args.anchor) : other());
    const pending = [];
    let winner = null;
    try {
      winner = playGame(E, decks[g.a].build(), decks[g.b].build(), g.seed, mk(), mk(), (state) => {
        if (r() >= sample) return;
        for (const seat of ["A", "B"]) {
          const f = E.features.extractFeatures(E.view.viewStateFor(state, seat), seat, E.vocab);
          const q = new Uint8Array(F);
          for (let i = 0; i < F; i++) q[i] = Math.max(0, Math.min(255, Math.round(f[i] * Q)));
          pending.push({ q, seat });
        }
      });
    } catch (err) {
      console.warn(`[wave] partida ${g.seed} abortada: ${err instanceof Error ? err.message : err}`);
    }
    played++;
    if (winner) {
      decided++;
      for (const p of pending) {
        rows.push(p.q);
        labels.push(p.seat === winner ? 1 : -1);
      }
    }
    if (played % 20 === 0) console.log(`[wave] shard ${shard.i}/${shard.n}: ${played}/${plan.length} partidas, ${rows.length} amostras, ${((Date.now() - t0) / played / 1000).toFixed(2)} s/partida`);
  }
  const buf = Buffer.alloc(rows.length * F);
  rows.forEach((q, i) => buf.set(q, i * F));
  const base = path.join(outDir, `shard-${shard.i}`);
  fs.writeFileSync(`${base}.bin`, buf);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ featureSize: F, quant: Q, rows: rows.length, labels, games: played, decided, seconds: Math.round((Date.now() - t0) / 1000) }));
  console.log(`[wave] shard ${shard.i}/${shard.n}: ${played} partidas (${decided} decididas), ${rows.length} amostras em ${Math.round((Date.now() - t0) / 1000)} s`);
}

async function fit(args) {
  const { loadTf } = await import("./tf.mjs");
  const { tf, backend } = await loadTf();
  // `--data=a,b,c` junta os dados de várias rodadas (ex.: treinar uma rede maior com tudo que já foi gerado)
  const dirs = String(args.data ?? "wave-data").split(",").map((d) => d.trim()).filter(Boolean);
  const metas = dirs.flatMap((dir) => fs.readdirSync(dir).filter((f) => /^shard-\d+\.json$/.test(f)).sort().map((f) => path.join(dir, f)));
  if (!metas.length) throw new Error(`nenhum shard em ${dirs.join(", ")}`);
  let F = 0;
  // 1ª passada só nos metadados (tamanho); 2ª lê cada .bin direto no buffer final — sem cópia intermediária, o pico
  // de memória fica em ~N×F bytes (16 mi × 327 ≈ 5,5 GB) em vez do dobro
  const metaList = metas.map((m) => {
    const meta = JSON.parse(fs.readFileSync(m, "utf8"));
    if (F && meta.featureSize !== F) throw new Error(`${m}: ${meta.featureSize} features, esperado ${F}`);
    F = meta.featureSize;
    return { file: m.replace(/\.json$/, ".bin"), rows: meta.rows, quant: meta.quant, labels: meta.labels };
  });
  const N = metaList.reduce((s, m) => s + m.rows, 0);
  console.log(`[wave] fit: ${N} amostras × ${F} features (${metas.length} shards), backend ${backend}`);
  // dados ficam em bytes (1 byte por feature) e viram float só por lote: a matriz float32 inteira não cabe na memória
  const U8 = new Uint8Array(N * F);
  const Y = new Float32Array(N);
  const quant = metaList[0].quant;
  let row = 0;
  for (const m of metaList) {
    if (m.quant !== quant) throw new Error("shards com quantização diferente");
    const fd = fs.openSync(m.file, "r");
    const bytes = m.rows * F;
    for (let done = 0; done < bytes; ) done += fs.readSync(fd, U8, row * F + done, Math.min(bytes - done, 1 << 30), done);
    fs.closeSync(fd);
    for (let i = 0; i < m.rows; i++) Y[row + i] = m.labels[i];
    m.labels = null;
    row += m.rows;
  }
  // embaralha (determinístico) e separa 10% pra validação
  const order = new Uint32Array(N);
  for (let i = 0; i < N; i++) order[i] = i;
  const r = mulberry(12345);
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
  const nVal = Math.floor(N * 0.1);
  const valIdx = order.subarray(0, nVal);
  const trainIdx = order.slice(nVal);
  const batch = Number(args.batch ?? 256);
  const toBatch = (idx, from, to) => {
    const n = to - from;
    const x = new Float32Array(n * F);
    const y = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const src = idx[from + k];
      const base = src * F;
      for (let f = 0; f < F; f++) x[k * F + f] = U8[base + f] / quant;
      y[k] = Y[src];
    }
    return { xs: tf.tensor2d(x, [n, F]), ys: tf.tensor2d(y, [n, 1]) };
  };
  const shuffleRng = mulberry(777);
  const trainSet = tf.data.generator(function* () {
    for (let i = trainIdx.length - 1; i > 0; i--) { const j = Math.floor(shuffleRng() * (i + 1)); const t = trainIdx[i]; trainIdx[i] = trainIdx[j]; trainIdx[j] = t; }
    for (let b = 0; b < trainIdx.length; b += batch) yield toBatch(trainIdx, b, Math.min(b + batch, trainIdx.length));
  });
  const valSet = tf.data.generator(function* () {
    for (let b = 0; b < valIdx.length; b += 4096) yield toBatch(valIdx, b, Math.min(b + 4096, valIdx.length));
  });

  const hidden = String(args.hidden ?? "128,64").split(",").map(Number);
  const model = tf.sequential();
  hidden.forEach((u, i) => model.add(tf.layers.dense({ units: u, activation: "relu", inputShape: i === 0 ? [F] : undefined, kernelRegularizer: tf.regularizers.l2({ l2: 1e-5 }) })));
  model.add(tf.layers.dense({ units: 1, activation: "tanh" }));
  model.compile({ optimizer: tf.train.adam(Number(args.lr ?? 1e-3)), loss: "meanSquaredError" });
  const init = loadNet(args.init);
  if (init && init.featureSize === F && init.layers.length === model.layers.length) {
    model.layers.forEach((l, i) => l.setWeights([tf.tensor2d(Array.from(init.layers[i].w), [init.layers[i].inSize, init.layers[i].outSize]), tf.tensor1d(Array.from(init.layers[i].b))]));
    console.log("[wave] fit: partindo do campeão");
  }
  const hist = await model.fitDataset(trainSet, { epochs: Number(args.epochs ?? 8), validationData: valSet, verbose: 0,
    callbacks: { onEpochEnd: (e, logs) => console.log(`[wave] época ${e + 1}: loss ${logs.loss.toFixed(4)} val ${logs.val_loss.toFixed(4)}`) } });
  const layers = model.layers.map((l, i) => {
    const [k, b] = l.getWeights();
    return { w: Array.from(k.dataSync()), b: Array.from(b.dataSync()), inSize: k.shape[0], outSize: k.shape[1], act: i === model.layers.length - 1 ? "tanh" : "relu" };
  });
  const val = hist.history.val_loss.at(-1);
  const net = { featureSize: F, layers, meta: { samples: N, epochs: Number(args.epochs ?? 8), valLoss: val, wave: args.wave ?? null, date: new Date().toISOString() } };
  fs.writeFileSync(args.out ?? "value-net.json", JSON.stringify(net));
  console.log(`[wave] fit: rede salva em ${args.out ?? "value-net.json"} (val_loss ${val.toFixed(4)}; 1.0 = chute)`);
}

async function gate(args) {
  const E = await engine();
  const decks = E.resolvePool(args.pool);
  const shard = shardOf(args.shard);
  const plan = planGames(decks.length, Number(args.games ?? 2), Number(args.seed ?? 900), shard);
  const net = loadNet(args.net);
  const results = [];
  const t0 = Date.now();
  for (const [idx, g] of plan.entries()) {
    const valueSeat = idx % 2 ? "B" : "A";
    // `--plan=K` liga a busca de 2 jogadas (K candidatas na Main Phase, avaliadas no fim do turno seguinte do oponente)
    const plan = planOpts(args);
    if (plan && args["plan-belief"]) plan.belief = beliefFor(decks, valueSeat === "A" ? g.a : g.b, valueSeat === "A" ? g.b : g.a);
    const pv = valuePol(E, net, 0, args.margin === undefined ? undefined : Number(args.margin), plan, args.anchor);
    // adversário: heurística normal pura (default, histórico do diário) ou `--opp=<nível do app>` (normal = heurística +
    // lookahead de efeitos + planejador; dificil = MCTS), sem teto de tempo pra não depender da carga da máquina
    const ph = args.opp
      ? E.levels.policyForLevel(args.opp, { specs: E.opts.specs, predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver, timeBudgets: false })
      : E.heuristic.heuristicPolicy({ level: "normal" });
    let winner = null;
    try {
      winner = playGame(E, decks[g.a].build(), decks[g.b].build(), g.seed, valueSeat === "A" ? pv : ph, valueSeat === "B" ? pv : ph);
    } catch (err) {
      console.warn(`[wave] gate ${g.seed} abortada: ${err instanceof Error ? err.message : err}`);
    }
    results.push({ a: decks[g.a].id, b: decks[g.b].id, seed: g.seed, valueSeat, winner, valueWon: winner === null ? null : winner === valueSeat });
    if ((idx + 1) % 20 === 0) console.log(`[wave] gate shard ${shard.i}: ${idx + 1}/${plan.length}`);
  }
  fs.writeFileSync(args.out ?? `gate-${shard.i}.json`, JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), results }));
  const dec = results.filter((r) => r.valueWon !== null);
  console.log(`[wave] gate shard ${shard.i}: valor venceu ${dec.filter((r) => r.valueWon).length}/${dec.length}`);
}

function report(args) {
  const dir = args.gate ?? "gate";
  const results = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).results);
  const dec = results.filter((r) => r.valueWon !== null);
  const wins = dec.filter((r) => r.valueWon).length;
  const p = dec.length ? wins / dec.length : 0;
  const se = dec.length ? Math.sqrt((p * (1 - p)) / dec.length) : 0;
  const min = Number(args.min ?? 0.52);
  // por deck: vitórias com a rede pilotando (w/n) e com a heurística pilotando contra a rede (hw/hn), sem espelhos.
  // ganho = rede − heurística com o MESMO deck: separa a qualidade da jogada da força da lista.
  const byDeck = {};
  for (const r of dec) {
    const net = r.valueSeat === "A" ? r.a : r.b;
    const heur = r.valueSeat === "A" ? r.b : r.a;
    byDeck[net] ??= { w: 0, n: 0, hw: 0, hn: 0, xw: 0, xn: 0 };
    byDeck[heur] ??= { w: 0, n: 0, hw: 0, hn: 0, xw: 0, xn: 0 };
    byDeck[net].n++;
    if (r.valueWon) byDeck[net].w++;
    if (r.a === r.b) continue;
    byDeck[net].xn++; // rede pilotando, sem espelho (base do ganho)
    if (r.valueWon) byDeck[net].xw++;
    byDeck[heur].hn++;
    if (!r.valueWon) byDeck[heur].hw++;
  }
  for (const s of Object.values(byDeck)) {
    const pn = s.xn ? s.xw / s.xn : 0;
    const ph = s.hn ? s.hw / s.hn : 0;
    const g = pn - ph;
    const gse = Math.sqrt((s.xn ? (pn * (1 - pn)) / s.xn : 0) + (s.hn ? (ph * (1 - ph)) / s.hn : 0));
    s.ganho = +g.toFixed(4);
    s.ganhoIc95Inf = +(g - 1.96 * gse).toFixed(4);
    s.ganhoIc95Sup = +(g + 1.96 * gse).toFixed(4);
  }
  const target = Number(args.target ?? 0.65);
  const decksComGanho = Object.values(byDeck).filter((s) => s.ganhoIc95Inf > 0).length;
  // critério do dono do projeto (07/12): nem todo deck é competitivo contra o leque, então não se exige ganho
  // significativo em todos — exige-se que nenhum deck piore de forma significativa com a rede pilotando
  const decksComPerda = Object.values(byDeck).filter((s) => s.ganhoIc95Sup < 0).length;
  const metaOnda = p >= target && p - 1.96 * se > target - 0.03 && decksComPerda === 0;
  const out = { partidas: results.length, decididas: dec.length, vitoriasValor: wins, taxa: p, ic95: [p - 1.96 * se, p + 1.96 * se], minimo: min, aprovado: p - 1.96 * se > 0.5 && p >= min, meta: target, decksComGanho, decksComPerda, metaOnda, porDeck: byDeck };
  fs.writeFileSync(args.out ?? "wave-report.json", JSON.stringify(out, null, 2));
  const pct = (x) => `${Math.round(100 * x)}%`;
  const md = [
    `## Onda de treino — portão`,
    ``,
    `Policy de valor × heurística normal: **${(p * 100).toFixed(1)}%** (${wins}/${dec.length}; IC95 ${(out.ic95[0] * 100).toFixed(1)}–${(out.ic95[1] * 100).toFixed(1)}%) → **${out.aprovado ? "APROVADA" : "REPROVADA"}**`,
    `Meta da onda (≥ ${pct(target)}, IC inferior > ${pct(target - 0.03)}, nenhum deck com perda significativa): ganho em ${decksComGanho}/${Object.keys(byDeck).length} decks, perda em ${decksComPerda} → **${metaOnda ? "BATIDA" : "não batida"}**`,
    ``,
    `| deck | rede pilotando | heurística pilotando | ganho (IC95 inf.) |`,
    `|---|---|---|---|`,
    ...Object.entries(byDeck).sort((x, y) => x[1].ganhoIc95Inf - y[1].ganhoIc95Inf).map(([d, s]) =>
      `| ${d} | ${s.w}/${s.n} (${pct(s.w / Math.max(1, s.n))}) | ${s.hw}/${s.hn} (${pct(s.hw / Math.max(1, s.hn))}) | ${s.ganho > 0 ? "+" : ""}${Math.round(100 * s.ganho)} (${Math.round(100 * s.ganhoIc95Inf)}) |`),
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  console.log(md);
}

/** continua uma partida a partir de `state` (mesmos limites do `playGame`); devolve o vencedor ou null */
function continueGame(E, state, policyA, policyB, rng) {
  for (let step = 0; step < MAX_STEPS && !state.gameOver; step++) {
    if (state.turnNumber > MAX_TURNS) return null;
    const owner = E.legal.actionOwner(state);
    if (!owner) return null;
    const legal = E.legal.enumerateLegalActions(state, owner, E.opts.specs, { predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver });
    if (legal.length === 0) return null;
    const action = (owner === "A" ? policyA : policyB)(E.view.viewStateFor(state, owner), legal, rng);
    state = E.actions.applyPlayerAction(state, owner, action, E.opts.specs, E.opts.predicateResolver, E.opts.targetFilterResolver);
  }
  return state.gameOver ? state.gameOver.winner ?? null : null;
}

/**
 * Minerador de erros reais (07/12): para cada partida que a rede PERDEU no portão (`--gate=<dir>`), repete a partida
 * (mesma seed) e, em cada decisão da rede em que o Normal do app escolheria outra jogada, joga `--rollouts` continuações
 * Normal × Normal a partir de cada escolha. Diferença grande de vitórias = candidata a situação da régua (revisão à mão).
 *   node scripts/train/wave.mjs mine --gate=wave-local/X/gate --pool=wave-local/X/pool.json --net=... --shard=i/n
 *        [--rollouts=6] [--min-diff=0.5] [--max-div=40] [--limit=N] + as opções de busca/âncora do portão
 */
async function mine(args) {
  const E = await engine();
  const decks = E.resolvePool(args.pool);
  const byId = new Map(decks.map((d) => [d.id, d]));
  const shard = shardOf(args.shard);
  const net = loadNet(args.net);
  const K = Number(args.rollouts ?? 6);
  const minDiff = Number(args["min-diff"] ?? 0.5);
  const maxDiv = Number(args["max-div"] ?? 40);
  const lvl = () => E.levels.policyForLevel(args.opp ?? "normal", { specs: E.opts.specs, predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver, timeBudgets: false });
  const lost = fs.readdirSync(args.gate).filter((f) => f.endsWith(".json")).flatMap((f) => JSON.parse(fs.readFileSync(path.join(args.gate, f), "utf8")).results)
    .filter((r) => r.valueWon === false && r.a !== r.b)
    .sort((x, y) => x.seed - y.seed)
    .filter((_, i) => i % shard.n === shard.i)
    .slice(0, args.limit ? Number(args.limit) : undefined);
  const key = (a) => JSON.stringify(a);
  const out = { games: 0, reproduced: 0, normalWins: 0, divergences: 0, candidates: [] };
  const t0 = Date.now();
  for (const r of lost) {
    out.games++;
    const deckA = byId.get(r.a).build();
    const deckB = byId.get(r.b).build();
    const seat = r.valueSeat;
    // 1) o Normal no lugar da rede (mesma seed) ganha? Se também perde, a partida não ensina nada sobre a rede
    const nWinner = playGame(E, deckA, deckB, r.seed, lvl(), lvl());
    if (nWinner !== seat) continue;
    out.normalWins++;
    // 2) repete a partida da rede anotando as decisões em que o Normal escolheria diferente
    const pv = valuePol(E, net, 0, args.margin === undefined ? undefined : Number(args.margin), planOpts(args), args.anchor);
    const cmp = lvl();
    const cmpRng = E.rng.createRng((r.seed ^ 0x77) >>> 0);
    const divs = [];
    const policyV = (view, legal, rng) => {
      const chosen = pv(view, legal, rng);
      if (divs.length < maxDiv && legal.length > 1) {
        const alt = cmp(view, legal, cmpRng);
        if (key(alt) !== key(chosen)) divs.push({ state: structuredClone(lastState), chosen, alt });
      }
      return chosen;
    };
    let lastState = null;
    const winner = playGame(E, deckA, deckB, r.seed, seat === "A" ? policyV : lvl(), seat === "B" ? policyV : lvl(), (s) => { lastState = s; });
    if (winner === seat) continue; // não reproduziu a derrota
    out.reproduced++;
    out.divergences += divs.length;
    // 3) continuações Normal × Normal a partir de cada escolha
    for (const d of divs) {
      const wins = { chosen: 0, alt: 0 };
      for (const which of ["chosen", "alt"]) {
        for (let k = 0; k < K; k++) {
          const s1 = E.actions.applyPlayerAction(d.state, seat, d[which], E.opts.specs, E.opts.predicateResolver, E.opts.targetFilterResolver);
          if (s1.gameOver ? s1.gameOver.winner === seat : continueGame(E, s1, lvl(), lvl(), E.rng.createRng((r.seed * 31 + k * 7919) >>> 0)) === seat) wins[which]++;
        }
      }
      const diff = (wins.alt - wins.chosen) / K;
      if (diff >= minDiff) {
        out.candidates.push({ a: r.a, b: r.b, seed: r.seed, seat, turn: d.state.turnNumber, phase: d.state.phase, step: d.state.combat?.step ?? null, chosen: d.chosen, alt: d.alt, winsChosen: wins.chosen, winsAlt: wins.alt, k: K, diff, state: d.state });
      }
    }
    console.log(`[wave] mine shard ${shard.i}: ${out.games}/${lost.length} partidas, ${out.candidates.length} candidatas (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  fs.writeFileSync(args.out ?? `mine-${shard.i}.json`, JSON.stringify(out));
  console.log(`[wave] mine shard ${shard.i}: ${out.games} perdidas, Normal ganhou ${out.normalWins}, reproduzidas ${out.reproduced}, ${out.divergences} divergências, ${out.candidates.length} candidatas`);
}

const args = parseArgs(process.argv.slice(2));
const cmds = { selfplay, fit, gate, report, mine };
if (!cmds[args.cmd]) {
  console.error(`uso: wave.mjs <${Object.keys(cmds).join("|")}> [--opções]`);
  process.exit(2);
}
await cmds[args.cmd](args);
