/* Refaz, no padrão do artigo de rating e curva, os artigos do site do último Boletim do Meta e das últimas
 * Últimas notícias (resultados da semana): capa larga com arte de carta e seções com as artes no lugar.
 * Só mexe nos artigos (Post) e na metadata do post (artes desenhadas para o artigo). Imprime só contagens e endereços públicos. */
import "dotenv/config";
import { PrismaClient, SocialPostType } from "@prisma/client";
import { syncSocialArticle } from "../../server/services/socialArticle.ts";

const prisma = new PrismaClient();

async function main() {
  for (const type of [SocialPostType.META_INSIGHT, SocialPostType.TOURNAMENT_REPORT]) {
    const post = await prisma.socialMediaPost.findFirst({ where: { type, articleId: { not: null } }, orderBy: { createdAt: "desc" } });
    if (!post) {
      console.log(`${type}: nenhum post com artigo`);
      continue;
    }
    const result = await syncSocialArticle(prisma, post);
    const article = result ? await prisma.post.findUnique({ where: { id: result.id }, select: { slug: true, coverImage: true, contentMd: true } }) : null;
    if (!article) {
      console.log(`${type}: artigo não atualizado`);
      continue;
    }
    const images = (article.contentMd.match(/!\[[^\]]*\]\(/g) ?? []).length;
    const sections = (article.contentMd.match(/^## /gm) ?? []).length;
    console.log(`${type}: /articles/${article.slug} · capa ${article.coverImage} · ${sections} seções · ${images} artes`);
  }
}

main()
  .catch((err) => {
    console.error("falhou:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
