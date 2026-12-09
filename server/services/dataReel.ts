/* Reel de dados (9:16): barras que crescem com os números do post, no visual de manual técnico dos slides.
 *
 * Sem vídeo de IA e sem gravação em tempo real: o Playwright desenha cada quadro (window.__frame(p)), tira um
 * screenshot e o ffmpeg monta o MP4. Assim o resultado não depende da velocidade da máquina, e o quadro da capa é
 * exatamente o mesmo do vídeo. Sem ffmpeg ou sem navegador, quem chama volta para o carrossel.
 * Margens largas em cima e embaixo: no Reel, o Instagram cobre o topo (perfil) e a base (legenda e botões). */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { escapeHtml, REEL_HEIGHT, REEL_WIDTH, resolveFfmpegExecutable } from "./socialSlides.ts";

export type DataReelBar = {
  label: string;
  /** 0..1, largura da barra em relação à maior */
  value: number;
  /** texto do número (ex.: "23%") */
  display: string;
  /** variação curta (ex.: "+4"), com o tom */
  delta?: { text: string; tone?: "up" | "down" } | null;
};

export type DataReelInput = {
  badge: string;
  title: string;
  subtitle: string;
  bars: DataReelBar[];
  footnote: string;
  /** chamada final (ex.: "Meta completo no site") */
  cta: string;
  /** endereço curto mostrado no fim (sem https://) */
  url: string;
};

export const DATA_REEL_FPS = 24;
export const DATA_REEL_SECONDS = 9;
/** ponto da animação usado como capa: barras cheias, variações visíveis, antes do fim */
export const DATA_REEL_COVER_AT = 0.8;
const COLORS = ["#38bdf8", "#f472b6", "#facc15", "#4ade80", "#a78bfa", "#fb923c", "#94a3b8"];

