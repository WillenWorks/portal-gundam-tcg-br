// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ api: { getCurrentFormat: vi.fn() } }));
import { DeckFormatNotice } from "./DeckFormatNotice";
import { SeasonFormatPicker } from "@/components/admin/SeasonFormatPicker";
import { fireEvent } from "@testing-library/react";

afterEach(cleanup);

const rule = { seasonCode: "GD07", seasonName: "Temporada GD07", legalSetCodes: ["GD06", "GD07"] };

describe("DeckFormatNotice", () => {
  it("lista as cartas fora do formato da temporada atual", () => {
    render(<DeckFormatNotice rule={rule} cards={[{ code: "GD01-001", name: "Gundam" }, { code: "GD07-001" }, { code: "R-001" }]} />);
    const notice = screen.getByTestId("deck-format-notice");
    expect(notice).toHaveTextContent("Temporada GD07 · 1");
    expect(notice).toHaveTextContent("GD01-001");
    expect(notice).not.toHaveTextContent("GD07-001");
    expect(notice).toHaveTextContent("Coleções legais: GD06, GD07");
  });

  it("sem rotação ou com deck todo legal, não aparece", () => {
    const { container, rerender } = render(<DeckFormatNotice rule={{ ...rule, legalSetCodes: [] }} cards={[{ code: "GD01-001" }]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<DeckFormatNotice rule={rule} cards={[{ code: "GD06-002" }]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("SeasonFormatPicker", () => {
  it("marca e desmarca coleções e devolve a lista normalizada", () => {
    const onChange = vi.fn();
    render(<SeasonFormatPicker sets={[{ code: "GD07" }, { code: "GD06" }, { code: "OLD", isActive: false }]} value={["GD07"]} onChange={onChange} />);
    expect(screen.queryByRole("button", { name: "OLD" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "GD07" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "GD06" }));
    expect(onChange).toHaveBeenLastCalledWith(["GD06", "GD07"]);
    fireEvent.click(screen.getByRole("button", { name: /Limpar/ }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
