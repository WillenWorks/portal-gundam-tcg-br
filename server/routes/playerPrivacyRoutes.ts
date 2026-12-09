import { createHash } from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { UserRole } from "@prisma/client";
import { HIDDEN_PLAYER_NAME, isHiddenPlayerSlug } from "../../src/lib/hiddenPlayer.ts";
import { slugify } from "../vedaCore.ts";
import { publicContentChanged } from "../seoRefresh.ts";

/**
 * LGPD: o jogador pede para tirar o nome dele dos resultados de torneio.
 * - Público: POST /api/privacy/player-hide (com reCAPTCHA; sem conta). Vira pedido na fila do admin.
 * - Admin: GET /api/admin/privacy/player-requests, POST …/:id/approve e …/:id/reject.
 * Aprovar troca o nome por "Jogador oculto" em todos os resultados já gravados e grava o slug em HiddenPlayer, que
 * a importação de torneios respeita daqui em diante (prisma/import-tournaments.mjs).
 */

type Deps = {
  prisma: PrismaClient;
  authRequired: RequestHandler;
  roleRequired: (roles: UserRole[]) => RequestHandler;
  verifyRecaptcha: (token: string | undefined, action: string) => Promise<{ valid: boolean }>;
  /** existe perfil público com esse slug? */
  playerExists: (slug: string) => Promise<{ name: string } | null>;
  /** o índice de torneios em memória (5 min) deixa de valer */
  invalidatePlayerData: () => void;
  currentUserId: (req: Request) => string | undefined;
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Hash do IP com sal: dá para ver repetição (spam) sem guardar o IP. */
export function ipHash(ip: string | undefined, salt = process.env.IP_HASH_SALT || "anaheimhub"): string | null {
  if (!ip) return null;
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

/** Troca o nome do jogador por "Jogador oculto" nos resultados gravados. Devolve os torneios afetados. */
export async function hidePlayer(prisma: PrismaClient, slug: string, requestId: string | null): Promise<string[]> {
  const names = await prisma.tournamentEntry.findMany({ distinct: ["playerName"], select: { playerName: true } });
  const matching = names.map((n) => n.playerName).filter((name) => slugify(name) === slug);
  const affected = matching.length
    ? await prisma.tournamentEntry.findMany({ where: { playerName: { in: matching } }, select: { tournamentId: true }, distinct: ["tournamentId"] })
    : [];
  await prisma.$transaction([
    ...(matching.length ? [prisma.tournamentEntry.updateMany({ where: { playerName: { in: matching } }, data: { playerName: HIDDEN_PLAYER_NAME } })] : []),
    prisma.hiddenPlayer.upsert({ where: { slug }, create: { slug, requestId }, update: { requestId } }),
  ]);
  return affected.map((a) => a.tournamentId);
}

export function registerPlayerPrivacyRoutes(app: Express, deps: Deps) {
  const { prisma, authRequired, roleRequired } = deps;
  const admin = [authRequired, roleRequired([UserRole.ADMIN])];

  app.post("/api/privacy/player-hide", async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slug = text(body.slug, 120);
    if (!slug || isHiddenPlayerSlug(slug)) return res.status(400).json({ error: "Perfil inválido." });
    const check = await deps.verifyRecaptcha(typeof body.recaptchaToken === "string" ? body.recaptchaToken : undefined, "PLAYER_PRIVACY");
    if (!check.valid) return res.status(400).json({ error: "Não foi possível confirmar que o pedido veio de uma pessoa. Tente de novo." });
    const player = await deps.playerExists(slug);
    if (!player) return res.status(404).json({ error: "Perfil não encontrado." });

    // pedido repetido do mesmo perfil ainda na fila: não duplica
    const pending = await prisma.playerPrivacyRequest.findFirst({ where: { playerSlug: slug, status: "pending" }, select: { id: true } });
    if (!pending) {
      await prisma.playerPrivacyRequest.create({
        data: {
          playerSlug: slug,
          playerName: player.name,
          contact: text(body.contact, 200) || null,
          message: text(body.message, 2000) || null,
          ipHash: ipHash(req.ip),
        },
      });
    }
    res.status(201).json({ ok: true });
  });

  app.get("/api/admin/privacy/player-requests", ...admin, async (req, res) => {
    const status = text(req.query.status, 20) || "pending";
    const requests = await prisma.playerPrivacyRequest.findMany({
      where: status === "all" ? {} : { status },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, playerSlug: true, playerName: true, contact: true, message: true, status: true, createdAt: true, resolvedAt: true },
    });
    res.json({ requests });
  });

  app.post("/api/admin/privacy/player-requests/:id/approve", ...admin, async (req, res) => {
    const request = await prisma.playerPrivacyRequest.findUnique({ where: { id: String(req.params.id) } });
    if (!request) return res.status(404).json({ error: "Pedido não encontrado." });
    const tournaments = await hidePlayer(prisma, request.playerSlug, request.id);
    await prisma.playerPrivacyRequest.update({
      where: { id: request.id },
      data: { status: "done", resolvedAt: new Date(), resolvedById: deps.currentUserId(req) ?? null },
    });
    deps.invalidatePlayerData();
    publicContentChanged([`/jogadores/${request.playerSlug}`, ...tournaments.map((id) => `/torneios/${id}`), "/torneios", "/arquetipos"]);
    res.json({ ok: true, tournaments: tournaments.length });
  });

  app.post("/api/admin/privacy/player-requests/:id/reject", ...admin, async (req, res) => {
    const found = await prisma.playerPrivacyRequest.findUnique({ where: { id: String(req.params.id) }, select: { id: true } });
    if (!found) return res.status(404).json({ error: "Pedido não encontrado." });
    await prisma.playerPrivacyRequest.update({
      where: { id: found.id },
      data: { status: "rejected", resolvedAt: new Date(), resolvedById: deps.currentUserId(req) ?? null },
    });
    res.json({ ok: true });
  });
}
