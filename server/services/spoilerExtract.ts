/* Leitura de uma imagem de spoiler pela IA: nome, código, tipo, cor, nível, custo, AP/HP, traits e efeito.
 *
 * Gemini (os mesmos modelos das legendas) → Claude (com ANTHROPIC_API_KEY) → nada. Sem leitura, o spoiler fica
 * FAILED e aparece no aviso do Discord para conferir à mão; nunca entra carta inventada no catálogo.
 * A resposta da IA passa por normalizeSpoilerCard (pura, testada): campo fora do formato vira null em vez de ir
 * para o banco. */
import { GoogleGenAI } from "@google/genai";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { parseAiCardBox, type CardBox } from "./spoilerCardImage.ts";
import { CARD_CODE_PATTERN, CLAUDE_SOCIAL_MODEL, GEMINI_HTTP_OPTIONS, GEMINI_SOCIAL_MODELS } from "./socialPublisherService.ts";

export const SPOILER_CARD_TYPES = ["UNIT", "PILOT", "COMMAND", "BASE", "RESOURCE"] as const;
export type SpoilerCardType = (typeof SPOILER_CARD_TYPES)[number];
export const SPOILER_COLORS = ["Blue", "Green", "Red", "White", "Purple", "Yellow"] as const;

export type SpoilerCardData = {
  code: string | null;
  nameEn: string;
  cardType: SpoilerCardType;
  color: string | null;
  level: number | null;
  cost: number | null;
  /** em PILOT e em COMMAND com Piloto impresso, o bônus que ele dá (+2/+1 → 2 e 1) */
  ap: number | null;
  hp: number | null;
  /** COMMAND que também pode ser jogada como Piloto: o nome na faixa PILOT */
  pilotName: string | null;
  rarity: string | null;
  traits: string[];
  /** condição de Link, como impressa (ex.: "[Amuro Ray]" ou "(Earth Federation) Trait") */
  linkText: string | null;
  /** texto do efeito em inglês, com as palavras-chave como no jogo: <Blocker>, 【Deploy】 */
  effectEn: string | null;
  /** o mesmo efeito em português, palavras-chave em inglês */
  effectPt: string | null;
  /** o texto impresso não estava em inglês e nome/efeito em inglês são tradução da IA */
  translated: boolean;
  /** idioma impresso ("en", "ja"...) */
  language: string;
  /** texto original quando não está em inglês (fica no artigo como referência) */
  nameOriginal: string | null;
  effectOriginal: string | null;
};

/** Formato pedido à IA (a mesma estrutura para Gemini e Claude). */
const RawSchema = z.object({
  isCard: z.boolean(),
  code: z.string().nullable(),
  nameEn: z.string().nullable(),
  cardType: z.string().nullable(),
  color: z.string().nullable(),
  level: z.number().nullable(),
  cost: z.number().nullable(),
  ap: z.number().nullable(),
  hp: z.number().nullable(),
  pilotName: z.string().nullable(),
  rarity: z.string().nullable(),
  traits: z.array(z.string()),
  linkText: z.string().nullable(),
  effectEn: z.string().nullable(),
  effectPt: z.string().nullable(),
  printedLanguage: z.string().nullable(),
  /** mesmo campo já normalizado (releitura do que foi gravado no banco) */
  language: z.string().nullable(),
  nameOriginal: z.string().nullable(),
  effectOriginal: z.string().nullable(),
});
type RawCard = z.infer<typeof RawSchema>;

