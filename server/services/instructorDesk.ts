/* Mesa do instrutor: posts de análise (Manual do Piloto, Academia, spoiler analisado) só saem com as "Dicas de
 * jogadas" escritas por uma pessoa da equipe, aprovadas no site (/admin/mesa), nunca pelo botão do Discord.
 *
 * A IA só complementa: corrige, organiza e liga termos a fontes da lista do post. Não inventa jogada, carta nem
 * número. Duas travas no servidor, além do pedido no prompt:
 *  - número que não está no texto do instrutor nem nos dados do post bloqueia a aprovação;
 *  - link que não está nas fontes do post nem no texto do instrutor bloqueia a aprovação.
 * O admin vê as duas versões lado a lado e escolhe (ou edita) a que vai ao ar. */
import { SocialPostStatus, SocialPostType, type PrismaClient } from "@prisma/client";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { readSocialSources, type SocialSource } from "./socialArticle.ts";

/** Tipos que precisam das dicas do instrutor para sair. */
export const INSTRUCTOR_TYPES: ReadonlySet<string> = new Set([SocialPostType.PILOT_MANUAL, SocialPostType.ACADEMY, SocialPostType.SPOILER_ANALYSIS]);
export const needsInstructor = (type: string) => INSTRUCTOR_TYPES.has(type);

/** Posts só de dados: saem sozinhos no horário se ninguém recusar (aprovação silenciosa; SOCIAL_SILENT_APPROVAL=false desliga). */
export const SILENT_APPROVAL_TYPES: ReadonlySet<string> = new Set([
  SocialPostType.TOURNAMENT_REPORT,
  SocialPostType.DECK_FEATURE,
  SocialPostType.CARD_SPOTLIGHT,
  SocialPostType.META_INSIGHT,
  SocialPostType.TEST_REPORT,
]);
export const silentApprovalEnabled = (env: NodeJS.ProcessEnv = process.env) => env.SOCIAL_SILENT_APPROVAL !== "false";

export const INSTRUCTOR_TEXT_MAX = 8000;

// ---------- travas (puras) ----------

const CARD_CODE = /\b[A-Z]{1,4}\d{0,3}-\d{1,4}(?:_[A-Z0-9]{1,6})?\b/gi;
const URL_RE = /https?:\/\/[^\s)\]>]+/gi;

function normalizeNumber(raw: string): string {
  let n = raw.replace(",", ".");
  if (n.includes(".")) n = n.replace(/0+$/, "").replace(/\.$/, "");
  return n.replace(/^0+(?=\d)/, "");
}

/** Números citados no texto (códigos de carta e endereços não contam). "45,50%" e "45.5" são o mesmo número. */
export function numbersIn(text: string): string[] {
  const cleaned = text.replace(URL_RE, " ").replace(/\]\([^)]*\)/g, "] ").replace(CARD_CODE, " ");
  return [...new Set((cleaned.match(/\d+(?:[.,]\d+)?/g) ?? []).map(normalizeNumber))];
}

/** Números do texto que não aparecem em nenhuma das fontes permitidas. */
export function unsupportedNumbers(text: string, allowed: string[]): string[] {
  const ok = new Set(allowed.flatMap(numbersIn));
  return numbersIn(text).filter((n) => !ok.has(n));
}

const normalizeLink = (url: string) => url.trim().replace(/^https?:\/\/(www\.)?anaheimhub\.com/i, "").replace(/[.,;:!?]+$/, "").replace(/\/+$/, "") || "/";

/** Links do texto: markdown [x](url) e endereços soltos. */
export function linksIn(text: string): string[] {
  const md = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
  const bare = text.replace(/\]\([^)]*\)/g, "] ").match(URL_RE) ?? [];
  return [...new Set([...md, ...bare].map(normalizeLink))];
}

export function unsupportedLinks(text: string, allowed: string[]): string[] {
  const ok = new Set(allowed.map(normalizeLink));
  return linksIn(text).filter((l) => !ok.has(l));
}

export type DeskProblems = { numbers: string[]; links: string[] };

export type DeskContext = {
  title: string;
  /** dados do post (o que o gerador usou): números daqui podem aparecer no texto */
  facts: string[];
  sources: SocialSource[];
};

/** Contexto do post para as travas e para a IA: título, legenda, `facts` e `sources` da metadata. */
export function deskContext(post: { title: string | null; caption: string; metadata: string | null }): DeskContext {
  let facts: string[] = [];
  try {
    const meta = JSON.parse(post.metadata || "{}") as { facts?: unknown };
    if (Array.isArray(meta.facts)) facts = meta.facts.map(String);
  } catch {
    /* metadata antiga ou vazia */
  }
  return { title: post.title || "Post", facts: [post.title || "", post.caption, ...facts], sources: readSocialSources(post.metadata) };
}

