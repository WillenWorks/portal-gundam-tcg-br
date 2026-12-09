#!/usr/bin/env node
/*
 * Sonda de linhas de jogo: mede, em partidas reais, se cada policy faz as jogadas que os jogadores fazem com as cartas
 * mais usadas (LINHAS-DE-JOGO.md, seção "Linhas por carta"). Não é portão: é diagnóstico, por policy.
 *
 *   node scripts/train/probe.mjs run    --pool=pool.json --shard=0/15 --games=2 --seed=1 --net=value-net.json
 *                                       [--a=rede] [--b=normal] [--plan=4 --plan-all --margin=0.08] --out=probe-0.json
 *   node scripts/train/probe.mjs report --dir=pasta [--md=probe.md]
 *
 * Policies: `rede` (policy de valor; com --plan, busca de 2 jogadas), `normal` (nível Normal do app), `heur`
 * (heurística normal pura). Os assentos alternam a cada partida.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { register } from "tsx/esm/api";

register();
const ROOT = path.resolve(import.meta.dirname, "../..");
const sim = (p) => pathToFileURL(path.join(ROOT, "src/modules/simulator", p)).href;

// Commands com 【Action】 no pool GD01 (os que dá pra segurar pro turno do oponente)
const ACTION_COMMANDS = {
  "ST01-014": "Unforeseen Incident (AP-3)",
  "ST02-014": "ST02-014 (rest ≤5 HP)",
  "ST03-013": "Close Combat (2 dano)",
  "GD01-111": "Battle of Aces (3 dano em ferida)",
  "ST04-013": "Hawk of Endymion (volta ≤3 HP)",
  "GD01-117": "The Witch and the Bride (volta ≤5 HP)",
  "GD01-119": "Iron-Fisted Discipline (AP-2)",
  "GD01-099": "Intercept Orders (rest ≤3 HP)",
  "GD01-120": "GD01-120 (Blocker AP+3)",
};
// pareamentos que definem o plano do deck: piloto → Units
const KEY_PAIRS = [
  { name: "Amuro → Gundam (anthem AP+1)", pilot: ["ST01-010"], unit: ["ST01-001"] },
  { name: "Duo → Deathscythe (+1 recurso)", pilot: ["GD01-090"], unit: ["GD01-025"] },
  { name: "Kira → Aile Strike (devolve ≤4 HP)", pilot: ["ST04-010"], unit: ["ST04-001"] },
  { name: "Char → Char's Zaku (link, High-Maneuver)", pilot: ["ST03-011"], unit: ["GD01-026", "ST03-006"] },
  { name: "Newtype → Kshatriya (1 dano em 1–2)", pilot: ["ST03-011", "GD01-093", "ST01-010"], unit: ["GD01-044"] },
];
const SWEEPERS = { "GD01-024": "Wing Gundam Zero (3 dano em Lv≤5)" };
const ANTHEM = "ST01-001";
const CHAR_ZAKU = ["GD01-026", "ST03-006"];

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
  return { i, n };
}

function planGames(nDecks, gamesPerPair, seed, shard) {
  const plan = [];
  let k = 0;
  for (let a = 0; a < nDecks; a++)
    for (let b = a; b < nDecks; b++)
      for (let g = 0; g < gamesPerPair; g++, k++) if (k % shard.n === shard.i) plan.push({ a: g % 2 ? b : a, b: g % 2 ? a : b, seed: seed * 100003 + k });
  return plan;
}

const other = (p) => (p === "A" ? "B" : "A");
const units = (st, p) => st.players[p].battleArea.filter((c) => c.def.cardType === "UNIT");
const activeResources = (st, p) => st.players[p].resourceArea.filter((c) => !c.rested).length;
function findCard(st, id) {
  for (const p of ["A", "B"]) {
    const pl = st.players[p];
    for (const z of [pl.hand, pl.battleArea, pl.baseSection, pl.trash, pl.shields, pl.resourceArea]) {
      const c = z?.find((x) => x.instanceId === id);
      if (c) return c;
    }
  }
  return null;
}
const isOwnMain = (st, p) => st.phase === "main" && st.activePlayer === p && !st.combat && !st.pendingDecision?.A && !st.pendingDecision?.B;

function newStats() {
  return {
    partidas: 0,
    vitorias: 0,
    actionCmd: {}, // código → { meuTurno, turnoOponente, noAtacante, fimDeTurnoNaMao, fimDeTurnoAberto }
    pares: {}, // nome → { chances, feitos }
    sweep: {}, // código → { n, ataquesAntes, inimigasDestruidas, minhasDestruidas }
    anthem: { pareamentos: 0, ataquesAntes: 0, ataquesDepois: 0 },
    charZaku: { ataquesLinkados: 0, noJogador: 0 },
    bloqueio: { bloqueou: 0, sobreviveu: 0, pulouComBlockerNoEscudo: 0 },
    ordem: { turnosComAtaque: 0, jogouAntesDeAtacar: 0 },
    // recursos: fim do próprio turno — quantos ficaram abertos e se ainda havia o que jogar
    recursos: { fins: 0, abertos: 0, finsComJogadaPossivel: 0, abertosComJogadaPossivel: 0 },
    // Bases jogadas da mão no próprio turno (substituindo outra ou não); Corsica = escudo pra mão + token Tallgeese
    bases: { meuTurno: 0, substituiu: 0, corsica: 0, corsicaSubstituiu: 0 },
  };
}

async function engine() {
  const { resolvePool, opts } = await import(pathToFileURL(path.join(ROOT, "scripts/lib/matchupRunner.mjs")).href);
  return {
    resolvePool,
    opts,
    setup: await import(sim("engine/setup.ts")),
    legal: await import(sim("engine/legalActions.ts")),
    actions: await import(sim("engine/actions.ts")),
    view: await import(sim("engine/viewState.ts")),
    rng: await import(sim("engine/rng.ts")),
    heuristic: await import(sim("engine/bot/heuristicPolicy.ts")),
    vp: await import(sim("engine/bot/valuePolicy.ts")),
    levels: await import(sim("engine/bot/levelPolicies.ts")),
    vocab: (await import(sim("engine/bot/cardVocab.ts"))).makeCardVocab(opts.specs),
  };
}

function makePolicy(E, label, args, net) {
  const base = { specs: E.opts.specs, predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver };
  if (label === "rede") {
    const plan = args.plan ? { candidates: Number(args.plan), anyDecision: String(args["plan-all"]) === "true" } : undefined;
    return E.vp.valuePolicy({ ...base, net, vocab: E.vocab, margin: args.margin === undefined ? undefined : Number(args.margin), plan, anchorPolicy: args.anchor ? E.levels.policyForLevel(args.anchor, { ...base, timeBudgets: false }) : undefined });
  }
  if (label === "heur") return E.heuristic.heuristicPolicy({ level: "normal" });
  return E.levels.policyForLevel(label, { ...base, timeBudgets: false });
}

/** joga uma partida observando as decisões; `stats[label]` acumula */
function probeGame(E, deckA, deckB, seed, pols, labels, stats) {
  const rng = E.rng.createRng((seed ^ 0x5eed1234) >>> 0);
  let state = E.setup.createGame(deckA, deckB, { seed, firstPlayer: seed % 2 ? "B" : "A", interactiveMulligan: true });
  const turn = { n: -1, attacks: { A: 0, B: 0 }, played: { A: false, B: false }, pairChances: {}, pairDone: {} };
  const pendingChecks = []; // { when(state) → bool, run(state) }
  const closeTurn = () => {
    for (const key of Object.keys(turn.pairChances)) {
      const [p, name] = key.split("|");
      const s = (stats[labels[p]].pares[name] ??= { chances: 0, feitos: 0 });
      s.chances++;
      if (turn.pairDone[key]) s.feitos++;
    }
    for (const p of ["A", "B"]) {
      if (turn.attacks[p] > 0 && turn.active === p) {
        stats[labels[p]].ordem.turnosComAtaque++;
        if (turn.played[p]) stats[labels[p]].ordem.jogouAntesDeAtacar++;
      }
    }
  };
  for (let step = 0; step < 6000 && !state.gameOver && state.turnNumber <= 40; step++) {
    if (state.turnNumber !== turn.n) {
      if (turn.n >= 0) closeTurn();
      Object.assign(turn, { n: state.turnNumber, active: state.activePlayer, attacks: { A: 0, B: 0 }, played: { A: false, B: false }, pairChances: {}, pairDone: {} });
    }
    for (let i = pendingChecks.length - 1; i >= 0; i--) if (pendingChecks[i].when(state)) pendingChecks.splice(i, 1)[0].run(state);

    const owner = E.legal.actionOwner(state);
    if (!owner) break;
    const legal = E.legal.enumerateLegalActions(state, owner, E.opts.specs, { predicateResolver: E.opts.predicateResolver, targetFilterResolver: E.opts.targetFilterResolver });
    if (legal.length === 0) break;
    const st = stats[labels[owner]];

    // chances de pareamento-chave neste turno
    for (const a of legal) {
      if (a.kind !== "deployCard" || !a.pairWithUnitId) continue;
      const pilot = findCard(state, a.cardInstanceId);
      const unit = findCard(state, a.pairWithUnitId);
      for (const kp of KEY_PAIRS) if (pilot && unit && kp.pilot.includes(pilot.def.code) && kp.unit.includes(unit.def.code)) turn.pairChances[`${owner}|${kp.name}`] = true;
    }

    const action = pols[owner](E.view.viewStateFor(state, owner), legal, rng);
    const before = state;
    const opp = other(owner);

    if (action.kind === "playCommand") {
      const card = findCard(before, action.cardInstanceId);
      const code = card?.def.code;
      if (code && ACTION_COMMANDS[code]) {
        const s = (st.actionCmd[code] ??= { meuTurno: 0, turnoOponente: 0, noAtacante: 0, fimDeTurnoNaMao: 0, fimDeTurnoAberto: 0 });
        if (before.activePlayer === owner) s.meuTurno++;
        else {
          s.turnoOponente++;
          const tgt = action.targets?.target?.[0];
          if (before.combat && tgt === before.combat.attackerId) s.noAtacante++;
        }
      }
      if (before.activePlayer === owner && turn.attacks[owner] === 0) turn.played[owner] = true;
    }
    if (action.kind === "deployCard") {
      const card = findCard(before, action.cardInstanceId);
      if (card?.def.cardType === "BASE" && before.activePlayer === owner) {
        const replaced = before.players[owner].baseSection.length > 0;
        st.bases.meuTurno++;
        if (replaced) st.bases.substituiu++;
        if (card.def.code === "ST02-016") {
          st.bases.corsica++;
          if (replaced) st.bases.corsicaSubstituiu++;
        }
      }
      if (before.activePlayer === owner && turn.attacks[owner] === 0 && card?.def.cardType === "UNIT") turn.played[owner] = true;
      if (action.pairWithUnitId) {
        const unit = findCard(before, action.pairWithUnitId);
        for (const kp of KEY_PAIRS) if (card && unit && kp.pilot.includes(card.def.code) && kp.unit.includes(unit.def.code)) turn.pairDone[`${owner}|${kp.name}`] = true;
        if (unit?.def.code === ANTHEM) {
          st.anthem.pareamentos++;
          st.anthem.ataquesAntes += turn.attacks[owner];
          const t0 = turn.n;
          const a0 = turn.attacks[owner];
          pendingChecks.push({ when: (s) => s.turnNumber !== t0 || s.gameOver, run: () => (st.anthem.ataquesDepois += lastAttacks[owner] - a0) });
        }
      }
      if (card && SWEEPERS[card.def.code]) {
        const s = (st.sweep[card.def.code] ??= { n: 0, ataquesAntes: 0, inimigasDestruidas: 0, minhasDestruidas: 0 });
        s.n++;
        s.ataquesAntes += turn.attacks[owner];
        const mine = new Set(units(before, owner).map((u) => u.instanceId));
        const theirs = new Set(units(before, opp).map((u) => u.instanceId));
        pendingChecks.push({
          when: (s2) => s2.gameOver || isOwnMain(s2, owner) || s2.turnNumber !== before.turnNumber,
          run: (s2) => {
            const still = new Set([...units(s2, owner), ...units(s2, opp)].map((u) => u.instanceId));
            s.inimigasDestruidas += [...theirs].filter((id) => !still.has(id)).length;
            s.minhasDestruidas += [...mine].filter((id) => !still.has(id)).length;
          },
        });
      }
    }
    if (action.kind === "declareAttack") {
      turn.attacks[owner]++;
      lastAttacks[owner] = turn.attacks[owner];
      const atk = findCard(before, action.attackerId);
      if (atk && CHAR_ZAKU.includes(atk.def.code) && atk.pairedPilotId && findCard(before, atk.pairedPilotId)?.def.code === "ST03-011") {
        st.charZaku.ataquesLinkados++;
        if (action.target === "player" || action.target?.kind === "player") st.charZaku.noJogador++;
      }
    }
    if (action.kind === "activateBlocker") {
      st.bloqueio.bloqueou++;
      const id = action.blockerId;
      pendingChecks.push({ when: (s2) => !s2.combat || s2.gameOver, run: (s2) => { if (units(s2, owner).some((u) => u.instanceId === id)) st.bloqueio.sobreviveu++; } });
    }
    if (action.kind === "skipBlock" && legal.some((a) => a.kind === "activateBlocker")) {
      const t = before.combat?.currentTarget;
      if (t === "player" || t?.kind === "player") st.bloqueio.pulouComBlockerNoEscudo++;
    }
    if (action.kind === "finishTurn") {
      const open = activeResources(before, owner);
      const couldPlay = legal.some((a) => a.kind === "deployCard" || a.kind === "playCommand");
      st.recursos.fins++;
      st.recursos.abertos += open;
      if (couldPlay) {
        st.recursos.finsComJogadaPossivel++;
        st.recursos.abertosComJogadaPossivel += open;
      }
      for (const c of before.players[owner].hand) {
        if (!ACTION_COMMANDS[c.def.code]) continue;
        const s = (st.actionCmd[c.def.code] ??= { meuTurno: 0, turnoOponente: 0, noAtacante: 0, fimDeTurnoNaMao: 0, fimDeTurnoAberto: 0 });
        s.fimDeTurnoNaMao++;
        if (open >= (c.def.cost ?? 0)) s.fimDeTurnoAberto++;
      }
    }

    state = E.actions.applyPlayerAction(state, owner, action, E.opts.specs, E.opts.predicateResolver, E.opts.targetFilterResolver);
  }
  closeTurn();
  for (const c of pendingChecks) c.run(state);
  const w = state.gameOver?.winner ?? null;
  for (const p of ["A", "B"]) {
    stats[labels[p]].partidas++;
    if (w === p) stats[labels[p]].vitorias++;
  }
}
const lastAttacks = { A: 0, B: 0 };