export const SPOILER_EXTRACT_PROMPT = `Você lê imagens de spoilers do Gundam Card Game (Bandai) para um portal brasileiro de fãs.
A imagem pode ser uma carta, várias cartas ou outra coisa (banner, produto, texto). Leia SÓ o que está impresso.

Se a imagem não mostrar UMA carta legível em destaque, responda {"isCard": false} com os demais campos null/[].
Se mostrar, preencha:
- code: código impresso (ex.: GD07-012, ST10-003). null se não aparecer.
- nameEn: nome da carta em inglês. Se a carta estiver em inglês, exatamente como impresso. Se estiver em japonês, o nome oficial em inglês da unidade, personagem ou nave (ex.: ガンダム・エアリアル → Gundam Aerial, スレッタ・マーキュリー → Suletta Mercury); se não houver nome oficial conhecido, a romanização usada pela franquia.
- cardType: UNIT, PILOT, COMMAND, BASE ou RESOURCE.
- color: a cor da MOLDURA e da caixa de Lv./custo, não a da arte: Blue, Green, Red, White, Purple ou Yellow (em inglês). No jogo o vermelho é um magenta/rosa forte (Red, não Purple); roxo é violeta azulado (Purple); branca ou cinza-claro é White.
- level, cost, ap, hp: números impressos (null se a carta não tiver). Em PILOT, e em COMMAND com a faixa PILOT embaixo, ap e hp são os bônus impressos (+2 | +1 → 2 e 1).
- pilotName: só em COMMAND com a faixa PILOT embaixo, o nome do Piloto impresso nela; null nas outras.
- rarity: C, U, R, LR, P ou o que estiver impresso (null se não aparecer).
- traits: os traits entre parênteses, sem os parênteses (ex.: ["Earth Federation", "White Base Team"]).
- linkText: a condição de Link como impressa (ex.: "[Amuro Ray]" ou "(Zeon) Trait"); null se não houver.
- effectEn: o texto do efeito em inglês, mantendo as palavras-chave como no jogo: <Blocker>, <Repair 2>, <Breach 3>, 【Deploy】, 【Attack】, 【When Paired】, 【Burst】, 【Activate･Main】. Quebra de linha entre parágrafos. Se a carta estiver em japonês, traduza para o inglês seguindo a redação das cartas oficiais em inglês (ex.: 【展開時】→【Deploy】, 【アタック時】→【Attack】, 〈ブロッカー〉→<Blocker>, 〈リペア2〉→<Repair 2>, 〈ブレイク〉/〈突破〉→<Breach>, 【セット時】→【When Paired】, 【リンク時】→【When Linked】, 【セット中】→【During Pair】, 【リンク中】→【During Link】; "自分のLv.4につき" → "for every 4 of your Lv."). Traits e condição de Link também em inglês (ex.: (地球連邦軍) → Earth Federation).
- effectPt: o mesmo efeito em português do Brasil, mantendo em inglês os nomes de cartas, personagens e palavras-chave.
- printedLanguage: "en", "ja" ou outro código do idioma impresso.
- nameOriginal e effectOriginal: só quando a carta NÃO está em inglês, o nome e o efeito exatamente como impressos (no idioma original); null se estiver em inglês.
- cardBox: onde a carta está na imagem, [ymin, xmin, ymax, xmax] de 0 a 1000, rente à borda dela; null se a imagem for só a carta.
Nunca invente número ou texto que não dá para ler: use null.
Responda APENAS com JSON válido nesse formato.`;

const clampInt = (value: unknown, min: number, max: number): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  return n >= min && n <= max ? n : null;
};

const cleanText = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
  return text ? text.slice(0, max) : null;
};

/** Valida e arruma a resposta da IA. `null` = não é carta ou faltou o essencial (nome e tipo). */
export function normalizeSpoilerCard(raw: unknown): SpoilerCardData | null {
  const parsed = RawSchema.partial().safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data as Partial<RawCard>;
  if (r.isCard === false) return null;
  const nameEn = cleanText(r.nameEn, 120);
  const cardType = String(r.cardType || "").trim().toUpperCase() as SpoilerCardType;
  if (!nameEn || !SPOILER_CARD_TYPES.includes(cardType)) return null;
  const code = cleanText(r.code, 24)?.toUpperCase().replace(/\s+/g, "") ?? null;
  const color = SPOILER_COLORS.find((c) => c.toLowerCase() === String(r.color || "").trim().toLowerCase()) ?? null;
  const traits = [...new Set((r.traits ?? []).map((t) => String(t).replace(/^[(\s]+|[)\s]+$/g, "").trim()).filter((t) => t && t.length <= 60))].slice(0, 6);
  const isUnit = cardType === "UNIT";
  const pilotName = cardType === "COMMAND" ? cleanText(r.pilotName, 80)?.replace(/^\[|\]$/g, "") || null : null;
  const hasStats = isUnit || cardType === "BASE" || cardType === "PILOT" || !!pilotName;
  // sem idioma informado, presume inglês (é o que o canal mais posta); "ja-JP" → "ja"
  const language = (/^[a-z]{2}/i.exec(String(r.printedLanguage || r.language || "en"))?.[0] ?? "en").toLowerCase();
  return {
    code: code && CARD_CODE_PATTERN.test(code) ? code : null,
    nameEn,
    cardType,
    color,
    level: clampInt(r.level, 0, 12),
    cost: clampInt(r.cost, 0, 15),
    ap: hasStats ? clampInt(r.ap, 0, 30) : null,
    hp: hasStats ? clampInt(r.hp, 0, 30) : null,
    pilotName,
    rarity: cleanText(r.rarity, 8)?.toUpperCase() ?? null,
    traits,
    linkText: isUnit ? cleanText(r.linkText, 120) : null,
    effectEn: cleanText(r.effectEn, 2000),
    effectPt: cleanText(r.effectPt, 2400),
    translated: language !== "en",
    language,
    nameOriginal: language !== "en" ? cleanText(r.nameOriginal, 160) : null,
    effectOriginal: language !== "en" ? cleanText(r.effectOriginal, 2000) : null,
  };
}

