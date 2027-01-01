/* Spoilers do Discord → proposta (carta prévia + artigo + carrossel com stories), aprovada com um clique.
 *
 * Fluxo (liga com SPOILER_CAPTURE_ENABLED=true):
 *  1. O canal de spoilers de outro servidor é SEGUIDO (botão "Seguir" do Discord) para um canal do servidor do Anaheim
 *     Hub (SPOILER_DISCORD_CHANNEL_ID). O bot do Anaheim Hub lê esse canal pela API a cada 2 minutos — não usa conta
 *     pessoal (self-bot é proibido pelo Discord) e não precisa estar no servidor de origem.
 *  2. Cada imagem nova é copiada para /uploads/spoilers (o link do Discord expira) e a IA lê a carta
 *     (spoilerExtract.ts). Carta em japonês sai com nome, efeito, traits e Link traduzidos para o inglês e o português
 *     (e o texto original guardado). Revelada por inteiro (isFullyRevealed), a carta entra no catálogo como PRÉVIA e
 *     INATIVA; revelação parcial fica só no artigo e no post, até a imagem completa chegar.
 *  3. Cada mensagem nova vira uma PROPOSTA na hora: artigo (rascunho) com a análise de spoilerAnalysis.ts, carrossel e
 *     um story por carta. Aviso no Discord com ✅/❌ — dá para aprovar a versão em japonês ou esperar a em inglês.
 *  4. A Bandai costuma mostrar a carta em japonês e depois em inglês. Quando a versão em inglês chega:
 *     - proposta em japonês ainda pendente → é substituída (descartada) pela nova;
 *     - proposta em japonês já publicada → a nova ATUALIZA o mesmo artigo (mesmo link) e os dados da carta ao aprovar.
 *     A mesma carta no mesmo idioma postada de novo não gera proposta (DUPLICATE), a não ser que agora venha completa.
 *  5. ✅ ativa/atualiza as cartas prévia, publica (ou atualiza) o artigo e posta carrossel + stories. ❌ deixa tudo como
 *     rascunho (dá para revisar e publicar pelo painel).
 * Nada vai ao ar sem o clique.
 *
 * Configuração (uma vez):
 *  a. no canal de spoilers, botão "Seguir" → escolher um canal do servidor do Anaheim Hub (ex.: #spoilers-entrada);
 *  b. o bot dos botões de aprovação (DISCORD_BOT_TOKEN) precisa de "Ver canal" e "Ler histórico" nesse canal;
 *  c. discord.com/developers/applications → o app → Bot → ligar "Message Content Intent" (sem isso as mensagens
 *     chegam sem texto nem anexos);
 *  d. .env: SPOILER_CAPTURE_ENABLED="true" e SPOILER_DISCORD_CHANNEL_ID="<id do canal>" (opcionais em .env.example);
 *  e. reiniciar a API: o log mostra "[spoilers] vigiando o canal ...".
 * Conferir: GET /api/admin/spoilers. Forçar um ciclo: POST /api/admin/spoilers/run.
 * Quando a lista oficial sai, prisma/import-official-set.mjs troca a prévia pela carta oficial. */
import { cardPath } from "../../src/lib/cardPath.ts";
import fs from "node:fs";
import path from "node:path";
import { PostStatus, PostType, SocialPostType, UserRole, type Prisma, type PrismaClient, type SocialMediaPost } from "@prisma/client";
import { sniffImageType, IMAGE_EXTENSION_BY_TYPE } from "../imageSniff.ts";
import { articlePaths, publicContentChanged } from "../seoRefresh.ts";
import { parseCardEffects } from "../../src/lib/gundam-card-effects.ts";
import { extractSpoilerCard, isFullyRevealed, normalizeSpoilerCard, type SpoilerCardData } from "./spoilerExtract.ts";
import { catalogImageUrl, readSpoilerCardImage, saveCardCrop } from "./spoilerCardImage.ts";
import { analyzeSpoiler, loadSpoilerAnalysisContext, type SpoilerAnalysis, type SpoilerAnalysisContext } from "./spoilerAnalysis.ts";

const DISCORD_API = "https://discord.com/api/v10";
const SNOWFLAKE = /^\d{5,25}$/;
const POLL_MS = 2 * 60_000;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
/** o Instagram aceita até 10 itens no carrossel: capa + 9 cartas */
export const DIGEST_MAX_SLIDE_CARDS = 9;
export const DIGEST_MAX_STORIES = 10;
/** só baixa imagem do CDN do Discord (anexo e cópia do embed): link de embed pode apontar para qualquer lugar */
const DISCORD_CDN_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
/** Proxy de imagens externas do Discord (embeds de links): images-ext-1.discordapp.net, images-ext-2… */
const DISCORD_EXT_PROXY = /^images-ext-\d+\.discordapp\.net$/;

const CARD_TYPE_PT: Record<string, string> = { UNIT: "Unidade", PILOT: "Piloto", COMMAND: "Comando", BASE: "Base", RESOURCE: "Recurso" };
const COLOR_PT: Record<string, string> = { blue: "Azul", green: "Verde", red: "Vermelho", white: "Branco", purple: "Roxo", yellow: "Amarelo" };
export const colorPt = (c: string | null | undefined) => (c ? COLOR_PT[c.toLowerCase()] ?? c : "—");

// ---------------------------------------------------------------------------------------------------------
// Configuração

export type SpoilerConfig = { botToken: string; channelId: string; backfillHours: number };

