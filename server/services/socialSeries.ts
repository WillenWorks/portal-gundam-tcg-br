/* Geradores das séries do Instagram que não existiam antes:
 *   Manual do Piloto (PILOT_MANUAL)      carta mais usada nos torneios + espaço para as dicas do instrutor
 *   Academia (ACADEMY)                   uma regra/ruling explicada, com a fonte
 *   Spoiler analisado (SPOILER_ANALYSIS) carta revelada + previsões da comunidade (Relatório de Piloto, n ≥ 5)
 *   Boletim do Meta (META_INSIGHT)       participação dos arquétipos no Brasil, 28 dias contra os 28 anteriores
 *   Relatório de Teste (TEST_REPORT)     números das partidas do simulador (Zero System)
 *
 * Cada gerador grava em metadata `facts` (os dados que a IA e a Mesa do instrutor podem citar) e `sources` (links
 * permitidos). Sem material suficiente, lança NoMaterialError e a agenda usa o formato reserva do dia.
 * Os de análise (Manual, Academia, spoiler) não opinam: a análise é a do instrutor, escrita na Mesa. */
import { SocialPostType, type PrismaClient } from "@prisma/client";
import type { VedaIndex } from "../vedaCore.ts";
import { filterTournaments } from "../vedaCore.ts";
import { rankTournamentCards, type TournamentCardUsage } from "./socialContent.ts";
import { academySlideHtml, pieSlideHtml, specTableSlideHtml, terminalSlideHtml, type PieSlice } from "./seriesSlides.ts";
import {
  buildSocialCardHtml,
  CAPTION_RULES,
  CARD_TYPE_PT,
  cardDatabaseUrl,
  generateCaptionWithMeta,
  pickCardForPost,
  SOCIAL_INTRO,
  socialPublicAppUrl,
  withHashtags,
  type DraftContent,
  type GeneratedPostContent,
  type GeneratePostInput,
  type SocialCard,
} from "./socialPublisherService.ts";
import { cardPath } from "../../src/lib/cardPath.ts";

export class NoMaterialError extends Error {}

const DAY_MS = 24 * 3600_000;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

type Source = { label: string; url: string };

async function recentMetadata(prisma: PrismaClient, type: SocialPostType, days: number, now: Date): Promise<Array<{ cardCode: string | null; meta: Record<string, unknown> }>> {
  const rows = await prisma.socialMediaPost
    .findMany({ where: { type, createdAt: { gte: new Date(now.getTime() - days * DAY_MS) }, status: { not: "REJECTED" } }, select: { cardCode: true, metadata: true } })
    .catch(() => [] as Array<{ cardCode: string | null; metadata: string | null }>);
  return rows.map((r) => {
    let meta: Record<string, unknown> = {};
    try {
      meta = JSON.parse(r.metadata || "{}");
    } catch {
      /* ignora */
    }
    return { cardCode: r.cardCode, meta };
  });
}

