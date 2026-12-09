import { describe, expect, it } from "vitest";
import { readSocialSources, socialArticleMarkdown, socialArticleWanted } from "./socialArticle.ts";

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
