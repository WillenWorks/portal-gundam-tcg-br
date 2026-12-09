/* Mesa do instrutor (admin): fila, IA complementar e aprovação com as dicas de jogadas. Ver server/services/instructorDesk.ts. */
import path from "node:path";
import type { Express, Request, RequestHandler, Response } from "express";
import { UserRole, type PrismaClient } from "@prisma/client";
import {
  complementInstructorText,
  DeskError,
  INSTRUCTOR_TEXT_MAX,
  listInstructorQueue,
  needsInstructor,
  saveInstructorText,
  deskContext,
} from "../services/instructorDesk.ts";

const fail = (res: Response, err: unknown, fallback: string) => {
  const status = err instanceof DeskError ? err.status : typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : 500;
  if (status >= 500 && !(err instanceof DeskError)) console.error("[mesa]", err instanceof Error ? err.message : err);
  res.status(status).json({ error: err instanceof Error && err.message ? err.message : fallback });
};

const textField = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : undefined);

export function registerInstructorDeskRoutes(
  app: Express,
  deps: { prisma: PrismaClient; authRequired: RequestHandler; roleRequired: (roles: UserRole[]) => RequestHandler },
) {
  const { prisma } = deps;
  const admin = [deps.authRequired, deps.roleRequired([UserRole.ADMIN])];

  app.get("/api/admin/mesa", ...admin, async (_req: Request, res: Response) => {
    try {
      const posts = await listInstructorQueue(prisma);
      res.json({
        posts: posts.map(({ metadata, ...post }) => {
          const ctx = deskContext({ title: post.title, caption: post.caption, metadata });
          return { ...post, needsInstructor: needsInstructor(post.type), sources: ctx.sources, facts: ctx.facts.slice(2) };
        }),
      });
    } catch (err) {
      fail(res, err, "Falha ao carregar a Mesa.");
    }
  });

  app.post("/api/admin/mesa/:id/complement", ...admin, async (req: Request, res: Response) => {
    try {
      const draft = textField((req.body ?? {}).draft, INSTRUCTOR_TEXT_MAX) ?? "";
      res.json(await complementInstructorText(prisma, String(req.params.id), draft));
    } catch (err) {
      fail(res, err, "A IA não respondeu.");
    }
  });

  // grava as dicas (com as travas), põe o slide "Dicas do instrutor" no carrossel e aprova (agenda ou publica)
  app.post("/api/admin/mesa/:id/approve", ...admin, async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = String(req.params.id);
    try {
      const service = await import("../services/socialPublisherService.ts");
      const { instructorNoteSlideHtml } = await import("../services/socialSlides.ts");
      await saveInstructorText(
        prisma,
        id,
        { text: textField(body.text, INSTRUCTOR_TEXT_MAX) ?? "", draft: textField(body.draft, INSTRUCTOR_TEXT_MAX) },
        {
          renderNoteSlide: async (post, text) => {
            const [url] = await service.renderDraftSlides(`${path.basename(post.id)}-dicas`, [instructorNoteSlideHtml(text, post.title || "Análise")]);
            return url ?? null;
          },
        },
      );
      const result = await service.approveSocialPost(prisma, id, {
        title: textField(body.title, 200),
        caption: textField(body.caption, 5000),
      });
      res.json(result);
    } catch (err) {
      fail(res, err, "Falha ao aprovar.");
    }
  });
}
