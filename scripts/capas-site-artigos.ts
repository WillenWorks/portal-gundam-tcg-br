/* Troca a capa dos artigos do site que nasceram de um post do Instagram (séries semanais) pela capa larga 16:9 —
 * tarefa "capas-site" da Manutenção da VPS. Antes a capa era o primeiro slide 4:5 do carrossel, alto demais na
 * página aberta e no destaque da home.
 * Só mexe no artigo cuja capa ainda é uma arte do próprio post (capa trocada à mão fica como está) e põe a arte na
 * galeria "As artes do post" quando ela não estava lá (post de uma imagem só). Imprime só tipo, slug e status.
 *   npx tsx scripts/capas-site-artigos.ts [--aplicar]   (sem --aplicar: só lista o que mudaria) */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { renderSocialArticleCover, socialArticleWanted } from "../server/services/socialArticle.ts";

const prisma = new PrismaClient();
const APLICAR = process.argv.includes("--aplicar");

/** Galeria com a arte única do post, antes da assinatura final (o artigo de uma imagem só não tinha galeria). */
function withGallery(contentMd: string, images: string[], title: string): string {
  if (!images.length || contentMd.includes("## As artes do post")) return contentMd;
  const gallery = `## As artes do post\n\n${images.map((url, i) => `![Arte ${i + 1} de ${images.length}: ${title}](${url})`).join("\n\n")}`;
  const byline = contentMd.lastIndexOf("\n\n*");
  return byline >= 0 ? `${contentMd.slice(0, byline)}\n\n${gallery}${contentMd.slice(byline)}` : `${contentMd}\n\n${gallery}`;
}

async function main() {
  const posts = await prisma.socialMediaPost.findMany({
    where: { articleId: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { id: true, type: true, title: true, caption: true, cardCode: true, imageUrl: true, mediaUrls: true, metadata: true, articleId: true },
  });
  let changed = 0;
  let kept = 0;
  let failed = 0;
  for (const post of posts) {
    if (!socialArticleWanted(post.type)) continue;
    const article = await prisma.post.findUnique({ where: { id: post.articleId! }, select: { id: true, slug: true, title: true, coverImage: true, contentMd: true } });
    if (!article) continue;
    const images = [...new Set([post.imageUrl, ...(post.mediaUrls ?? [])].filter((u): u is string => !!u && !/\.mp4$/i.test(u)))];
    if (article.coverImage?.startsWith("/uploads/capas-site/")) {
      kept += 1;
      continue;
    }
    if (article.coverImage && !images.includes(article.coverImage)) {
      console.log(`- ${post.type} · ${article.slug}: capa trocada à mão, fica como está`);
      kept += 1;
      continue;
    }
    if (!APLICAR) {
      console.log(`- ${post.type} · ${article.slug}: ganharia capa larga`);
      changed += 1;
      continue;
    }
    const cover = await renderSocialArticleCover(prisma, post, article.title);
    if (!cover) {
      console.log(`- ${post.type} · ${article.slug}: a capa não foi desenhada (navegador?)`);
      failed += 1;
      continue;
    }
    await prisma.post.update({ where: { id: article.id }, data: { coverImage: cover, contentMd: withGallery(article.contentMd, images, article.title) } });
    console.log(`- ${post.type} · ${article.slug}: capa larga aplicada`);
    changed += 1;
  }
  console.log(`\n${APLICAR ? "trocadas" : "a trocar"}: ${changed} · já ok ou manuais: ${kept}${failed ? ` · falharam: ${failed}` : ""}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