/** O que impede `text` de sair, dado o rascunho do instrutor e os dados do post. */
export function deskProblems(text: string, instructorDraft: string, ctx: DeskContext): DeskProblems {
  return {
    numbers: unsupportedNumbers(text, [instructorDraft, ...ctx.facts]),
    links: unsupportedLinks(text, [...ctx.sources.map((s) => s.url), ...linksIn(instructorDraft)]),
  };
}

export const hasProblems = (p: DeskProblems) => p.numbers.length > 0 || p.links.length > 0;

export function describeProblems(p: DeskProblems): string {
  const parts: string[] = [];
  if (p.numbers.length) parts.push(`números que não estão nas suas dicas nem nos dados do post: ${p.numbers.join(", ")}`);
  if (p.links.length) parts.push(`links fora das fontes do post: ${p.links.join(", ")}`);
  return parts.length ? `Texto bloqueado — ${parts.join("; ")}.` : "";
}

// ---------- IA complementar ----------

export function complementPrompt(draft: string, ctx: DeskContext): string {
  const sources = ctx.sources.length ? ctx.sources.map((s) => `- ${s.label}: ${s.url}`).join("\n") : "(nenhuma)";
  return `Você revisa as "Dicas de jogadas" que um instrutor (pessoa da equipe do Anaheim Hub, portal de fãs do Gundam Card Game) escreveu para o post "${ctx.title}".

O QUE VOCÊ PODE FAZER
- Corrigir ortografia, gramática e pontuação.
- Organizar em parágrafos curtos ou tópicos, na ordem que deixar mais claro.
- Trocar palavras para ficar mais claro, mantendo o sentido, a primeira pessoa e o tom do instrutor.
- Ligar um termo a uma fonte da lista FONTES com link markdown [termo](endereço), só se a fonte for exatamente sobre aquele termo.

O QUE VOCÊ NÃO PODE FAZER
- Acrescentar jogada, estratégia, opinião, carta, combo, regra ou fato que não esteja no texto do instrutor.
- Tirar ideias do instrutor.
- Escrever número que não esteja no texto do instrutor ou em DADOS DO POST.
- Usar link que não esteja em FONTES.
Se o texto já está bom, devolva-o quase igual. Na dúvida, não mude.

DADOS DO POST
${ctx.facts.filter(Boolean).join("\n").slice(0, 6000)}

FONTES
${sources}

TEXTO DO INSTRUTOR
${draft}

Responda com JSON: {"text": "<texto revisado, em markdown simples>", "changes": ["<cada mudança, em poucas palavras>"]}`;
}

const ComplementSchema = z.object({ text: z.string(), changes: z.array(z.string()) });
export type ComplementResult = { text: string; changes: string[]; model: string };
export type ComplementGenerator = (prompt: string) => Promise<ComplementResult | null>;

/** Claude (se houver ANTHROPIC_API_KEY) e depois Gemini. `null` se nenhuma IA responder. */
export const defaultComplementGenerator: ComplementGenerator = async (prompt) => {
  const claudeKey = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (claudeKey) {
    try {
      // mesmo modelo das legendas (CLAUDE_SOCIAL_MODEL); INSTRUCTOR_CLAUDE_MODEL troca só o da Mesa
      const model = process.env.INSTRUCTOR_CLAUDE_MODEL?.trim() || (await import("./socialPublisherService.ts")).CLAUDE_SOCIAL_MODEL;
      const client = new Anthropic({ apiKey: claudeKey, timeout: 90_000, maxRetries: 1 });
      const response = await client.beta.messages.parse({
        model,
        max_tokens: 6000,
        output_config: { effort: "low", format: betaZodOutputFormat(ComplementSchema) },
        messages: [{ role: "user", content: prompt }],
      });
      if (response.parsed_output) return { ...response.parsed_output, model };
    } catch (err) {
      console.warn("[instructorDesk] Claude falhou:", err instanceof Error ? err.message : err);
    }
  }
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY || "").trim();
  if (geminiKey) {
    const model = process.env.GEMINI_SOCIAL_MODEL?.trim() || "gemini-flash-latest";
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey, httpOptions: { timeout: 25_000, retryOptions: { attempts: 1 } } });
      const response = await ai.models.generateContent({ model, contents: prompt, config: { responseMimeType: "application/json" } });
      const parsed = ComplementSchema.safeParse(JSON.parse(response.text?.trim() || "{}"));
      if (parsed.success) return { ...parsed.data, model };
    } catch (err) {
      console.warn("[instructorDesk] Gemini falhou:", err instanceof Error ? err.message : err);
    }
  }
  return null;
};

