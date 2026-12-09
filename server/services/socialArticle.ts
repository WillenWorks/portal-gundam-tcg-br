/* Todo post do Instagram também vai para o site, como artigo mais completo (/articles/<slug>).
 * O artigo nasce na aprovação do post: a legenda vira o texto (sem as hashtags), as artes do carrossel entram como
 * galeria, as fontes viram links e as "Dicas do instrutor" (Mesa do instrutor) entram em destaque.
 * Texto escrito por modelo sem nota do instrutor fica fora do Google (aiDraft; ver src/lib/seoRules.ts). */
import { PostStatus, PostType, SocialPostType, UserRole, type PrismaClient } from "@prisma/client";
import { ARTICLE_BYLINE } from "../../src/lib/articleByline.ts";

/** Tipos que já têm o próprio artigo (ARTICLE nasce de um artigo; SPOILER_DIGEST publica o dele) ou não devem ter. */
const SKIP = new Set<string>([SocialPostType.ARTICLE, SocialPostType.SPOILER_DIGEST, SocialPostType.PRODUCT_AFFILIATE]);

const POST_TYPE: Record<string, PostType> = {
  [SocialPostType.TOURNAMENT_REPORT]: PostType.NEWS,
  [SocialPostType.META_INSIGHT]: PostType.NEWS,
  [SocialPostType.TEST_REPORT]: PostType.NEWS,
  [SocialPostType.PILOT_MANUAL]: PostType.GUIDE,
  [SocialPostType.ACADEMY]: PostType.GUIDE,
  [SocialPostType.SPOILER_ANALYSIS]: PostType.PREVIEW,
  [SocialPostType.CARD_SPOTLIGHT]: PostType.REVIEW,
  [SocialPostType.DECK_FEATURE]: PostType.REVIEW,
};

const SERIES_TAG: Record<string, string> = {
  [SocialPostType.TOURNAMENT_REPORT]: "ultimas-noticias",
  [SocialPostType.META_INSIGHT]: "boletim-do-meta",
  [SocialPostType.TEST_REPORT]: "relatorio-de-teste",
  [SocialPostType.PILOT_MANUAL]: "manual-do-piloto",
  [SocialPostType.ACADEMY]: "academia",
  [SocialPostType.SPOILER_ANALYSIS]: "spoiler",
  [SocialPostType.CARD_SPOTLIGHT]: "carta-da-semana",
  [SocialPostType.DECK_FEATURE]: "deck-em-destaque",
};

export type SocialArticlePost = {
  id: string;
  type: string;
  title: string | null;
  caption: string;
  imageUrl: string | null;
  mediaUrls: string[];
  metadata: string | null;
  instructorText?: string | null;
  articleId?: string | null;
};

export type SocialSource = { label: string; url: string };

/** Fontes que o gerador gravou na metadata do post (`sources: [{label, url}]`). */
export function readSocialSources(metadata: string | null | undefined): SocialSource[] {
  try {
    const parsed = JSON.parse(metadata || "{}") as { sources?: unknown };
    if (!Array.isArray(parsed.sources)) return [];
    return parsed.sources
      .filter((s): s is SocialSource => !!s && typeof (s as SocialSource).label === "string" && typeof (s as SocialSource).url === "string")
      .filter((s) => /^(https:\/\/|\/)/.test(s.url));
  } catch {
    return [];
  }
}

export const socialArticleWanted = (type: string) => !SKIP.has(type);

const HASHTAG_LINE = /^\s*#[\p{L}\p{N}_]+(?:\s+#[\p{L}\p{N}_]+)*\s*$/u;

/** Markdown do artigo a partir do post. Puro (testado). */
export function socialArticleMarkdown(post: SocialArticlePost): { title: string; excerpt: string; contentMd: string; coverImage: string | null } {
  const lines = post.caption.split("\n").filter((l) => !HASHTAG_LINE.test(l) && !/link na bio/i.test(l));
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const firstLine = text.split("\n").find((l) => l.trim()) ?? "";
  const title = (post.title || firstLine || "Anaheim Hub").slice(0, 140);
  const images = [...new Set([post.imageUrl, ...(post.mediaUrls ?? [])].filter((u): u is string => !!u && !/\.mp4$/i.test(u)))];
  const sources = readSocialSources(post.metadata);
  const parts = [text];
  if (images.length > 1) parts.push("## As artes do post", images.map((url, i) => `![Arte ${i + 1} de ${images.length}: ${title}](${url})`).join("\n\n"));
  if (sources.length) parts.push("## Fontes", sources.map((s) => `- [${s.label}](${s.url})`).join("\n"));
  parts.push(`*${ARTICLE_BYLINE}. Este artigo acompanha um post do nosso Instagram.*`);
  return { title, excerpt: firstLine.slice(0, 280), contentMd: parts.join("\n\n"), coverImage: images[0] ?? null };
}

async function uniqueSlug(prisma: PrismaClient, base: string): Promise<string> {
  for (let i = 0; i < 50; i += 1) {
    const slug = i ? `${base}-${i + 1}` : base;
    if (!(await prisma.post.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${Date.now()}`;
}

const slugBase = (title: string) =>
  title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "post";

/** Cria (ou atualiza) o artigo do site do post e devolve o slug. `null` para tipos sem artigo ou sem autor. */
export async function syncSocialArticle(prisma: PrismaClient, post: SocialArticlePost, now = new Date()): Promise<{ id: string; slug: string } | null> {
  if (!socialArticleWanted(post.type)) return null;
  const draft = socialArticleMarkdown(post);
  const note = post.instructorText?.trim() || null;
  const data = { title: draft.title, excerpt: draft.excerpt, contentMd: draft.contentMd, coverImage: draft.coverImage, instructorNote: note, aiDraft: true };
  if (post.articleId) {
    const existing = await prisma.post.findUnique({ where: { id: post.articleId }, select: { id: true, slug: true } });
    if (existing) {
      await prisma.post.update({ where: { id: existing.id }, data });
      return existing;
    }
  }
  const author = await prisma.user.findFirst({ where: { role: UserRole.ADMIN }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!author) return null;
  const created = await prisma.post.create({
    data: {
      ...data,
      authorId: author.id,
      slug: await uniqueSlug(prisma, slugBase(draft.title)),
      tags: ["instagram", SERIES_TAG[post.type] ?? "anaheim-hub"],
      postType: POST_TYPE[post.type] ?? PostType.NEWS,
      status: PostStatus.PUBLISHED,
      publishedAt: now,
    },
    select: { id: true, slug: true },
  });
  await prisma.socialMediaPost.update({ where: { id: post.id }, data: { articleId: created.id } });
  return created;
}
