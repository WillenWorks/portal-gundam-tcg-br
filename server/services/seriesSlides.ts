/* Slides das séries do Instagram (1080x1350). Visual aprovado:
 *  - base de manual técnico (grade azul, numeração de seção, tabelas) para Manual do Piloto, Academia, Boletim do Meta,
 *    Últimas Notícias e spoiler analisado;
 *  - folha de caderno só para as Dicas do instrutor (socialSlides.ts → instructorNoteSlideHtml);
 *  - visual de terminal só para o deck campeão e o Zero System (Relatório de Teste).
 * Todo texto vindo de dados passa por escapeHtml. */
import { escapeHtml, slideDocument } from "./socialSlides.ts";

export type PieSlice = { label: string; share: number; color?: string };

const PIE_COLORS = ["#38bdf8", "#f472b6", "#facc15", "#4ade80", "#a78bfa", "#fb923c", "#94a3b8"];
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Pizza em SVG (sem biblioteca). Fatias abaixo de 0,5% somem; a soma é normalizada. */
export function pieChartSvg(slices: PieSlice[], size = 460): string {
  const total = slices.reduce((s, x) => s + Math.max(0, x.share), 0) || 1;
  const r = size / 2;
  let angle = -Math.PI / 2;
  const paths: string[] = [];
  slices.forEach((s, i) => {
    const frac = Math.max(0, s.share) / total;
    if (frac < 0.005) return;
    const color = s.color ?? PIE_COLORS[i % PIE_COLORS.length];
    if (frac > 0.999) {
      paths.push(`<circle cx="${r}" cy="${r}" r="${r - 4}" fill="${color}" />`);
      return;
    }
    const end = angle + frac * Math.PI * 2;
    const x1 = r + (r - 4) * Math.cos(angle);
    const y1 = r + (r - 4) * Math.sin(angle);
    const x2 = r + (r - 4) * Math.cos(end);
    const y2 = r + (r - 4) * Math.sin(end);
    const large = frac > 0.5 ? 1 : 0;
    paths.push(`<path d="M${r},${r} L${x1.toFixed(2)},${y1.toFixed(2)} A${r - 4},${r - 4} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z" fill="${color}" stroke="#020617" stroke-width="4" />`);
    angle = end;
  });
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">${paths.join("")}<circle cx="${r}" cy="${r}" r="${r * 0.42}" fill="#020617" /></svg>`;
}

function legend(slices: PieSlice[]): string {
  return `<div class="legend">${slices
    .map((s, i) => `<div class="lg"><span class="dot" style="background:${s.color ?? PIE_COLORS[i % PIE_COLORS.length]}"></span><span class="nm">${escapeHtml(s.label)}</span><b>${pct(s.share)}</b></div>`)
    .join("")}</div>`;
}

/** Base de manual técnico: número da seção, título, subtítulo. */
const MANUAL_CSS = `
  .main { justify-content: center; }
  .sec { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 22px; color: #38bdf8; letter-spacing: 0.2em; text-transform: uppercase; }
  .h { font-size: 60px; font-weight: 900; line-height: 1.05; text-transform: uppercase; margin-top: 10px; overflow-wrap: anywhere; }
  .sub { font-size: 26px; color: #94a3b8; margin-top: 12px; line-height: 1.4; }
  .chart { display: flex; align-items: center; gap: 40px; margin-top: 34px; }
  .legend { display: flex; flex-direction: column; gap: 14px; flex: 1; min-width: 0; }
  .lg { display: flex; align-items: center; gap: 14px; font-size: 26px; }
  .lg .dot { width: 22px; height: 22px; border-radius: 4px; flex: none; }
  .lg .nm { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lg b { color: #facc15; }
  table.spec { width: 100%; border-collapse: collapse; margin-top: 30px; font-size: 26px; }
  table.spec td, table.spec th { border: 1px solid rgba(148,163,184,0.25); padding: 14px 18px; text-align: left; }
  table.spec th { font-size: 16px; letter-spacing: 0.16em; text-transform: uppercase; color: #94a3b8; background: rgba(56,189,248,0.06); }
  table.spec td.n { text-align: right; font-weight: 800; color: #facc15; white-space: nowrap; }
  .up { color: #4ade80 !important; } .down { color: #f87171 !important; }
  .qa { margin-top: 30px; border-left: 6px solid #38bdf8; padding: 18px 26px; background: rgba(56,189,248,0.06); font-size: 30px; line-height: 1.45; }
  .qa .q { font-size: 18px; letter-spacing: 0.18em; text-transform: uppercase; color: #38bdf8; margin-bottom: 10px; }
  .note { margin-top: 24px; font-size: 20px; color: #64748b; }`;

/** Slide de pizza (Últimas Notícias: decks da semana; Boletim do Meta: participação). */
export function pieSlideHtml(input: { badge: string; section: string; title: string; subtitle: string; slices: PieSlice[]; note?: string; cta?: string; pager?: string }): string {
  return slideDocument({
    badge: input.badge,
    pager: input.pager,
    cta: input.cta,
    css: MANUAL_CSS,
    body: `
      <div class="sec">${escapeHtml(input.section)}</div>
      <div class="h">${escapeHtml(input.title)}</div>
      <div class="sub">${escapeHtml(input.subtitle)}</div>
      <div class="chart">${pieChartSvg(input.slices)}${legend(input.slices)}</div>
      ${input.note ? `<div class="note">${escapeHtml(input.note)}</div>` : ""}`,
  });
}