async function run(args) {
  const E = await engine();
  const decks = E.resolvePool(args.pool);
  const net = args.net ? JSON.parse(fs.readFileSync(args.net, "utf8")) : null;
  const la = args.a ?? "rede";
  const lb = args.b ?? "normal";
  const stats = { [la]: newStats(), [lb]: newStats() };
  const plan = planGames(decks.length, Number(args.games ?? 2), Number(args.seed ?? 1), shardOf(args.shard));
  for (const [idx, g] of plan.entries()) {
    const labels = idx % 2 ? { A: lb, B: la } : { A: la, B: lb };
    const pols = { A: makePolicy(E, labels.A, args, net), B: makePolicy(E, labels.B, args, net) };
    try {
      probeGame(E, decks[g.a].build(), decks[g.b].build(), g.seed, pols, labels, stats);
    } catch (err) {
      console.warn(`[probe] ${g.seed} abortada: ${err instanceof Error ? err.message : err}`);
    }
  }
  fs.writeFileSync(args.out ?? "probe.json", JSON.stringify(stats));
  console.log(`[probe] ${plan.length} partidas → ${args.out ?? "probe.json"}`);
}

function merge(a, b) {
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === "number") a[k] = (a[k] ?? 0) + v;
    else a[k] = merge(a[k] ?? {}, v);
  }
  return a;
}

