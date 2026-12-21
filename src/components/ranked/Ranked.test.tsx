// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({ getRankedLeaderboard: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("@/components/layout/PublicShell", () => ({ PublicShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { RankedRatingCard } from "./RankedRatingCard";
import RankingPage from "@/pages/RankingPage";

afterEach(() => {
  cleanup();
  apiMock.getRankedLeaderboard.mockReset();
});

const me = { seasonCode: "GD07", rating: 1040, peak: 1040, games: 3, wins: 2, losses: 1, draws: 0, rank: 4, provisional: true };

describe("RankedRatingCard", () => {
  it("mostra rating, provisório nas 10 primeiras e o placar", () => {
    render(<RankedRatingCard me={me} />);
    const card = screen.getByTestId("ranked-rating-card");
    expect(card).toHaveTextContent("GD07");
    expect(card).toHaveTextContent("1040");
    expect(card).toHaveTextContent("provisório · 3/10");
    expect(card).toHaveTextContent("2V 1D");
  });

  it("depois das 10 partidas mostra a posição", () => {
    render(<RankedRatingCard me={{ ...me, games: 12, provisional: false }} />);
    expect(screen.getByTestId("ranked-rating-card")).toHaveTextContent("#4");
  });
});

describe("RankingPage", () => {
  const board = (seasonCode: string) => ({
    seasonCode,
    currentSeasonCode: "GD07",
    seasonCodes: ["GD07", "GD06"],
    entries: [
      { rank: 1, user: { id: "u1", username: "amuro", displayName: "Amuro", avatarUrl: null }, rating: 1120, peak: 1130, games: 14, wins: 10, losses: 4, draws: 0 },
      { rank: 2, user: { id: "u2", username: "char", displayName: null, avatarUrl: null }, rating: 1010, peak: 1020, games: 3, wins: 2, losses: 1, draws: 0 },
    ],
  });

  it("lista o top da temporada e troca de temporada", async () => {
    apiMock.getRankedLeaderboard.mockImplementation(async (season?: string) => board(season ?? "GD07"));
    render(<RankingPage />);
    const table = await screen.findByTestId("ranking-table");
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Amuro");
    expect(rows[1]).toHaveTextContent("1120");
    expect(rows[2]).toHaveTextContent("char");
    expect(rows[2]).toHaveTextContent("provisório");

    fireEvent.change(screen.getByLabelText("Temporada"), { target: { value: "GD06" } });
    await waitFor(() => expect(apiMock.getRankedLeaderboard).toHaveBeenLastCalledWith("GD06"));
  });

  it("temporada vazia convida a jogar", async () => {
    apiMock.getRankedLeaderboard.mockResolvedValue({ ...board("GD07"), entries: [] });
    render(<RankingPage />);
    await screen.findByText(/Ninguém jogou a ranqueada/);
  });
});