/** Tabela de manual (Boletim do Meta: quem subiu/caiu; Manual do Piloto: ficha de uso). */
export function specTableSlideHtml(input: {
  badge: string;
  section: string;
  title: string;
  subtitle?: string;
  head: string[];
  rows: Array<Array<string | { text: string; tone?: "up" | "down" }>>;
  note?: string;
  cta?: string;
  pager?: string;
}): string {
  const cell = (c: string | { text: string; tone?: "up" | "down" }, i: number) => {
    const text = typeof c === "string" ? c : c.text;
    const tone = typeof c === "string" ? "" : c.tone ?? "";
    return `<td class="${i > 0 ? "n" : ""} ${tone}">${escapeHtml(text)}</td>`;
  };
  return slideDocument({
    badge: input.badge,
    pager: input.pager,
    cta: input.cta,
    css: MANUAL_CSS,
    body: `
      <div class="sec">${escapeHtml(input.section)}</div>
      <div class="h" style="font-size:52px;">${escapeHtml(input.title)}</div>
      ${input.subtitle ? `<div class="sub">${escapeHtml(input.subtitle)}</div>` : ""}
      <table class="spec"><tr>${input.head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>${input.rows
        .map((r) => `<tr>${r.map(cell).join("")}</tr>`)
        .join("")}</table>
      ${input.note ? `<div class="note">${escapeHtml(input.note)}</div>` : ""}`,
  });
}

/** Academia: pergunta e resposta de regra, no visual de manual. */
export function academySlideHtml(input: { section: string; title: string; question: string; answer?: string; pager?: string }): string {
  const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : t);
  return slideDocument({
    badge: "ACADEMIA",
    pager: input.pager,
    cta: "Regra completa e fonte em anaheimhub.com/rules",
    css: MANUAL_CSS,
    body: `
      <div class="sec">${escapeHtml(input.section)}</div>
      <div class="h" style="font-size:54px;">${escapeHtml(clip(input.title, 90))}</div>
      <div class="qa"><div class="q">Pergunta</div>${escapeHtml(clip(input.question, 420))}</div>
      ${input.answer ? `<div class="qa" style="border-color:#4ade80;background:rgba(74,222,128,0.06);"><div class="q" style="color:#4ade80;">Resposta</div>${escapeHtml(clip(input.answer, 520))}</div>` : ""}`,
  });
}

// ---------- terminal (Zero System e deck campeão) ----------

const TERMINAL_CSS = `
  .main { justify-content: center; }
  body { background: #000 !important; }
  body::before { background-image: repeating-linear-gradient(0deg, rgba(34,197,94,0.05) 0, rgba(34,197,94,0.05) 2px, transparent 2px, transparent 5px) !important; }
  .brand, .badge { color: #4ade80 !important; border-color: #4ade80 !important; }
  .badge { background: rgba(74,222,128,0.12) !important; }
  .url-badge { background: #4ade80 !important; }
  .term { font-family: "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; color: #86efac; font-size: 26px; line-height: 1.55; }
  .term .p { color: #4ade80; }
  .term .t { font-size: 46px; font-weight: 800; color: #bbf7d0; margin: 8px 0 22px; text-transform: uppercase; }
  .term .k { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin: 18px 0 26px; }
  .term .k div { border: 1px solid rgba(74,222,128,0.4); padding: 16px; }
  .term .k b { display: block; font-size: 48px; color: #fef08a; }
  .term .k span { font-size: 16px; letter-spacing: 0.14em; text-transform: uppercase; color: #4ade80; }
  .term table { width: 100%; border-collapse: collapse; font-size: 24px; }
  .term td { padding: 8px 6px; border-bottom: 1px dashed rgba(74,222,128,0.25); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 560px; }
  .term td.n { text-align: right; color: #fef08a; }
  .term .warn { margin-top: 18px; font-size: 19px; color: #4ade80; opacity: 0.8; }`;

export function terminalSlideHtml(input: {
  badge: string;
  title: string;
  command: string;
  kpis?: Array<{ value: string; label: string }>;
  rows?: Array<[string, string, string?]>;
  head?: [string, string, string?];
  warn?: string;
  cta?: string;
  pager?: string;
}): string {
  const kpis = input.kpis?.length ? `<div class="k">${input.kpis.map((k) => `<div><b>${escapeHtml(k.value)}</b><span>${escapeHtml(k.label)}</span></div>`).join("")}</div>` : "";
  const head = input.head ? `<tr>${input.head.filter((h) => h !== undefined).map((h, i) => `<td class="${i ? "n" : ""}" style="color:#4ade80;">${escapeHtml(h)}</td>`).join("")}</tr>` : "";
  const rows = input.rows?.length
    ? `<table>${head}${input.rows.map((r) => `<tr>${r.filter((c) => c !== undefined).map((c, i) => `<td class="${i ? "n" : ""}">${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</table>`
    : "";
  return slideDocument({
    badge: input.badge,
    pager: input.pager,
    cta: input.cta ?? "Teste os decks no simulador: anaheimhub.com/simulador",
    css: TERMINAL_CSS,
    body: `<div class="term"><div class="p">&gt; ${escapeHtml(input.command)}</div><div class="t">${escapeHtml(input.title)}</div>${kpis}${rows}${
      input.warn ? `<div class="warn">// ${escapeHtml(input.warn)}</div>` : ""
    }</div>`,
  });
}