export function readSpoilerConfig(env: NodeJS.ProcessEnv = process.env): SpoilerConfig | null {
  if (env.SPOILER_CAPTURE_ENABLED !== "true") return null;
  const botToken = (env.DISCORD_BOT_TOKEN || "").trim();
  const channelId = (env.SPOILER_DISCORD_CHANNEL_ID || "").trim();
  if (!botToken || !SNOWFLAKE.test(channelId)) return null;
  const num = (v: string | undefined, def: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : def;
  };
  return {
    botToken,
    channelId,
    backfillHours: num(env.SPOILER_BACKFILL_HOURS, 12, 0, 72),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Mensagens do Discord (puro)

export type DiscordAttachment = { id: string; url: string; proxy_url?: string; filename?: string; content_type?: string; size?: number };
export type DiscordEmbed = { type?: string; image?: { url?: string; proxy_url?: string }; thumbnail?: { url?: string; proxy_url?: string } };
type DiscordMessageBody = { content?: string; attachments?: DiscordAttachment[]; embeds?: DiscordEmbed[] };
export type DiscordMessage = DiscordMessageBody & {
  id: string;
  channel_id: string;
  timestamp: string;
  /** mensagem encaminhada (botão "Encaminhar"): texto e imagens vêm aqui, não nos campos de cima */
  message_snapshots?: Array<{ message?: DiscordMessageBody }>;
  message_reference?: { guild_id?: string; channel_id?: string; message_id?: string };
};

export type SpoilerImageRef = { sourceKey: string; url: string };

const isDiscordCdn = (url: string | undefined): url is string => {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (DISCORD_CDN_HOSTS.has(u.hostname) || DISCORD_EXT_PROXY.test(u.hostname));
  } catch {
    return false;
  }
};

/** Corpos da mensagem: ela mesma e, se for encaminhada, a cópia de cada mensagem encaminhada. */
const bodiesOf = (msg: DiscordMessage): Array<{ prefix: string; body: DiscordMessageBody }> => [
  { prefix: "", body: msg },
  ...(msg.message_snapshots ?? []).flatMap((snap, i) => (snap.message ? [{ prefix: `s${i}`, body: snap.message }] : [])),
];

/** Imagens de uma mensagem: anexos de imagem e, se não houver anexo, imagens dos embeds (pela cópia no CDN do Discord).
 *  Mensagem encaminhada traz as imagens em message_snapshots. */
export function spoilerImagesOf(msg: DiscordMessage): SpoilerImageRef[] {
  const out: SpoilerImageRef[] = [];
  const seen = new Set<string>();
  const push = (key: string, url: string | undefined) => {
    if (!isDiscordCdn(url)) return;
    const bare = url.split("?")[0];
    if (seen.has(bare)) return;
    seen.add(bare);
    out.push({ sourceKey: `${msg.id}:${key}`, url });
  };
  for (const { prefix, body } of bodiesOf(msg)) {
    for (const a of body.attachments ?? []) {
      const isImage = (a.content_type || "").startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(a.filename || "");
      if (isImage && (a.size ?? 0) <= MAX_IMAGE_BYTES) push(`${prefix}a${a.id}`, a.url);
    }
  }
  if (!out.length) {
    for (const { prefix, body } of bodiesOf(msg)) {
      (body.embeds ?? []).forEach((e, i) => {
        push(`${prefix}e${i}`, e.image?.proxy_url || e.image?.url);
        push(`${prefix}t${i}`, e.thumbnail?.proxy_url || e.thumbnail?.url);
      });
    }
  }
  return out;
}

/** Texto da mensagem (ou da encaminhada). */
export const messageTextOf = (msg: DiscordMessage): string =>
  bodiesOf(msg).map(({ body }) => body.content?.trim() ?? "").filter(Boolean).join("\n\n");

/** Mensagem que chega sem texto, anexo nem embed: é o que a API devolve quando o bot não tem o
 *  "Message Content Intent" ligado no Developer Portal (a captura não enxerga nada). */
export const looksContentless = (msg: DiscordMessage): boolean =>
  bodiesOf(msg).every(({ body }) => !body.content && !(body.attachments ?? []).length && !(body.embeds ?? []).length);

/** Link da mensagem original (a do servidor seguido), quando o Discord informa. */
export function sourceUrlOf(msg: DiscordMessage): string | null {
  const ref = msg.message_reference;
  if (ref?.guild_id && ref.channel_id && ref.message_id && [ref.guild_id, ref.channel_id, ref.message_id].every((x) => SNOWFLAKE.test(x))) {
    return `https://discord.com/channels/${ref.guild_id}/${ref.channel_id}/${ref.message_id}`;
  }
  return null;
}

/** Código da coleção a partir do código da carta ("GD07-012" → "GD07"). */
export const setCodeOf = (code: string | null | undefined) => (code ? /^([A-Z]{1,4}\d{0,3})-/i.exec(code)?.[1]?.toUpperCase() ?? null : null);

// ---------------------------------------------------------------------------------------------------------
// Discord e arquivos (I/O)

type FetchFn = typeof fetch;

/** Mensagens depois de `afterId`, da mais antiga para a mais nova (até 5 páginas de 50). */
export async function fetchMessagesAfter(config: SpoilerConfig, afterId: string | null, fetchFn: FetchFn = fetch): Promise<DiscordMessage[]> {
  const all: DiscordMessage[] = [];
  let cursor = afterId;
  for (let page = 0; page < 5; page += 1) {
    const qs = cursor ? `after=${cursor}&limit=50` : "limit=50";
    const res = await fetchFn(`${DISCORD_API}/channels/${config.channelId}/messages?${qs}`, { headers: { Authorization: `Bot ${config.botToken}` } });
    if (!res.ok) throw new Error(`Discord respondeu ${res.status} ao ler o canal de spoilers (o bot tem acesso ao canal?)`);
    const batch = ((await res.json()) as DiscordMessage[]).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    all.push(...batch);
    if (!cursor || batch.length < 50) break; // sem cursor: só a última página (primeira execução)
    cursor = batch[batch.length - 1].id;
  }
  return all;
}

export const uploadRoot = () => path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || "public/uploads");

