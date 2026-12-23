/* Post do Instagram do resumo de spoilers: capa + uma arte por carta (carrossel), um story por carta e a legenda
 * apontando para o artigo do dia. Chamado por createSocialPostDraft (tipo SPOILER_DIGEST). */
import { SocialPostType, type PrismaClient } from "@prisma/client";
import { escapeHtml, slideDocument, type ReelCardInput } from "./socialSlides.ts";
import { isFullyRevealed, normalizeSpoilerCard, type SpoilerCardData } from "./spoilerExtract.ts";
import { DIGEST_MAX_SLIDE_CARDS, DIGEST_MAX_STORIES, setCodeOf } from "./spoilerService.ts";
import {
  buildSocialCardHtml,
  cardDatabaseUrl,
  ensureArticleLink,
  generateCaptionWithMeta,
  SocialActionError,
  socialPublicAppUrl,
  withHashtags,
  type DraftContent,
  type GeneratedPostContent,
  type GeneratePostInput,
} from "./socialPublisherService.ts";

const CARD_TYPE_PT: Record<string, string> = { UNIT: "Unidade", PILOT: "Piloto", COMMAND: "Comando", BASE: "Base", RESOURCE: "Recurso" };

export function spoilerHashtags(setCode: string | null): string[] {
  return ["GundamSpoiler", ...(setCode ? [setCode] : ["GundamTCG"]), "GundamCardGame", "GundamCardGameBR", "AnaheimHub"];
}

