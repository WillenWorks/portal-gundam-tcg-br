/* Todo post do Instagram também vai para o site, como artigo mais completo (/articles/<slug>).
 * O artigo nasce na aprovação do post: a legenda vira o texto (sem as hashtags), as artes do carrossel entram como
 * galeria, as fontes viram links e as "Dicas do instrutor" (Mesa do instrutor) entram em destaque.
 * Texto escrito por modelo sem nota do instrutor fica fora do Google (aiDraft; ver src/lib/seoRules.ts). */
import fs from "node:fs";
import path from "node:path";
import { PostStatus, PostType, SocialPostType, UserRole, type PrismaClient } from "@prisma/client";
import { ARTICLE_BYLINE } from "../../src/lib/articleByline.ts";
import type { RichArticle } from "./socialArticleRich.ts";
import type { WideCoverCard, WideCoverInput } from "./socialSlides.ts";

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

const SERIES_LABEL: Record<string, string> = {
  [SocialPostType.TOURNAMENT_REPORT]: "Últimas notícias",
  [SocialPostType.META_INSIGHT]: "Boletim do meta",
  [SocialPostType.TEST_REPORT]: "Relatório de teste",
  [SocialPostType.PILOT_MANUAL]: "Manual do Piloto",
  [SocialPostType.ACADEMY]: "Academia",
  [SocialPostType.SPOILER_ANALYSIS]: "Spoiler analisado",
  [SocialPostType.CARD_SPOTLIGHT]: "Carta da semana",
  [SocialPostType.DECK_FEATURE]: "Deck em destaque",
};

const SERIES_ACCENT: Record<string, string> = {
  [SocialPostType.PILOT_MANUAL]: "#38bdf8",
  [SocialPostType.DECK_FEATURE]: "#facc15",
  [SocialPostType.ACADEMY]: "#4ade80",
  [SocialPostType.SPOILER_ANALYSIS]: "#f87171",
  [SocialPostType.META_INSIGHT]: "#c084fc",
  [SocialPostType.TEST_REPORT]: "#fb923c",
};