/** Baixa a imagem do CDN do Discord e grava em /uploads/spoilers. */
export async function saveSpoilerImage(url: string, stem: string, fetchFn: FetchFn = fetch): Promise<{ buffer: Buffer; mimeType: string; localUrl: string }> {
  if (!isDiscordCdn(url)) throw new Error("Imagem fora do CDN do Discord.");
  const res = await fetchFn(url, { redirect: "error" });
  if (!res.ok) throw new Error(`Download da imagem falhou (${res.status}).`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error("Imagem grande demais.");
  const type = sniffImageType(buffer);
  if (!type || !["image/jpeg", "image/png", "image/webp"].includes(type)) throw new Error("Arquivo não é JPEG, PNG nem WebP.");
  const name = `${stem.replace(/[^A-Za-z0-9-]/g, "").slice(0, 60) || "spoiler"}${IMAGE_EXTENSION_BY_TYPE[type]}`;
  const dir = path.join(uploadRoot(), "spoilers");
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, name), buffer);
  return { buffer, mimeType: type, localUrl: `/uploads/spoilers/${name}` };
}

// ---------------------------------------------------------------------------------------------------------
// Carta prévia no catálogo

/**
 * Grava a carta como prévia INATIVA (aparece só depois do ✅). Carta já lançada (ativa e não prévia) não é tocada:
 * o spoiler só aponta para ela. Sem código impresso ou sem a revelação completa, não entra no catálogo.
 * Prévia já publicada (ativa) só muda com `applyToPublished` — na aprovação; na captura, nada no ar muda sem o ✅.
 */
export async function upsertPreviewCard(
  prisma: PrismaClient,
  card: SpoilerCardData,
  imageUrl: string,
  opts: { applyToPublished?: boolean } = {},
): Promise<{ cardModelId: string; code: string; official: boolean } | null> {
  if (!card.code) return null;
  const code = card.code;
  const existing = await prisma.cardModel.findUnique({ where: { code }, select: { id: true, isActive: true, legalityStatus: true } });
  if (existing && existing.isActive && existing.legalityStatus !== "preview") return { cardModelId: existing.id, code, official: true };
  if (!isFullyRevealed(card)) return null;
  if (existing && existing.isActive && !opts.applyToPublished) return { cardModelId: existing.id, code, official: false };

  const parsed = parseCardEffects(card.effectEn || "", "");
  const sections = card.effectEn || card.effectPt ? [{ kind: "effect", label: "Effect", textPt: card.effectPt || "", textEn: card.effectEn || "" }] : [];
  const fields = {
    nameEn: card.nameEn,
    cardType: card.cardType,
    color: card.color,
    level: card.level,
    cost: card.cost,
    ap: card.ap,
    hp: card.hp,
    pilotName: card.pilotName,
    traits: card.traits,
    trait: card.traits.join(" | ") || null,
    linkText: card.linkText,
    effectEn: card.effectEn,
    effectPt: card.effectPt,
    triggerKeywords: parsed.triggerKeywords,
    effectKeywords: parsed.effectKeywords,
    keywordTags: parsed.keywordTags,
    hasBurst: parsed.hasBurst,
    hasMain: parsed.hasMain,
    hasAction: parsed.hasAction,
    oncePerTurn: parsed.oncePerTurn,
    textSectionsJson: sections,
    legalityStatus: "preview",
  };
  const model = existing
    ? await prisma.cardModel.update({ where: { id: existing.id }, data: fields })
    : await prisma.cardModel.create({ data: { code, ...fields, cardSubtypes: [], isActive: false } }); // listas não têm DEFAULT no banco (migração 0021)

  const setCode = setCodeOf(code);
  let setId: string | null = null;
  if (setCode) {
    const set =
      (await prisma.cardSet.findUnique({ where: { code: setCode }, select: { id: true } })) ??
      (await prisma.cardSet.create({ data: { code: setCode, nameEn: setCode, sourceTitles: [], isActive: false, metadataJson: { autoCreatedBy: "spoilers" } }, select: { id: true } }));
    setId = set.id;
  }
  const print = await prisma.card.findFirst({ where: { cardModelId: model.id, isPrimaryPrint: true }, select: { id: true } });
  const printData = { ...fields, code, cardModelId: model.id, setId, rarity: card.rarity, imageUrl, imageLargeUrl: imageUrl, isPrimaryPrint: true };
  if (print) await prisma.card.update({ where: { id: print.id }, data: printData });
  else await prisma.card.create({ data: { ...printData, cardSubtypes: [], isActive: model.isActive } });
  return { cardModelId: model.id, code, official: false };
}

// ---------------------------------------------------------------------------------------------------------
// Captura

const capturedFully = (extracted: unknown): boolean => {
  const data = normalizeSpoilerCard({ isCard: true, ...(extracted as Record<string, unknown>) });
  return !!data && isFullyRevealed(data);
};

export type CaptureDeps = { fetchFn?: FetchFn; extract?: typeof extractSpoilerCard; now?: () => Date };

let lastSeenMessageId: string | null = null;