function report(args) {
  const dir = args.dir ?? ".";
  const all = {};
  for (const f of fs.readdirSync(dir).filter((f) => /^probe-\d+\.json$/.test(f))) merge(all, JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  const labels = Object.keys(all);
  const pct = (x, n) => (n ? `${Math.round((100 * x) / n)}%` : "—");
  const row = (title, f) => `| ${title} | ${labels.map((l) => f(all[l])).join(" | ")} |`;
  const head = [`| | ${labels.join(" | ")} |`, `|---|${labels.map(() => "---").join("|")}|`];
  const md = [`## Sonda de linhas de jogo`, ``, ...head, row("partidas (vitórias)", (s) => `${s.partidas} (${pct(s.vitorias, s.partidas)})`)];
  md.push(``, `### Commands de 【Action】: quando são usados`, ``, ...head);
  for (const [code, name] of Object.entries(ACTION_COMMANDS)) {
    if (!labels.some((l) => all[l].actionCmd?.[code])) continue;
    md.push(row(`${name}: usos no turno do oponente (no atacante)`, (s) => {
      const c = s.actionCmd?.[code] ?? {};
      const tot = (c.meuTurno ?? 0) + (c.turnoOponente ?? 0);
      return `${pct(c.turnoOponente ?? 0, tot)} de ${tot} (${c.noAtacante ?? 0})`;
    }));
    md.push(row(`${name}: fim de turno com ela na mão e recurso aberto`, (s) => {
      const c = s.actionCmd?.[code] ?? {};
      return `${pct(c.fimDeTurnoAberto ?? 0, c.fimDeTurnoNaMao ?? 0)} de ${c.fimDeTurnoNaMao ?? 0}`;
    }));
  }
  md.push(``, `### Pareamentos-chave: feitos no turno em que eram possíveis`, ``, ...head);
  for (const kp of KEY_PAIRS) md.push(row(kp.name, (s) => { const c = s.pares?.[kp.name] ?? {}; return `${pct(c.feitos ?? 0, c.chances ?? 0)} de ${c.chances ?? 0}`; }));
  md.push(``, `### Outras linhas`, ``, ...head);
  for (const [code, name] of Object.entries(SWEEPERS))
    md.push(row(`${name}: ataques antes do Deploy / inimigas × minhas destruídas`, (s) => {
      const c = s.sweep?.[code];
      return c?.n ? `${(c.ataquesAntes / c.n).toFixed(1)} / ${(c.inimigasDestruidas / c.n).toFixed(1)} × ${(c.minhasDestruidas / c.n).toFixed(1)} (${c.n}×)` : "—";
    }));
  md.push(row("Gundam (anthem): ataques antes × depois do pareamento", (s) => (s.anthem?.pareamentos ? `${(s.anthem.ataquesAntes / s.anthem.pareamentos).toFixed(1)} × ${(s.anthem.ataquesDepois / s.anthem.pareamentos).toFixed(1)} (${s.anthem.pareamentos}×)` : "—")));
  md.push(row("Char's Zaku linkado: ataques (no jogador)", (s) => `${s.charZaku?.ataquesLinkados ?? 0} (${pct(s.charZaku?.noJogador ?? 0, s.charZaku?.ataquesLinkados ?? 0)})`));
  md.push(row("Bloqueios: o bloqueador sobreviveu", (s) => `${pct(s.bloqueio?.sobreviveu ?? 0, s.bloqueio?.bloqueou ?? 0)} de ${s.bloqueio?.bloqueou ?? 0}`));
  md.push(row("Ataque no escudo com Blocker disponível e não bloqueou", (s) => `${s.bloqueio?.pulouComBlockerNoEscudo ?? 0}`));
  md.push(row("Turnos com ataque em que jogou Unit/Command antes de atacar", (s) => `${pct(s.ordem?.jogouAntesDeAtacar ?? 0, s.ordem?.turnosComAtaque ?? 0)} de ${s.ordem?.turnosComAtaque ?? 0}`));
  md.push(row("Fim de turno: recursos abertos (média)", (s) => (s.recursos?.fins ? (s.recursos.abertos / s.recursos.fins).toFixed(2) : "—")));
  md.push(row("Fim de turno com jogada ainda possível: % e recursos abertos", (s) => (s.recursos?.fins ? `${pct(s.recursos.finsComJogadaPossivel, s.recursos.fins)} · ${(s.recursos.abertosComJogadaPossivel / Math.max(1, s.recursos.finsComJogadaPossivel)).toFixed(2)}` : "—")));
  md.push(row("Bases da mão no próprio turno (substituindo outra)", (s) => `${s.bases?.meuTurno ?? 0} (${pct(s.bases?.substituiu ?? 0, s.bases?.meuTurno ?? 0)})`));
  md.push(row("Corsica Base no próprio turno (substituindo outra)", (s) => `${s.bases?.corsica ?? 0} (${pct(s.bases?.corsicaSubstituiu ?? 0, s.bases?.corsica ?? 0)})`));
  const text = md.join("\n");
  if (args.md) fs.writeFileSync(args.md, text + "\n");
  console.log(text);
}

const args = parseArgs(process.argv.slice(2));
if (args.cmd === "run") await run(args);
else if (args.cmd === "report") report(args);
else {
  console.error("uso: probe.mjs <run|report> [--opções]");
  process.exit(2);
}
