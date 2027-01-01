/* Relatório de Piloto: formulário da comunidade nas páginas de carta e de deck (arquétipo), no próprio site.
 *
 * - Uma resposta por conta por item, modo e temporada (responder de novo atualiza). Sem conta: uma por IP (guardado
 *   só em hash) por item, modo e temporada. Peso 1 logado, 0,5 anônimo. reCAPTCHA em todo envio.
 * - "A comunidade diz" só aparece com 5+ respostas, com o n visível.
 * - Dica livre vai só para a fila do admin (Mesa do instrutor); post cita só com autorização da pessoa.
 * - Carta em prévia (spoiler) responde no modo "prediction", guardado à parte para o "Previsão × realidade".
 * Nenhuma recompensa é prometida. */
import type { PrismaClient } from "@prisma/client";
import {
  aggregateLines,
  aggregatePilotReports,
  cleanAnswers,
  PILOT_TIP_MAX,
  PILOT_WEIGHT_ANONYMOUS,
  PILOT_WEIGHT_LOGGED,
  type PilotAggregate,
  type PilotItemType,
  type PilotReportMode,
} from "../../src/lib/pilotReportQuestions.ts";
import { archetypeSlugs } from "../../src/lib/veda/archetypeNames.ts";
import type { PredictionSummary } from "./socialSeries.ts";

export class PilotReportError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Temporada marcada como atual; sem ela, o trimestre (ex.: 2026-T4). */
export async function currentPilotSeason(prisma: PrismaClient, now = new Date()): Promise<string> {
  const season = await prisma.season.findFirst({ where: { isCurrent: true }, select: { code: true } }).catch(() => null);
  return season?.code ?? `${now.getUTCFullYear()}-T${Math.floor(now.getUTCMonth() / 3) + 1}`;
}

export const normalizeItemKey = (itemType: PilotItemType, key: string) =>
  itemType === "card" ? key.trim().toUpperCase().slice(0, 40) : key.trim().toLowerCase().slice(0, 120);

/** Modo do item: carta em prévia (spoiler) recebe palpites; o resto, avaliação. */
export async function pilotModeFor(prisma: PrismaClient, itemType: PilotItemType, key: string): Promise<PilotReportMode> {
  if (itemType !== "card") return "review";
  const model = await prisma.cardModel.findUnique({ where: { code: key }, select: { legalityStatus: true } }).catch(() => null);
  return model?.legalityStatus === "preview" ? "prediction" : "review";
}

async function reportsFor(prisma: PrismaClient, itemType: PilotItemType, itemKey: string, mode: PilotReportMode, season: string | null) {
  return prisma.pilotReport.findMany({
    // deck que já teve outro nome: os relatos do endereço antigo continuam contando
    where: { itemType, itemKey: itemType === "archetype" ? { in: archetypeSlugs(itemKey) } : itemKey, mode, ...(season ? { season } : {}) },
    select: { answers: true, weight: true },
    take: 5000,
  });
}

export async function pilotAggregate(prisma: PrismaClient, itemType: PilotItemType, itemKey: string, mode: PilotReportMode, season: string | null): Promise<{ count: number; aggregate: PilotAggregate | null }> {
  const rows = await reportsFor(prisma, itemType, itemKey, mode, season);
  const reports = rows.map((r) => ({ answers: (r.answers ?? {}) as Record<string, unknown>, weight: r.weight }));
  return { count: reports.length, aggregate: aggregatePilotReports(itemType, mode, reports) };
}

export type SubmitInput = {
  itemType: PilotItemType;
  itemKey: string;
  answers: unknown;
  tip?: unknown;
  quoteConsent?: unknown;
  quoteName?: unknown;
  consent?: unknown;
  userId?: string | null;
  userName?: string | null;
  ipHash: string | null;
};

/** Grava (ou atualiza) a resposta. Quem chama já conferiu o reCAPTCHA e se o item existe. */
export async function submitPilotReport(prisma: PrismaClient, input: SubmitInput, now = new Date()) {
  if (input.consent !== true) throw new PilotReportError("Marque a autorização de uso das respostas para enviar.", 400);
  const itemKey = normalizeItemKey(input.itemType, input.itemKey);
  const mode = await pilotModeFor(prisma, input.itemType, itemKey);
  const answers = cleanAnswers(input.itemType, mode, input.answers);
  if (!answers) throw new PilotReportError("Responda pelo menos uma pergunta.", 400);
  const season = await currentPilotSeason(prisma, now);
  const tip = typeof input.tip === "string" ? input.tip.trim().slice(0, PILOT_TIP_MAX) : "";
  const quoteConsent = input.quoteConsent === true && !!tip;
  const quoteName = quoteConsent ? (input.userName || (typeof input.quoteName === "string" ? input.quoteName.trim().slice(0, 40) : "") || null) : null;
  const data = {
    answers,
    weight: input.userId ? PILOT_WEIGHT_LOGGED : PILOT_WEIGHT_ANONYMOUS,
    tip: tip || null,
    tipStatus: tip ? "pending" : null,
    quoteConsent,
    quoteName,
    ipHash: input.ipHash,
  };
  const key = { itemType: input.itemType, itemKey, mode, season };
  if (input.userId) {
    await prisma.pilotReport.upsert({
      where: { itemType_itemKey_mode_season_userId: { ...key, userId: input.userId } },
      create: { ...key, ...data, userId: input.userId },
      update: data,
    });
  } else {
    const existing = input.ipHash ? await prisma.pilotReport.findFirst({ where: { ...key, userId: null, ipHash: input.ipHash }, select: { id: true } }) : null;
    if (existing) await prisma.pilotReport.update({ where: { id: existing.id }, data });
    else await prisma.pilotReport.create({ data: { ...key, ...data } });
  }
  return { mode, season, ...(await pilotAggregate(prisma, input.itemType, itemKey, mode, season)) };
}

/** Palpites da comunidade sobre um spoiler (todas as temporadas), para o post "Spoiler analisado". */
export async function predictionSummaryForCard(prisma: PrismaClient, cardCode: string): Promise<PredictionSummary | null> {
  const { aggregate } = await pilotAggregate(prisma, "card", normalizeItemKey("card", cardCode), "prediction", null);
  return aggregate ? { n: aggregate.n, lines: aggregateLines(aggregate) } : null;
}

/** Avaliação da comunidade na temporada atual (Manual do Piloto). */
export async function reviewSummaryForCard(prisma: PrismaClient, cardCode: string): Promise<PredictionSummary | null> {
  const { aggregate } = await pilotAggregate(prisma, "card", normalizeItemKey("card", cardCode), "review", await currentPilotSeason(prisma));
  return aggregate ? { n: aggregate.n, lines: aggregateLines(aggregate) } : null;
}

/** Previsão × realidade: palpites de quando era spoiler contra a avaliação de agora. */
export async function predictionVsReality(prisma: PrismaClient, cardCode: string) {
  const code = normalizeItemKey("card", cardCode);
  const [prediction, review] = await Promise.all([
    pilotAggregate(prisma, "card", code, "prediction", null),
    pilotAggregate(prisma, "card", code, "review", await currentPilotSeason(prisma)),
  ]);
  return { prediction: prediction.aggregate, review: review.aggregate };
}

export const countPendingPilotTips = (prisma: PrismaClient) => prisma.pilotReport.count({ where: { tipStatus: "pending" } });
