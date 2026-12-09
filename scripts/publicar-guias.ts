/* Publica os guias de content/guias/*.md como artigos (tipo GUIDE) — tarefa "guias-publicar" da Manutenção da VPS.
 * Pelo slug: cria o que falta e atualiza o texto e a capa do que já existe, mantendo a data de publicação e as curtidas.
 * Autor: o primeiro ADMIN (o mesmo dos posts automáticos).
 * Depois cria, para cada guia com arte de Instagram, o rascunho do post (4:5 + Story 9:16 com as artes prontas), que vai
 * para aprovação no painel e no Discord como os demais; guia que já tem rascunho fica como está. Nada vai ao ar sem
 * aprovação. `--sem-instagram` pula os rascunhos. Imprime só slug e status.
 *   npx tsx scripts/publicar-guias.ts [--sem-instagram] */
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PostStatus, PostType, PrismaClient, UserRole } from "@prisma/client";
import { parseGuide, type GuideFile } from "../server/services/guideContent.ts";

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
    const data = { title: g.title, excerpt: g.excerpt, contentMd: g.contentMd, tags: g.tags, postType: PostType.GUIDE, status: PostStatus.PUBLISHED, aiDraft: false, ...(g.art.cover ? { coverImage: g.art.cover } : {}) };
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
  if (!process.argv.includes("--sem-instagram")) await instagramDrafts(guides);
}

async function instagramDrafts(guides: GuideFile[]) {
  const { SocialPostType } = await import("@prisma/client");
  const { articleSlotKey, createSocialPostDraft, socialPublicAppUrl } = await import("../server/services/socialPublisherService.ts");
  const base = socialPublicAppUrl().replace(/\/+$/, "");
  // o rascunho baixa as artes do próprio site: sem elas no ar (deploy ainda não terminou), sairia com o slide montado
  const online = async (file: string | null) => !!file && (await fetch(`${base}${file}`, { method: "HEAD", signal: AbortSignal.timeout(10_000) }).then((r) => r.ok && (r.headers.get("content-type") || "").startsWith("image/"), () => false));
  for (const g of guides) {
    if (!g.art.instagram) continue;
    const post = await prisma.post.findUnique({ where: { slug: g.slug }, select: { id: true } });
    if (!post) continue;
    const slotKey = articleSlotKey(post.id);
    if (await prisma.socialMediaPost.findUnique({ where: { slotKey }, select: { id: true } })) {
      console.log(`${g.slug}: rascunho do Instagram já existe`);
      continue;
    }
    if (!(await online(g.art.instagram)) || (g.art.story && !(await online(g.art.story)))) {
      console.log(`${g.slug}: rascunho do Instagram NÃO criado (as artes ainda não estão no site; rode de novo depois do deploy)`);
      continue;
    }
    try {
      const draft = await createSocialPostDraft(prisma, { type: SocialPostType.ARTICLE, articleId: post.id, slotKey, articleArt: { feedUrl: g.art.instagram, storyUrl: g.art.story } });
      if (!draft.imageUrl) {
        // sem a imagem o rascunho não serve, e a chave do guia impediria tentar de novo
        await prisma.socialMediaPost.delete({ where: { id: draft.id } });
        console.log(`${g.slug}: rascunho do Instagram NÃO criado (a imagem não foi gerada; veja a tarefa social-navegador)`);
        continue;
      }
      const story = (JSON.parse(draft.metadata || "{}") as { storyVideoUrl?: string | null }).storyVideoUrl;
      console.log(`${g.slug}: rascunho do Instagram criado, aguardando aprovação (Story: ${story ? "sim" : "não"})`);
    } catch (error) {
      console.log(`${g.slug}: rascunho do Instagram falhou: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
    }
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
