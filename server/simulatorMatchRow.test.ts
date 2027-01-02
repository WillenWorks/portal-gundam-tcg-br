import { afterEach, describe, expect, it } from "vitest";
import { buildSt01DeckList } from "../src/modules/simulator/fixtures/st01Deck.ts";
import { buildSt02DeckList } from "../src/modules/simulator/fixtures/st02Deck.ts";
import {
  _resetAllMatchesForTests,
  applyAction,
  createMatch,
  deleteMatch,
  getMatch,
  joinMatch,
  loadMatch,
  resignMatch,
  setMatchLogSink,
  setMatchPersistence,
  type MatchLogDraft,
  type StoredMatch,
} from "../src/modules/simulator/server/matchStore.ts";
import { matchRowCreate, matchRowUpdate, storedMatchFromRow, type MatchRow } from "./simulatorMatchRow.ts";

afterEach(() => {
  _resetAllMatchesForTests();
});

/** banco de mentira com as MESMAS colunas da tabela: o que a linha não leva se perde, como em produção */
function tableLikeProduction() {
  const rows = new Map<string, MatchRow>();
  const viaJson = (data: object) => JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v))) as MatchRow;
  setMatchPersistence({
    async upsert(m) {
      const row = rows.get(m.id);
      if (row) rows.set(m.id, { ...row, ...viaJson(matchRowUpdate(m)) });
      else rows.set(m.id, viaJson(matchRowCreate(m)));
    },
    async load(id): Promise<StoredMatch | null> {
      const row = rows.get(id);
      return row ? storedMatchFromRow(row) : null;
    },
    async remove() {},
  });
  return rows;
}

const ALFA = { userId: "alfa", displayName: "Alfa" };
const BETA = { userId: "beta", displayName: "Beta" };

describe("partida do simulador na tabela SimulatorMatch", () => {
  it("ranqueada interrompida por um reinício do servidor volta ranqueada, com decks, jogadas e quem começou", async () => {
    tableLikeProduction();
    const logs: MatchLogDraft[] = [];
    setMatchLogSink((log) => void logs.push(log));
    const match = createMatch({ deckA: buildSt01DeckList(), deckB: buildSt02DeckList(), seed: 3, firstPlayer: "B", mode: "ranked" });
    joinMatch(match.id, "A", ALFA);
    joinMatch(match.id, "B", BETA);
    applyAction(match.id, BETA.userId, { kind: "resolveMulligan", keep: true });
    applyAction(match.id, ALFA.userId, { kind: "resolveMulligan", keep: true });
    const { createdAt } = match;
    await Promise.resolve();

    deleteMatch(match.id); // o processo caiu: some da memória, fica no banco
    expect(getMatch(match.id)).toBeUndefined();

    const back = (await loadMatch(match.id))!;
    expect(back.mode).toBe("ranked");
    expect(back.firstPlayer).toBe("B");
    expect(back.createdAt).toBe(createdAt);
    expect(back.deckLists?.A?.main).toHaveLength(50);
    expect(back.actionHistory).toHaveLength(2);
    expect(back.matchStatus).toBe("PLAYING");

    resignMatch(match.id, ALFA.userId);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ mode: "ranked", winner: "B", playerAId: "alfa", playerBId: "beta", firstPlayer: "B" });
    expect(logs[0].actions).toHaveLength(2);
    expect(logs[0].deckB?.main).toHaveLength(50);
  });

  it("linha gravada antes das colunas novas abre com os padrões", () => {
    const m = createMatch({ deckA: buildSt01DeckList(), deckB: buildSt02DeckList(), seed: 3 });
    const { setup: _setup, progress: _progress, ...old } = matchRowCreate({ ...m, turnDeadlineAt: null }) as unknown as MatchRow;
    const stored = storedMatchFromRow({ ...old, setup: null, progress: null });
    expect(stored.mode).toBeUndefined();
    expect(stored.id).toBe(m.id);
  });

  it("a lista dos decks só é regravada na Bo3, que troca o sideboard", () => {
    const bo1 = createMatch({ deckA: buildSt01DeckList(), deckB: buildSt02DeckList(), seed: 3 });
    expect(matchRowUpdate(bo1)).not.toHaveProperty("setup");
    const bo3 = createMatch({ deckA: buildSt01DeckList(), deckB: buildSt02DeckList(), seed: 3, format: "bo3" });
    expect(matchRowUpdate(bo3)).toHaveProperty("setup");
  });
});
