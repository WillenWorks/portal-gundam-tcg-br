/**
 * Compara a fixture fixtures/metaCores.ts da árvore de trabalho com a de um commit (padrão HEAD), ignorando a data
 * de geração. Sai 0 se o meta é o mesmo, 1 se mudou e 2 se uma temporada já encerrada PERDEU listas ou eventos
 * (torneio antigo não some: é sinal de exportação incompleta, como a GD04 com 96 listas a menos em 03/12/2026 —
 * o workflow não abre PR nesse caso). Em stdout, um resumo em Markdown por temporada (para o resumo do run do
 * Actions). Usado pelo job zero-system do workflow Dados do site.
 *
 *   node scripts/meta-cores-diff.mjs [--base=HEAD] [--allow-shrink]   # --allow-shrink: aceita a queda (sai 1)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const FIXTURE = "src/modules/simulator/fixtures/metaCores.ts";
const SEASONS_FILE = new URL("../src/lib/seasons.json", import.meta.url);

/** temporadas encerradas: todas antes da mais recente já aberta, e os recortes delas (GD05.5 → GD05) */
export function closedFormats(seasonsJson, today = new Date().toISOString().slice(0, 10)) {
  const open = seasonsJson.seasons.filter((s) => s.startDate <= today);
  const current = open.at(-1)?.code;
  const closed = new Set(open.map((s) => s.code).filter((c) => c !== current));
  for (const slice of seasonsJson.slices ?? []) if (closed.has(slice.format)) closed.add(slice.id);
  return closed;
}

/** o objeto literal depois de `META_CORES: MetaCoreFile =` */
export function parseFixture(source) {
  const m = String(source ?? "").match(/META_CORES:\s*MetaCoreFile\s*=\s*([\s\S]*);\s*$/);
  return m ? JSON.parse(m[1]) : null;
}

/** linhas do resumo e se o meta mudou (generatedAt/source não contam) */
export function diffMetaCores(before, after, closed = new Set()) {
  const a = before?.formats ?? {};
  const b = after?.formats ?? {};
  const rows = [];
  const shrunk = [];
  let changed = false;
  for (const f of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const same = JSON.stringify(a[f]) === JSON.stringify(b[f]);
    if (!same) changed = true;
    const n = (x, k) => (x ? x[k] ?? "—" : "—");
    const arch = (x) => (x ? x.archetypes?.length ?? 0 : "—");
    const lost = closed.has(f) && a[f] && ((b[f]?.lists ?? 0) < a[f].lists || (b[f]?.events ?? 0) < a[f].events);
    if (lost) shrunk.push(f);
    const status = same ? "igual" : lost ? "**perdeu dados (encerrada)**" : "**mudou**";
    rows.push(`| ${f} | ${n(a[f], "lists")} → ${n(b[f], "lists")} | ${n(a[f], "events")} → ${n(b[f], "events")} | ${arch(a[f])} → ${arch(b[f])} | ${status} |`);
  }
  return { changed, rows, shrunk };
}

function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? "true"]));
  const base = String(args.base ?? "HEAD");
  const before = parseFixture(execFileSync("git", ["show", `${base}:${FIXTURE}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
  const after = parseFixture(fs.readFileSync(path.resolve(FIXTURE), "utf8"));
  const closed = closedFormats(JSON.parse(fs.readFileSync(SEASONS_FILE, "utf8")));
  const { changed, rows, shrunk } = diffMetaCores(before, after, closed);
  console.log(`### Zero System — núcleos de arquétipo (${base} → coleta nova)\n`);
  console.log("| Temporada | Listas | Eventos | Arquétipos | |\n|---|---|---|---|---|");
  for (const r of rows) console.log(r);
  if (shrunk.length && args["allow-shrink"] !== "true") {
    console.log(`\n**Temporada encerrada perdeu listas/eventos: ${shrunk.join(", ")}.** Provável exportação incompleta do site; PR não aberto.`);
    process.exit(2);
  }
  process.exit(changed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
