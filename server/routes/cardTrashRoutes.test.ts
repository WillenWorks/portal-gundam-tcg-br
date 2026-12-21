/* eslint-disable @typescript-eslint/no-explicit-any -- banco em memória: linhas soltas, como o Prisma devolve */
import express, { type NextFunction, type Request, type Response } from "express";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { printsToRestore, registerCardTrashRoutes, RESTORE_WINDOW_MS } from "./cardTrashRoutes.ts";

type Row = Record<string, any>;
const T0 = new Date("2026-12-01T12:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

describe("printsToRestore", () => {
  const p = (id: string, isActive: boolean, deletedAt: Date | null) => ({ id, isActive, deletedAt });

  it("volta só as impressões apagadas junto com a carta", () => {
    const prints = [p("a", false, at(5)), p("b", false, at(-3 * 86_400_000)), p("c", false, at(RESTORE_WINDOW_MS - 1))];
    expect(printsToRestore(T0, prints).map((x) => x.id)).toEqual(["a", "c"]);
  });

  it("sem nenhuma na janela e nenhuma ativa, volta todas (a carta precisa de impressão)", () => {
    const prints = [p("a", false, null), p("b", false, at(-86_400_000))];
    expect(printsToRestore(T0, prints).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("sem deletedAt na carta (dado antigo), volta todas as ocultas", () => {
    expect(printsToRestore(null, [p("a", false, null), p("b", true, null)]).map((x) => x.id)).toEqual(["a"]);
  });
});

/* Banco em memória com só o que as rotas usam. */
function fakePrisma(db: { models: Row[]; cards: Row[] }) {
  const byWhere = (rows: Row[], where: Row = {}) =>
    rows.filter((r) =>
      Object.entries(where).every(([k, v]) => {
        if (v && typeof v === "object" && "in" in v) return v.in.includes(r[k]);
        if (v && typeof v === "object" && "not" in v) return r[k] !== v.not;
        return r[k] === v;
      }),
    );
  const prisma: any = {
    cardModel: {
      findUnique: async ({ where, include }: any) => {
        const m = db.models.find((r) => r.id === where.id);
        if (!m) return null;
        return include?.prints ? { ...m, prints: db.cards.filter((c) => c.cardModelId === m.id) } : m;
      },
      update: async ({ where, data }: any) => Object.assign(db.models.find((r) => r.id === where.id)!, data),
    },
    card: {
      findUnique: async ({ where }: any) => {
        const c = db.cards.find((r) => r.id === where.id);
        return c ? { ...c, cardModel: db.models.find((m) => m.id === c.cardModelId) ?? null } : null;
      },
      count: async ({ where }: any) => byWhere(db.cards, where).length,
      update: async ({ where, data }: any) => Object.assign(db.cards.find((r) => r.id === where.id)!, data),
      updateMany: async ({ where, data }: any) => {
        for (const c of byWhere(db.cards, where)) Object.assign(c, data);
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  };
  return prisma;
}

async function serve(db: { models: Row[]; cards: Row[] }, role = "ADMIN") {
  const app = express();
  app.use(express.json());
  registerCardTrashRoutes(app, {
    prisma: fakePrisma(db),
    authRequired: (_req: Request, _res: Response, next: NextFunction) => next(),
    roleRequired: (roles) => (_req, res, next) => (roles.includes(role as any) ? next() : res.status(403).json({ error: "forbidden" })),
    pickRepresentativePrint: (prints) => [...prints].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0],
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string) => fetch(base + path, { method: "POST" });
  return { post, close: () => server.close() };
}

const print = (id: string, extra: Row = {}) => ({
  id,
  cardModelId: "m1",
  nameEn: "Gundam",
  rarity: "C",
  createdAt: at(Number(id.replace(/\D/g, "")) || 0),
  isPrimaryPrint: false,
  isActive: true,
  deletedAt: null,
  ...extra,
});

describe("rotas da lixeira de cartas", () => {
  it("restaurar a carta volta as impressões apagadas junto e define uma primária", async () => {
    const db = {
      models: [{ id: "m1", isActive: false, deletedAt: T0 }],
      cards: [
        print("p1", { isActive: false, deletedAt: at(2), isPrimaryPrint: false }),
        print("p2", { isActive: false, deletedAt: at(3) }),
        print("p3", { isActive: false, deletedAt: at(-86_400_000) }), // apagada antes, de propósito
      ],
    };
    const s = await serve(db);
    const res = await s.post("/api/admin/cards/m1/restore");
    s.close();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ restored: 2 });
    expect(db.models[0]).toMatchObject({ isActive: true, deletedAt: null });
    expect(db.cards.map((c) => [c.id, c.isActive, c.isPrimaryPrint])).toEqual([
      ["p1", true, true],
      ["p2", true, false],
      ["p3", false, false],
    ]);
  });

  it("impressão de carta oculta não volta sozinha (409)", async () => {
    const db = { models: [{ id: "m1", isActive: false, deletedAt: T0 }], cards: [print("p1", { isActive: false, deletedAt: T0 })] };
    const s = await serve(db);
    const res = await s.post("/api/admin/cards/prints/p1/restore");
    s.close();
    expect(res.status).toBe(409);
    expect(db.cards[0].isActive).toBe(false);
  });

  it("impressão restaurada não disputa a primária com outra ativa", async () => {
    const db = {
      models: [{ id: "m1", isActive: true, deletedAt: null }],
      cards: [print("p1", { isPrimaryPrint: true }), print("p2", { isActive: false, deletedAt: T0, isPrimaryPrint: true })],
    };
    const s = await serve(db);
    const res = await s.post("/api/admin/cards/prints/p2/restore");
    s.close();
    expect(res.status).toBe(200);
    expect(db.cards.map((c) => [c.id, c.isActive, c.isPrimaryPrint])).toEqual([
      ["p1", true, true],
      ["p2", true, false],
    ]);
  });

  it("só ADMIN restaura", async () => {
    const db = { models: [{ id: "m1", isActive: false, deletedAt: T0 }], cards: [print("p1", { isActive: false, deletedAt: T0 })] };
    const s = await serve(db, "EDITOR");
    const res = await s.post("/api/admin/cards/m1/restore");
    s.close();
    expect(res.status).toBe(403);
    expect(db.models[0].isActive).toBe(false);
  });
});
