import { describe, expect, it } from "vitest";
import { buildDataReelHtml, renderDataReel } from "./dataReel.ts";

const input = {
  badge: "BOLETIM DO META",
  title: "Quem está no meta",
  subtitle: "100 listas",
  bars: [
    { label: "Zeon <script>", value: 0.4, display: "40%", delta: { text: "+3 pts", tone: "up" as const } },
    { label: "Seed", value: 0.2, display: "20%" },
  ],
  footnote: "Base",
  cta: "Meta completo no site",
  url: "anaheimhub.com/metagame/regional",
};

describe("Reel de dados", () => {
  it("barras proporcionais à maior e texto escapado", () => {
    const html = buildDataReelHtml(input);
    expect(html).toContain('data-w="1.0000"');
    expect(html).toContain('data-w="0.5000"');
    expect(html).toContain("Zeon &lt;script&gt;");
    expect(html).not.toContain("Zeon <script>");
    expect(html).toContain('class="delta up"');
    expect(html).toContain("window.__frame");
  });

  it("sem ffmpeg não gera nada (o post sai em carrossel)", async () => {
    await expect(renderDataReel(input, "/tmp/nao-existe/x.mp4", undefined, { ffmpeg: null })).resolves.toEqual({ videoOk: false, coverOk: false });
  });
});
