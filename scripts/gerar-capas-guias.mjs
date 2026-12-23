/* Artes dos guias fixos (content/guias): capa do site 16:9 (1600x900), post do Instagram 4:5 (1080x1350) e
 * Story 9:16 (1080x1920), no visual de manual técnico das séries (server/services/seriesSlides.ts).
 * Os arquivos vão para public/guias/<slug>-{capa,instagram,story}.jpg e o cabeçalho de cada guia aponta para a capa.
 *   node scripts/gerar-capas-guias.mjs [pasta-de-saída]
 * Ilustrações em SVG próprio (sem arte de carta). Os números do guia de decks vêm do próprio guia. */
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(process.argv[2] || join(ROOT, "public/guias"));
const font = (pkg, file) => pathToFileURL(join(ROOT, "node_modules/@fontsource", pkg, "files", file)).href;

const FORMATS = {
  capa: { w: 1600, h: 900 },
  instagram: { w: 1080, h: 1350 },
  story: { w: 1080, h: 1920 },
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const BLUE = "#38bdf8";
const YELLOW = "#facc15";

// ---------- ilustrações (viewBox próprio; o CSS escala) ----------

function cardRect(x, y, w, h, { fill = "rgba(56,189,248,0.07)", stroke = BLUE, back = false } = {}) {
  const pattern = back
    ? `<rect x="${x + 14}" y="${y + 14}" width="${w - 28}" height="${h - 28}" rx="6" fill="none" stroke="${stroke}" stroke-opacity=".45" />
       <path d="M${x + w / 2} ${y + 40} l${w / 4} ${h / 2 - 40} l${-w / 4} ${h / 2 - 40} l${-w / 4} ${-(h / 2 - 40)} z" fill="none" stroke="${stroke}" stroke-opacity=".55" />`
    : "";
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2.5" />${pattern}`;
}

function callout(x1, y1, x2, y2, label, sub) {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${BLUE}" stroke-width="1.5" stroke-dasharray="6 5" />
    <circle cx="${x1}" cy="${y1}" r="6" fill="${BLUE}" />
    <text x="${x2 + 12}" y="${y2 - 4}" class="svg-l">${esc(label)}</text>
    <text x="${x2 + 12}" y="${y2 + 26}" class="svg-s">${esc(sub)}</text>`;
}

const ILLUSTRATIONS = {
  // deck "explodido" com as peças do Starter Deck
  "como-comecar-gundam-card-game-brasil": () => `<svg viewBox="0 0 760 640" xmlns="http://www.w3.org/2000/svg">
    ${[4, 3, 2, 1, 0].map((i) => cardRect(70 + i * 16, 150 + i * 12, 220, 308, { back: i === 0, fill: i === 0 ? "rgba(56,189,248,0.10)" : "rgba(2,6,23,0.9)" })).join("")}
    ${[2, 1, 0].map((i) => cardRect(330 + i * 12, 300 + i * 9, 150, 210, { fill: i === 0 ? "rgba(250,204,21,0.10)" : "rgba(2,6,23,0.9)", stroke: YELLOW })).join("")}
    ${cardRect(330, 70, 150, 190, { fill: "rgba(74,222,128,0.10)", stroke: "#4ade80" })}
    <text x="405" y="172" text-anchor="middle" class="svg-tag" fill="#4ade80">EX BASE</text>
    <text x="405" y="420" text-anchor="middle" class="svg-tag" fill="${YELLOW}">RESOURCE</text>
    ${callout(180, 470, 180, 560, "DECK PRINCIPAL", "50 cartas · até 4 cópias")}
    ${callout(470, 330, 520, 410, "DECK DE RECURSOS", "10 cartas")}
    ${callout(470, 120, 520, 110, "EX BASE", "na frente dos escudos")}
  </svg>`,

  // ciclo das 5 fases do turno
  "regras-basicas-gundam-card-game": () => {
    const phases = ["INÍCIO", "COMPRA", "RECURSO", "PRINCIPAL", "FINAL"];
    const cx = 380, cy = 320, r = 230;
    const nodes = phases.map((p, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      const main = p === "PRINCIPAL";
      return `<circle cx="${x}" cy="${y}" r="${main ? 74 : 62}" fill="${main ? "rgba(56,189,248,0.18)" : "rgba(2,6,23,0.95)"}" stroke="${BLUE}" stroke-width="${main ? 4 : 2.5}" />
        <text x="${x}" y="${y - 6}" text-anchor="middle" class="svg-n">0${i + 1}</text>
        <text x="${x}" y="${y + 26}" text-anchor="middle" class="svg-tag" fill="#f8fafc">${p}</text>`;
    });
    return `<svg viewBox="0 0 760 660" xmlns="http://www.w3.org/2000/svg">
      <defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${BLUE}" /></marker></defs>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${BLUE}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="10 8" />
      ${[0, 1, 2, 3, 4].map((i) => {
        const a = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / 5;
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
        const t = a + Math.PI / 2;
        return `<line x1="${x - 8 * Math.cos(t)}" y1="${y - 8 * Math.sin(t)}" x2="${x + 8 * Math.cos(t)}" y2="${y + 8 * Math.sin(t)}" stroke="${BLUE}" stroke-width="3" marker-end="url(#arr)" />`;
      }).join("")}
      ${nodes.join("")}
      <text x="${cx}" y="${cy - 10}" text-anchor="middle" class="svg-big">1 TURNO</text>
      <text x="${cx}" y="${cy + 30}" text-anchor="middle" class="svg-s">da Fase de Início à Final</text>
    </svg>`;
  },

  // barras de participação do guia de decks (Brasil, GD06)
  "melhores-decks-gundam-card-game": () => {
    const rows = [
      ["Red / White MF", 17.2, 4, "#f87171"],
      ["Blue / Green Nu Gundam", 14.1, 6, "#4ade80"],
      ["Blue / White SF Blockers", 7.4, 1, "#e2e8f0"],
      ["Blue / Red Orb", 5.5, 3, "#fb923c"],
      ["Blue / Purple Alphacide", 4.9, 1, "#a78bfa"],
    ];
    const max = 20;
    return `<svg viewBox="0 0 760 620" xmlns="http://www.w3.org/2000/svg">
      <text x="0" y="30" class="svg-mono">PARTICIPAÇÃO · BRASIL · GD06</text>
      ${[0, 5, 10, 15, 20].map((v) => `<line x1="${v / max * 520}" y1="56" x2="${v / max * 520}" y2="580" stroke="#334155" stroke-dasharray="4 6" /><text x="${v / max * 520}" y="608" text-anchor="middle" class="svg-s">${v}%</text>`).join("")}
      ${rows.map(([name, share, titles, color], i) => {
        const y = 76 + i * 102;
        return `<text x="0" y="${y + 16}" class="svg-l" style="font-size:27px">${esc(name)}</text>
          <rect x="0" y="${y + 32}" width="${share / max * 520}" height="38" fill="${color}" fill-opacity=".85" />
          <rect x="0" y="${y + 32}" width="6" height="38" fill="${BLUE}" />
          <text x="${share / max * 520 + 14}" y="${y + 62}" class="svg-pct">${String(share).replace(".", ",")}%</text>
          <text x="760" y="${y + 62}" text-anchor="end" class="svg-tag" fill="${YELLOW}">${titles} ${titles === 1 ? "TÍTULO" : "TÍTULOS"}</text>`;
      }).join("")}
    </svg>`;
  },

  // índice de palavras-chave
  "glossario-gundam-card-game": () => {
    const words = [
      ["<Blocker>", "13-1-4"], ["<Breach N>", "13-1-2"], ["<Repair N>", "13-1-1"],
      ["<High-Maneuver>", "13-1-6"], ["<First Strike>", "13-1-5"], ["<Suppression>", "13-1-7"],
      ["【Deploy】", "13-2-6"], ["【Burst】", "13-2-5"], ["【When Paired】", "13-2-9"],
      ["【Attack】", "13-2-7"], ["【Destroyed】", "13-2-8"], ["Link", "3-2-6"],
    ];
    return `<svg viewBox="0 0 760 620" xmlns="http://www.w3.org/2000/svg">
      <text x="0" y="30" class="svg-mono">ÍNDICE · TERMO → REGRA (CR)</text>
      ${words.map(([w, cr], i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const x = col * 390, y = 60 + row * 92;
        const trigger = w.startsWith("【");
        const color = trigger ? YELLOW : BLUE;
        return `<rect x="${x}" y="${y}" width="370" height="74" fill="${trigger ? "rgba(250,204,21,0.08)" : "rgba(56,189,248,0.08)"}" stroke="${color}" stroke-opacity=".7" stroke-width="2" />
          <rect x="${x}" y="${y}" width="6" height="74" fill="${color}" />
          <text x="${x + 24}" y="${y + 47}" class="svg-kw" fill="${color}">${esc(w)}</text>
          <text x="${x + 352}" y="${y + 46}" text-anchor="end" class="svg-s">CR ${cr}</text>`;
      }).join("")}
    </svg>`;
  },

  // linha do tempo de lançamentos (datas confirmadas do guia)
  "calendario-gundam-card-game-brasil": () => {
    const items = [
      ["25/09/2026", "ST11–ST14", "Starter Decks", "LANÇADOS", "lancado"],
      ["30/10/2026", "GD06", "Stardust Trails", "TEMPORADA ATUAL", "atual"],
      ["29/01/2027", "GD07", "Blazing Fist", "PRÓXIMA COLEÇÃO", "futuro"],
      ["26/02/2027", "EB02", "Cosmic Crisis", "ANUNCIADA", "futuro"],
    ];
    return `<svg viewBox="0 0 760 640" xmlns="http://www.w3.org/2000/svg">
      <line x1="40" y1="40" x2="40" y2="610" stroke="${BLUE}" stroke-width="3" />
      <line x1="40" y1="245" x2="40" y2="610" stroke="#020617" stroke-width="5" stroke-dasharray="1 12" />
      ${items.map(([date, code, name, status, phase], i) => {
        const y = 70 + i * 150;
        const current = phase === "atual";
        const color = current ? YELLOW : phase === "futuro" ? "#94a3b8" : BLUE;
        return `<circle cx="40" cy="${y}" r="${current ? 20 : 14}" fill="${current ? YELLOW : "#020617"}" stroke="${color}" stroke-width="4" />
          <text x="90" y="${y - 18}" class="svg-mono" fill="${color}">${esc(date)}</text>
          <text x="90" y="${y + 30}" class="svg-code" fill="#f8fafc">${esc(code)}</text>
          <text x="${90 + (code.length > 6 ? 230 : 130)}" y="${y + 28}" class="svg-l" style="font-size:28px">${esc(name)}</text>
          <text x="90" y="${y + 66}" class="svg-tag" fill="${color}">${esc(status)}</text>`;
      }).join("")}
    </svg>`;
  },
};

const GUIDES = [
  { n: 1, slug: "como-comecar-gundam-card-game-brasil", kicker: "INICIANTES", title: "Como começar no Gundam Card Game", sub: "O que comprar primeiro, onde comprar no Brasil e como treinar de graça." },
  { n: 2, slug: "regras-basicas-gundam-card-game", kicker: "REGRAS", title: "Regras básicas em 10 minutos", sub: "Montar o deck, jogar um turno, atacar e vencer." },
  { n: 3, slug: "melhores-decks-gundam-card-game", kicker: "METAGAME", title: "Melhores decks do formato atual", sub: "Os decks mais jogados e vitoriosos do Brasil, com o núcleo de cada um." },
  { n: 4, slug: "glossario-gundam-card-game", kicker: "GLOSSÁRIO", title: "Glossário: termos e palavras-chave", sub: "Cada palavra-chave explicada em português, com a regra oficial." },
  { n: 5, slug: "calendario-gundam-card-game-brasil", kicker: "CALENDÁRIO", title: "Calendário de lançamentos e torneios", sub: "Quando sai cada coleção e onde achar torneio perto de você." },
];

function html(g, fmt) {
  const { w, h } = FORMATS[fmt];
  const land = fmt === "capa";
  const story = fmt === "story";
  const pad = land ? 64 : 72;
  const titleSize = land ? 92 : story ? 118 : 104;
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><style>
  @font-face { font-family: "Barlow Condensed"; font-weight: 700; src: url(${font("barlow-condensed", "barlow-condensed-latin-700-normal.woff2")}); }
  @font-face { font-family: "Barlow Condensed"; font-weight: 800; src: url(${font("barlow-condensed", "barlow-condensed-latin-800-normal.woff2")}); }
  @font-face { font-family: "IBM Plex Sans"; font-weight: 400; src: url(${font("ibm-plex-sans", "ibm-plex-sans-latin-400-normal.woff2")}); }
  @font-face { font-family: "IBM Plex Sans"; font-weight: 600; src: url(${font("ibm-plex-sans", "ibm-plex-sans-latin-600-normal.woff2")}); }
  @font-face { font-family: "IBM Plex Mono"; font-weight: 500; src: url(${font("ibm-plex-mono", "ibm-plex-mono-latin-500-normal.woff2")}); }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { width: ${w}px; height: ${h}px; overflow: hidden; position: relative; color: #f8fafc; font-family: "IBM Plex Sans", sans-serif;
    background: radial-gradient(circle at ${land ? "75% 40%" : "50% 65%"}, #10213f 0%, #0b1426 45%, #020617 100%); }
  body::before { content: ""; position: absolute; inset: 0; pointer-events: none;
    background-image: linear-gradient(rgba(56,189,248,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,.07) 1px, transparent 1px),
      linear-gradient(rgba(56,189,248,.03) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,.03) 1px, transparent 1px);
    background-size: 80px 80px, 80px 80px, 20px 20px, 20px 20px; }
  .frame { position: absolute; inset: ${pad - 30}px; border: 1.5px solid rgba(56,189,248,.28); }
  .corner { position: absolute; width: 34px; height: 34px; border-color: ${BLUE}; border-style: solid; }
  .c1 { top: ${pad - 36}px; left: ${pad - 36}px; border-width: 4px 0 0 4px; } .c2 { top: ${pad - 36}px; right: ${pad - 36}px; border-width: 4px 4px 0 0; }
  .c3 { bottom: ${pad - 36}px; left: ${pad - 36}px; border-width: 0 0 4px 4px; } .c4 { bottom: ${pad - 36}px; right: ${pad - 36}px; border-width: 0 4px 4px 0; }
  .wrap { position: absolute; inset: ${pad}px; display: flex; flex-direction: ${land ? "row" : "column"}; gap: ${land ? 40 : 30}px; }
  .text { ${land ? "flex: 0 0 47%;" : ""} display: flex; flex-direction: column; ${land ? "justify-content: space-between;" : ""} min-width: 0; }
  .brand { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
  .brand b { font-family: "Barlow Condensed"; font-weight: 800; font-size: ${land ? 34 : 40}px; letter-spacing: .18em; color: ${BLUE}; }
  .doc { font-family: "IBM Plex Mono"; font-size: ${land ? 17 : 20}px; color: #64748b; letter-spacing: .12em; }
  .sec { font-family: "IBM Plex Mono"; font-weight: 500; font-size: ${land ? 24 : 28}px; color: ${BLUE}; letter-spacing: .22em; margin-top: ${land ? 0 : 40}px; display: flex; align-items: center; gap: 16px; }
  .sec .num { background: ${BLUE}; color: #020617; padding: 4px 14px; font-weight: 500; }
  h1 { font-family: "Barlow Condensed"; font-weight: 800; font-size: ${titleSize}px; line-height: .98; text-transform: uppercase; margin-top: 18px; letter-spacing: .005em; text-wrap: balance; }
  .sub { font-size: ${land ? 27 : 32}px; line-height: 1.38; color: #cbd5e1; margin-top: 22px; max-width: ${land ? 640 : 900}px; }
  .foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; ${land ? "" : "margin-top: auto;"} }
  .cta { font-family: "Barlow Condensed"; font-weight: 700; font-size: ${land ? 26 : 34}px; letter-spacing: .08em; text-transform: uppercase; color: #e2e8f0; }
  .fan { font-size: ${land ? 13 : 16}px; color: #64748b; margin-top: 6px; }
  .url { background: ${BLUE}; color: #020617; font-family: "Barlow Condensed"; font-weight: 800; font-size: ${land ? 28 : 34}px; padding: 8px 22px; letter-spacing: .06em; white-space: nowrap; }
  .art { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; ${land ? "" : "padding: 10px 0;"} }
  .art svg { width: 100%; height: 100%; max-height: ${land ? 740 : story ? 900 : 620}px; overflow: visible; }
  .svg-l { font-family: "Barlow Condensed"; font-weight: 700; font-size: 30px; fill: #f8fafc; letter-spacing: .04em; }
  .svg-s { font-family: "IBM Plex Mono"; font-size: 19px; fill: #94a3b8; }
  .svg-mono { font-family: "IBM Plex Mono"; font-size: 22px; fill: ${BLUE}; letter-spacing: .14em; }
  .svg-tag { font-family: "Barlow Condensed"; font-weight: 800; font-size: 24px; letter-spacing: .14em; }
  .svg-n { font-family: "IBM Plex Mono"; font-size: 20px; fill: ${BLUE}; }
  .svg-big { font-family: "Barlow Condensed"; font-weight: 800; font-size: 58px; fill: #f8fafc; letter-spacing: .06em; }
  .svg-pct { font-family: "Barlow Condensed"; font-weight: 800; font-size: 34px; fill: #f8fafc; }
  .svg-kw { font-family: "IBM Plex Sans", "WenQuanYi Zen Hei", sans-serif; font-weight: 600; font-size: 25px; }
  .svg-code { font-family: "Barlow Condensed"; font-weight: 800; font-size: 52px; letter-spacing: .04em; }
  </style></head><body>
  <div class="frame"></div><div class="corner c1"></div><div class="corner c2"></div><div class="corner c3"></div><div class="corner c4"></div>
  <div class="wrap">
    <div class="text">
      <div>
        <div class="brand"><b>ANAHEIM HUB</b><span class="doc">GUIA ${String(g.n).padStart(2, "0")} / 05 · REV. 12/2026</span></div>
        <div class="sec" style="margin-top:${land ? 70 : 56}px"><span class="num">GUIA ${String(g.n).padStart(2, "0")}</span>${esc(g.kicker)}</div>
        <h1>${esc(g.title)}</h1>
        <p class="sub">${esc(g.sub)}</p>
      </div>
      ${land ? footer(land) : ""}
    </div>
    <div class="art">${ILLUSTRATIONS[g.slug]()}</div>
    ${land ? "" : footer(land)}
  </div></body></html>`;
}

function footer(land) {
  return `<div class="foot"><div><div class="cta">${land ? "Guia completo no site" : "Guia completo no site · link na bio"}</div>
    <div class="fan">Projeto de fãs, sem vínculo com a Bandai. Gundam Card Game © Bandai / Sotsu · Sunrise.</div></div>
    <div class="url">anaheimhub.com</div></div>`;
}

mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "capas-guias-"));
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {});
for (const g of GUIDES) {
  for (const [fmt, { w, h }] of Object.entries(FORMATS)) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const file = join(tmp, `${g.slug}-${fmt}.html`);
    writeFileSync(file, html(g, fmt));
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(OUT, `${g.slug}-${fmt}.jpg`), type: "jpeg", quality: 88 });
    await page.close();
    console.log(`${g.slug}-${fmt}.jpg`);
  }
}
await browser.close();
