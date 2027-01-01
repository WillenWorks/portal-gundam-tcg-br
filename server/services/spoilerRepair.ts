/* Conferência das prévias de spoiler que já estão no banco (roda uma vez a cada inicialização, idempotente):
 *  1. imagem do catálogo: troca o banner pela carta recortada e acerta a cor pela moldura;
 *  2. artigo: se a carta foi corrigida depois da publicação (cor, texto, números), o artigo acompanha. Artigo que
 *     alguém da equipe editou não é reescrito: só a linha da cor muda. */
import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { cardPath } from "../../src/lib/cardPath.ts";
import { articlePaths, publicContentChanged } from "../seoRefresh.ts";
import { analyzeSpoiler, loadSpoilerAnalysisContext, type SpoilerAnalysisContext } from "./spoilerAnalysis.ts";
import { isCardCrop, readSpoilerCardImage, saveCardCrop } from "./spoilerCardImage.ts";
import { normalizeSpoilerCard, type SpoilerCardData } from "./spoilerExtract.ts";
import { buildDigestMarkdown, colorPt, digestTitle, uploadRoot, writeTakes, type DigestCard } from "./spoilerService.ts";

export type SpoilerRepairDeps = { root?: string; context?: SpoilerAnalysisContext; writeTakes?: typeof writeTakes };

