import type { Express, RequestHandler } from "express";
import type { PrismaClient, UserRole } from "@prisma/client";

/**
 * Lixeira de cartas do admin.
 * `DELETE /api/cards/:id` e `DELETE /api/cards/prints/:printId` só ocultam (isActive=false + deletedAt), mas
 * `GET /api/cards` filtra sempre os ativos, então uma carta ocultada sumia do admin sem jeito de voltar
 * (mesmo gap que Coleções/Taxonomias tinham antes do commit 844519c). Aqui:
 * - GET  /api/admin/cards/trash                      → cartas (CardModel) e impressões ocultadas, mais recentes primeiro
 * - POST /api/admin/cards/:id/restore                → reativa a carta e as impressões apagadas junto com ela
 * - POST /api/admin/cards/prints/:printId/restore    → reativa uma impressão de uma carta que continua ativa
 */

type Deps = {
  prisma: PrismaClient;
  authRequired: RequestHandler;
  roleRequired: (roles: UserRole[]) => RequestHandler;
  /** mesma heurística da sincronização (server/index.ts) para escolher a impressão primária */
  pickRepresentativePrint: <T extends { id: string; nameEn: string; rarity: string | null; createdAt: Date }>(prints: T[]) => T;
};

/** Impressões apagadas "junto" com a carta: o DELETE grava deletedAt da carta e das impressões no mesmo pedido. */
export const RESTORE_WINDOW_MS = 60_000;

type PrintLike = { id: string; isActive: boolean; deletedAt: Date | null };

/**
 * Quais impressões voltar ao restaurar uma carta. As apagadas na mesma operação que a carta (até 1 min de
 * diferença) voltam; uma impressão apagada antes, de propósito, continua oculta. Se nenhuma cair na janela
 * (dado antigo, sem deletedAt), voltam todas as ocultas, porque uma carta ativa precisa de impressão.
 */
export function printsToRestore<T extends PrintLike>(modelDeletedAt: Date | null, prints: T[]): T[] {
  const hidden = prints.filter((p) => !p.isActive);
  if (!modelDeletedAt) return hidden;
  const together = hidden.filter(
    (p) => p.deletedAt && Math.abs(p.deletedAt.getTime() - modelDeletedAt.getTime()) <= RESTORE_WINDOW_MS,
  );
  const stillActive = prints.some((p) => p.isActive);
  return together.length || stillActive ? together : hidden;
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export function registerCardTrashRoutes(app: Express, deps: Deps) {
  const { prisma, authRequired, roleRequired, pickRepresentativePrint } = deps;
  // só tipo do Prisma aqui (sem import em tempo de execução): o teste roda sem o client gerado
  const adminOnly = [authRequired, roleRequired(["ADMIN" as UserRole])];

  app.get("/api/admin/cards/trash", ...adminOnly, async (req, res) => {
    const q = text(req.query.q, 80);
    const qWhere = q
      ? { OR: [{ code: { contains: q, mode: "insensitive" as const } }, { nameEn: { contains: q, mode: "insensitive" as const } }] }
      : {};
    const [models, prints] = await Promise.all([
      prisma.cardModel.findMany({
        where: { isActive: false, ...qWhere },
        orderBy: [{ deletedAt: "desc" }, { code: "asc" }],
        take: 100,
        select: {
          id: true,
          code: true,
          nameEn: true,
          namePt: true,
          cardType: true,
          deletedAt: true,
          prints: {
            select: { id: true, imageUrl: true, isPrimaryPrint: true, set: { select: { code: true } } },
            orderBy: [{ isPrimaryPrint: "desc" }, { createdAt: "asc" }],
            take: 1,
          },
          _count: { select: { prints: true } },
        },
      }),
      // só impressões soltas: as de uma carta inteira oculta voltam junto com ela
      prisma.card.findMany({
        where: { isActive: false, cardModel: { is: { isActive: true } }, ...qWhere },
        orderBy: [{ deletedAt: "desc" }, { code: "asc" }],
        take: 100,
        select: {
          id: true,
          code: true,
          nameEn: true,
          rarity: true,
          imageUrl: true,
          deletedAt: true,
          set: { select: { code: true } },
        },
      }),
    ]);
    res.json({
      models: models.map(({ prints: p, _count, ...m }) => ({
        ...m,
        imageUrl: p[0]?.imageUrl ?? null,
        setCode: p[0]?.set?.code ?? null,
        printCount: _count.prints,
      })),
      prints: prints.map(({ set, ...p }) => ({ ...p, setCode: set?.code ?? null })),
    });
  });

  app.post("/api/admin/cards/prints/:printId/restore", ...adminOnly, async (req, res) => {
    const printId = String(req.params.printId);
    const print = await prisma.card.findUnique({ where: { id: printId }, include: { cardModel: true } });
    if (!print) return res.status(404).json({ error: "Impressão não encontrada." });
    if (print.isActive) return res.json({ restored: 0 });
    if (print.cardModel && !print.cardModel.isActive) {
      return res.status(409).json({ error: "A carta desta impressão também está oculta — restaure a carta inteira." });
    }
    // ao ser apagada, a impressão primária passa o posto para outra; voltando, ela não disputa o posto
    const otherPrimary = print.cardModelId
      ? await prisma.card.count({ where: { cardModelId: print.cardModelId, isActive: true, isPrimaryPrint: true } })
      : 0;
    await prisma.card.update({
      where: { id: printId },
      data: { isActive: true, deletedAt: null, ...(otherPrimary > 0 ? { isPrimaryPrint: false } : {}) },
    });
    res.json({ restored: 1 });
  });

  app.post("/api/admin/cards/:id/restore", ...adminOnly, async (req, res) => {
    const id = String(req.params.id);
    const model = await prisma.cardModel.findUnique({
      where: { id },
      include: { prints: { select: { id: true, isActive: true, deletedAt: true, isPrimaryPrint: true, nameEn: true, rarity: true, createdAt: true } } },
    });
    if (!model) return res.status(404).json({ error: "Carta não encontrada." });

    const toRestore = printsToRestore(model.deletedAt, model.prints);
    const restoredIds = new Set(toRestore.map((p) => p.id));
    await prisma.$transaction(async (tx) => {
      await tx.cardModel.update({ where: { id }, data: { isActive: true, deletedAt: null } });
      if (restoredIds.size) {
        await tx.card.updateMany({ where: { id: { in: [...restoredIds] } }, data: { isActive: true, deletedAt: null } });
      }
      // a carta precisa de uma impressão primária ativa (a listagem mostra a primária)
      const active = model.prints.filter((p) => p.isActive || restoredIds.has(p.id));
      const primaries = active.filter((p) => p.isPrimaryPrint);
      if (active.length && primaries.length !== 1) {
        const next = pickRepresentativePrint(primaries.length ? primaries : active);
        await tx.card.updateMany({ where: { cardModelId: id, id: { not: next.id } }, data: { isPrimaryPrint: false } });
        await tx.card.update({ where: { id: next.id }, data: { isPrimaryPrint: true } });
      }
    });
    res.json({ restored: restoredIds.size });
  });
}
