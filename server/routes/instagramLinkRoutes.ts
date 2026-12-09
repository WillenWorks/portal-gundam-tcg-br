/* Endereço curto dos posts do Instagram: anaheimhub.com/ig/<slug-do-artigo>.
 * A legenda do Instagram não tem link clicável, então quem chega digita o endereço: ele precisa ser curto e limpo.
 * O servidor redireciona para o artigo com as UTMs (utm_source=instagram), e o GA4 conta a visita como vinda do post.
 * 302 de propósito: a série (utm_campaign) sai das tags do artigo e pode mudar. */
import type { Express } from "express";
import type { PrismaClient } from "@prisma/client";

export const INSTAGRAM_SHORT_PREFIX = "/ig/";

const SLUG = /^[a-z0-9][a-z0-9-]{0,190}$/;

/** Para onde /ig/<slug> leva. `tags` são as do artigo; a série é a primeira tag que não é "instagram". */
export function instagramArticleTarget(slug: string, tags: string[] | null): string {
  const campaign = (tags ?? []).find((t) => t && t !== "instagram") ?? "post";
  const query = new URLSearchParams({ utm_source: "instagram", utm_medium: "social", utm_campaign: campaign, utm_content: slug });
  return `/articles/${slug}?${query.toString()}`;
}

/** Endereço que vai na legenda, sem https:// (ex.: anaheimhub.com/ig/manual-do-piloto-gd01-001). */
export const instagramShortLink = (publicAppUrl: string, slug: string) => `${publicAppUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}${INSTAGRAM_SHORT_PREFIX}${slug}`;

export function registerInstagramLinkRoutes(app: Express, prisma: PrismaClient) {
  app.get(`${INSTAGRAM_SHORT_PREFIX}:slug`, async (req, res) => {
    const slug = String(req.params.slug ?? "").trim().toLowerCase();
    if (!SLUG.test(slug)) return res.redirect(302, "/articles");
    const post = await prisma.post.findFirst({ where: { slug }, select: { tags: true } }).catch(() => null);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    return res.redirect(302, post ? instagramArticleTarget(slug, post.tags) : `/articles/${slug}`);
  });
}
