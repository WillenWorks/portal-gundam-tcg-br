/* eslint-disable @typescript-eslint/no-explicit-any -- banco em memória */
import { describe, expect, it } from "vitest";
import { NO_CARD, resolveRulingCard, rulingFields, withRulingCard } from "./rulingCardLink.ts";

const models = [{ id: "m1", code: "GD01-001", prints: [{ id: "p1" }] }, { id: "m2", code: "GD01-002", prints: [] }];
const prints = [{ id: "p1", code: "GD01-001", cardModelId: "m1" }, { id: "p1alt", code: "GD01-001-ALT", cardModelId: "m1" }, { id: "solta", code: "X-1", cardModelId: null }];
const match = (rows: any[], where: any) => rows.find((r) => where.OR.some((o: any) => Object.entries(o).every(([k, v]) => r[k] === v))) ?? null;
const prisma: any = {
  cardModel: { findFirst: async ({ where }: any) => match(models, where) },
  card: { findFirst: async ({ where }: any) => match(prints, where) },
};

describe("resolveRulingCard", () => {
  it("id da carta (o que o admin manda), código e id de impressão dão a mesma carta", async () => {
    expect(await resolveRulingCard(prisma, "m1")).toEqual({ cardId: "p1", cardModelId: "m1" });
    expect(await resolveRulingCard(prisma, " gd01-001 ")).toEqual({ cardId: "p1", cardModelId: "m1" });
    expect(await resolveRulingCard(prisma, "p1alt")).toEqual({ cardId: "p1alt", cardModelId: "m1" });
  });
  it("carta sem impressão ativa e impressão sem carta ainda vinculam o que existe", async () => {
    expect(await resolveRulingCard(prisma, "m2")).toEqual({ cardId: null, cardModelId: "m2" });
    expect(await resolveRulingCard(prisma, "solta")).toEqual({ cardId: "solta", cardModelId: null });
  });
  it("vazio = sem carta; desconhecida = undefined (a rota responde 400)", async () => {
    expect(await resolveRulingCard(prisma, "")).toEqual(NO_CARD);
    expect(await resolveRulingCard(prisma, null)).toEqual(NO_CARD);
    expect(await resolveRulingCard(prisma, "ZZ99-999")).toBeUndefined();
  });
});

describe("rulingFields", () => {
  it("só leva campos editáveis que vieram no pedido", () => {
    expect(rulingFields({ id: "x", cardId: "m1", title: " T ", sourceType: "OFFICIAL_FAQ", questionPt: "P?", answerPt: " ", createdAt: "2020" })).toEqual({
      title: "T",
      sourceType: "OFFICIAL_FAQ",
      questionPt: "P?",
      answerPt: null,
    });
    expect(rulingFields({ sourceType: "OUTRO" })).toEqual({});
    expect(rulingFields({ isActive: true })).toEqual({ isActive: true, deletedAt: null });
  });
});

describe("withRulingCard", () => {
  it("mostra a impressão de referência ou, sem ela, a carta", () => {
    expect(withRulingCard({ id: "r1", card: { id: "p1" }, cardModel: { id: "m1" } } as any)).toEqual({ id: "r1", card: { id: "p1" } });
    expect(withRulingCard({ id: "r2", card: null, cardModel: { id: "m1" } } as any)).toEqual({ id: "r2", card: { id: "m1" } });
  });
});
