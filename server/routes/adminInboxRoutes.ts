import type { Express, RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { UserRole } from "@prisma/client";
import { countInstructorQueue } from "../services/instructorDesk.ts";
import { countPendingPilotTips } from "../services/pilotReports.ts";

/**
 * Caixa de entrada do admin: quantos itens esperam alguém olhar (pedidos LGPD, Mesa do instrutor, relatos de piloto…).
 * O site mostra o total no botão "Admin" do topo e o número em cada item do menu do painel.
 * Cada fila entra como um contador; uma fila que ainda não existe no banco conta zero em vez de derrubar a rota.
 */
export type AdminInboxCounter = {
  key: string;
  label: string;
  href: string;
  count: (prisma: PrismaClient) => Promise<number>;
};

export const adminInboxCounters: AdminInboxCounter[] = [
  {
    key: "mesa",
    label: "Mesa do instrutor",
    href: "/admin/mesa",
    count: countInstructorQueue,
  },
  {
    key: "pilot-tips",
    label: "Dicas da comunidade",
    href: "/admin/mesa",
    count: countPendingPilotTips,
  },
  {
    key: "privacy",
    label: "Pedidos de privacidade",
    href: "/admin/privacidade",
    count: (prisma) => prisma.playerPrivacyRequest.count({ where: { status: "pending" } }),
  },
];

export type AdminInbox = { total: number; items: Array<{ key: string; label: string; href: string; count: number }> };

export async function readAdminInbox(prisma: PrismaClient, counters = adminInboxCounters): Promise<AdminInbox> {
  const items = await Promise.all(
    counters.map(async (c) => ({ key: c.key, label: c.label, href: c.href, count: await c.count(prisma).catch(() => 0) })),
  );
  return { total: items.reduce((sum, i) => sum + i.count, 0), items };
}

export function registerAdminInboxRoutes(
  app: Express,
  deps: { prisma: PrismaClient; authRequired: RequestHandler; roleRequired: (roles: UserRole[]) => RequestHandler },
) {
  app.get("/api/admin/inbox", deps.authRequired, deps.roleRequired([UserRole.ADMIN]), async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await readAdminInbox(deps.prisma));
  });
}
