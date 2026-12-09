import { describe, expect, it, vi } from "vitest";
import { hidePlayer, ipHash } from "./playerPrivacyRoutes.ts";

describe("ipHash", () => {
  it("não guarda o IP e é estável com o mesmo sal", () => {
    const a = ipHash("203.0.113.7", "sal");
    expect(a).not.toContain("203.0.113.7");
    expect(a).toHaveLength(32);
    expect(ipHash("203.0.113.7", "sal")).toBe(a);
    expect(ipHash("203.0.113.7", "outro")).not.toBe(a);
    expect(ipHash(undefined)).toBeNull();
  });
});

describe("hidePlayer", () => {
  it("troca todas as grafias do mesmo perfil e grava o slug oculto", async () => {
    const updateMany = vi.fn((args) => ({ op: "update", args }));
    const upsert = vi.fn((args) => ({ op: "upsert", args }));
    const prisma = {
      tournamentEntry: {
        findMany: vi.fn(async (args: { distinct: string[] }) =>
          args.distinct[0] === "playerName"
            ? [{ playerName: "João Silva" }, { playerName: "joao silva" }, { playerName: "Outro" }]
            : [{ tournamentId: "t1" }, { tournamentId: "t2" }],
        ),
        updateMany,
      },
      hiddenPlayer: { upsert },
      $transaction: vi.fn(async (ops: unknown[]) => ops),
    };
    const tournaments = await hidePlayer(prisma as never, "joao-silva", "req1");
    expect(tournaments).toEqual(["t1", "t2"]);
    expect(updateMany).toHaveBeenCalledWith({ where: { playerName: { in: ["João Silva", "joao silva"] } }, data: { playerName: "Jogador oculto" } });
    expect(upsert).toHaveBeenCalledWith({ where: { slug: "joao-silva" }, create: { slug: "joao-silva", requestId: "req1" }, update: { requestId: "req1" } });
  });
});