export function buildDataReelHtml(input: DataReelInput): string {
  const bars = input.bars.slice(0, 7);
  const max = Math.max(0.0001, ...bars.map((b) => b.value));
  const rows = bars
    .map(
      (b, i) => `
      <div class="row" data-i="${i}">
        <div class="label"><span class="rank">${String(i + 1).padStart(2, "0")}</span>${escapeHtml(b.label)}</div>
        <div class="track"><div class="bar" style="background:${COLORS[i % COLORS.length]}" data-w="${(b.value / max).toFixed(4)}"></div>
          <div class="num">${escapeHtml(b.display)}</div>
          ${b.delta ? `<div class="delta ${b.delta.tone ?? ""}">${escapeHtml(b.delta.text)}</div>` : ""}
        </div>
      </div>`,
    )
    .join("");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${REEL_WIDTH}px; height: ${REEL_HEIGHT}px; overflow: hidden; }
  body { background: #0b1120; color: #e2e8f0; font-family: "Segoe UI", Roboto, Arial, sans-serif;
    background-image: linear-gradient(rgba(56,189,248,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.07) 1px, transparent 1px);
    background-size: 54px 54px; padding: 190px 80px 330px; display: flex; flex-direction: column; }
  .mono { font-family: "SFMono-Regular", Menlo, Consolas, monospace; }
  .badge { align-self: flex-start; border: 3px solid #38bdf8; color: #38bdf8; padding: 10px 22px; font-size: 30px; letter-spacing: 0.22em; font-weight: 800; }
  .title { font-size: 86px; font-weight: 900; text-transform: uppercase; line-height: 1.02; margin-top: 36px; color: #fff; }
  .subtitle { font-size: 34px; color: #94a3b8; margin-top: 18px; }
  .rows { margin-top: 56px; display: flex; flex-direction: column; gap: 30px; }
  .label { font-size: 40px; font-weight: 700; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rank { font-family: "SFMono-Regular", Menlo, Consolas, monospace; color: #38bdf8; font-size: 30px; margin-right: 18px; }
  .track { position: relative; height: 50px; margin-top: 10px; display: flex; align-items: center; }
  .bar { height: 100%; width: 0; }
  .num { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 40px; font-weight: 800; margin-left: 20px; color: #fff; }
  .delta { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 32px; font-weight: 700; margin-left: 18px; color: #94a3b8; }
  .delta.up { color: #4ade80; } .delta.down { color: #f87171; }
  .foot { margin-top: auto; padding-top: 28px; font-size: 26px; color: #64748b; }
  .cta { margin-top: 24px; border: 3px solid #38bdf8; background: rgba(56,189,248,0.1); padding: 30px 36px; }
  .cta .t { font-size: 42px; font-weight: 900; text-transform: uppercase; color: #fff; }
  .cta .u { font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-size: 38px; color: #7dd3fc; margin-top: 10px; }
  .brand { margin-top: 20px; font-size: 26px; letter-spacing: 0.3em; color: #38bdf8; text-transform: uppercase; }
</style></head>
<body>
  <div class="badge mono" id="badge">${escapeHtml(input.badge)}</div>
  <div class="title" id="title">${escapeHtml(input.title)}</div>
  <div class="subtitle" id="subtitle">${escapeHtml(input.subtitle)}</div>
  <div class="rows">${rows}</div>
  <div class="foot" id="foot">${escapeHtml(input.footnote)}</div>
  <div class="cta" id="cta"><div class="t">${escapeHtml(input.cta)}</div><div class="u">${escapeHtml(input.url)}</div></div>
  <div class="brand mono">Anaheim Hub</div>
<script>
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);
  const seg = (p, a, b) => clamp((p - a) / (b - a));
  const show = (el, t, dy) => { if (!el) return; el.style.opacity = String(ease(t)); el.style.transform = "translateY(" + ((1 - ease(t)) * (dy || 40)) + "px)"; };
  const rows = Array.from(document.querySelectorAll(".row"));
  window.__frame = function (p) {
    show(document.getElementById("badge"), seg(p, 0, 0.06));
    show(document.getElementById("title"), seg(p, 0.03, 0.11));
    show(document.getElementById("subtitle"), seg(p, 0.07, 0.14));
    rows.forEach((row, i) => {
      const start = 0.14 + i * 0.05;
      const grow = ease(seg(p, start, start + 0.22));
      show(row, seg(p, start, start + 0.05), 24);
      const bar = row.querySelector(".bar");
      bar.style.width = (Number(bar.dataset.w) * 640 * grow) + "px";
      const num = row.querySelector(".num");
      num.style.opacity = String(seg(p, start + 0.12, start + 0.2));
      const delta = row.querySelector(".delta");
      if (delta) delta.style.opacity = String(seg(p, 0.62 + i * 0.02, 0.68 + i * 0.02));
    });
    show(document.getElementById("foot"), seg(p, 0.66, 0.72), 20);
    show(document.getElementById("cta"), seg(p, 0.74, 0.82), 60);
  };
  window.__frame(${DATA_REEL_COVER_AT});
</script>
</body></html>`;
}

type Deps = { ffmpeg?: string | null; executablePath?: string };

/** Desenha os quadros e monta o MP4 (H.264, faststart). Sem ffmpeg: nada é gerado e quem chama usa o carrossel. */
export async function renderDataReel(
  input: DataReelInput,
  outputMp4Path: string,
  outputCoverJpgPath?: string,
  deps: Deps = {},
): Promise<{ videoOk: boolean; coverOk: boolean }> {
  const ffmpeg = deps.ffmpeg === undefined ? resolveFfmpegExecutable() : deps.ffmpeg;
  if (!ffmpeg) return { videoOk: false, coverOk: false };
  fs.mkdirSync(path.dirname(outputMp4Path), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "data-reel-"));
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    headless: true,
    executablePath: deps.executablePath ?? (process.env.SOCIAL_CHROMIUM_PATH || undefined),
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  let videoOk = false;
  let coverOk = false;
  try {
    const page = await browser.newPage({ viewport: { width: REEL_WIDTH, height: REEL_HEIGHT } });
    await page.setContent(buildDataReelHtml(input), { waitUntil: "load", timeout: 20000 });
    const total = DATA_REEL_FPS * DATA_REEL_SECONDS;
    for (let f = 0; f < total; f += 1) {
      await page.evaluate((p) => (globalThis as unknown as { __frame: (p: number) => void }).__frame(p), f / (total - 1));
      await page.screenshot({ path: path.join(tmp, `f${String(f).padStart(4, "0")}.jpg`), type: "jpeg", quality: 88 });
    }
    if (outputCoverJpgPath) {
      fs.mkdirSync(path.dirname(outputCoverJpgPath), { recursive: true });
      await page.evaluate((p) => (globalThis as unknown as { __frame: (p: number) => void }).__frame(p), DATA_REEL_COVER_AT);
      await page.screenshot({ path: outputCoverJpgPath, type: "jpeg", quality: 90 });
      coverOk = fs.existsSync(outputCoverJpgPath);
    }
    // Instagram pede áudio em alguns Reels: trilha silenciosa para o arquivo sair sempre igual
    const res = spawnSync(
      ffmpeg,
      [
        "-y",
        "-framerate", String(DATA_REEL_FPS),
        "-i", path.join(tmp, "f%04d.jpg"),
        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
        "-shortest",
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level:v", "4.0",
        "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart",
        outputMp4Path,
      ],
      { stdio: "ignore", timeout: 120000 },
    );
    videoOk = res.status === 0 && fs.existsSync(outputMp4Path);
  } catch (err) {
    console.warn("[dataReel] Reel de dados não renderizou:", err instanceof Error ? err.message : err);
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { videoOk, coverOk };
}
