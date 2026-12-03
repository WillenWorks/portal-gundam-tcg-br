import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { loadVedaData } from "./vedaService.ts";

describe("loadVedaData", () => {
  it("lê tudo dentro de uma transação REPEATABLE READ (importação no meio não deixa listas faltando)", async () => {
    const calls: Array<{ options: unknown; viaTx: string[] }> = [];
    const viaTx: string[] = [];
    const model = (name: string) => ({
      findMany: async () => {
        viaTx.push(name);
        return [];
      },
    });
    const tx = { season: model("season"), tournament: model("tournament"), tournamentEntry: model("tournamentEntry"), deckSnapshotItem: model("deckSnapshotItem"), card: model("card") };
    const prisma = {
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>, options: unknown) => {
        calls.push({ options, viaTx });
        return fn(tx);
      },
    } as unknown as PrismaClient;

    const data = await loadVedaData(prisma);
    expect(calls).toHaveLength(1);
    expect(calls[0].options).toMatchObject({ isolationLevel: "RepeatableRead" });
    expect(viaTx).toEqual(expect.arrayContaining(["season", "tournament", "tournamentEntry"]));
    expect(data.tournaments).toEqual([]);
  });
});
