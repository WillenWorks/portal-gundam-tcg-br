#!/usr/bin/env node
/*
 * Onda de treino na máquina local — o mesmo pipeline do workflow "Train wave", sem Actions (Windows, Linux ou Mac).
 * Usa todos os núcleos pro self-play e o portão; o fit usa o TensorFlow nativo (GPU se `SIM_TRAINER_TF_BACKEND=gpu`).
 *
 *   node scripts/train/wave-local.mjs --formats=GD01 [--games=120] [--epochs=15] [--champion=caminho/value-net.json]
 *        [--gate-games=4] [--margin=0.15] [--workers=N] [--seed=1] [--dir=wave-local/GD01-r1]
 *
 * Saída em `--dir`: pool.json, data/, net/value-net.json (o campeão da próxima rodada), gate/, wave-report.json.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HERE = import.meta.dirname;
const args = Object.fromEntries(process.argv.slice(2).map((a) => /^--([^=]+)(?:=(.*))?$/.exec(a)).filter(Boolean).map((m) => [m[1], m[2] ?? "true"]));
const formats = args.formats ?? "GD01";
const workers = Number(args.workers ?? Math.max(1, os.cpus().length - 1));
const seed = Number(args.seed ?? Date.now() % 100000);
const dir = path.resolve(args.dir ?? path.join("wave-local", `${formats.replace(/,/g, "+")}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}`));
const champion = args.champion ? path.resolve(args.champion) : null;
// busca de 2 jogadas (self-play e portão) e adversário do portão: repassados como vieram
const passthrough = (...keys) => keys.filter((k) => args[k] !== undefined).map((k) => (args[k] === "true" ? `--${k}` : `--${k}=${args[k]}`));
const planArgs = passthrough("plan", "plan-all", "plan-margin", "plan-veto", "plan-samples", "plan-belief", "anchor", "mulligan-anchor");

function run(script, argv) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(HERE, script), ...argv], { stdio: ["ignore", "inherit", "inherit"] });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${script} ${argv[0]} saiu com código ${code}`))));
  });
}

// `--from=fit|gate|report` retoma uma rodada interrompida sem refazer as etapas anteriores (mesmo `--dir`)
const ORDER = ["pool", "self-play", "fit", "portão", "veredito"];
const FROM = { pool: 0, selfplay: 1, "self-play": 1, fit: 2, gate: 3, report: 4 }[args.from ?? "pool"] ?? 0;

async function stage(name, fn) {
  if (ORDER.indexOf(name) < FROM) return console.log(`[local] ${name}: pulado (--from=${args.from})`);
  const t0 = Date.now();
  console.log(`\n[local] ${name}…`);
  await fn();
  console.log(`[local] ${name}: ${Math.round((Date.now() - t0) / 1000)} s`);
}

fs.mkdirSync(dir, { recursive: true });
console.log(`[local] onda ${formats} em ${dir} — ${workers} processos, seed ${seed}${champion ? `, campeão ${champion}` : ""}`);
const pool = path.join(dir, "pool.json");
const net = path.join(dir, "net", "value-net.json");
fs.mkdirSync(path.dirname(net), { recursive: true });
fs.mkdirSync(path.join(dir, "gate"), { recursive: true });

await stage("pool", () => run("wave-pool.mjs", [`--formats=${formats}`, `--out=${pool}`]));
await stage("self-play", () =>
  Promise.all([...Array(workers).keys()].map((k) =>
    run("wave.mjs", ["selfplay", `--pool=${pool}`, `--shard=${k}/${workers}`, `--games=${args.games ?? 120}`, `--seed=${seed}`, `--out=${path.join(dir, "data")}`, `--margin=${args.margin ?? 0.15}`, ...planArgs, ...passthrough("mix-opp"), ...(champion ? [`--net=${champion}`] : [])]))));
// `--extra-data=a,b` junta dados de rodadas anteriores; `--hidden=256,128 --scratch` treina rede nova sem partir do campeão
const fitData = [path.join(dir, "data"), ...(args["extra-data"] ? args["extra-data"].split(",").map((d) => path.resolve(d)) : [])].join(",");
await stage("fit", () =>
  run("wave.mjs", ["fit", `--data=${fitData}`, `--out=${net}`, `--epochs=${args.epochs ?? 15}`, `--wave=${formats}`, ...passthrough("hidden", "batch", "lr"), ...(champion && !args.scratch ? [`--init=${champion}`] : [])]));
await stage("portão", () =>
  Promise.all([...Array(workers).keys()].map((k) =>
    run("wave.mjs", ["gate", `--pool=${pool}`, `--net=${net}`, `--shard=${k}/${workers}`, `--games=${args["gate-games"] ?? 4}`, `--seed=${seed + 7}`, `--margin=${args.margin ?? 0.15}`, ...planArgs, ...passthrough("opp"), `--out=${path.join(dir, "gate", `gate-${k}.json`)}`]))));
await stage("veredito", () => run("wave.mjs", ["report", `--gate=${path.join(dir, "gate")}`, `--out=${path.join(dir, "wave-report.json")}`]));
console.log(`\n[local] campeão desta rodada: ${net}\n[local] próxima rodada: --champion=${net}`);
