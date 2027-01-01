import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { catalogImageUrl, parseAiCardBox, readSpoilerCardImage } from "./spoilerCardImage.ts";
import { previousTexts, repairPreviewImages, replaceArticleColor, syncSpoilerArticles } from "./spoilerRepair.ts";
import { normalizeSpoilerCard } from "./spoilerExtract.ts";

/** cores medidas nas molduras oficiais */
const FRAME = { Blue: "#0a78b4", Green: "#5aa83c", Red: "#c8105a", Purple: "#7a4aa0", White: "#eeeeee" } as const;
const solid = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } });
/** carta de mentira: arte cinza-escura e a caixa de Lv./custo na cor da moldura */
const fakeCard = (w: number, h: number, color: string) =>
  solid(w, h, "#30343c").composite([{ input: { create: { width: Math.round(w * 0.17), height: Math.round(h * 0.18), channels: 3, background: color } }, left: 0, top: 0 }]).png().toBuffer();
const banner = async (color: string) => solid(1040, 720, "#f09a30").composite([{ input: await fakeCard(393, 550, color), left: 533, top: 92 }]).png().toBuffer();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const uploads = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoilers-"));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, "spoilers"));
  return dir;
};

describe("carta dentro da imagem de spoiler", () => {
  it.each(Object.entries(FRAME))("banner oficial: recorta a carta e lê a moldura %s", async (name, hex) => {
    const { crop, color } = await readSpoilerCardImage(await banner(hex));
    expect(color).toBe(name);
    expect(await sharp(crop!).metadata()).toMatchObject({ width: 393, height: 550, format: "webp" });
  });

  it("imagem que já é a carta: só lê a cor, sem recorte", async () => {
    expect(await readSpoilerCardImage(await fakeCard(389, 546, FRAME.Red))).toEqual({ crop: null, color: "Red" });
  });

  it("layout desconhecido: usa a caixa da IA se ela bater com uma carta; senão deixa a imagem inteira", async () => {
    const image = await solid(1600, 900, "#f09a30").composite([{ input: await fakeCard(430, 600, FRAME.Purple), left: 100, top: 150 }]).png().toBuffer();
    expect(await readSpoilerCardImage(image)).toEqual({ crop: null, color: null });
    const box = parseAiCardBox([167, 62.5, 833, 331]);
    expect((await readSpoilerCardImage(image, box)).color).toBe("Purple");
    expect(await readSpoilerCardImage(image, parseAiCardBox([100, 500, 700, 900]))).toEqual({ crop: null, color: null });
  });

  it("caixa da IA inválida não passa", () => {
    for (const value of [null, [1, 2, 3], [500, 0, 100, 900], [0, 0, 2000, 10], ["a", 0, 1, 1]]) expect(parseAiCardBox(value)).toBeNull();
  });

  it("banner sem carta no lugar esperado não gera recorte", async () => {
    expect(await readSpoilerCardImage(await solid(1040, 720, "#f09a30").png().toBuffer())).toEqual({ crop: null, color: null });
  });
});