const absolute = (url: string, base: string) => (/^https?:\/\//.test(url) ? url : `${base.replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}`);

/** Segundo slide quando o dia tem uma carta só: a imagem já está na capa, então este traz o texto em
 *  português, os números e os traits (o carrossel precisa de 2 imagens e não deve repetir a mesma arte). */
export function spoilerTextSlideHtml(card: SpoilerCardData, pager: string): string {
  const stat = (label: string, value: number | null) => (value == null ? "" : `<div class="stat"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`);
  const stats = [stat("Custo", card.cost), stat("Nível", card.level), stat("AP", card.ap), stat("HP", card.hp)].join("");
  const effect = card.effectPt || card.effectEn;
  return slideDocument({
    badge: "SPOILER DO DIA • EM PORTUGUÊS",
    accent: "#f59e0b",
    pager,
    cta: "Análise completa no site: link na bio",
    css: `
  .meta { font-family: monospace; font-size: 24px; color: #f59e0b; font-weight: 800; letter-spacing: .06em; }
  h1 { font-size: 64px; font-weight: 900; line-height: 1.04; text-transform: uppercase; margin: 10px 0 26px; }
  .stats { display: flex; gap: 14px; margin-bottom: 26px; }
  .stat { flex: 1; background: rgba(15,23,42,.85); border: 1px solid rgba(255,255,255,.12); border-radius: 10px; padding: 14px 18px; }
  .stat span { display: block; font-size: 15px; font-weight: 800; text-transform: uppercase; color: #94a3b8; }
  .stat b { font-size: 40px; }
  .effect { max-height: 620px; overflow: hidden; background: rgba(15,23,42,.85); border-left: 6px solid #f59e0b; border-radius: 6px; padding: 26px 30px; font-size: 30px; line-height: 1.5; color: #e2e8f0; }
  .effect small { display: block; font-size: 15px; font-weight: 800; text-transform: uppercase; color: #f59e0b; margin-bottom: 10px; }
  .traits { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
  .traits span { border: 1px solid rgba(245,158,11,.6); color: #fcd34d; border-radius: 999px; padding: 6px 16px; font-size: 20px; font-weight: 700; }
  .more { margin-top: 22px; font-size: 22px; color: #94a3b8; }
  main { display: flex; flex-direction: column; justify-content: center; flex: 1; min-height: 0; }`,
    body: `<main>
  <div class="meta">${escapeHtml([card.code, CARD_TYPE_PT[card.cardType] ?? card.cardType, card.rarity].filter(Boolean).join(" • "))}</div>
  <h1>${escapeHtml(card.nameEn)}</h1>
  ${stats ? `<div class="stats">${stats}</div>` : ""}
  ${effect ? `<div class="effect"><small>${card.effectPt ? "Texto em português" : "Texto da carta"}</small>${escapeHtml(effect)}</div>` : ""}
  ${card.traits.length ? `<div class="traits">${card.traits.map((t) => `<span>${escapeHtml(t)}</span>`).join("")}</div>` : ""}
  <p class="more">No artigo: cartas com os mesmos traits, sinergias e arquétipos em que ela pode entrar.</p>
</main>`,
  });
}

/** Capa do carrossel: "Spoiler do dia", a lista das cartas e a imagem delas. */
export function spoilerCoverHtml(opts: { setCode: string | null; dayLabel: string; cards: SpoilerCardData[]; extra: number; imageUrls?: string[] }): string {
  const rows = opts.cards
    .map((c) => `<li><span class="code">${escapeHtml(c.code || "—")}</span><span class="name">${escapeHtml(c.nameEn)}</span><span class="type">${escapeHtml(CARD_TYPE_PT[c.cardType] ?? c.cardType)}</span></li>`)
    .join("");
  const total = opts.cards.length + opts.extra;
  const pics = (opts.imageUrls ?? []).filter((u) => /^https?:\/\//.test(u)).slice(0, 3);
  return slideDocument({
    badge: `SPOILERS${opts.setCode ? ` • ${opts.setCode}` : ""}`,
    accent: "#f59e0b",
    cta: "Arraste para ver as cartas →",
    css: `
  h1 { font-size: 72px; font-weight: 900; line-height: 1.02; text-transform: uppercase; }
  .sub { font-size: 26px; color: #94a3b8; margin: 18px 0 30px; }
  ul { list-style: none; display: flex; flex-direction: column; gap: 12px; }
  li { display: flex; gap: 18px; align-items: baseline; background: rgba(15,23,42,.8); border-left: 4px solid #f59e0b; padding: 14px 18px; border-radius: 4px; }
  .code { font-family: monospace; font-size: 20px; color: #f59e0b; font-weight: 800; min-width: 130px; }
  .name { font-size: 26px; font-weight: 800; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .type { font-size: 16px; color: #94a3b8; text-transform: uppercase; }
  .pics { flex: 1; min-height: 0; display: flex; gap: 16px; align-items: center; justify-content: center; margin-top: 30px; }
  .pics img { flex: 1 1 0; min-width: 0; max-height: 100%; object-fit: contain; border-radius: 12px; border: 2px solid rgba(255,255,255,.14); box-shadow: 0 25px 50px -12px rgba(0,0,0,.8); }`,
    body: `<h1>Spoiler do dia</h1>
  <p class="sub">${total} ${total === 1 ? "carta revelada" : "cartas reveladas"} em ${escapeHtml(opts.dayLabel)} · análise completa no site</p>
  <ul>${rows}</ul>${opts.extra ? `<p class="sub">+ ${opts.extra} no artigo</p>` : ""}${pics.length ? `<div class="pics">${pics.map((u) => `<img src="${escapeHtml(u)}" alt="" />`).join("")}</div>` : ""}`,
  });
}

function captionTemplate(cards: SpoilerCardData[], setCode: string | null, link: string, tags: string[]): GeneratedPostContent {
  const hook = `🚨 Spoiler do dia${setCode ? ` de ${setCode}` : ""}: ${cards.length === 1 ? cards[0].nameEn : `${cards.length} cartas reveladas`}!`;
  const list = cards.map((c) => `• ${c.nameEn}${c.code ? ` (${c.code})` : ""} — ${CARD_TYPE_PT[c.cardType] ?? c.cardType}`).join("\n");
  return {
    title: hook.replace(/^🚨\s*/, "").slice(0, 140),
    hook,
    strategy: list,
    cta: "Análise de cada carta no site (link na bio).",
    hashtags: tags,
    fullCaption: `${hook}\n\n${list}\n\nNo artigo: texto em português, cartas com os mesmos traits, sinergias e arquétipos em que cada uma pode entrar.\n📖 ${link} (link na bio)\n\nQual delas você mais quer jogar?\n\n${tags.map((t) => `#${t}`).join(" ")}`,
  };
}

/** Rascunho do post do resumo (o artigo já existe, em revisão; sai junto com o ✅). */
export async function draftSpoilerDigest(prisma: PrismaClient, input: GeneratePostInput): Promise<DraftContent> {
  if (!input.spoilerDigestId) throw new SocialActionError("Resumo de spoilers não informado.", 400);
  const digest = await prisma.spoilerDigest.findUnique({ where: { id: input.spoilerDigestId }, include: { captures: { where: { status: "DIGESTED" }, orderBy: { postedAt: "asc" } } } });
  if (!digest?.articleId) throw new SocialActionError("Resumo de spoilers sem artigo.", 404);
  const draftArticle = await prisma.post.findUnique({ where: { id: digest.articleId }, select: { slug: true, title: true } });
  if (!draftArticle) throw new SocialActionError("Artigo do resumo não encontrado.", 404);
  // versão nova de carta já publicada: o post aponta para o artigo que já existe (ele é atualizado ao aprovar)
  const updated = digest.updatesArticleId ? await prisma.post.findUnique({ where: { id: digest.updatesArticleId }, select: { slug: true, title: true } }) : null;
  const article = updated ?? draftArticle;

  const base = input.publicAppUrl || socialPublicAppUrl();
  const host = base.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const link = `${host}/articles/${article.slug}`;
  const seen = new Set<string>();
  const cards = digest.captures
    .map((c) => ({ data: normalizeSpoilerCard({ isCard: true, ...(c.extracted as Record<string, unknown>) }), imageUrl: c.imageUrl, inCatalog: Boolean(c.cardModelId) }))
    .filter((c): c is { data: SpoilerCardData; imageUrl: string; inCatalog: boolean } => {
      if (!c.data) return false;
      const key = c.data.code || c.data.nameEn.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!cards.length) throw new SocialActionError("Resumo de spoilers sem cartas.", 404);

  const setCode = digest.setCode ?? setCodeOf(cards[0].data.code);
  const tags = spoilerHashtags(setCode);
  const dayLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(digest.captures[digest.captures.length - 1]?.postedAt ?? new Date());
  const slideCards = cards.slice(0, DIGEST_MAX_SLIDE_CARDS);
  const total = slideCards.length + 1;
  const cardUrl = (c: (typeof cards)[number]) => (c.inCatalog && c.data.code ? cardDatabaseUrl(c.data.code, base) : link);

  const single = slideCards.length === 1 && cards.length === 1;
  const slides = [
    spoilerCoverHtml({
      setCode, dayLabel, cards: slideCards.map((c) => c.data), extra: cards.length - slideCards.length,
      imageUrls: slideCards.flatMap((c) => (c.imageUrl ? [absolute(c.imageUrl, base)] : [])),
    }),
    ...(single ? [spoilerTextSlideHtml(slideCards[0].data, "2/2")] : slideCards.map((c, i) =>
      buildSocialCardHtml(
        {
          code: c.data.code || "PRÉVIA",
          name: c.data.nameEn,
          color: (c.data.color || "blue").toLowerCase(),
          type: c.data.cardType,
          ap: c.data.ap ?? undefined,
          hp: c.data.hp ?? undefined,
          cost: c.data.cost ?? undefined,
          level: c.data.level ?? undefined,
          text: c.data.effectPt || c.data.effectEn || "",
          imageUrl: c.imageUrl ? absolute(c.imageUrl, base) : undefined,
          rarity: c.data.rarity ?? undefined,
          isSpoiler: true,
          badgeText: "SPOILER DO DIA",
          cardUrl: cardUrl(c),
          ctaText: "Análise completa no site: link na bio",
        },
        `${i + 2}/${total}`,
      ),
    )),
  ];
  const altTexts = [
    `Spoilers${setCode ? ` de ${setCode}` : ""} do Gundam Card Game revelados em ${dayLabel}: ${slideCards.map((c) => c.data.nameEn).join(", ")} — Anaheim Hub`,
    ...(single ? [`Texto em português de ${slideCards[0].data.nameEn}${slideCards[0].data.code ? ` (${slideCards[0].data.code})` : ""}, spoiler do Gundam Card Game — Anaheim Hub`] : []),
    ...(single ? [] : slideCards).map((c) => `Spoiler de Gundam Card Game: ${c.data.nameEn}${c.data.code ? ` (${c.data.code})` : ""}, ${CARD_TYPE_PT[c.data.cardType] ?? c.data.cardType} — texto em português no Anaheim Hub`),
  ];
  const storyCards: ReelCardInput[] = cards.slice(0, DIGEST_MAX_STORIES).map((c) => ({
    code: c.data.code || "PRÉVIA",
    name: c.data.nameEn,
    color: (c.data.color || "blue").toLowerCase(),
    typeLabel: CARD_TYPE_PT[c.data.cardType] ?? c.data.cardType,
    rarity: c.data.rarity || "GCG",
    cost: c.data.cost,
    level: c.data.level,
    ap: c.data.ap,
    hp: c.data.hp,
    imageUrl: c.imageUrl ? absolute(c.imageUrl, base) : null,
    isSpoiler: true,
    cardUrl: cardUrl(c),
    storyTitle: "SPOILER DO DIA",
  }));

  const translatedCards = cards.filter((c) => c.data.translated);
  const facts = cards.map((c) => ({ nome: c.data.nameEn, codigo: c.data.code, tipo: CARD_TYPE_PT[c.data.cardType], cor: c.data.color, nivel: c.data.level, custo: c.data.cost, ap: c.data.ap, hp: c.data.hp, traits: c.data.traits, efeito: c.data.effectPt || c.data.effectEn }));
  const prompt = `Você escreve os posts do Instagram do Anaheim Hub (anaheimhub.com), portal brasileiro feito por fãs do Gundam Card Game (Bandai). O portal não é oficial nem ligado à Bandai.
Saíram spoilers oficiais${setCode ? ` de ${setCode}` : ""} (${dayLabel}). O post é um carrossel com uma capa e uma arte por carta; o artigo do site tem a análise completa.${translatedCards.length ? "\nA carta foi revelada em japonês: os textos abaixo são tradução não oficial. Diga isso numa frase curta e que a versão em inglês pode mudar a redação." : ""}${updated ? "\nÉ a versão em inglês de carta que já postamos em japonês: diga que saiu o texto oficial em inglês." : ""}
Cartas: ${JSON.stringify(facts)}
Estrutura: gancho de 1 linha; uma linha por carta com nome, código e o que ela faz em poucas palavras; convite para ler a análise no artigo ${link} (link na bio); pergunta para os comentários; no final, exatamente estas 5 hashtags: ${tags.map((t) => `#${t}`).join(" ")}.
Regras: português do Brasil; não traduza nomes de cartas, personagens nem palavras-chave do jogo; use SOMENTE os dados acima, sem inventar números nem previsão de metagame; não fale em nome da Bandai; no máximo 1.800 caracteres; a primeira linha cabe em 125 caracteres.
Responda APENAS com JSON válido:
{"title": "...", "hook": "...", "strategy": "...", "cta": "...", "hashtags": ["..."], "fullCaption": "..."}`;
  const { content, meta } = await generateCaptionWithMeta(prompt, captionTemplate(cards.map((c) => c.data), setCode, link, tags), input.apiKeyGemini);

  const failed = await prisma.spoilerCapture.findMany({ where: { status: "FAILED", createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } }, select: { imageUrl: true, error: true } });
  const notice = [
    translatedCards.length
      ? `🇯🇵 ${translatedCards.length === cards.length ? "Imagem em japonês" : `${translatedCards.length} carta(s) em japonês`}: nome, efeito, traits e Link em inglês e português são tradução da IA. Se preferir, descarte e espere a versão em inglês — ela gera uma proposta nova.`
      : null,
    updated
      ? `♻️ Versão nova de carta já publicada: aprovar atualiza o artigo "${updated.title}" (mesmo link) e os dados da carta no catálogo.`
      : `📰 Artigo "${draftArticle.title}" sai junto ao aprovar · ${base.replace(/\/+$/, "")}/admin#articles`,
    `🃏 ${cards.filter((c) => c.inCatalog).length} carta(s) entram no catálogo como prévia · 📱 ${storyCards.length} story(s)`,
    cards.some((c) => !isFullyRevealed(c.data)) ? `⏳ ${cards.filter((c) => !isFullyRevealed(c.data)).length} carta(s) sem revelação completa: só no artigo e no post, fora da galeria e do simulador` : null,
    failed.length ? `⚠️ ${failed.length} imagem(ns) não lida(s) nas últimas 24 h: ${failed.slice(0, 3).map((f) => (f.imageUrl ? absolute(f.imageUrl, base) : f.error)).join(" · ")}` : null,
  ].filter(Boolean).join("\n");

  return {
    type: SocialPostType.SPOILER_DIGEST,
    content: { ...content, hashtags: tags, fullCaption: ensureArticleLink(withHashtags(content.fullCaption, tags), link) },
    cardCode: slideCards[0].data.code ?? undefined,
    fileStem: `spoilers-${(setCode || "gcg").toLowerCase()}`,
    slides,
    altTexts,
    storyCards,
    metadata: { spoilerDigestId: digest.id, digestArticleId: digest.articleId, digestArticleSlug: article.slug, digestLanguage: digest.language, isSpoiler: true, altTexts, ...meta },
    notice,
  };
}
