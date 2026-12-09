/* Relatório de Piloto: formulário da comunidade nas páginas de carta e deck (ver o restante abaixo). */
import type { PrismaClient } from "@prisma/client";
import type { PredictionSummary } from "./socialSeries.ts";

export async function predictionSummaryForCard(_prisma: PrismaClient, _cardCode: string): Promise<PredictionSummary | null> {
  return null;
}
