// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { CardMatchupTable } from "./CardMatchupTable";

afterEach(cleanup);

describe("CardMatchupTable", () => {
  it("lista cada arquétipo com placar e % (— abaixo do piso)", () => {
    render(
      <CardMatchupTable
        totalMatches={6}
        rows={[
          { archetype: "Red Seed", wins: 3, losses: 1, draws: 0, matches: 4, winRate: 75 },
          { archetype: "Blue Zeon", wins: 1, losses: 1, draws: 0, matches: 2, winRate: null },
        ]}
      />,
    );
    const table = screen.getByTestId("card-matchup-table");
    const [, red, blue] = within(table).getAllByRole("row");
    expect(red).toHaveTextContent("Red Seed");
    expect(red).toHaveTextContent("75%");
    expect(blue).toHaveTextContent("—");
    expect(table).toHaveTextContent("6 partidas de eventos rodados no site");
  });

  it("sem partidas com adversário, não renderiza nada", () => {
    const { container } = render(<CardMatchupTable rows={[]} totalMatches={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});
