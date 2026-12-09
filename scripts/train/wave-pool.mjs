#!/usr/bin/env node
/*
 * Pool de uma onda de treino: decks de torneio (metaCores) de TODAS as temporadas da onda, validados no motor.
 * Acumulativo — `--formats=GD01,GD02` junta os dois pools (o bot da onda GD02 continua jogando bem o GD01).
 *
 *   node scripts/train/wave-pool.mjs --formats=GD01 --out=wave/pool.json
 */
import fs from "node:fs";
import path from "node:path";
import { buildSeasonPool } from "../gundam-bot-season-pool.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? "true"]));
const formats = String(args.formats ?? "GD01").split(",").map((f) => f.trim()).filter(Boolean);
const decks = [];
for (const f of formats) {
  const { pool, rejected } = await buildSeasonPool(f, { minLists: Number(args["min-lists"] ?? 2) });
  decks.push(...pool.decks);
  console.log(`[wave-pool] ${f}: ${pool.decks.length} decks${rejected.length ? `, ${rejected.length} rejeitados (${rejected.map((r) => r.id).join(", ")})` : ""}`);
}
const out = path.resolve(String(args.out ?? "wave/pool.json"));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), format: formats.join("+"), decks }, null, 1)}\n`);
console.log(`[wave-pool] ${formats.join("+")}: ${decks.length} decks → ${out}`);
