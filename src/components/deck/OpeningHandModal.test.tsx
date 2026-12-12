// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OpeningHandModal, type OpeningHandCard } from "./OpeningHandModal";

const cards: OpeningHandCard[] = Array.from({ length: 10 }, (_, i) => ({
  id: `c${i}`,
  name: `Carta ${i}`,
  type: "UNIT",
  cost: 1,
  level: 1,
  quantity: 2,
  section: "main",
}));

describe("OpeningHandModal — teste de mão livre", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const revealHand = () => act(() => { vi.advanceTimersByTime(5 * 320 + 50); });

  it("compra a próxima carta do topo sem repetir e conta o que resta", () => {
    render(<OpeningHandModal open onClose={() => {}} cards={cards} />);
    revealHand();
    // 20 cartas no deck: 5 na mão, 15 no deck
    expect(screen.getByText("15 no deck")).toBeTruthy();
    const drawOne = screen.getByRole("button", { name: /Comprar 1 carta/ });
    fireEvent.click(drawOne);
    fireEvent.click(drawOne);
    expect(screen.getByText("13 no deck")).toBeTruthy();
    expect(screen.getByText(/Compradas depois da mão inicial · 2/)).toBeTruthy();
  });

  it("para de comprar quando o deck acaba", () => {
    render(<OpeningHandModal open onClose={() => {}} cards={cards.slice(0, 3)} />);
    revealHand();
    const drawOne = screen.getByRole("button", { name: /Comprar 1 carta/ }) as HTMLButtonElement;
    for (let i = 0; i < 5; i += 1) fireEvent.click(drawOne);
    expect(screen.getByText("0 no deck")).toBeTruthy();
    expect(drawOne.disabled).toBe(true);
  });

  it("nova mão embaralha tudo de novo e limpa as compradas", () => {
    render(<OpeningHandModal open onClose={() => {}} cards={cards} />);
    revealHand();
    fireEvent.click(screen.getByRole("button", { name: /Comprar 1 carta/ }));
    fireEvent.click(screen.getByRole("button", { name: /Nova mão/ }));
    expect(screen.getByText("15 no deck")).toBeTruthy();
    expect(screen.queryByText(/Compradas depois/)).toBeNull();
  });
});