describe("conferência das prévias no ar", () => {
  it("troca o banner pelo recorte e acerta a cor; a 2ª passada não faz nada", async () => {
    const root = uploads();
    fs.writeFileSync(path.join(root, "spoilers", "a.png"), await banner(FRAME.Red));
    const print = { id: "p1", imageUrl: "/uploads/spoilers/a.png", cardModelId: "m1", cardModel: { code: "GD07-038", color: "Purple" } };
    const card = { findMany: vi.fn(async () => [print]), update: vi.fn(({ data }) => Object.assign(print, data.imageUrl ? { imageUrl: data.imageUrl } : {})) };
    const cardModel = { update: vi.fn(({ data }) => Object.assign(print.cardModel, data)) };
    const prisma = { card, cardModel, $transaction: async (ops: unknown[]) => ops } as unknown as PrismaClient;

    expect(await repairPreviewImages(prisma, root)).toEqual(["GD07-038"]);
    expect(print).toMatchObject({ imageUrl: "/uploads/spoilers/a-carta.webp", cardModel: { color: "Red" } });
    expect(catalogImageUrl(root, "/uploads/spoilers/a.png")).toBe("/uploads/spoilers/a-carta.webp");
    expect(catalogImageUrl(root, "/uploads/spoilers/b.png")).toBe("/uploads/spoilers/b.png");
    expect(await repairPreviewImages(prisma, root)).toEqual([]);
  });

  const extracted = { code: "GD07-038", nameEn: "Noble Gundam", cardType: "UNIT", color: "Purple", level: 6, cost: 4, ap: 4, hp: 4, traits: ["MF"], linkText: null, effectEn: "【Deploy】Draw 1.", effectPt: "【Deploy】Compre 1.", language: "en", provider: "gemini" };
  const publishedAt = new Date("2026-12-21T12:00:00Z");
  function articleDb(article: { updatedAt: Date; contentMd: string; instructorNote?: string | null }, model: Record<string, unknown> = { color: "Red" }) {
    const capture = { id: "c1", cardModelId: "m1", imageUrl: "/uploads/spoilers/a.png", sourceUrl: null, extracted: { ...extracted } as Record<string, unknown> };
    const post = { slug: "spoiler-gd07-038", title: "t", instructorNote: null, ...article };
    const prisma = {
      spoilerDigest: { findMany: async () => [{ id: "d1", articleId: "a1", setCode: "GD07", publishedAt, captures: [capture] }] },
      cardModel: { findMany: async () => [{ id: "m1", pilotName: null, ...extracted, ...model }] },
      post: { findUnique: async () => post, update: vi.fn(({ data }) => Object.assign(post, data)) },
      spoilerCapture: { update: vi.fn(({ data }) => Object.assign(capture, data)) },
      $transaction: async (ops: unknown[]) => ops,
    } as unknown as PrismaClient;
    return { prisma, post, capture };
  }
  const deps = {
    context: { catalog: [], archetypes: [], usage: new Map(), windowLabel: "últimos 60 dias" },
    writeTakes: vi.fn(async () => ({ intro: "Abertura nova.", takes: new Map([["GD07-038", "Leitura nova."]]) })),
  };

  it("artigo intocado é refeito com a cor certa, uma vez só", async () => {
    const { prisma, post, capture } = articleDb({ updatedAt: publishedAt, contentMd: "## Noble Gundam (GD07-038)\n\n- **Tipo:** Unidade · **Cor:** Roxo · x\n" });
    expect(await syncSpoilerArticles(prisma, deps)).toEqual(["spoiler-gd07-038"]);
    expect(post.contentMd).toContain("**Cor:** Vermelho");
    expect(post.contentMd).toContain("Leitura nova.");
    expect(post.contentMd).not.toContain("Roxo");
    expect(capture.extracted).toMatchObject({ color: "Red", provider: "gemini" });
    expect(capture.extracted).not.toHaveProperty("isCard");
    expect(await syncSpoilerArticles(prisma, deps)).toEqual([]);
  });

  it("só o número mudou: não chama a IA e mantém a abertura e a leitura que já estavam", async () => {
    const contentMd = "Abertura antiga.\n\n## Noble Gundam (GD07-038)\n\n- **Tipo:** Unidade · **Cor:** Roxo\n\n### Primeira leitura\n\nLeitura antiga.\nSegunda linha.\n\n### Arquétipos em que pode entrar\n\n- x\n\n---\n\nfim";
    const { prisma, post } = articleDb({ updatedAt: publishedAt, contentMd }, { hp: 5 });
    const ai = vi.fn();
    expect(await syncSpoilerArticles(prisma, { ...deps, writeTakes: ai as never })).toEqual(["spoiler-gd07-038"]);
    expect(ai).not.toHaveBeenCalled();
    expect(post.contentMd).toContain("Abertura antiga.");
    expect(post.contentMd).toContain("### Primeira leitura\n\nLeitura antiga.\nSegunda linha.");
    expect(post.contentMd).toContain("**AP / HP:** 4 / 5");
    expect(previousTexts("## Outra\n\ntexto", "Noble Gundam (GD07-038)")).toEqual({ intro: null, take: null });
  });

  it("artigo editado pela equipe: muda só a cor daquela carta", async () => {
    const contentMd = "Texto da equipe.\n\n## Outra (GD07-055)\n\n- **Tipo:** Unidade · **Cor:** Roxo · y\n\n## Noble Gundam (GD07-038)\n\n- **Tipo:** Unidade · **Cor:** Roxo · x\n\nNota do instrutor.\n";
    const { prisma, post } = articleDb({ updatedAt: new Date("2026-12-22T12:00:00Z"), contentMd });
    await syncSpoilerArticles(prisma, deps);
    expect(post.contentMd).toBe(contentMd.replace("Roxo · x", "Vermelho · x"));
    expect(replaceArticleColor("sem a carta", "X (GD07-001)", "Red")).toBe("sem a carta");
  });
});

describe("leitura da carta: Piloto", () => {
  const base = { isCard: true, nameEn: "X", code: "GD07-117", color: "Red", level: 4, cost: 1, ap: 2, hp: 0, traits: [] };
  it("PILOT e COMMAND com Piloto impresso guardam os bônus; COMMAND comum não tem AP/HP", () => {
    expect(normalizeSpoilerCard({ ...base, cardType: "PILOT" })).toMatchObject({ ap: 2, hp: 0, pilotName: null });
    expect(normalizeSpoilerCard({ ...base, cardType: "COMMAND", pilotName: "[Kyral Mekirel]" })).toMatchObject({ ap: 2, hp: 0, pilotName: "Kyral Mekirel" });
    expect(normalizeSpoilerCard({ ...base, cardType: "COMMAND" })).toMatchObject({ ap: null, hp: null, pilotName: null });
  });
});