export class DeskError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Sugestão da IA para as dicas, já com as travas aplicadas (o admin decide se usa). */
export async function complementInstructorText(
  prisma: PrismaClient,
  id: string,
  draft: string,
  generate: ComplementGenerator = defaultComplementGenerator,
): Promise<ComplementResult & { problems: DeskProblems }> {
  const text = draft.trim().slice(0, INSTRUCTOR_TEXT_MAX);
  if (!text) throw new DeskError("Escreva as dicas primeiro; a IA só complementa o seu texto.", 400);
  const post = await prisma.socialMediaPost.findUnique({ where: { id }, select: { title: true, caption: true, metadata: true } });
  if (!post) throw new DeskError("Post não encontrado.", 404);
  await prisma.socialMediaPost.update({ where: { id }, data: { instructorDraft: text } });
  const ctx = deskContext(post);
  const result = await generate(complementPrompt(text, ctx));
  if (!result) throw new DeskError("Nenhuma IA respondeu agora. Use o seu texto ou tente de novo.", 503);
  const suggestion = result.text.trim().slice(0, INSTRUCTOR_TEXT_MAX);
  return { ...result, text: suggestion, problems: deskProblems(suggestion, text, ctx) };
}

/** Fila da Mesa: posts que esperam as dicas (análise) e, depois, os outros rascunhos em aberto. */
export async function listInstructorQueue(prisma: PrismaClient) {
  return prisma.socialMediaPost.findMany({
    where: { status: { in: [SocialPostStatus.PENDING_APPROVAL, SocialPostStatus.DRAFT, SocialPostStatus.FAILED] } },
    orderBy: [{ scheduledFor: "asc" }, { createdAt: "desc" }],
    take: 50,
    select: {
      id: true, type: true, status: true, title: true, caption: true, imageUrl: true, mediaUrls: true, scheduledFor: true,
      instructorDraft: true, instructorText: true, metadata: true, createdAt: true,
    },
  });
}

export async function countInstructorQueue(prisma: PrismaClient): Promise<number> {
  return prisma.socialMediaPost.count({
    where: { type: { in: [...INSTRUCTOR_TYPES] as SocialPostType[] }, status: { in: [SocialPostStatus.PENDING_APPROVAL, SocialPostStatus.DRAFT] }, instructorText: null },
  });
}

/**
 * Grava o texto final das dicas (depois das travas). O carrossel ganha o slide "Dicas do instrutor" e quem chama
 * segue com a aprovação normal (approveSocialPost), que cria o artigo do site com a nota em destaque.
 */
export async function saveInstructorText(
  prisma: PrismaClient,
  id: string,
  input: { text: string; draft?: string },
  deps: { renderNoteSlide?: (post: { id: string; title: string | null }, text: string) => Promise<string | null> } = {},
): Promise<void> {
  const post = await prisma.socialMediaPost.findUnique({
    where: { id },
    select: { id: true, type: true, title: true, caption: true, metadata: true, imageUrl: true, mediaUrls: true, instructorDraft: true },
  });
  if (!post) throw new DeskError("Post não encontrado.", 404);
  const text = input.text.trim().slice(0, INSTRUCTOR_TEXT_MAX);
  if (!text && needsInstructor(post.type)) throw new DeskError("Post de análise precisa das suas dicas de jogadas.", 400);
  const draft = (input.draft ?? post.instructorDraft ?? text).trim();
  const problems = deskProblems(text, draft, deskContext(post));
  if (hasProblems(problems)) throw new DeskError(describeProblems(problems), 400);

  let mediaUrls = post.mediaUrls;
  if (text && deps.renderNoteSlide) {
    const slide = await deps.renderNoteSlide(post, text).catch(() => null);
    if (slide) {
      const base = mediaUrls.length ? mediaUrls : post.imageUrl ? [post.imageUrl] : [];
      // a nota entra como 2º slide (logo depois da capa); um slide de nota anterior sai
      const meta = JSON.parse(post.metadata || "{}") as { instructorSlideUrl?: string };
      const rest = base.filter((u) => u !== meta.instructorSlideUrl);
      mediaUrls = rest.length ? [rest[0], slide, ...rest.slice(1)].slice(0, 10) : [slide];
      const metadata = JSON.stringify({ ...meta, instructorSlideUrl: slide });
      await prisma.socialMediaPost.update({ where: { id }, data: { mediaUrls, metadata } });
    }
  }
  await prisma.socialMediaPost.update({ where: { id }, data: { instructorText: text || null, instructorDraft: draft || null } });
}
