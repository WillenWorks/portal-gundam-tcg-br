/* Publica os guias de content/guias/*.md como artigos (tipo GUIDE) — tarefa "guias-publicar" da Manutenção da VPS.
 * Pelo slug: cria o que falta e atualiza o texto do que já existe, mantendo a data de publicação e as curtidas.
 * Autor: o primeiro ADMIN (o mesmo dos posts automáticos). Imprime só slug e criado/atualizado.
 *   npx tsx scripts/publicar-guias.ts */
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PostStatus, PostType, PrismaClient, UserRole } from "@prisma/client";
import { parseGuide } from "../server/services/guideContent.ts";

const prisma = new PrismaClient();

async function main() {
  const dir = join(process.cwd(), "content/guias");
  const files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  const guides = files.map((f) => {
    try {
      return parseGuide(readFileSync(join(dir, f), "utf8"));
    } catch (error) {
      throw new Error(`${f}: ${error instanceof Error ? error.message : error}`);
    }
  });
  const admin = await prisma.user.findFirst({ where: { role: UserRole.ADMIN }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin) throw new Error("nenhum usuário ADMIN para ser o autor");

  for (const g of guides) {
    const data = { title: g.title, excerpt: g.excerpt, contentMd: g.contentMd, tags: g.tags, postType: PostType.GUIDE, status: PostStatus.PUBLISHED, aiDraft: false };
    const current = await prisma.post.findUnique({ where: { slug: g.slug }, select: { id: true, publishedAt: true } });
    if (current) {
      await prisma.post.update({ where: { id: current.id }, data: { ...data, publishedAt: current.publishedAt ?? new Date() } });
      console.log(`${g.slug}: atualizado`);
    } else {
      await prisma.post.create({ data: { ...data, slug: g.slug, authorId: admin.id, publishedAt: new Date() } });
      console.log(`${g.slug}: criado`);
    }
  }
  console.log(`${guides.length} guia(s) publicados`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
