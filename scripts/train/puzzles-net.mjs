#!/usr/bin/env node
/*
 * Régua de linhas da policy de valor: roda o banco de situações (com as linhas do GD01 do catálogo) para o Normal do
 * app e para a rede, em várias seeds (a rede determiniza a mão do oponente, então uma seed só é sorte).
 *
 *   node scripts/train/puzzles-net.mjs --net=wave-local/GD01-r9/net/value-net.json [--seeds=5] [--only=gd01-]
 *        [--plan=4 --plan-all --plan-margin=0.10 --margin=0.08 --anchor=normal]
 */
import { register } from "tsx/esm/api";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

register();
const ROOT = path.resolve(import.meta.dirname, "../..");
const sim = (p) => pathToFileURL(path.join(ROOT, "src/modules/simulator", p)).href;
const args = Object.fromEntries(process.argv.slice(2).map((a) => /^--([^=]+)(?:=(.*))?$/.exec(a)).filter(Boolean).map((m) => [m[1], m[2] ?? "true"]));

const { ALL_EFFECT_SPECS, defaultPredicateResolver, defaultTargetFilterResolver } = await import(sim("content/index.ts"));
const { ALL_PUZZLES } = await import(sim("engine/bot/puzzles/index.ts"));
const { runPuzzle } = await import(sim("engine/bot/puzzleRunner.ts"));
const { policyForLevel } = await import(sim("engine/bot/levelPolicies.ts"));
const { heuristicPolicy } = await import(sim("engine/bot/heuristicPolicy.ts"));
const { valuePolicy } = await import(sim("engine/bot/valuePolicy.ts"));
const { makeCardVocab } = await import(sim("engine/bot/cardVocab.ts"));

const opts = { specs: ALL_EFFECT_SPECS, predicateResolver: defaultPredicateResolver, targetFilterResolver: defaultTargetFilterResolver };
const vocab = makeCardVocab(ALL_EFFECT_SPECS);
const net = args.net ? JSON.parse(fs.readFileSync(args.net, "utf8")) : null;
const num = (k) => (args[k] === undefined ? undefined : Number(args[k]));
const plan = args.plan ? { candidates: Number(args.plan), margin: num("plan-margin"), anyDecision: args["plan-all"] === "true", veto: args["plan-veto"] === "true" ? true : args["plan-veto"] } : undefined;
const anchor = args.anchor ?? "normal";

const policies = {
  heuristica: () => heuristicPolicy({ level: "normal" }),
  normal: () => policyForLevel("normal", { ...opts, timeBudgets: false }),
  ...(net
    ? {
        rede: () => valuePolicy({ ...opts, net, vocab, margin: num("margin"), plan, anchorPolicy: anchor === "heuristica" ? undefined : policyForLevel(anchor, { ...opts, timeBudgets: false }) }),
      }
    : {}),
};

const puzzles = ALL_PUZZLES.filter((p) => !args.only || p.id.startsWith(args.only));
const seeds = Number(args.seeds ?? 5);
const rows = [];
const totals = Object.fromEntries(Object.keys(policies).map((k) => [k, { ok: 0, n: 0 }]));
for (const p of puzzles) {
  const row = { id: p.id };
  for (const [name, mk] of Object.entries(policies)) {
    let ok = 0;
    let n = 0;
    let lastWrong;
    for (let s = 1; s <= seeds; s++) {
      const r = runPuzzle(p, mk(), { ...opts, seed: s });
      if (r.status === "quebrada") { row[name] = `QUEBRADA: ${r.brokenReason}`; n = -1; break; }
      n++;
      if (r.status === "acerto") ok++;
      else lastWrong = r.chosen;
    }
    if (n < 0) continue;
    row[name] = `${ok}/${n}`;
    if (lastWrong) row[`${name}:errou`] = `${lastWrong.kind} ${JSON.stringify({ ...lastWrong, kind: undefined })}`;
    totals[name].ok += ok;
    totals[name].n += n;
  }
  rows.push(row);
}

const names = Object.keys(policies);
console.log(`| situação | ${names.join(" | ")} |\n|---|${names.map(() => "---").join("|")}|`);
for (const r of rows) console.log(`| ${r.id} | ${names.map((n) => r[n]).join(" | ")} |`);
console.log(`| **total** | ${names.map((n) => `**${((totals[n].ok / Math.max(1, totals[n].n)) * 100).toFixed(0)}%** (${totals[n].ok}/${totals[n].n})`).join(" | ")} |`);
if (args.verbose) for (const r of rows) for (const n of names) if (r[`${n}:errou`]) console.log(`  ${r.id} — ${n} escolheu ${r[`${n}:errou`]}`);