/**
 * A carta foi revelada por inteiro? Só assim ela entra na galeria, no deckbuilder e no simulador; revelação parcial
 * (arte e nome, sem números ou efeito) fica só no artigo e no post. Unidade sem efeito é válida: existe carta "vanilla".
 * A mesma regra, em SQL, está na migração 0041.
 */
export function isFullyRevealed(card: SpoilerCardData): boolean {
  if (!card.code) return false;
  if (card.cardType === "RESOURCE") return true;
  if (card.level == null || card.cost == null) return false;
  if (card.cardType === "UNIT") return card.ap != null && card.hp != null;
  if (card.cardType === "BASE") return card.hp != null;
  return Boolean(card.effectEn || card.effectPt);
}

export type SpoilerExtraction = { card: SpoilerCardData | null; provider: "gemini" | "claude" | null; model: string | null; error?: string; /** posição da carta na imagem, para layout que o recorte não conhece */ cardBox?: CardBox | null };

type ImageInput = { data: Buffer; mimeType: string };

async function extractWithGemini(image: ImageInput, hint: string, apiKey: string): Promise<SpoilerExtraction | null> {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { ...GEMINI_HTTP_OPTIONS, timeout: 60_000 } });
  const custom = process.env.GEMINI_SOCIAL_MODEL?.trim();
  const models = custom ? [custom, ...GEMINI_SOCIAL_MODELS.filter((m) => m !== custom)] : GEMINI_SOCIAL_MODELS;
  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [{ text: `${SPOILER_EXTRACT_PROMPT}${hint}` }, { inlineData: { mimeType: image.mimeType, data: image.data.toString("base64") } }],
          },
        ],
        config: { responseMimeType: "application/json" },
      });
      const json = JSON.parse(response.text?.trim() || "{}") as unknown;
      return { card: normalizeSpoilerCard(json), provider: "gemini", model, cardBox: parseAiCardBox((json as { cardBox?: unknown }).cardBox) };
    } catch (err) {
      console.warn(`[spoilers] Gemini (${model}) não leu a imagem:`, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

async function extractWithClaude(image: ImageInput, hint: string, apiKey: string): Promise<SpoilerExtraction | null> {
  const mediaType = image.mimeType as "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mediaType)) return null;
  try {
    const client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: 1 });
    const response = await client.messages.create({
      model: CLAUDE_SOCIAL_MODEL,
      max_tokens: 4000,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: image.data.toString("base64") } },
            { type: "text", text: `${SPOILER_EXTRACT_PROMPT}${hint}` },
          ],
        },
      ],
    });
    const text = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    const json = /\{[\s\S]*\}/.exec(text)?.[0];
    const parsed = json ? (JSON.parse(json) as { cardBox?: unknown }) : null;
    return { card: parsed ? normalizeSpoilerCard(parsed) : null, provider: "claude", model: CLAUDE_SOCIAL_MODEL, cardBox: parseAiCardBox(parsed?.cardBox) };
  } catch (err) {
    console.warn("[spoilers] Claude não leu a imagem:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Lê a carta da imagem. `messageText` (o texto da mensagem do Discord) entra como pista, não como verdade. */
export async function extractSpoilerCard(image: ImageInput, messageText?: string | null): Promise<SpoilerExtraction> {
  const hint = messageText?.trim() ? `\n\nTexto que acompanhava a imagem (pode ajudar a confirmar nome e código; a imagem manda):\n"""${messageText.trim().slice(0, 800)}"""` : "";
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY || "").trim();
  const claudeKey = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (!geminiKey && !claudeKey) return { card: null, provider: null, model: null, error: "Sem GEMINI_API_KEY nem ANTHROPIC_API_KEY para ler a imagem." };
  const fromGemini = geminiKey ? await extractWithGemini(image, hint, geminiKey) : null;
  if (fromGemini?.card) return fromGemini;
  const fromClaude = claudeKey ? await extractWithClaude(image, hint, claudeKey) : null;
  if (fromClaude?.card) return fromClaude;
  const answered = fromGemini ?? fromClaude;
  return answered
    ? { ...answered, error: "A imagem não parece ser uma carta legível." }
    : { card: null, provider: null, model: null, error: "Nenhuma IA respondeu." };
}
