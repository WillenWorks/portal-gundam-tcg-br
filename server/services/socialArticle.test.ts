import os from "node:os";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readCoverCards, readSocialSources, socialArticleMarkdown, socialArticleWanted, syncSocialArticle, wideCoverInput } from "./socialArticle.ts";
import { articleWideCoverHtml } from "./socialSlides.ts";

describe("artigo do site a partir do post do Instagram", () => {
  const post = {
    id: "p1",
    type: "TOURNAMENT_REPORT",
    title: "Últimas Notícias: 3 torneios",
    caption: "3 torneios no fim de semana!\n\nRX-78 venceu dois.\n\n📖 Leia completo em anaheimhub.com/articles/x (link na bio)\n\n#GundamCardGame #TCGBrasil",
    imageUrl: "/uploads/social/a.jpg",
    mediaUrls: ["/uploads/social/a.jpg", "/uploads/social/b.jpg"],
    metadata: JSON.stringify({ sources: [{ label: "Torneio de SP", url: "/torneios/abc" }, { label: "ruim", url: "javascript:alert(1)" }] }),
  };

  it("tira hashtags e a linha do link na bio, mantém o texto, a galeria e as fontes seguras", () => {
    const md = socialArticleMarkdown(post);
    expect(md.title).toBe("Últimas Notícias: 3 torneios");
    expect(md.excerpt).toBe("3 torneios no fim de semana!");
    expect(md.contentMd).not.toMatch(/#GundamCardGame|link na bio/);
    expect(md.contentMd).toContain("![Arte 2 de 2");
    expect(md.contentMd).toContain("- [Torneio de SP](/torneios/abc)");
    expect(md.contentMd).not.toContain("javascript:");
    expect(md.coverImage).toBe("/uploads/social/a.jpg");
  });

  it("fontes inválidas e metadata quebrada não derrubam", () => {
    expect(readSocialSources("{quebrado")).toEqual([]);
  });

  it("resumo de spoiler e post de artigo já têm artigo próprio", () => {
    expect(socialArticleWanted("SPOILER_DIGEST")).toBe(false);
    expect(socialArticleWanted("ARTICLE")).toBe(false);
    expect(socialArticleWanted("PILOT_MANUAL")).toBe(true);
  });
});

describe("capa larga (16:9) do artigo", () => {
  // a pasta da capa nasce no diretório temporário, não em public/uploads
  beforeAll(() => vi.stubEnv("LOCAL_UPLOAD_DIR", os.tmpdir()));
  afterAll(() => vi.unstubAllEnvs());
  const card = { name: "Overflowing Affection", imageUrl: "https://cdn.exemplo/GD01-118.webp" };
  const fakePrisma = (opts: { card?: { nameEn: string; imageUrl: string } | null; entryItems?: unknown[] } = {}) => {
    const db = {
      card: { findFirst: vi.fn(async () => opts.card ?? null) },
      tournamentEntry: { findUnique: vi.fn(async () => (opts.entryItems ? { deckSnapshot: { items: opts.entryItems } } : null)) },
      post: { findUnique: vi.fn(async () => ({ id: "a1", slug: "manual-do-piloto-overflowing-affection" })), update: vi.fn(async () => ({})) },
    };
    return db as unknown as PrismaClient & typeof db;
  };

  it("lê as cartas gravadas pelo gerador e ignora endereço que não é https", () => {
    const meta = JSON.stringify({ coverCards: [card, { name: "x", imageUrl: "javascript:alert(1)" }, { name: "y", imageUrl: "/uploads/a.jpg" }] });
    expect(readCoverCards(meta)).toEqual([card]);
    expect(readCoverCards("{quebrado")).toEqual([]);
  });

  it("Manual do Piloto: série, título sem o prefixo, números e a carta do post", async () => {
    const post = { id: "p1", type: "PILOT_MANUAL", cardCode: "GD01-118", title: "Manual do Piloto: Overflowing Affection", caption: "x", imageUrl: null, mediaUrls: [], metadata: JSON.stringify({ coverSubtitle: "Em 58% das listas" }) };
    const input = await wideCoverInput(fakePrisma({ card: { nameEn: card.name, imageUrl: card.imageUrl } }), post, post.title);
    expect(input).toMatchObject({ series: "Manual do Piloto", title: "Overflowing Affection", subtitle: "Em 58% das listas", cards: [card], fallbackImage: null });
  });

  it("Deck em destaque antigo (sem coverCards): unidades mais repetidas da lista do torneio", async () => {
    const item = (nameEn: string, cardType: string, quantity: number) => ({ quantity, card: { nameEn, cardType, imageUrl: `https://cdn.exemplo/${nameEn}.webp` } });
    const post = { id: "p2", type: "DECK_FEATURE", title: "Deck em destaque: Zaku", caption: "x", imageUrl: null, mediaUrls: [], metadata: JSON.stringify({ entryId: "e1" }) };
    const prisma = fakePrisma({ entryItems: [item("Comando", "COMMAND", 4), item("Zaku A", "UNIT", 2), item("Zaku B", "UNIT", 4), item("Char", "PILOT", 3)] });
    const input = await wideCoverInput(prisma, post, post.title);
    expect(input.cards?.map((c) => c.name)).toEqual(["Zaku B", "Zaku A", "Char", "Comando"]);
  });

  it("o HTML escapa o título e desenha uma carta por entrada; sem carta, usa a arte do post", () => {
    const html = articleWideCoverHtml({ series: "Deck em destaque", title: "<b>Zaku</b>", cards: [card, card, card] });
    expect(html).toContain("&lt;b&gt;Zaku&lt;/b&gt;");
    expect(html.match(/class="card"/g)).toHaveLength(3);
    const semCarta = articleWideCoverHtml({ series: "Academia", title: "Regra", fallbackImage: "data:image/jpeg;base64,AAAA" });
    expect(semCarta).toContain('class="art" src="data:image/jpeg;base64,AAAA"');
    expect(articleWideCoverHtml({ series: "x", title: "y", fallbackImage: "http://inseguro/a.jpg" })).not.toContain("inseguro");
  });

  it("o artigo usa a capa larga e leva a arte única do post para a galeria", async () => {
    const prisma = fakePrisma({ card: { nameEn: card.name, imageUrl: card.imageUrl } });
    const post = { id: "p1", type: "PILOT_MANUAL", cardCode: "GD01-118", title: "Manual do Piloto: X", caption: "Texto", imageUrl: "/uploads/social/a.jpg", mediaUrls: [], metadata: null, articleId: "a1" };
    const renderCover = vi.fn(async () => true);
    await syncSocialArticle(prisma, post, new Date(), { renderCover });
    expect(renderCover).toHaveBeenCalledOnce();
    const data = (prisma.post.update.mock.calls[0] as unknown as [{ data: { coverImage: string; contentMd: string } }])[0].data;
    expect(data.coverImage).toMatch(/^\/uploads\/capas-site\/p1-\d+\.jpg$/);
    expect(data.contentMd).toContain("![Arte 1 de 1: Manual do Piloto: X](/uploads/social/a.jpg)");
  });

  it("se o navegador falhar, fica a arte do post como capa (como antes)", async () => {
    const prisma = fakePrisma();
    const post = { id: "p3", type: "ACADEMY", title: "Academia", caption: "Texto", imageUrl: "/uploads/social/a.jpg", mediaUrls: [], metadata: null, articleId: "a1" };
    await syncSocialArticle(prisma, post, new Date(), { renderCover: async () => false });
    const data = (prisma.post.update.mock.calls[0] as unknown as [{ data: { coverImage: string; contentMd: string } }])[0].data;
    expect(data.coverImage).toBe("/uploads/social/a.jpg");
    expect(data.contentMd).not.toContain("As artes do post");
  });

  it("capa trocada à mão no painel fica, sem desenhar outra", async () => {
    const prisma = fakePrisma();
    prisma.post.findUnique.mockResolvedValueOnce({ id: "a1", slug: "x", coverImage: "/uploads/minha-capa.jpg" } as never);
    const post = { id: "p4", type: "DECK_FEATURE", title: "Deck", caption: "Texto", imageUrl: "/uploads/social/a.jpg", mediaUrls: [], metadata: null, articleId: "a1" };
    const renderCover = vi.fn(async () => true);
    await syncSocialArticle(prisma, post, new Date(), { renderCover });
    expect(renderCover).not.toHaveBeenCalled();
    const data = (prisma.post.update.mock.calls[0] as unknown as [{ data: { coverImage: string } }])[0].data;
    expect(data.coverImage).toBe("/uploads/minha-capa.jpg");
  });
});
