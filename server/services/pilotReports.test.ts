import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { PilotReportError, submitPilotReport } from "./pilotReports.ts";

function fakePrisma(opts: { legality?: string; existing?: { id: string } | null } = {}) {
  const pilotReport = {
    upsert: vi.fn(async () => ({})),
    create: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    findFirst: vi.fn(async () => opts.existing ?? null),
    findMany: vi.fn(async () => []),
  };
  const prisma = {
    pilotReport,
    season: { findFirst: vi.fn(async () => ({ code: "2026-S4" })) },
    cardModel: { findUnique: vi.fn(async () => ({ legalityStatus: opts.legality ?? "legal" })) },
  };
  return { prisma: prisma as unknown as PrismaClient, pilotReport };
}

const base = { itemType: "card" as const, itemKey: "gd01-001", answers: { power: 4 }, consent: true, ipHash: "abc" };

describe("submitPilotReport", () => {
  it("exige a autorização de uso", async () => {
    const { prisma } = fakePrisma();
    await expect(submitPilotReport(prisma, { ...base, consent: false })).rejects.toBeInstanceOf(PilotReportError);
  });

  it("exige ao menos uma resposta válida", async () => {
    const { prisma } = fakePrisma();
    await expect(submitPilotReport(prisma, { ...base, answers: { power: 9 } })).rejects.toThrow("pelo menos uma");
  });

  it("conta logada: upsert com peso 1, código normalizado e temporada atual", async () => {
    const { prisma, pilotReport } = fakePrisma();
    const out = await submitPilotReport(prisma, { ...base, userId: "u1", userName: "amuro", tip: " jogue no turno 3 ", quoteConsent: true });
    expect(out).toMatchObject({ mode: "review", season: "2026-S4", count: 0, aggregate: null });
    const call = (pilotReport.upsert.mock.calls[0] as unknown as [{ where: unknown; create: Record<string, unknown> }])[0];
    expect(call.where).toEqual({ itemType_itemKey_mode_season_userId: { itemType: "card", itemKey: "GD01-001", mode: "review", season: "2026-S4", userId: "u1" } });
    expect(call.create).toMatchObject({ weight: 1, tip: "jogue no turno 3", tipStatus: "pending", quoteConsent: true, quoteName: "amuro" });
  });

  it("sem conta: peso 0,5 e atualiza a resposta do mesmo IP", async () => {
    const { prisma, pilotReport } = fakePrisma({ existing: { id: "r1" } });
    await submitPilotReport(prisma, base);
    expect(pilotReport.create).not.toHaveBeenCalled();
    const call = (pilotReport.update.mock.calls[0] as unknown as [{ where: unknown; data: Record<string, unknown> }])[0];
    expect(call.where).toEqual({ id: "r1" });
    expect(call.data).toMatchObject({ weight: 0.5, tip: null, tipStatus: null, quoteConsent: false, quoteName: null });
  });

  it("autorização de citação sem dica não vale", async () => {
    const { prisma, pilotReport } = fakePrisma();
    await submitPilotReport(prisma, { ...base, quoteConsent: true, quoteName: "char" });
    const call = (pilotReport.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0];
    expect(call.data).toMatchObject({ quoteConsent: false, quoteName: null });
  });

  it("carta em prévia vira palpite (modo prediction)", async () => {
    const { prisma } = fakePrisma({ legality: "preview" });
    await expect(submitPilotReport(prisma, { ...base, answers: { role: "early" } })).rejects.toThrow("pelo menos uma");
    const out = await submitPilotReport(prisma, { ...base, answers: { impact: "none" } });
    expect(out.mode).toBe("prediction");
  });
});
