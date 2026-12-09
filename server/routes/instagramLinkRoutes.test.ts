import { describe, expect, it } from "vitest";
import { instagramArticleTarget, instagramShortLink } from "./instagramLinkRoutes.ts";

describe("endereço curto do Instagram", () => {
  it("legenda leva o endereço curto, sem protocolo", () => {
    expect(instagramShortLink("https://anaheimhub.com/", "manual-do-piloto-gd01-001")).toBe("anaheimhub.com/ig/manual-do-piloto-gd01-001");
  });

  it("redireciona para o artigo com UTMs e a série como campanha", () => {
    const target = instagramArticleTarget("manual-do-piloto-gd01-001", ["instagram", "manual-do-piloto"]);
    const url = new URL(target, "https://anaheimhub.com");
    expect(url.pathname).toBe("/articles/manual-do-piloto-gd01-001");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      utm_source: "instagram",
      utm_medium: "social",
      utm_campaign: "manual-do-piloto",
      utm_content: "manual-do-piloto-gd01-001",
    });
  });

  it("artigo sem série usa a campanha 'post'", () => {
    expect(instagramArticleTarget("noticia", null)).toContain("utm_campaign=post");
  });
});
