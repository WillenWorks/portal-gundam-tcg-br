import type { PrismaClient } from "@prisma/client";

/**
 * Vínculo de uma ruling com a carta.
 * A ruling vale para a CARTA (CardModel), não para uma impressão: é por `cardModelId` que a página da carta, o
 * HTML para buscadores e o assistente de regras a encontram. `cardId` guarda só a impressão de referência.
 * O admin manda o id que a listagem de cartas devolve (o do CardModel); link antigo ou importação pode mandar o
 * id de uma impressão ou o código. Os três viram o mesmo par.
 */
export type RulingCardLink = { cardId: string | null; cardModelId: string | null };
export const NO_CARD: RulingCardLink = { cardId: null, cardModelId: null };

type Db = Pick<PrismaClient, "card" | "cardModel">;

/** `undefined` = a carta informada não existe; `NO_CARD` = nenhuma carta informada */
export async function resolveRulingCard(prisma: Db, ref: string | null | undefined): Promise<RulingCardLink | undefined> {
  const value = typeof ref === "string" ? ref.trim() : "";
  if (!value) return NO_CARD;
  const code = value.toUpperCase();
  const model = await prisma.cardModel.findFirst({
    where: { OR: [{ id: value }, { code }] },
    select: { id: true, prints: { where: { isActive: true }, orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "asc" }], take: 1, select: { id: true } } },
  });
  if (model) return { cardModelId: model.id, cardId: model.prints[0]?.id ?? null };
  const print = await prisma.card.findFirst({
    where: { OR: [{ id: value }, { code }] },
    orderBy: { isPrimaryPrint: "desc" },
    select: { id: true, cardModelId: true },
  });
  return print ? { cardId: print.id, cardModelId: print.cardModelId } : undefined;
}

const TEXT_FIELDS = ["questionEn", "answerEn", "questionPt", "answerPt", "examplePlayPt", "originalUrl", "relatedKeyword", "relatedPhase", "translationStatus"] as const;
const SOURCE_TYPES = ["OFFICIAL_RULES", "OFFICIAL_FAQ", "COMMUNITY_EXPLAINER"];

/** só os campos editáveis de uma ruling, e só os que vieram no pedido (o vínculo com a carta é resolvido à parte) */
export function rulingFields(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof body.title === "string") out.title = body.title.trim();
  if (typeof body.sourceType === "string" && SOURCE_TYPES.includes(body.sourceType)) out.sourceType = body.sourceType;
  for (const key of TEXT_FIELDS) {
    if (body[key] !== undefined) out[key] = typeof body[key] === "string" && (body[key] as string).trim() ? body[key] : null;
  }
  if (body.officialUpdatedAt !== undefined) {
    const date = body.officialUpdatedAt ? new Date(String(body.officialUpdatedAt)) : null;
    out.officialUpdatedAt = date && !Number.isNaN(date.getTime()) ? date : null;
  }
  if (typeof body.isActive === "boolean") {
    out.isActive = body.isActive;
    out.deletedAt = body.isActive ? null : new Date();
  }
  return out;
}

/** a carta que a tela mostra: a impressão de referência ou, sem ela, os dados da própria carta */
export function withRulingCard<C, M>(ruling: { card: C | null; cardModel: M | null }) {
  const { cardModel, ...rest } = ruling;
  return { ...rest, card: ruling.card ?? cardModel ?? null };
}
