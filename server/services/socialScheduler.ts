/* Agenda do Instagram rodando dentro da API (liga com SOCIAL_SCHEDULER_ENABLED=true).
 *
 * A cada 5 minutos:
 *  1. gera o rascunho de cada dia de post no formato do dia (ver socialSchedule.ts), SOCIAL_DRAFT_LEAD_HOURS antes
 *     do horário (posts de análise: SOCIAL_INSTRUCTOR_LEAD_HOURS, padrão 48 h, para dar tempo de escrever as dicas);
 *     uma vez só: o dia fica gravado em slotKey, único no banco; avisa no Discord;
 *  2. aprovação silenciosa: post só de dados da agenda (torneios, deck, carta, meta, Zero System) que ninguém descartou
 *     é aprovado sozinho no horário (SOCIAL_SILENT_APPROVAL=false desliga). Post de análise nunca: espera a Mesa do
 *     instrutor;
 *  3. publica os posts APROVADOS cujo horário já chegou;
 *  4. uma vez por dia, renova o token do Instagram (vale 60 dias) e apaga imagens de posts excluídos.
 * Post de análise não é publicado sem aprovação: fica esperando na Mesa do instrutor.
 *
 * Por que aqui e não num cron do GitHub: o agendamento do GitHub Actions atrasa de 3 a 7 horas. */
import { Prisma, SocialPostStatus, type PrismaClient, type SocialPostType } from "@prisma/client";
import { SILENT_APPROVAL_TYPES, silentApprovalEnabled } from "./instructorDesk.ts";
import { dueDraftSlots, readSocialScheduleConfig, slotKeyFor, type SocialPlanType } from "./socialSchedule.ts";

const TICK_MS = 5 * 60_000;
const TOKEN_CHECK_MS = 24 * 3600_000;

type Deps = {
  now?: () => Date;
  createDraft?: (prisma: PrismaClient, input: { scheduledFor: Date; slotKey: string; type: SocialPlanType; fallbackType?: SocialPlanType }) => Promise<unknown>;
  publish?: (prisma: PrismaClient, postId: string) => Promise<unknown>;
  approve?: (prisma: PrismaClient, postId: string) => Promise<unknown>;
  refreshToken?: (prisma: PrismaClient) => Promise<unknown>;
  instagramConfigured?: () => boolean;
};

let running = false;
let lastTokenCheck = 0;

/** Um ciclo da agenda (exportado para teste). */
export async function runSocialSchedulerTick(prisma: PrismaClient, deps: Deps = {}): Promise<{ drafted: string | null; published: number; silentlyApproved?: number }> {
  if (running) return { drafted: null, published: 0 };
  running = true;
  const now = (deps.now ?? (() => new Date()))();
  let drafted: string | null = null;
  let published = 0;
  let silentlyApproved = 0;
  try {
    const service = deps.createDraft && deps.publish && deps.approve ? null : await import("./socialPublisherService.ts");
    const ig = deps.instagramConfigured ? null : await import("./instagramPublisher.ts");
    const instagramConfigured = deps.instagramConfigured ?? (() => Boolean(ig?.readInstagramConfig()));

    // 1. rascunhos da agenda: o de hoje e os de análise que saem 48 h antes (um por ciclo, para não pesar)
    const config = readSocialScheduleConfig();
    for (const { slot, type, fallback } of dueDraftSlots(now, config)) {
      const slotKey = slotKeyFor(slot);
      const exists = await prisma.socialMediaPost.findUnique({ where: { slotKey }, select: { id: true } });
      if (exists) continue;
      try {
        await (deps.createDraft ?? service!.createSocialPostDraft)(prisma, { scheduledFor: slot, slotKey, type, fallbackType: fallback });
        drafted = slotKey;
      } catch (err) {
        // outro processo gerou o mesmo dia ao mesmo tempo: tudo bem
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      }
      break;
    }

    // limpeza diária das imagens de posts excluídos (com ou sem Instagram configurado)
    const daily = now.getTime() - lastTokenCheck >= TOKEN_CHECK_MS;
    if (daily && service) await service.cleanupOrphanSocialImages(prisma, now).catch(() => 0);

    // 2. aprovação silenciosa (só dados, horário chegado, ninguém descartou)
    if (silentApprovalEnabled()) {
      const silent = await prisma.socialMediaPost.findMany({
        where: { status: SocialPostStatus.PENDING_APPROVAL, type: { in: [...SILENT_APPROVAL_TYPES] as SocialPostType[] }, scheduledFor: { lte: now } },
        select: { id: true },
        orderBy: { scheduledFor: "asc" },
        take: 3,
      });
      for (const post of silent) {
        try {
          await (deps.approve ?? ((p: PrismaClient, id: string) => service!.approveSocialPost(p, id)))(prisma, post.id);
          silentlyApproved += 1;
        } catch (err) {
          console.warn("[socialScheduler] aprovação silenciosa falhou:", err instanceof Error ? err.message : err);
        }
      }
    }

    // 3. aprovados cujo horário chegou
    if (instagramConfigured()) {
      const due = await prisma.socialMediaPost.findMany({
        where: { status: SocialPostStatus.APPROVED, OR: [{ scheduledFor: null }, { scheduledFor: { lte: now } }] },
        select: { id: true },
        orderBy: { scheduledFor: "asc" },
        take: 3,
      });
      for (const post of due) {
        await (deps.publish ?? service!.publishApprovedPost)(prisma, post.id);
        published += 1;
      }

      // 4. token
      if (daily) await (deps.refreshToken ?? ig!.refreshInstagramTokenIfNeeded)(prisma);
    }
    if (daily) lastTokenCheck = now.getTime();
  } finally {
    running = false;
  }
  return { drafted, published, silentlyApproved };
}

export function startSocialScheduler(prisma: PrismaClient): void {
  if (process.env.SOCIAL_SCHEDULER_ENABLED !== "true") return;
  const tick = () =>
    runSocialSchedulerTick(prisma).catch((err) => {
      console.error("[socialScheduler] falha no ciclo:", err instanceof Error ? err.message : err);
    });
  setTimeout(tick, 60_000).unref();
  setInterval(tick, TICK_MS).unref();
  console.log("[socialScheduler] agenda do Instagram ligada");
}

/** Só para testes: zera o controle de renovação do token. */
export function resetSocialSchedulerState(): void {
  running = false;
  lastTokenCheck = 0;
}
