/* Relatório de Piloto (formulário da comunidade): ver server/services/pilotReports.ts. */
import type { Express, Request, RequestHandler, Response } from "express";
import { UserRole, type PrismaClient } from "@prisma/client";
import { movedArchetypeSlug } from "../../src/lib/veda/archetypeNames.ts";
import { questionsFor, type PilotItemType } from "../../src/lib/pilotReportQuestions.ts";
import {
  currentPilotSeason,
  normalizeItemKey,
  pilotAggregate,
  pilotModeFor,
  PilotReportError,
  submitPilotReport,
} from "../services/pilotReports.ts";
import { ipHash } from "./playerPrivacyRoutes.ts";

type Deps = {
  prisma: PrismaClient;
  authOptional: RequestHandler;
  authRequired: RequestHandler;
  roleRequired: (roles: UserRole[]) => RequestHandler;
  verifyRecaptcha: (token: string | undefined, action: string) => Promise<{ valid: boolean }>;
  /** o arquétipo existe no índice de torneios? */
  archetypeExists: (slug: string) => Promise<boolean>;
  currentUser: (req: Request) => { userId: string; username?: string | null } | null;
};

const ITEM_TYPES = new Set<PilotItemType>(["card", "archetype"]);

export function registerPilotReportRoutes(app: Express, deps: Deps) {
  const { prisma } = deps;
  const admin = [deps.authRequired, deps.roleRequired([UserRole.ADMIN])];

  async function resolveItem(req: Request): Promise<{ itemType: PilotItemType; itemKey: string } | null> {
    const itemType = String(req.params.itemType) as PilotItemType;
    if (!ITEM_TYPES.has(itemType)) return null;
    const itemKey = normalizeItemKey(itemType, String(req.params.itemKey ?? ""));
    if (!itemKey) return null;
    if (itemType === "card") {
      // a chave é sempre o código da carta-modelo: o código de uma impressão (paralela, promo) cai na carta dela
      const model = await prisma.cardModel.findUnique({ where: { code: itemKey }, select: { code: true } }).catch(() => null);
      if (model) return { itemType, itemKey: model.code };
      const print = await prisma.card
        .findFirst({ where: { code: itemKey, deletedAt: null }, orderBy: { isPrimaryPrint: "desc" }, select: { cardModel: { select: { code: true } } } })
        .catch(() => null);
      return print?.cardModel?.code ? { itemType, itemKey: print.cardModel.code } : null;
    }
    const slug = movedArchetypeSlug(itemKey) ?? itemKey;
    return (await deps.archetypeExists(slug)) ? { itemType, itemKey: slug } : null;
  }

  app.get("/api/pilot-reports/:itemType/:itemKey", deps.authOptional, async (req: Request, res: Response) => {
    try {
      const item = await resolveItem(req);
      if (!item) return res.status(404).json({ error: "Item não encontrado." });
      const mode = await pilotModeFor(prisma, item.itemType, item.itemKey);
      const season = await currentPilotSeason(prisma);
      const user = deps.currentUser(req);
      const mine = user
        ? await prisma.pilotReport.findUnique({
            where: { itemType_itemKey_mode_season_userId: { ...item, mode, season, userId: user.userId } },
            select: { answers: true, tip: true, quoteConsent: true },
          })
        : null;
      const { count, aggregate } = await pilotAggregate(prisma, item.itemType, item.itemKey, mode, mode === "prediction" ? null : season);
      res.set("Cache-Control", "no-store");
      res.json({ mode, season, questions: questionsFor(item.itemType, mode), count, aggregate, mine });
    } catch (err) {
      console.error("[pilotReports]", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Falha ao carregar o Relatório de Piloto." });
    }
  });

  app.post("/api/pilot-reports/:itemType/:itemKey", deps.authOptional, async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const item = await resolveItem(req);
      if (!item) return res.status(404).json({ error: "Item não encontrado." });
      const check = await deps.verifyRecaptcha(typeof body.recaptchaToken === "string" ? body.recaptchaToken : undefined, "PILOT_REPORT");
      if (!check.valid) return res.status(400).json({ error: "Não foi possível confirmar que a resposta veio de uma pessoa. Tente de novo." });
      const user = deps.currentUser(req);
      const result = await submitPilotReport(prisma, {
        ...item,
        answers: body.answers,
        tip: body.tip,
        quoteConsent: body.quoteConsent,
        quoteName: body.quoteName,
        consent: body.consent,
        userId: user?.userId ?? null,
        userName: user?.username ?? null,
        ipHash: ipHash(req.ip),
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof PilotReportError) return res.status(err.status).json({ error: err.message });
      console.error("[pilotReports]", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Falha ao enviar." });
    }
  });

  // dicas livres: fila do admin (Mesa do instrutor). Aprovar só libera para leitura/uso; citar exige quoteConsent.
  app.get("/api/admin/pilot-tips", ...admin, async (req: Request, res: Response) => {
    const status = String(req.query.status ?? "pending");
    const tips = await prisma.pilotReport.findMany({
      where: { tip: { not: null }, ...(status === "all" ? {} : { tipStatus: status }) },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, itemType: true, itemKey: true, mode: true, tip: true, tipStatus: true, quoteConsent: true, quoteName: true, weight: true, createdAt: true },
    });
    res.json({ tips });
  });

  app.post("/api/admin/pilot-tips/:id", ...admin, async (req: Request, res: Response) => {
    const status = String((req.body ?? {}).status ?? "");
    if (status !== "approved" && status !== "hidden") return res.status(400).json({ error: "Status inválido." });
    const updated = await prisma.pilotReport.updateMany({ where: { id: String(req.params.id), tip: { not: null } }, data: { tipStatus: status } });
    if (!updated.count) return res.status(404).json({ error: "Dica não encontrada." });
    res.json({ ok: true });
  });
}