export type SocialArticlePost = {
  id: string;
  type: string;
  cardCode?: string | null;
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
export function socialArticleMarkdown(post: SocialArticlePost, opts: { ownCover?: boolean } = {}): { title: string; excerpt: string; contentMd: string; coverImage: string | null } {
  const lines = post.caption.split("\n").filter((l) => !HASHTAG_LINE.test(l) && !/link na bio/i.test(l));
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const firstLine = text.split("\n").find((l) => l.trim()) ?? "";
  const title = (post.title || firstLine || "Anaheim Hub").slice(0, 140);
  const images = [...new Set([post.imageUrl, ...(post.mediaUrls ?? [])].filter((u): u is string => !!u && !/\.mp4$/i.test(u)))];
  const sources = readSocialSources(post.metadata);
  const parts = [text];
  // com capa larga própria, até a arte única do post entra na galeria (senão ela some do artigo)
  if (images.length > (opts.ownCover ? 0 : 1)) parts.push("## As artes do post", images.map((url, i) => `![Arte ${i + 1} de ${images.length}: ${title}](${url})`).join("\n\n"));
  if (sources.length) parts.push("## Fontes", sources.map((s) => `- [${s.label}](${s.url})`).join("\n"));
  parts.push(`*${ARTICLE_BYLINE}. Este artigo acompanha um post do nosso Instagram.*`);
  return { title, excerpt: firstLine.slice(0, 280), contentMd: parts.join("\n\n"), coverImage: images[0] ?? null };
}

/** Artigo em seções: o texto da legenda abre, o corpo rico segue e a assinatura fecha. */
export function richMarkdown(post: SocialArticlePost, rich: Pick<RichArticle, "body">): ReturnType<typeof socialArticleMarkdown> {
  const plain = socialArticleMarkdown(post);
  const intro = plain.contentMd.split("\n\n## ")[0].replace(/\n\n\*Equipe[^\n]*\*$/, "").trim();
  return { ...plain, contentMd: [intro, rich.body, `*${ARTICLE_BYLINE}. Este artigo acompanha um post do nosso Instagram.*`].join("\n\n") };
}

const defaultRich = async (prisma: PrismaClient, post: SocialArticlePost) => {
  const mod = await import("./socialArticleRich.ts");
  return mod.richArticleWanted(post.type) ? mod.richSocialArticle(prisma, post) : null;
};

async function uniqueSlug(prisma: PrismaClient, base: string): Promise<string> {
  for (let i = 0; i < 50; i += 1) {
    const slug = i ? `${base}-${i + 1}` : base;
    if (!(await prisma.post.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${Date.now()}`;
}

const slugBase = (title: string) =>
  title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "post";

// ---------- capa larga do artigo ----------

const readMeta = (metadata: string | null | undefined): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(metadata || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Cartas que o gerador gravou para a capa larga (`coverCards: [{name, imageUrl}]`). */
export function readCoverCards(metadata: string | null | undefined): WideCoverCard[] {
  const list = readMeta(metadata).coverCards;
  if (!Array.isArray(list)) return [];
  return list
    .filter((c): c is WideCoverCard => !!c && typeof (c as WideCoverCard).name === "string" && typeof (c as WideCoverCard).imageUrl === "string")
    .filter((c) => /^https:\/\//i.test(c.imageUrl))
    .slice(0, 4);
}

const CARD_TYPE_ORDER = ["UNIT", "PILOT", "COMMAND", "BASE", "RESOURCE"];

/**
 * Cartas da capa: as gravadas pelo gerador; nos posts de antes disso, as unidades mais repetidas da lista do Deck em
 * destaque (pela inscrição no torneio) ou a carta do post.
 */
async function coverCardsFor(prisma: PrismaClient, post: SocialArticlePost): Promise<WideCoverCard[]> {
  const saved = readCoverCards(post.metadata);
  if (saved.length) return saved;
  const meta = readMeta(post.metadata);
  if (post.type === SocialPostType.DECK_FEATURE && typeof meta.entryId === "string") {
    const entry = await prisma.tournamentEntry
      .findUnique({
        where: { id: meta.entryId },
        select: { deckSnapshot: { select: { items: { select: { quantity: true, card: { select: { nameEn: true, cardType: true, imageUrl: true } } } } } } },
      })
      .catch(() => null);
    const items = entry?.deckSnapshot?.items ?? [];
    const cards = items
      .filter((i) => i.card.imageUrl && /^https:\/\//i.test(i.card.imageUrl))
      .sort((a, b) => (CARD_TYPE_ORDER.indexOf(a.card.cardType) + 1 || 99) - (CARD_TYPE_ORDER.indexOf(b.card.cardType) + 1 || 99) || b.quantity - a.quantity)
      .slice(0, 4)
      .map((i) => ({ name: i.card.nameEn, imageUrl: i.card.imageUrl! }));
    if (cards.length) return cards;
  }
  if (post.cardCode) {
    const card = await prisma.card
      .findFirst({ where: { code: post.cardCode, imageUrl: { startsWith: "https://" } }, select: { nameEn: true, imageUrl: true } })
      .catch(() => null);
    if (card?.imageUrl) return [{ name: card.nameEn, imageUrl: card.imageUrl }];
  }
  return [];
}

const uploadRoot = () => path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || "public/uploads");

/** Arte do post (/uploads/...) como data URI: o navegador que desenha a capa não precisa buscar no site. */
function localImageDataUrl(url: string | null): string {
  if (!url) return "";
  if (/^https:\/\//i.test(url)) return url;
  const match = /^\/uploads\/([A-Za-z0-9/_.-]+\.(jpe?g|png|webp))$/i.exec(url);
  if (!match || match[1].includes("..")) return "";
  try {
    const bytes = fs.readFileSync(path.join(uploadRoot(), match[1]));
    const ext = match[2].toLowerCase();
    return `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${bytes.toString("base64")}`;
  } catch {
    return "";
  }
}

/** Dados da capa larga do artigo do post. Puro quanto ao desenho: o HTML sai de socialSlides.articleWideCoverHtml. */
export async function wideCoverInput(prisma: PrismaClient, post: SocialArticlePost, title: string, override?: CoverOverride): Promise<WideCoverInput> {
  const meta = readMeta(post.metadata);
  const cards = override?.cards.length ? override.cards : await coverCardsFor(prisma, post);
  // artigo rico (Boletim do Meta, Últimas notícias): nunca o slide do post dentro da capa
  const fallbackImage = cards.length || override ? null : localImageDataUrl(post.imageUrl);
  return {
    series: SERIES_LABEL[post.type] ?? "Anaheim Hub",
    title: override?.title ?? title.replace(/^(manual do piloto|deck em destaque|carta da semana)\s*[:·—-]\s*/i, ""),
    subtitle: override?.subtitle ?? (typeof meta.coverSubtitle === "string" ? meta.coverSubtitle : null),
    accent: SERIES_ACCENT[post.type],
    cards,
    fallbackImage,
  };
}

export type CoverOverride = { title: string; subtitle: string; cards: WideCoverCard[] };

export type RenderWideCover = (html: string, outputPath: string) => Promise<boolean>;

const defaultRenderWideCover: RenderWideCover = async (html, outputPath) => {
  const { renderSlides, WIDE_COVER_WIDTH, WIDE_COVER_HEIGHT } = await import("./socialSlides.ts");
  const [ok] = await renderSlides([html], [outputPath], { width: WIDE_COVER_WIDTH, height: WIDE_COVER_HEIGHT });
  return ok;
};

/** Desenha a capa 16:9 em /uploads/capas-site/. `null` se o navegador falhar (o artigo fica com a arte do post). */
export async function renderSocialArticleCover(
  prisma: PrismaClient,
  post: SocialArticlePost,
  title: string,
  render: RenderWideCover = defaultRenderWideCover,
  override?: CoverOverride,
): Promise<string | null> {
  try {
    const { articleWideCoverHtml } = await import("./socialSlides.ts");
    const html = articleWideCoverHtml(await wideCoverInput(prisma, post, title, override));
    const name = `${post.id.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40) || "post"}-${Date.now()}.jpg`;
    const dir = path.join(uploadRoot(), "capas-site");
    fs.mkdirSync(dir, { recursive: true });
    return (await render(html, path.join(dir, name))) ? `/uploads/capas-site/${name}` : null;
  } catch (err) {
    console.warn("[socialArticle] capa larga não foi desenhada:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Cria (ou atualiza) o artigo do site do post e devolve o slug. `null` para tipos sem artigo ou sem autor. */
export async function syncSocialArticle(
  prisma: PrismaClient,
  post: SocialArticlePost,
  now = new Date(),
  deps: { renderCover?: RenderWideCover; rich?: (post: SocialArticlePost) => Promise<RichArticle | null> } = {},
): Promise<{ id: string; slug: string } | null> {
  if (!socialArticleWanted(post.type)) return null;
  const plain = socialArticleMarkdown(post);
  // Boletim do Meta e Últimas notícias: artigo em seções, no padrão do artigo de rating e curva (socialArticleRich.ts)
  const rich = await (deps.rich ?? ((p: SocialArticlePost) => defaultRich(prisma, p)))(post).catch((err: unknown) => {
    console.warn("[socialArticle] artigo em seções não saiu (fica o simples):", err instanceof Error ? err.message : err);
    return null;
  });
  if (rich?.articleImages?.length) {
    const meta = readMeta(post.metadata);
    await prisma.socialMediaPost.update({ where: { id: post.id }, data: { metadata: JSON.stringify({ ...meta, articleImages: rich.articleImages, articleImagesLists: rich.articleImagesLists }) } }).catch(() => undefined);
  }
  const note = post.instructorText?.trim() || null;
  const existing = post.articleId ? await prisma.post.findUnique({ where: { id: post.articleId }, select: { id: true, slug: true, coverImage: true } }) : null;
  const author = existing ? null : await prisma.user.findFirst({ where: { role: UserRole.ADMIN }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!existing && !author) return null;
  // capa trocada à mão no painel de artigos (nem arte do post, nem capa larga gerada) fica como está
  const postImages = new Set([post.imageUrl, ...(post.mediaUrls ?? [])]);
  const manualCover = existing?.coverImage && !postImages.has(existing.coverImage) && !existing.coverImage.startsWith("/uploads/capas-site/") ? existing.coverImage : null;
  // capa larga (16:9) para a página e o destaque da home; o slide 4:5 continua na galeria "As artes do post"
  const wide = manualCover ? null : await renderSocialArticleCover(prisma, post, plain.title, deps.renderCover, rich?.cover);
  const draft = rich ? richMarkdown(post, rich) : wide || manualCover ? socialArticleMarkdown(post, { ownCover: true }) : plain;
  const data = { title: draft.title, excerpt: draft.excerpt, contentMd: draft.contentMd, coverImage: manualCover ?? wide ?? draft.coverImage, instructorNote: note, aiDraft: true };
  if (existing) {
    await prisma.post.update({ where: { id: existing.id }, data });
    return { id: existing.id, slug: existing.slug };
  }
  const created = await prisma.post.create({
    data: {
      ...data,
      authorId: author!.id,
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