/** Lê o canal e grava cada imagem nova (com a carta lida pela IA). Devolve quantas entraram e quantas falharam. */
export async function captureNewSpoilers(prisma: PrismaClient, config: SpoilerConfig, deps: CaptureDeps = {}): Promise<{ captured: number; failed: number }> {
  const now = (deps.now ?? (() => new Date()))();
  const fetchFn = deps.fetchFn ?? fetch;
  const extract = deps.extract ?? extractSpoilerCard;
  if (!lastSeenMessageId) {
    // retoma depois da última captura que deu certo: as que falharam ficam à frente do cursor e são tentadas de novo
    const last = await prisma.spoilerCapture.findFirst({ where: { channelId: config.channelId, status: { not: "FAILED" } }, orderBy: { postedAt: "desc" }, select: { discordMessageId: true } });
    lastSeenMessageId = last?.discordMessageId ?? null;
  }
  const firstRun = !lastSeenMessageId;
  const messages = await fetchMessagesAfter(config, lastSeenMessageId, fetchFn);
  let captured = 0;
  let failed = 0;
  let contentless = 0;
  for (const msg of messages) {
    if (looksContentless(msg)) contentless += 1;
    const postedAt = new Date(msg.timestamp);
    // primeira execução: não volta no histórico inteiro do canal, só nas últimas horas
    const tooOld = firstRun && now.getTime() - postedAt.getTime() > config.backfillHours * 3600_000;
    if (!tooOld) {
      for (const ref of spoilerImagesOf(msg)) {
        const known = await prisma.spoilerCapture.findUnique({ where: { sourceKey: ref.sourceKey }, select: { id: true, status: true } });
        // falha anterior (IA fora do ar, erro nosso já corrigido) tenta de novo quando a mensagem volta a ser lida
        if (known && known.status !== "FAILED") continue;
        if (known) await prisma.spoilerCapture.delete({ where: { id: known.id } });
        const base = { sourceKey: ref.sourceKey, discordMessageId: msg.id, channelId: msg.channel_id, sourceUrl: sourceUrlOf(msg), messageText: messageTextOf(msg).slice(0, 4000) || null, postedAt };
        try {
          const image = await saveSpoilerImage(ref.url, `${msg.id}-${ref.sourceKey.split(":")[1]}`, fetchFn);
          const result = await extract({ data: image.buffer, mimeType: image.mimeType }, messageTextOf(msg));
          if (!result.card) {
            await prisma.spoilerCapture.create({ data: { ...base, imageUrl: image.localUrl, status: "FAILED", error: result.error ?? "Carta não lida." } });
            failed += 1;
            continue;
          }
          const language = result.card.language;
          // a carta sozinha vai para o catálogo (o banner inteiro segue no artigo e no post) e a cor vem da moldura
          const seen = await readSpoilerCardImage(image.buffer, result.cardBox).catch((err) => {
            console.warn("[spoilers] recorte da carta falhou, fica a imagem inteira:", err instanceof Error ? err.message : err);
            return { crop: null, color: null };
          });
          if (seen.color) result.card.color = seen.color;
          const cardImageUrl = seen.crop ? await saveCardCrop(uploadRoot(), image.localUrl, seen.crop) : image.localUrl;
          // mesma carta no mesmo idioma de uma proposta que não foi descartada: é repostagem, não gera proposta nova
          const previous = result.card.code
            ? await prisma.spoilerCapture.findMany({
                where: { cardCode: result.card.code, language, OR: [{ status: "CAPTURED" }, { status: "DIGESTED", digest: { status: { not: "REJECTED" } } }] },
                select: { extracted: true },
              })
            : [];
          // antes só havia a revelação parcial e agora veio a completa: não é repostagem, atualiza a proposta ou o artigo
          const completesPartial = isFullyRevealed(result.card) && !previous.some((c) => capturedFully(c.extracted));
          const repeated = previous.length > 0 && !completesPartial;
          const linked = repeated ? null : await upsertPreviewCard(prisma, result.card, cardImageUrl);
          await prisma.spoilerCapture.create({
            data: {
              ...base,
              imageUrl: image.localUrl,
              status: repeated ? "DUPLICATE" : "CAPTURED",
              extracted: { ...result.card, provider: result.provider, model: result.model },
              cardCode: result.card.code,
              language,
              cardModelId: linked?.cardModelId ?? null,
            },
          });
          if (!repeated) captured += 1;
        } catch (err) {
          // erro do Prisma começa com quebra de linha: junta numa linha só para o log e o painel
          const message = (err instanceof Error ? err.message : String(err)).replace(/\s+/g, " ").trim().slice(0, 500);
          console.warn("[spoilers] imagem não capturada:", message);
          await prisma.spoilerCapture.create({ data: { ...base, imageUrl: "", status: "FAILED", error: message } }).catch(() => {});
          failed += 1;
        }
      }
    }
    lastSeenMessageId = msg.id;
  }
  if (contentless) {
    console.warn(`[spoilers] ${contentless} mensagem(ns) chegou(aram) sem texto, anexo nem embed — ligue o "Message Content Intent" do bot no Discord Developer Portal (Bot → Privileged Gateway Intents)`);
  }
  return { captured, failed };
}

/** Só para testes. */
export function resetSpoilerCursor(): void {
  lastSeenMessageId = null;
}

// ---------------------------------------------------------------------------------------------------------
// Artigo do dia (puro)

export type DigestCard = { data: SpoilerCardData; imageUrl: string; inCatalog: boolean; analysis: SpoilerAnalysis; take?: string | null };

const PARTIAL_REVEAL_NOTE = "A Bandai ainda não mostrou números e efeito, por isso ela só entra no catálogo e no simulador do Anaheim Hub quando a carta completa sair.";

const cardRef = (code: string, name: string) => `[[${code}]] ${name}`;
const usageNote = (decks: number) => (decks ? ` — em ${decks} ${decks === 1 ? "lista" : "listas"} recentes` : "");

export function digestTitle(setCode: string | null, cards: Array<Pick<SpoilerCardData, "nameEn" | "code">>, dayLabel: string): string {
  if (cards.length === 1) return `Spoiler${setCode ? ` de ${setCode}` : ""}: ${cards[0].nameEn}${cards[0].code ? ` (${cards[0].code})` : ""}`;
  return `Spoilers${setCode ? ` de ${setCode}` : ""}: ${cards.length} cartas reveladas em ${dayLabel}`;
}

