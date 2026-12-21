import { describe, expect, it } from "vitest";
import { MATCHUP_MAX_ROWS, NO_ARCHETYPE, OTHERS, opponentMatchesOf, tallyByOpponentArchetype, type OpponentMatch } from "./cardMatchupStats.ts";

const m = (outcome: OpponentMatch["outcome"], opponentArchetype: string | null, n = 1): OpponentMatch[] =>
  Array.from({ length: n }, () => ({ outcome, opponentArchetype }));

describe("opponentMatchesOf", () => {
  it("lê o resultado do ponto de vista do deck com a carta, nos dois lados da partida, e ignora BYE", () => {
    const out = opponentMatchesOf({
      matchesAsA: [
        { result: "PLAYER_A_WIN", participantB: { archetype: "Blue Zeon" } },
        { result: "PLAYER_B_WIN", participantB: { archetype: "Red Seed" } },
        { result: "BYE", participantB: null },
      ],
      matchesAsB: [
        { result: "PLAYER_B_WIN", participantA: { archetype: "Red Seed" } },
        { result: "DRAW", participantA: { archetype: null } },
        { result: null, participantA: { archetype: "Blue Zeon" } }, // partida sem resultado lançado
      ],
    });
    expect(out).toEqual([
      { outcome: "win", opponentArchetype: "Blue Zeon" },
      { outcome: "loss", opponentArchetype: "Red Seed" },
      { outcome: "win", opponentArchetype: "Red Seed" },
      { outcome: "draw", opponentArchetype: null },
    ]);
  });
});

describe("tallyByOpponentArchetype", () => {
  it("agrupa por arquétipo, ordena por partidas e só dá % a partir de 3 partidas", () => {
    const rows = tallyByOpponentArchetype([...m("win", "Red Seed", 3), ...m("loss", "Red Seed"), ...m("win", "Blue Zeon"), ...m("loss", " Blue Zeon ")]);
    expect(rows).toEqual([
      { archetype: "Red Seed", wins: 3, losses: 1, draws: 0, matches: 4, winRate: 75 },
      { archetype: "Blue Zeon", wins: 1, losses: 1, draws: 0, matches: 2, winRate: null },
    ]);
  });

  it("sem arquétipo vai para o fim; acima do limite de linhas, o resto vira Outros", () => {
    const many = Array.from({ length: MATCHUP_MAX_ROWS + 2 }, (_, i) => m("win", `Arq ${String(i).padStart(2, "0")}`, MATCHUP_MAX_ROWS + 2 - i)).flat();
    const rows = tallyByOpponentArchetype([...many, ...m("loss", null, 4)]);
    expect(rows).toHaveLength(MATCHUP_MAX_ROWS + 2);
    expect(rows[0].archetype).toBe("Arq 00");
    expect(rows[MATCHUP_MAX_ROWS]).toMatchObject({ archetype: OTHERS, matches: 2 + 1 });
    expect(rows.at(-1)).toMatchObject({ archetype: NO_ARCHETYPE, losses: 4, winRate: 0 });
  });

  it("sem partidas, lista vazia", () => {
    expect(tallyByOpponentArchetype([])).toEqual([]);
  });
});