/** Imagem e cor das prévias. Devolve os códigos que mudaram. */
export async function repairPreviewImages(prisma: PrismaClient, root = uploadRoot()): Promise<string[]> {
  const prints = await prisma.card.findMany({
    where: { imageUrl: { startsWith: "/uploads/spoilers/" }, cardModel: { legalityStatus: "preview" } },
    select: { id: true, imageUrl: true, cardModelId: true, cardModel: { select: { code: true, color: true } } },
  });
  const changed: string[] = [];
  for (const print of prints) {
    if (!print.imageUrl || !print.cardModel || !print.cardModelId || isCardCrop(print.imageUrl)) continue;
    try {
      const image = await fs.promises.readFile(path.join(root, print.imageUrl.replace(/^\/uploads\//, "")));
      const { crop, color } = await readSpoilerCardImage(image);
      const newColor = color && color !== print.cardModel.color ? color : null;
      if (!crop && !newColor) continue;
      const url = crop ? await saveCardCrop(root, print.imageUrl, crop) : null;
      await prisma.$transaction([
        prisma.card.update({ where: { id: print.id }, data: { ...(url ? { imageUrl: url, imageLargeUrl: url } : {}), ...(newColor ? { color: newColor } : {}) } }),
        ...(newColor ? [prisma.cardModel.update({ where: { id: print.cardModelId }, data: { color: newColor } })] : []),
      ]);
      changed.push(print.cardModel.code);
    } catch (err) {
      console.warn(`[spoilers] ${print.cardModel.code}: imagem não conferida:`, err instanceof Error ? err.message : err);
    }
  }
  return changed;
}

const MODEL_FIELDS = ["nameEn", "color", "level", "cost", "ap", "hp", "pilotName", "traits", "linkText", "effectEn", "effectPt"] as const;
const pick = (data: SpoilerCardData) => JSON.stringify(MODEL_FIELDS.map((field) => data[field]));

/** Troca só a cor de uma carta no artigo (o texto em volta é da equipe). */
export function replaceArticleColor(markdown: string, title: string, color: string | null): string {
  const start = markdown.indexOf(`## ${title}\n`);
  if (start < 0) return markdown;
  const next = markdown.indexOf("\n## ", start + 3);
  const end = next < 0 ? markdown.length : next;
  return markdown.slice(0, start) + markdown.slice(start, end).replace(/(\*\*Cor:\*\* )[^·\n]+?( ·|\n)/, `$1${colorPt(color)}$2`) + markdown.slice(end);
}

const articleTitleOf = (data: SpoilerCardData) => (data.code ? `${data.nameEn} (${data.code})` : data.nameEn);

/** Abertura e "Primeira leitura" que já estão no artigo, para não reescrever o que continua valendo. */
export function previousTexts(markdown: string, title: string): { intro: string | null; take: string | null } {
  const firstCard = markdown.search(/^## /m);
  const intro = firstCard > 0 ? markdown.slice(0, firstCard).trim() || null : null;
  const start = markdown.indexOf(`## ${title}\n`);
  if (start < 0) return { intro, take: null };
  const next = markdown.indexOf("\n## ", start + 3);
  const section = markdown.slice(start, next < 0 ? markdown.length : next);
  return { intro, take: /### Primeira leitura\n\n([\s\S]*?)(?=\n\n(?:### |\*Ainda não|---)|$)/.exec(section)?.[1]?.trim() || null };
}

/** publicar grava o artigo na hora; qualquer gravação bem depois disso é edição de alguém */
const EDIT_GRACE_MS = 10 * 60_000;

/** Artigos cuja carta foi corrigida depois. Devolve os slugs atualizados. */
export async function syncSpoilerArticles(prisma: PrismaClient, deps: SpoilerRepairDeps = {}): Promise<string[]> {
  const digests = await prisma.spoilerDigest.findMany({
    where: { status: "PUBLISHED", articleId: { not: null } },
    orderBy: { publishedAt: "desc" },
    include: { captures: { where: { status: "DIGESTED" }, orderBy: { postedAt: "asc" } } },
  });
  const modelIds = [...new Set(digests.flatMap((d) => d.captures.map((c) => c.cardModelId)).filter((id): id is string => !!id))];
  if (!modelIds.length) return [];
  const models = new Map((await prisma.cardModel.findMany({ where: { id: { in: modelIds }, legalityStatus: "preview" } })).map((m) => [m.id, m]));
  const updated: string[] = [];
  const doneArticles = new Set<string>();
  let context = deps.context;
  for (const digest of digests) {
    // a versão em inglês atualiza o artigo da japonesa: só a proposta mais nova de cada artigo conta
    if (!digest.articleId || doneArticles.has(digest.articleId)) continue;
    doneArticles.add(digest.articleId);
    const seen = new Set<string>();
    const cards: Array<{ captureId: string; imageUrl: string; inCatalog: boolean; before: SpoilerCardData; after: SpoilerCardData; raw: Record<string, unknown> }> = [];
    for (const capture of digest.captures) {
      const raw = { isCard: true, ...(capture.extracted as Record<string, unknown>) };
      const before = normalizeSpoilerCard(raw);
      if (!before) continue;
      const key = before.code || before.nameEn.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const model = capture.cardModelId ? models.get(capture.cardModelId) : undefined;
      const fromModel = model ? Object.fromEntries(MODEL_FIELDS.map((field) => [field, model[field]])) : {};
      cards.push({ captureId: capture.id, imageUrl: capture.imageUrl, inCatalog: !!capture.cardModelId, before, after: normalizeSpoilerCard({ ...raw, ...fromModel }) ?? before, raw });
    }
    const outdated = cards.filter((c) => pick(c.before) !== pick(c.after));
    if (!outdated.length) continue;
    const article = await prisma.post.findUnique({ where: { id: digest.articleId }, select: { slug: true, contentMd: true, updatedAt: true, instructorNote: true, title: true } });
    if (!article) continue;

    const touched = !!article.instructorNote?.trim() || !digest.publishedAt || article.updatedAt.getTime() - digest.publishedAt.getTime() > EDIT_GRACE_MS;
    let data: { contentMd: string; title?: string };
    if (touched) {
      data = { contentMd: outdated.reduce((md, c) => replaceArticleColor(md, articleTitleOf(c.before), c.after.color), article.contentMd) };
    } else {
      context ??= await loadSpoilerAnalysisContext(prisma, new Date());
      const ctx = context;
      const digestCards: DigestCard[] = cards.map((c) => ({ data: c.after, imageUrl: c.imageUrl, inCatalog: c.inCatalog, analysis: analyzeSpoiler(c.after, ctx) }));
      // o texto da IA só é refeito para a carta cuja cor ou efeito mudou; no resto (bônus de Piloto, Link) o atual vale
      const reread = new Set(outdated.filter((c) => c.before.color !== c.after.color || c.before.effectEn !== c.after.effectEn).map((c) => c.captureId));
      const ai = reread.size ? await (deps.writeTakes ?? writeTakes)(digestCards, digest.setCode) : null;
      const before = cards.map((c) => previousTexts(article.contentMd, articleTitleOf(c.before)));
      digestCards.forEach((card, i) => {
        card.take = reread.has(cards[i].captureId) ? (ai?.takes.get(card.data.code || card.data.nameEn) ?? null) : before[i].take;
      });
      const sourceUrls = [...new Set(digest.captures.map((c) => c.sourceUrl).filter((u): u is string => !!u))];
      data = {
        contentMd: buildDigestMarkdown({ cards: digestCards, setCode: digest.setCode, intro: ai?.intro ?? before[0]?.intro, windowLabel: ctx.windowLabel, sourceUrls }),
        // o título com várias cartas leva o dia da revelação; só o de uma carta depende do nome
        ...(digestCards.length === 1 ? { title: digestTitle(digest.setCode, [digestCards[0].data], "") } : {}),
      };
    }
    await prisma.$transaction([
      prisma.post.update({ where: { id: digest.articleId }, data }),
      ...outdated.map((c) => {
        const { isCard: _isCard, ...raw } = c.raw;
        return prisma.spoilerCapture.update({ where: { id: c.captureId }, data: { extracted: { ...raw, ...c.after } } });
      }),
    ]);
    updated.push(article.slug);
  }
  return updated;
}

export async function repairSpoilers(prisma: PrismaClient, deps: SpoilerRepairDeps = {}): Promise<{ cards: string[]; articles: string[] }> {
  const cards = await repairPreviewImages(prisma, deps.root);
  const articles = await syncSpoilerArticles(prisma, deps);
  if (cards.length || articles.length) {
    console.log(`[spoilers] prévias conferidas: ${cards.length} carta(s) e ${articles.length} artigo(s) atualizados`);
    publicContentChanged([...cards.map((code) => cardPath({ code })), ...articles.flatMap((slug) => articlePaths(slug))]);
  }
  return { cards, articles };
}