function captionPrompt(kind: string, data: unknown, structure: string, hashtags: string[], customTopic?: string): string {
  return `${SOCIAL_INTRO}

Post da série "${kind}". Dados (use só estes):
${JSON.stringify(data, null, 1)}
${customTopic ? `Pedido do editor: "${customTopic.slice(0, 300)}"` : ""}

Estrutura: ${structure}
Hashtags do post: ${hashtags.map((h) => `#${h}`).join(" ")}
${CAPTION_RULES}`;
}

function template(title: string, lines: string[], hashtags: string[]): GeneratedPostContent {
  const caption = lines.filter(Boolean).join("\n\n");
  return { title, hook: lines[0] ?? title, strategy: "", cta: lines[lines.length - 1] ?? "", hashtags, fullCaption: withHashtags(caption, hashtags) };
}

async function caption(input: GeneratePostInput, prompt: string, fallback: GeneratedPostContent) {
  const { content, meta } = await generateCaptionWithMeta(prompt, fallback, input.apiKeyGemini, undefined, input.customTopic);
  return { content: { ...content, hashtags: fallback.hashtags, fullCaption: withHashtags(content.fullCaption, fallback.hashtags) }, meta };
}

async function index(prisma: PrismaClient, deps: { index?: VedaIndex }): Promise<VedaIndex> {
  return deps.index ?? (await (await import("../vedaService.ts")).getVedaIndex(prisma));
}

// ---------- Manual do Piloto ----------

const PILOT_HASHTAGS = ["ManualDoPiloto", "GundamCardGame", "GundamBrasil", "TCGBrasil", "AnaheimHub"];
export const PILOT_MANUAL_NO_REPEAT_DAYS = 120;
export const PILOT_MANUAL_MIN_DECKS = 5;

/** Carta da vez: a mais usada nas listas recentes que não teve Manual nos últimos 120 dias. */
export function pickPilotManualCard(rank: TournamentCardUsage[], recentCodes: string[]): TournamentCardUsage | null {
  const recent = new Set(recentCodes.map((c) => c.toUpperCase()));
  return rank.find((u) => u.decks >= PILOT_MANUAL_MIN_DECKS && !recent.has(u.code.toUpperCase())) ?? null;
}

export function pilotManualFacts(card: SocialCard, usage: TournamentCardUsage): string[] {
  return [
    `Carta: ${card.name} (${card.code}), ${CARD_TYPE_PT[card.type] ?? card.type}, custo ${card.cost ?? "—"}, nível ${card.level ?? "—"}, ${card.ap ?? "—"} AP / ${card.hp ?? "—"} HP`,
    `Listas com a carta nos últimos 60 dias: ${usage.decks} de ${usage.totalDecks} (${pct(usage.decks / Math.max(1, usage.totalDecks))})`,
    `Torneios: ${usage.tournaments}; títulos: ${usage.wins}; listas no top 25%: ${usage.topDecks}`,
    `Cópias por lista (média): ${usage.avgCopies}`,
    usage.archetypes.length ? `Arquétipos onde mais aparece: ${usage.archetypes.join(", ")}` : "",
    card.text ? `Texto da carta: ${card.text}` : "",
  ].filter(Boolean);
}

export async function draftPilotManual(prisma: PrismaClient, input: GeneratePostInput = {}, deps: { index?: VedaIndex; now?: Date; community?: PredictionReader } = {}): Promise<DraftContent> {
  const now = deps.now ?? input.scheduledFor ?? new Date();
  const rank = rankTournamentCards(await index(prisma, deps), now);
  const recent = (await recentMetadata(prisma, SocialPostType.PILOT_MANUAL, PILOT_MANUAL_NO_REPEAT_DAYS, now)).map((r) => r.cardCode).filter((c): c is string => !!c);
  const usage = input.cardCode ? rank.find((u) => u.code.toUpperCase() === input.cardCode!.toUpperCase()) ?? null : pickPilotManualCard(rank, recent);
  if (!usage) throw new NoMaterialError("Nenhuma carta com listas suficientes para o Manual do Piloto.");
  const card = await pickCardForPost(prisma, usage.code, Math.random, { tournamentRank: rank });
  const base = input.publicAppUrl || socialPublicAppUrl();
  const community = await (deps.community ?? defaultReviewReader)(prisma, card.code);
  const facts = [...pilotManualFacts(card, usage), ...(community ? [`Relatório de Piloto da comunidade (${community.n} respostas):`, ...community.lines] : [])];
  const sources: Source[] = [{ label: `${card.name} (${card.code})`, url: cardPath({ code: card.code }) }];
  const title = `Manual do Piloto: ${card.name}`;
  const share = pct(usage.decks / Math.max(1, usage.totalDecks));
  const fallback = template(
    title,
    [
      `📘 MANUAL DO PILOTO: ${card.name} (${card.code})`,
      `Está em ${share} das listas dos torneios dos últimos 60 dias, com ${usage.avgCopies} cópias em média${usage.archetypes.length ? `, principalmente em ${usage.archetypes.join(", ")}` : ""}.`,
      "No carrossel: a ficha da carta, onde ela aparece e as dicas do nosso instrutor de como jogar com ela.",
      `Você joga com ela? Conta nos comentários em que turno você baixa. Ficha completa: ${cardDatabaseUrl(card.code, base)}`,
    ],
    PILOT_HASHTAGS,
  );
  const prompt = captionPrompt(
    "Manual do Piloto",
    { carta: card.name, codigo: card.code, dados: facts },
    "gancho com o nome da carta; o que os números mostram (sem opinar sobre como jogar: as dicas são do instrutor, no carrossel); convite para comentar; endereço da carta no Anaheim Hub.",
    PILOT_HASHTAGS,
    input.customTopic,
  );
  const { content, meta } = await caption(input, prompt, fallback);
  return {
    type: SocialPostType.PILOT_MANUAL,
    content,
    cardCode: card.code,
    fileStem: `manual-${card.code}`,
    slides: [
      buildSocialCardHtml({ ...card, badgeText: "MANUAL DO PILOTO", ctaText: "Dicas do instrutor no próximo slide", cardUrl: cardDatabaseUrl(card.code, base) }),
      specTableSlideHtml({
        badge: "MANUAL DO PILOTO",
        section: "Seção 2 · Ficha de uso",
        title: card.name,
        subtitle: "Listas dos torneios registrados, últimos 60 dias",
        head: ["Dado", "Valor"],
        rows: [
          ["Listas com a carta", `${usage.decks} de ${usage.totalDecks}`],
          ["Participação", share],
          ["Cópias por lista", String(usage.avgCopies)],
          ["Torneios", String(usage.tournaments)],
          ["Títulos", String(usage.wins)],
          ["Listas no top 25%", String(usage.topDecks)],
        ],
        note: usage.archetypes.length ? `Mais comum em: ${usage.archetypes.join(", ")}` : undefined,
      }),
    ],
    altTexts: [`Manual do Piloto: ${card.name} (${card.code}) no Gundam Card Game — Anaheim Hub`, `Ficha de uso da carta ${card.name} nos torneios — Anaheim Hub`],
    metadata: {
      facts,
      sources,
      usage,
      community,
      // capa larga do artigo do site (socialArticle.ts)
      coverCards: card.imageUrl ? [{ name: card.name, imageUrl: card.imageUrl }] : [],
      coverSubtitle: `Em ${share} das listas dos torneios · ${String(usage.avgCopies).replace(".", ",")} cópias por lista`,
      ...meta,
    },
  };
}

// ---------- Academia ----------

const ACADEMY_HASHTAGS = ["RegrasGundam", "GundamCardGame", "GundamBrasil", "TCGBrasil", "AnaheimHub"];
export const ACADEMY_NO_REPEAT_DAYS = 365;

type RulingRow = { id: string; title: string; questionPt: string | null; answerPt: string | null; examplePlayPt: string | null; relatedKeyword: string | null; cardModel: { code: string; nameEn: string } | null };

export async function draftAcademy(prisma: PrismaClient, input: GeneratePostInput = {}, deps: { now?: Date; random?: () => number } = {}): Promise<DraftContent> {
  const now = deps.now ?? input.scheduledFor ?? new Date();
  const used = (await recentMetadata(prisma, SocialPostType.ACADEMY, ACADEMY_NO_REPEAT_DAYS, now)).map((r) => r.meta.rulingId).filter((v): v is string => typeof v === "string");
  const where = { isActive: true, deletedAt: null, questionPt: { not: null }, answerPt: { not: null }, ...(used.length ? { id: { notIn: used } } : {}) };
  const total = await prisma.ruling.count({ where });
  if (!total) throw new NoMaterialError("Nenhuma regra traduzida que ainda não virou Academia.");
  const ruling = (await prisma.ruling.findFirst({
    where,
    orderBy: { id: "asc" },
    skip: Math.floor((deps.random ?? Math.random)() * total),
    select: { id: true, title: true, questionPt: true, answerPt: true, examplePlayPt: true, relatedKeyword: true, cardModel: { select: { code: true, nameEn: true } } },
  })) as RulingRow | null;
  if (!ruling?.questionPt || !ruling.answerPt) throw new NoMaterialError("Regra sem pergunta ou resposta.");
  const sources: Source[] = [{ label: ruling.title, url: `/rules/${ruling.id}` }];
  if (ruling.cardModel) sources.push({ label: `${ruling.cardModel.nameEn} (${ruling.cardModel.code})`, url: cardPath({ code: ruling.cardModel.code }) });
  const facts = [`Regra: ${ruling.title}`, `Pergunta: ${ruling.questionPt}`, `Resposta: ${ruling.answerPt}`, ruling.examplePlayPt ? `Exemplo: ${ruling.examplePlayPt}` : "", ruling.relatedKeyword ? `Palavra-chave: ${ruling.relatedKeyword}` : ""].filter(Boolean);
  const title = `Academia: ${ruling.title}`;
  const fallback = template(
    title,
    [`🎓 ACADEMIA: ${ruling.title}`, ruling.questionPt, `Resposta no carrossel, com as dicas do nosso instrutor. Fonte e regra completa em anaheimhub.com/rules.`, "Você já errou essa na mesa? Conta nos comentários."],
    ACADEMY_HASHTAGS,
  );
  const prompt = captionPrompt(
    "Academia (regras do jogo)",
    { regra: ruling.title, pergunta: ruling.questionPt, resposta: ruling.answerPt, exemplo: ruling.examplePlayPt, palavraChave: ruling.relatedKeyword },
    "gancho com a dúvida em forma de pergunta; a resposta curta, fiel ao texto da resposta (sem acrescentar regra); convite para comentar; a regra completa está no Anaheim Hub.",
    ACADEMY_HASHTAGS,
    input.customTopic,
  );
  const { content, meta } = await caption(input, prompt, fallback);
  const slides = [
    academySlideHtml({ section: "Academia · Pergunta", title: ruling.title, question: ruling.questionPt, pager: ruling.examplePlayPt ? "1/3" : "1/2" }),
    academySlideHtml({ section: "Academia · Resposta", title: ruling.title, question: ruling.questionPt, answer: ruling.answerPt, pager: ruling.examplePlayPt ? "2/3" : "2/2" }),
  ];
  if (ruling.examplePlayPt) slides.push(academySlideHtml({ section: "Academia · Exemplo", title: "Na mesa", question: ruling.examplePlayPt, pager: "3/3" }));
  return {
    type: SocialPostType.ACADEMY,
    content,
    cardCode: ruling.cardModel?.code,
    fileStem: `academia-${ruling.id}`,
    slides,
    altTexts: slides.map((_, i) => `Academia Anaheim Hub, regra de Gundam Card Game: ${ruling.title} (${i + 1}/${slides.length})`),
    metadata: { facts, sources, rulingId: ruling.id, ...meta },
  };
}

// ---------- Spoiler analisado ----------

const SPOILER_HASHTAGS = ["SpoilerGundam", "GundamCardGame", "GundamBrasil", "TCGBrasil", "AnaheimHub"];

export type PredictionSummary = { n: number; lines: string[] };
export type PredictionReader = (prisma: PrismaClient, cardCode: string) => Promise<PredictionSummary | null>;

/** Previsões da comunidade (Relatório de Piloto, modo previsão). Ligado em server/services/pilotReports.ts. */
export const defaultPredictionReader: PredictionReader = async (prisma, cardCode) =>
  (await import("./pilotReports.ts")).predictionSummaryForCard(prisma, cardCode).catch(() => null);

/** Avaliação da comunidade na temporada (Relatório de Piloto, modo avaliação), para o Manual do Piloto. */
export const defaultReviewReader: PredictionReader = async (prisma, cardCode) =>
  (await import("./pilotReports.ts")).reviewSummaryForCard(prisma, cardCode).catch(() => null);

export async function draftSpoilerAnalysis(
  prisma: PrismaClient,
  input: GeneratePostInput = {},
  deps: { now?: Date; predictions?: PredictionReader } = {},
): Promise<DraftContent> {
  const now = deps.now ?? input.scheduledFor ?? new Date();
  const analyzed = new Set((await recentMetadata(prisma, SocialPostType.SPOILER_ANALYSIS, 365, now)).map((r) => r.cardCode?.toUpperCase()).filter(Boolean));
  let code = input.cardCode?.toUpperCase();
  if (!code) {
    const digests = await prisma.spoilerDigest.findMany({ where: { status: "PUBLISHED", publishedAt: { gte: new Date(now.getTime() - 21 * DAY_MS) } }, orderBy: { publishedAt: "desc" }, select: { cardCodes: true }, take: 30 });
    for (const d of digests) {
      for (const c of d.cardCodes) {
        if (analyzed.has(c.toUpperCase())) continue;
        if (await prisma.card.findFirst({ where: { code: c, deletedAt: null }, select: { id: true } })) {
          code = c.toUpperCase();
          break;
        }
      }
      if (code) break;
    }
  }
  if (!code) throw new NoMaterialError("Nenhum spoiler recente (21 dias) ainda sem análise.");
  const card = await pickCardForPost(prisma, code, Math.random, { spoiler: true });
  const predictions = await (deps.predictions ?? defaultPredictionReader)(prisma, card.code);
  const base = input.publicAppUrl || socialPublicAppUrl();
  const facts = [
    `Carta: ${card.name} (${card.code}), ${CARD_TYPE_PT[card.type] ?? card.type}, custo ${card.cost ?? "—"}, nível ${card.level ?? "—"}, ${card.ap ?? "—"} AP / ${card.hp ?? "—"} HP`,
    card.text ? `Texto da carta: ${card.text}` : "",
    ...(predictions ? [`Previsões da comunidade (${predictions.n} respostas):`, ...predictions.lines] : []),
  ].filter(Boolean);
  const sources: Source[] = [{ label: `${card.name} (${card.code})`, url: cardPath({ code: card.code }) }];
  const title = `Spoiler analisado: ${card.name}`;
  const fallback = template(
    title,
    [
      `🔎 SPOILER ANALISADO: ${card.name} (${card.code})`,
      predictions ? `A comunidade já deu o palpite (${predictions.n} respostas): ${predictions.lines.slice(0, 2).join("; ")}.` : "Ainda dá tempo de deixar o seu palpite no site: em qual deck ela entra e como muda o meta?",
      "No carrossel: a carta, o que a comunidade prevê e as dicas do nosso instrutor.",
      `Palpite na página da carta: ${cardDatabaseUrl(card.code, base)}`,
    ],
    SPOILER_HASHTAGS,
  );
  const prompt = captionPrompt(
    "Spoiler analisado",
    { carta: card.name, codigo: card.code, dados: facts },
    "gancho com o nome da carta; o que a carta faz (só o texto dela); o que a comunidade prevê, se houver; convite para deixar o palpite na página da carta no Anaheim Hub. Não opine sobre a força da carta.",
    SPOILER_HASHTAGS,
    input.customTopic,
  );
  const { content, meta } = await caption(input, prompt, fallback);
  const slides = [buildSocialCardHtml({ ...card, isSpoiler: true, badgeText: "SPOILER ANALISADO", ctaText: "Deixe o seu palpite na página da carta", cardUrl: cardDatabaseUrl(card.code, base) })];
  if (predictions) {
    slides.push(
      specTableSlideHtml({
        badge: "SPOILER ANALISADO",
        section: "A comunidade diz",
        title: card.name,
        subtitle: `${predictions.n} palpites no Relatório de Piloto`,
        head: ["Previsão", ""],
        rows: predictions.lines.slice(0, 6).map((l) => [l, ""]),
        note: "Palpites de quem joga, antes do lançamento. Depois comparamos com o que aconteceu.",
      }),
    );
  }
  return {
    type: SocialPostType.SPOILER_ANALYSIS,
    content,
    cardCode: card.code,
    fileStem: `spoiler-analise-${card.code}`,
    slides,
    altTexts: slides.map((_, i) => `Spoiler analisado de Gundam Card Game: ${card.name} (${card.code}) — Anaheim Hub (${i + 1}/${slides.length})`),
    metadata: { facts, sources, predictions, isSpoiler: true, ...meta },
  };
}

// ---------- Boletim do Meta ----------

const META_HASHTAGS = ["MetaGundam", "GundamCardGame", "GundamBrasil", "TCGBrasil", "AnaheimHub"];
export const META_WINDOW_DAYS = 28;
export const META_MIN_LISTS = 20;

export type MetaShare = { name: string; slug: string; lists: number; share: number; previousShare: number | null };

/** Participação dos arquétipos (inscrições com arquétipo informado) no Brasil, janela atual e a anterior. */
export function metaShares(ix: VedaIndex, now: Date, windowDays = META_WINDOW_DAYS): { lists: number; previousLists: number; shares: MetaShare[]; from: string; to: string } {
  const to = isoDay(now);
  const from = isoDay(new Date(now.getTime() - windowDays * DAY_MS));
  const prevFrom = isoDay(new Date(now.getTime() - 2 * windowDays * DAY_MS));
  const count = (f: string, t: string) => {
    const map = new Map<string, { name: string; slug: string; lists: number }>();
    let total = 0;
    for (const e of ix.entriesFor(filterTournaments(ix, { country: "brasil", from: f, to: t }))) {
      const a = ix.archetypeOf(e);
      if (!a) continue;
      total += 1;
      const cur = map.get(a.slug) ?? { name: a.name, slug: a.slug, lists: 0 };
      cur.lists += 1;
      map.set(a.slug, cur);
    }
    return { map, total };
  };
  const cur = count(from, to);
  const prev = count(prevFrom, from);
  const shares = [...cur.map.values()]
    .sort((a, b) => b.lists - a.lists || a.name.localeCompare(b.name))
    .map((a) => ({ ...a, share: a.lists / Math.max(1, cur.total), previousShare: prev.total ? (prev.map.get(a.slug)?.lists ?? 0) / prev.total : null }));
  return { lists: cur.total, previousLists: prev.total, shares, from, to };
}

export function metaPie(shares: MetaShare[], top = 6): PieSlice[] {
  const head = shares.slice(0, top).map((s) => ({ label: s.name, share: s.share }));
  const rest = shares.slice(top).reduce((sum, s) => sum + s.share, 0);
  return rest > 0.004 ? [...head, { label: "Outros", share: rest, color: "#475569" }] : head;
}

/** Top 6 + "Outros" (o resto), o bastante para as tabelas e a pizza do artigo. */
export function metaSnapshotOf(m: { from: string; to: string; lists: number; previousLists: number; shares: MetaShare[] }) {
  const top = m.shares.slice(0, 6);
  const rest = m.shares.slice(6);
  const other = rest.length ? [{ name: "Outros", slug: "outros", lists: rest.reduce((n, s) => n + s.lists, 0), share: rest.reduce((n, s) => n + s.share, 0), previousShare: null }] : [];
  return { from: m.from, to: m.to, lists: m.lists, previousLists: m.previousLists, shares: [...top, ...other] };
}

export const metaDelta = (s: MetaShare) => (s.previousShare == null ? null : Math.round((s.share - s.previousShare) * 100));

/** Os 2 slides do Boletim (pizza + subiu/caiu): o carrossel e as artes do artigo do site (o post pode sair como Reel). */
export function metaBulletinSlides(m: { lists: number; shares: MetaShare[] }): string[] {
  const top = m.shares.slice(0, 6);
  return [
    pieSlideHtml({ badge: "BOLETIM DO META", section: "Seção 1 · Participação", title: "Quem está no meta", subtitle: `${m.lists} listas · Brasil · últimos ${META_WINDOW_DAYS} dias`, slices: metaPie(m.shares), pager: "1/2", cta: "Meta completo em anaheimhub.com/metagame/regional" }),
    specTableSlideHtml({
      badge: "BOLETIM DO META",
      section: "Seção 2 · Variação",
      title: "Subiu ou caiu",
      subtitle: `Pontos percentuais contra os ${META_WINDOW_DAYS} dias anteriores`,
      head: ["Arquétipo", "Agora", "Variação"],
      rows: top.map((s) => {
        const d = metaDelta(s);
        return [s.name, pct(s.share), d == null ? "novo" : { text: `${d >= 0 ? "+" : ""}${d}`, tone: d > 0 ? "up" : d < 0 ? "down" : undefined }];
      }),
      pager: "2/2",
      cta: "Meta completo em anaheimhub.com/metagame/regional",
    }),
  ];
}

export async function draftMetaBulletin(prisma: PrismaClient, input: GeneratePostInput = {}, deps: { index?: VedaIndex; now?: Date } = {}): Promise<DraftContent> {
  const now = deps.now ?? input.scheduledFor ?? new Date();
  const m = metaShares(await index(prisma, deps), now);
  if (m.lists < META_MIN_LISTS) throw new NoMaterialError(`Só ${m.lists} listas com arquétipo nos últimos ${META_WINDOW_DAYS} dias.`);
  const top = m.shares.slice(0, 6);
  const delta = metaDelta;
  const facts = [
    `Período: ${m.from} a ${m.to} (Brasil), ${m.lists} listas com arquétipo; período anterior: ${m.previousLists} listas`,
    ...top.map((s) => `${s.name}: ${pct(s.share)} das listas (${s.lists})${delta(s) != null ? `, ${delta(s)! >= 0 ? "+" : ""}${delta(s)} pontos contra o período anterior` : ""}`),
  ];
  const sources: Source[] = [{ label: "Metagame regional", url: "/metagame/regional" }, ...top.map((s) => ({ label: s.name, url: `/arquetipos/${s.slug}` }))];
  const title = "Boletim do Meta";
  const fallback = template(
    title,
    [
      `📊 BOLETIM DO META: ${top[0].name} lidera com ${pct(top[0].share)} das listas`,
      top.map((s) => `• ${s.name}: ${pct(s.share)}`).join("\n"),
      `Base: ${m.lists} listas de torneios do Brasil nos últimos ${META_WINDOW_DAYS} dias.`,
      "Qual desses você enfrenta mais? Meta completo em anaheimhub.com/metagame/regional",
    ],
    META_HASHTAGS,
  );
  const prompt = captionPrompt("Boletim do Meta", { periodo: `${m.from} a ${m.to}`, dados: facts }, "gancho com o arquétipo líder e a participação; os 3 a 5 primeiros com a variação; uma pergunta para os comentários; convite para o meta completo no Anaheim Hub.", META_HASHTAGS, input.customTopic);
  const { content, meta } = await caption(input, prompt, fallback);
  return {
    type: SocialPostType.META_INSIGHT,
    content,
    fileStem: `meta-${m.to}`,
    slides: metaBulletinSlides(m),
    altTexts: [`Boletim do Meta de Gundam Card Game no Brasil: participação dos arquétipos (${m.from} a ${m.to}) — Anaheim Hub`, "Arquétipos que subiram e caíram no meta brasileiro — Anaheim Hub"],
    // vira Reel de dados (barras animadas); sem ffmpeg/navegador, sai o carrossel acima
    dataReel: {
      badge: "BOLETIM DO META",
      title: "Quem está no meta",
      subtitle: `${m.lists} listas · Brasil · últimos ${META_WINDOW_DAYS} dias`,
      bars: top.map((s) => {
        const d = delta(s);
        return {
          label: s.name,
          value: s.share,
          display: pct(s.share),
          delta: d == null ? { text: "novo" } : { text: `${d >= 0 ? "+" : ""}${d} pts`, tone: d > 0 ? ("up" as const) : d < 0 ? ("down" as const) : undefined },
        };
      }),
      footnote: `Variação em pontos contra os ${META_WINDOW_DAYS} dias anteriores. Base: listas com arquétipo informado.`,
      cta: "Meta completo no site",
      url: "anaheimhub.com/metagame/regional",
    },
    // números congelados no dia do post: o artigo do site usa os mesmos da legenda, mesmo com listas registradas depois
    metadata: { facts, sources, from: m.from, to: m.to, lists: m.lists, metaSnapshot: metaSnapshotOf(m), ...meta },
  };
}

// ---------- Relatório de Teste (Zero System) ----------

const TEST_HASHTAGS = ["ZeroSystem", "GundamCardGame", "GundamBrasil", "TCGBrasil", "AnaheimHub"];
export const TEST_REPORT_MIN_MATCHES = 30;
export const TEST_REPORT_MIN_DECK_MATCHES = 10;
export const TEST_REPORT_MIN_CARD_PLAYS = 15;

const isCustomDeck = (key: string) => /^custom/i.test(key) || key === "Lista própria";

/** "preset:zeon-aggro" / "Custom-A" → "Zeon Aggro" / "Lista própria". */
export function deckKeyLabel(key: string): string {
  if (isCustomDeck(key)) return "Lista própria";
  if (/\s/.test(key)) return key; // nome de arquétipo já vem pronto
  const clean = key.replace(/^[a-z]+:/i, "").replace(/[-_]+/g, " ").trim();
  return clean.replace(/\b\w/g, (c) => c.toUpperCase()) || key;
}

type SimStats = Awaited<ReturnType<typeof import("../../src/modules/simulator/server/matchStats.ts").computeSimulatorMetaStats>>;
type SimCards = Awaited<ReturnType<typeof import("../../src/modules/simulator/server/matchStats.ts").computeSimulatorCardStats>>;

export async function draftTestReport(
  prisma: PrismaClient,
  input: GeneratePostInput = {},
  deps: { now?: Date; stats?: SimStats; cards?: SimCards; cardName?: (code: string) => string } = {},
): Promise<DraftContent> {
  const now = deps.now ?? input.scheduledFor ?? new Date();
  const sim = await import("../../src/modules/simulator/server/matchStats.ts");
  const stats = deps.stats ?? (await sim.computeSimulatorMetaStats(prisma, { since: new Date(now.getTime() - 7 * DAY_MS), minTurns: 3 }));
  if (stats.totalMatches < TEST_REPORT_MIN_MATCHES) throw new NoMaterialError(`Só ${stats.totalMatches} partidas no simulador nos últimos 7 dias.`);
  const cards = deps.cards ?? (await sim.computeSimulatorCardStats(prisma, 1000));
  const { getCardDefByCode } = await import("../../src/modules/simulator/content/allCardDefs.ts");
  const nameOf = deps.cardName ?? ((code: string) => getCardDefByCode(code)?.nameEn || code);
  const decks = stats.deckPerformance.filter((d) => d.matches >= TEST_REPORT_MIN_DECK_MATCHES && !isCustomDeck(d.deckKey)).sort((a, b) => b.winrate - a.winrate).slice(0, 6);
  const topCards = cards.cards.filter((c) => c.timesPlayed >= TEST_REPORT_MIN_CARD_PLAYS).sort((a, b) => b.playWinrate - a.playWinrate).slice(0, 6);
  // com poucas partidas em que se sabe quem começou, o número não diz nada: fica de fora
  const first = stats.firstPlayerWinrate !== null && stats.firstPlayerMatches >= TEST_REPORT_MIN_MATCHES ? pct(stats.firstPlayerWinrate) : null;
  const facts = [
    `Partidas no simulador (últimos 7 dias, 3+ turnos): ${stats.totalMatches}`,
    first ? `Vitória de quem começa: ${first}` : "",
    `Turnos por partida (média): ${stats.avgTurns}`,
    ...decks.map((d) => `Deck ${deckKeyLabel(d.deckKey)}: ${pct(d.winrate)} de vitória em ${d.matches} partidas`),
    ...topCards.map((c) => `Carta ${nameOf(c.cardCode)} (${c.cardCode}): ${pct(c.playWinrate)} de vitória quando jogada, ${c.timesPlayed} vezes`),
  ].filter(Boolean);
  const sources: Source[] = [{ label: "Simulador", url: "/simulador" }, ...topCards.map((c) => ({ label: `${nameOf(c.cardCode)} (${c.cardCode})`, url: cardPath({ code: c.cardCode }) }))];
  const title = "Relatório de Teste · Zero System";
  const fallback = template(
    title,
    [
      `🧪 ZERO SYSTEM: ${stats.totalMatches} partidas no simulador nesta semana`,
      `${first ? `Quem começa venceu ${first} das vezes; as` : "As"} partidas duraram ${stats.avgTurns} turnos em média.`,
      decks.length ? `Melhores decks da semana:\n${decks.slice(0, 3).map((d) => `• ${deckKeyLabel(d.deckKey)}: ${pct(d.winrate)} (${d.matches} partidas)`).join("\n")}` : "",
      "São partidas do nosso simulador (jogadores e bots), não de torneio. Teste o seu deck em anaheimhub.com/simulador",
    ],
    TEST_HASHTAGS,
  );
  const prompt = captionPrompt(
    "Relatório de Teste (Zero System, partidas do simulador do Anaheim Hub)",
    { dados: facts },
    "gancho com o número de partidas; 2 a 4 destaques dos dados; deixe claro que são partidas do simulador (jogadores e bots), não de torneio; convite para testar o deck no simulador do Anaheim Hub.",
    TEST_HASHTAGS,
    input.customTopic,
  );
  const { content, meta } = await caption(input, prompt, fallback);
  const total = 1 + (decks.length ? 1 : 0) + (topCards.length ? 1 : 0);
  const slides = [
    terminalSlideHtml({
      badge: "ZERO SYSTEM",
      title: "Relatório de Teste",
      command: "zero --relatorio --dias 7",
      kpis: [
        { value: String(stats.totalMatches), label: "partidas" },
        ...(first ? [{ value: first, label: "vitória de quem começa" }] : []),
        { value: String(stats.avgTurns), label: "turnos (média)" },
      ],
      warn: "partidas do simulador (jogadores e bots), não de torneio",
      pager: `1/${total}`,
    }),
  ];
  if (decks.length) {
    slides.push(
      terminalSlideHtml({
        badge: "ZERO SYSTEM",
        title: "Decks com mais vitórias",
        command: `zero --decks --min ${TEST_REPORT_MIN_DECK_MATCHES}`,
        head: ["deck", "vitória", "partidas"],
        rows: decks.map((d) => [deckKeyLabel(d.deckKey), pct(d.winrate), String(d.matches)]),
        pager: `${slides.length + 1}/${total}`,
      }),
    );
  }
  if (topCards.length) {
    slides.push(
      terminalSlideHtml({
        badge: "ZERO SYSTEM",
        title: "Cartas que mais vencem",
        command: `zero --cartas --min ${TEST_REPORT_MIN_CARD_PLAYS}`,
        head: ["carta", "vitória", "jogadas"],
        rows: topCards.map((c) => [nameOf(c.cardCode), pct(c.playWinrate), String(c.timesPlayed)]),
        warn: "vitória da partida em que a carta foi jogada",
        pager: `${slides.length + 1}/${total}`,
      }),
    );
  }
  return {
    type: SocialPostType.TEST_REPORT,
    content,
    fileStem: `zero-${isoDay(now)}`,
    slides,
    altTexts: slides.map((_, i) => `Zero System, relatório de teste das partidas do simulador do Anaheim Hub (${i + 1}/${slides.length})`),
    metadata: { facts, sources, totalMatches: stats.totalMatches, ...meta },
  };
}

// ---------- Últimas Notícias: pizza dos decks da semana ----------

/** Fatias dos decks mais jogados da semana (até 5) + "Outros". */
export function weeklyDeckSlices(mostPlayed: Array<{ archetype: { name: string }; share: number }>): PieSlice[] {
  const head = mostPlayed.slice(0, 5).map((p) => ({ label: p.archetype.name, share: p.share }));
  const rest = 1 - head.reduce((s, x) => s + x.share, 0);
  return rest > 0.004 ? [...head, { label: "Outros", share: rest, color: "#475569" }] : head;
}

/** Gerador de cada série (usado por socialPublisherService.buildDraft). */
export const SERIES_DRAFTERS: Partial<Record<SocialPostType, (prisma: PrismaClient, input: GeneratePostInput) => Promise<DraftContent>>> = {
  [SocialPostType.PILOT_MANUAL]: draftPilotManual,
  [SocialPostType.ACADEMY]: draftAcademy,
  [SocialPostType.SPOILER_ANALYSIS]: draftSpoilerAnalysis,
  [SocialPostType.META_INSIGHT]: draftMetaBulletin,
  [SocialPostType.TEST_REPORT]: draftTestReport,
};