/** Corpo do artigo em Markdown. As análises vêm só de dado do site; `take` (IA) é o único trecho opinativo. */
export function buildDigestMarkdown(opts: { cards: DigestCard[]; setCode: string | null; intro?: string | null; windowLabel: string; sourceUrls: string[] }): string {
  const { cards, setCode, windowLabel } = opts;
  const lines: string[] = [];
  lines.push(
    opts.intro?.trim() ||
      `A Bandai revelou ${cards.length} ${cards.length === 1 ? "carta nova" : "cartas novas"}${setCode ? ` de ${setCode}` : ""}. Abaixo, cada uma com o texto em português e o que o catálogo e os torneios dizem sobre ela: cartas com os mesmos traits, sinergias, arquétipos em que pode entrar e cartas parecidas que já existem.`,
    "",
  );
  for (const c of cards) {
    const d = c.data;
    const title = d.code ? `${d.nameEn} (${d.code})` : d.nameEn;
    lines.push(`## ${title}`, "");
    if (c.imageUrl) lines.push(`![${d.nameEn}](${c.imageUrl})`, "");
    const bonus = d.cardType === "PILOT" || d.pilotName ? "+" : "";
    const stats = [
      `**Tipo:** ${CARD_TYPE_PT[d.cardType] ?? d.cardType}`,
      `**Cor:** ${colorPt(d.color)}`,
      d.level != null || d.cost != null ? `**Nível / custo:** ${d.level ?? "—"} / ${d.cost ?? "—"}` : null,
      d.ap != null || d.hp != null ? `**AP / HP${bonus ? " do Piloto" : ""}:** ${bonus}${d.ap ?? "—"} / ${bonus}${d.hp ?? "—"}` : null,
      d.rarity ? `**Raridade:** ${d.rarity}` : null,
    ].filter(Boolean);
    lines.push(`- ${stats.join(" · ")}`);
    if (d.traits.length) lines.push(`- **Traits:** ${d.traits.join(", ")}`);
    if (d.linkText) lines.push(`- **Link:** ${d.linkText}`);
    if (d.pilotName) lines.push(`- **Também é Piloto:** ${d.pilotName}`);
    lines.push("");
    if (d.effectPt || d.effectEn) {
      lines.push(`**Efeito:** ${(d.effectPt || d.effectEn || "").replace(/\n+/g, " ")}`, "");
      if (d.effectPt && d.effectEn) lines.push(`> ${d.effectEn.replace(/\n+/g, " ")}`, "");
    }
    if (d.translated) {
      if (d.effectOriginal) lines.push(`> Texto original${d.nameOriginal ? ` (${d.nameOriginal})` : ""}: ${d.effectOriginal.replace(/\n+/g, " ")}`, "");
      lines.push(`*Carta revelada em japonês: nome, efeito, traits e Link em inglês e português são tradução nossa e podem mudar na versão oficial em inglês — atualizamos quando ela sair.*`, "");
    }
    if (c.take?.trim()) lines.push(`### Primeira leitura`, "", c.take.trim(), "");
    const a = c.analysis;
    if (a.sameTraits.length) {
      lines.push(`### Cartas com os mesmos traits`, "");
      for (const r of a.sameTraits) lines.push(`- ${cardRef(r.card.code, r.card.name)} — ${r.reason}${usageNote(r.decks)}`);
      lines.push("");
    }
    if (a.synergies.length) {
      lines.push(`### Sinergias no catálogo`, "");
      for (const r of a.synergies) lines.push(`- ${cardRef(r.card.code, r.card.name)} — ${r.reason}${usageNote(r.decks)}`);
      lines.push("");
    }
    if (a.archetypes.length) {
      lines.push(`### Arquétipos em que pode entrar`, "");
      for (const f of a.archetypes) {
        const core = f.sharedCoreCards.length ? ` Núcleo com trait em comum: ${f.sharedCoreCards.map((x) => cardRef(x.code, x.name)).join(", ")}.` : "";
        lines.push(`- **${f.archetype.name}** (${f.archetype.colors.map(colorPt).join("/")}) — ${Math.round(f.archetype.share * 100)}% das listas nos ${windowLabel}; ${f.reason}.${core}`);
      }
      lines.push("");
    }
    if (a.similar.length) {
      lines.push(`### Cartas parecidas já lançadas`, "", `Mesmo tipo, cor e custo:`, "");
      for (const s of a.similar) lines.push(`- ${cardRef(s.card.code, s.card.name)} — ${s.diff}${usageNote(s.decks)}`);
      lines.push("");
    }
    if (!a.sameTraits.length && !a.synergies.length && !a.archetypes.length && !a.similar.length) {
      lines.push(`*Ainda não há carta lançada com trait, sinergia ou números parecidos com esta no catálogo.*`, "");
    }
  }
  lines.push(`---`, "");
  const partial = cards.filter((c) => !isFullyRevealed(c.data)).length;
  const catalogNote =
    partial === 0
      ? "Elas entram no catálogo do Anaheim Hub como **prévia**: os textos podem mudar até a lista oficial em inglês, e nós atualizamos quando ela sair."
      : partial === cards.length
        ? PARTIAL_REVEAL_NOTE
        : "As reveladas por inteiro entram no catálogo do Anaheim Hub como **prévia**, e os textos podem mudar até a lista oficial em inglês; as outras entram quando a Bandai mostrar números e efeito.";
  lines.push(
    `As cartas foram reveladas pela Bandai nas apresentações oficiais e chegaram até nós pelos canais de spoilers da comunidade${opts.sourceUrls.length ? ` ([fonte](${opts.sourceUrls[0]}))` : ""}. ${catalogNote} Números de torneio: ${windowLabel}.`,
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------------------
// Resumo do dia (artigo + post)

const brDay = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(d);
const brIsoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

async function uniqueSlug(prisma: PrismaClient, base: string): Promise<string> {
  for (let i = 0; i < 50; i += 1) {
    const slug = i ? `${base}-${i + 1}` : base;
    if (!(await prisma.post.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${Date.now()}`;
}

/** "Primeira leitura" de cada carta e a abertura do artigo, pela IA, presa aos dados. `null` se nenhuma IA responder. */
export async function writeTakes(cards: DigestCard[], setCode: string | null): Promise<{ intro: string | null; takes: Map<string, string> } | null> {
  const facts = cards.map((c) => ({
    ref: c.data.code || c.data.nameEn,
    nome: c.data.nameEn,
    tipo: CARD_TYPE_PT[c.data.cardType],
    cor: colorPt(c.data.color),
    nivel: c.data.level,
    custo: c.data.cost,
    ap: c.data.ap,
    hp: c.data.hp,
    traits: c.data.traits,
    link: c.data.linkText,
    efeito: c.data.effectPt || c.data.effectEn,
    mesmosTraits: c.analysis.sameTraits.map((r) => r.card.name),
    sinergias: c.analysis.synergies.map((r) => `${r.card.name}: ${r.reason}`),
    arquetipos: c.analysis.archetypes.map((f) => `${f.archetype.name} (${Math.round(f.archetype.share * 100)}% das listas)`),
    parecidas: c.analysis.similar.map((s) => `${s.card.name}: ${s.diff}`),
  }));
  const prompt = `Você escreve para o Anaheim Hub, portal brasileiro de fãs do Gundam Card Game (não oficial).
Saíram spoilers${setCode ? ` de ${setCode}` : ""}. Com SOMENTE os dados abaixo, escreva:
- "intro": 2 a 3 frases abrindo o artigo do dia (quantas cartas, destaques).
- "takes": para cada carta, 2 a 4 frases de primeira leitura: o que o efeito faz na prática, com quais cartas e arquétipos listados ela conversa e em que situação brilha.
Regras: português do Brasil; não traduza nomes de cartas, personagens nem palavras-chave (Blocker, Breach, Deploy...); não invente números, cartas, resultados nem previsão de metagame; não fale em nome da Bandai.
Dados: ${JSON.stringify(facts)}
Responda APENAS com JSON: {"intro": "...", "takes": [{"ref": "<ref da carta>", "text": "..."}]}`;
  try {
    const { generateJsonWithAi } = await import("./spoilerAi.ts");
    const json = (await generateJsonWithAi(prompt)) as { intro?: unknown; takes?: Array<{ ref?: unknown; text?: unknown }> } | null;
    if (!json) return null;
    const takes = new Map<string, string>();
    for (const t of json.takes ?? []) if (typeof t.ref === "string" && typeof t.text === "string" && t.text.trim()) takes.set(t.ref, t.text.trim().slice(0, 900));
    return { intro: typeof json.intro === "string" ? json.intro.trim().slice(0, 600) : null, takes };
  } catch (err) {
    console.warn("[spoilers] texto da IA falhou, artigo sai só com os dados:", err instanceof Error ? err.message : err);
    return null;
  }
}

export type DigestDeps = { now?: () => Date; context?: SpoilerAnalysisContext; createPost?: (prisma: PrismaClient, digestId: string) => Promise<{ id: string }>; writeTakes?: typeof writeTakes };

/** Proposta anterior da mesma carta: a pendente é substituída; a publicada recebe a atualização. */
async function previousDigests(prisma: PrismaClient, codes: string[]) {
  if (!codes.length) return { pending: [], published: null };
  const list = await prisma.spoilerDigest.findMany({ where: { cardCodes: { hasSome: codes }, status: { in: ["PENDING_APPROVAL", "PUBLISHED"] } }, orderBy: { createdAt: "desc" } });
  return { pending: list.filter((d) => d.status === "PENDING_APPROVAL"), published: list.find((d) => d.status === "PUBLISHED" && d.articleId) ?? null };
}

/**
 * Uma proposta por mensagem nova do canal (as imagens da mesma mensagem vão juntas): artigo (rascunho em revisão) e
 * post do Instagram (aguardando aprovação). Devolve as propostas criadas (vazio = nada novo).
 */
export async function buildSpoilerDigests(prisma: PrismaClient, deps: DigestDeps = {}) {
  const now = (deps.now ?? (() => new Date()))();
  const pending = await prisma.spoilerCapture.findMany({ where: { status: "CAPTURED", digestId: null }, orderBy: { postedAt: "asc" } });
  if (!pending.length) return [];
  const byMessage = new Map<string, typeof pending>();
  for (const capture of pending) byMessage.set(capture.discordMessageId, [...(byMessage.get(capture.discordMessageId) ?? []), capture]);

  const context = deps.context ?? (await loadSpoilerAnalysisContext(prisma, now));
  const author =
    (process.env.SPOILER_AUTHOR_USERNAME
      ? await prisma.user.findFirst({ where: { username: process.env.SPOILER_AUTHOR_USERNAME, role: { in: [UserRole.ADMIN, UserRole.EDITOR] } }, select: { id: true } })
      : null) ??
    (await prisma.user.findFirst({ where: { role: UserRole.ADMIN }, orderBy: { createdAt: "asc" }, select: { id: true } }));
  if (!author) throw new Error("Nenhum usuário ADMIN para assinar o artigo de spoilers.");

  const created: Awaited<ReturnType<typeof prisma.spoilerDigest.update>>[] = [];
  for (const group of byMessage.values()) {
    const seen = new Set<string>();
    const cards: DigestCard[] = [];
    for (const capture of group) {
      const data = normalizeSpoilerCard({ isCard: true, ...(capture.extracted as Record<string, unknown>) });
      if (!data) continue;
      const key = data.code || data.nameEn.toLowerCase();
      if (seen.has(key)) continue; // mesma carta duas vezes na mesma mensagem
      seen.add(key);
      cards.push({ data, imageUrl: capture.imageUrl, inCatalog: Boolean(capture.cardModelId), analysis: analyzeSpoiler(data, context) });
    }
    const codes = cards.map((c) => c.data.code).filter((c): c is string => !!c);
    const setCodes = [...new Set(codes.map(setCodeOf).filter(Boolean))] as string[];
    const setCode = setCodes.length === 1 ? setCodes[0] : null;
    const language = cards.find((c) => c.data.language !== "en")?.data.language ?? "en";
    const prev = await previousDigests(prisma, codes);
    const ai = cards.length ? await (deps.writeTakes ?? writeTakes)(cards, setCode) : null;
    for (const c of cards) c.take = ai?.takes.get(c.data.code || c.data.nameEn) ?? null;

    const postedAt = group[group.length - 1].postedAt;
    const title = digestTitle(setCode, cards.map((c) => c.data), brDay(postedAt));
    const slugBase = cards.length === 1 && codes[0] ? `spoiler-${codes[0].toLowerCase()}` : `spoilers-${(setCode || "gcg").toLowerCase()}-${brIsoDay(postedAt)}`;
    const slug = await uniqueSlug(prisma, slugBase);
    const sourceUrls = [...new Set(group.map((p) => p.sourceUrl).filter((u): u is string => !!u))];

    const digest = await prisma.$transaction(async (tx) => {
      const d = await tx.spoilerDigest.create({ data: { setCode, cardCodes: codes, language, updatesArticleId: prev.published?.articleId ?? null } });
      let articleId: string | null = null;
      if (cards.length) {
        const article = await tx.post.create({
          data: {
            authorId: author.id,
            title,
            slug,
            excerpt:
              cards.length === 1 && !isFullyRevealed(cards[0].data)
                ? `Primeira imagem de ${cards[0].data.nameEn}${setCode ? `, de ${setCode}` : ""}. Números e efeito ainda não foram revelados.`
                : cards.length === 1
                ? `${cards[0].data.nameEn}${setCode ? `, de ${setCode},` : ""} com texto em português, sinergias, arquétipos e cartas parecidas.`
                : `${cards.length} cartas novas${setCode ? ` de ${setCode}` : ""} com texto em português, sinergias, arquétipos e cartas parecidas.`,
            contentMd: buildDigestMarkdown({ cards, setCode, intro: ai?.intro, windowLabel: context.windowLabel, sourceUrls }),
            coverImage: cards[0]?.imageUrl || null,
            tags: ["spoiler", ...(setCode ? [setCode.toLowerCase()] : [])],
            postType: PostType.PREVIEW,
            status: PostStatus.REVIEW,
            // spoiler diário: texto do modelo, fica fora do Google até alguém da equipe escrever a nota do instrutor
            aiDraft: true,
          },
        });
        articleId = article.id;
      }
      await tx.spoilerCapture.updateMany({ where: { id: { in: group.map((p) => p.id) } }, data: { status: "DIGESTED", digestId: d.id } });
      // proposta anterior da mesma carta ainda pendente (ex.: a versão em japonês): sai da fila, a nova a substitui
      for (const old of prev.pending) {
        await tx.spoilerDigest.update({ where: { id: old.id }, data: { status: "REJECTED" } });
        if (old.socialPostId) {
          await tx.socialMediaPost.updateMany({
            where: { id: old.socialPostId, status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "FAILED"] } },
            data: { status: "REJECTED", rejectedReason: language === "en" && old.language !== "en" ? "Substituída pela versão em inglês." : "Substituída por uma versão mais nova." },
          });
        }
      }
      return tx.spoilerDigest.update({ where: { id: d.id }, data: { articleId } });
    });
    if (!digest.articleId) continue;
    const post = await (deps.createPost ?? ((p, id) => import("./socialPublisherService.ts").then((m) => m.createSocialPostDraft(p, { type: SocialPostType.SPOILER_DIGEST, spoilerDigestId: id }))))(prisma, digest.id);
    created.push(await prisma.spoilerDigest.update({ where: { id: digest.id }, data: { socialPostId: post.id } }));
  }
  return created;
}

// ---------------------------------------------------------------------------------------------------------
// Aprovação

/** ✅ no post do resumo: ativa as cartas prévia (e a coleção criada por elas) e publica o artigo. Idempotente. */
export async function publishSpoilerDigestSite(prisma: PrismaClient, post: Pick<SocialMediaPost, "id" | "metadata">): Promise<void> {
  const digestId = spoilerDigestIdOf(post);
  if (!digestId) return;
  const digest = await prisma.spoilerDigest.findUnique({ where: { id: digestId }, include: { captures: { select: { cardModelId: true, extracted: true, imageUrl: true, status: true } } } });
  if (!digest || digest.status === "PUBLISHED") return;
  // dados lidos nesta proposta valem agora (ex.: a versão em inglês corrige a tradução da japonesa já publicada)
  const linked: string[] = [];
  for (const capture of digest.captures) {
    if (capture.status !== "DIGESTED") continue;
    const data = normalizeSpoilerCard({ isCard: true, ...(capture.extracted as Record<string, unknown>) });
    const result = data ? await upsertPreviewCard(prisma, data, catalogImageUrl(uploadRoot(), capture.imageUrl), { applyToPublished: true }) : null;
    if (result && !result.official) linked.push(result.cardModelId);
  }
  // proposta antiga, de antes desta regra, pode apontar para uma carta parcial: ela não é ativada
  const modelIds = [...new Set([...linked, ...digest.captures.filter((c) => !c.extracted || capturedFully(c.extracted)).map((c) => c.cardModelId).filter((id): id is string => !!id)])];
  const previewModels = await prisma.cardModel.findMany({ where: { id: { in: modelIds }, legalityStatus: "preview" }, select: { id: true } });
  const ids = previewModels.map((m) => m.id);
  const now = new Date();
  // versão nova de carta já publicada: o artigo antigo recebe o texto novo (mesmo link) e o rascunho desta proposta sai
  const draft = digest.updatesArticleId && digest.articleId ? await prisma.post.findUnique({ where: { id: digest.articleId }, select: { title: true, excerpt: true, contentMd: true, coverImage: true } }) : null;
  const articleOps: Prisma.PrismaPromise<unknown>[] = draft
    ? [
        prisma.post.update({ where: { id: digest.updatesArticleId! }, data: { title: draft.title, excerpt: draft.excerpt, contentMd: draft.contentMd, coverImage: draft.coverImage } }),
        prisma.post.delete({ where: { id: digest.articleId! } }),
      ]
    : digest.articleId
      ? [prisma.post.updateMany({ where: { id: digest.articleId, status: { not: PostStatus.PUBLISHED } }, data: { status: PostStatus.PUBLISHED, publishedAt: now } })]
      : [];
  await prisma.$transaction([
    prisma.cardModel.updateMany({ where: { id: { in: ids } }, data: { isActive: true, deletedAt: null } }),
    prisma.card.updateMany({ where: { cardModelId: { in: ids } }, data: { isActive: true, deletedAt: null } }),
    ...articleOps,
    prisma.spoilerDigest.update({ where: { id: digest.id }, data: { status: "PUBLISHED", publishedAt: now, ...(draft ? { articleId: digest.updatesArticleId } : {}) } }),
  ]);
  // artigo do spoiler e cartas prévias saem do cache de 404 e entram no sitemap
  // (efeito colateral: falhar aqui não desfaz nem atrapalha a publicação, que já foi gravada)
  const publishedArticleId = draft ? digest.updatesArticleId : digest.articleId;
  const publishedSlug = publishedArticleId
    ? await Promise.resolve()
        .then(() => prisma.post.findUnique({ where: { id: publishedArticleId }, select: { slug: true } }))
        .then((post) => post?.slug ?? null)
        .catch((error) => {
          console.warn("[spoilers] slug do artigo publicado indisponível:", error instanceof Error ? error.message : error);
          return null;
        })
    : null;
  // a carta abre pelo código (/cards/gd07-001); o id antigo só redireciona, mas sai do cache junto
  const cardCodes = await prisma.cardModel
    .findMany({ where: { id: { in: ids } }, select: { code: true } })
    .catch(() => [] as Array<{ code: string }>);
  publicContentChanged([...articlePaths(publishedSlug), ...ids.map((id) => `/cards/${id}`), ...cardCodes.map((c) => cardPath(c))]);
  // coleção criada automaticamente pelos spoilers aparece junto com as cartas
  const sets = await prisma.card.findMany({ where: { cardModelId: { in: ids }, setId: { not: null } }, select: { setId: true }, distinct: ["setId"] });
  for (const { setId } of sets) {
    const set = await prisma.cardSet.findUnique({ where: { id: setId! }, select: { isActive: true, metadataJson: true } });
    const auto = (set?.metadataJson as { autoCreatedBy?: string } | null)?.autoCreatedBy === "spoilers";
    if (set && !set.isActive && auto) await prisma.cardSet.update({ where: { id: setId! }, data: { isActive: true } });
  }
  // #spoilers público do Discord (uma vez por artigo; a versão em inglês sai como "atualizado")
  const { announceSpoilerDigest, queueDiscordAnnouncement } = await import("./discordAnnouncements.ts");
  queueDiscordAnnouncement("spoiler", () => announceSpoilerDigest(prisma, digest.id));
}

/** ❌ no post do resumo: marca o resumo como descartado (artigo e cartas ficam como rascunho). */
export async function rejectSpoilerDigest(prisma: PrismaClient, post: Pick<SocialMediaPost, "metadata">): Promise<void> {
  const digestId = spoilerDigestIdOf(post);
  if (digestId) await prisma.spoilerDigest.updateMany({ where: { id: digestId, status: "PENDING_APPROVAL" }, data: { status: "REJECTED" } });
}

export function spoilerDigestIdOf(post: Pick<SocialMediaPost, "metadata">): string | null {
  try {
    const id = (JSON.parse(post.metadata || "{}") as { spoilerDigestId?: unknown }).spoilerDigestId;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Vigia

let watching = false;
let ticking = false;

/** Um ciclo: captura e, se o canal ficou quieto, monta o resumo. */
export async function runSpoilerTick(prisma: PrismaClient, config: SpoilerConfig, deps: CaptureDeps & DigestDeps = {}) {
  if (ticking) return null;
  ticking = true;
  try {
    const capture = await captureNewSpoilers(prisma, config, deps);
    if (capture.captured || capture.failed) console.log(`[spoilers] ${capture.captured} spoiler(s) capturado(s), ${capture.failed} com falha`);
    const digests = await buildSpoilerDigests(prisma, deps);
    for (const d of digests) console.log(`[spoilers] proposta ${d.id} criada (${d.cardCodes.join(", ") || "sem código"}, ${d.language ?? "en"})`);
    return { capture, digests };
  } finally {
    ticking = false;
  }
}

export function startSpoilerWatcher(prisma: PrismaClient): boolean {
  const config = readSpoilerConfig();
  if (!config || watching) return false;
  watching = true;
  const tick = () => runSpoilerTick(prisma, config).catch((err) => console.error("[spoilers] ciclo falhou:", err instanceof Error ? err.message : err));
  // depois do 1º ciclo, uma vez por inicialização: imagem, cor e artigo das prévias que já estão no ar
  void tick()
    .then(() => import("./spoilerRepair.ts"))
    .then((repair) => repair.repairSpoilers(prisma))
    .catch((err) => console.error("[spoilers] conferência das prévias falhou:", err instanceof Error ? err.message : err));
  setInterval(() => void tick(), POLL_MS).unref();
  console.log(`[spoilers] vigiando o canal ${config.channelId} a cada ${POLL_MS / 60_000} min`);
  return true;
}
