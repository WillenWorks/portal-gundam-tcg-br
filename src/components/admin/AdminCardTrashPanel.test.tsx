// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { AdminCardTrash } from "@/lib/api";

const apiMock = vi.hoisted(() => ({
  listCardTrash: vi.fn(),
  restoreCard: vi.fn(),
  restoreCardPrint: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { AdminCardTrashPanel } from "./AdminCardTrashPanel";

const trash = (over: Partial<AdminCardTrash> = {}): AdminCardTrash => ({
  models: [{ id: "m1", code: "GD01-001", nameEn: "Gundam", namePt: null, cardType: "UNIT", deletedAt: "2026-12-01T12:00:00Z", imageUrl: null, setCode: "GD01", printCount: 2 }],
  prints: [{ id: "p9", code: "ST01-001", nameEn: "Gundam", rarity: "LR+", imageUrl: null, deletedAt: "2026-12-02T12:00:00Z", setCode: "ST01" }],
  ...over,
});

beforeEach(() => Object.values(apiMock).forEach((fn) => fn.mockReset()));
afterEach(cleanup);

describe("AdminCardTrashPanel", () => {
  it("só busca ao abrir e lista cartas e impressões ocultadas", async () => {
    apiMock.listCardTrash.mockResolvedValue(trash());
    render(<AdminCardTrashPanel />);
    expect(apiMock.listCardTrash).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /lixeira/i }));
    await screen.findByText("GD01-001 · GD01 · 2 impressão(ões)");
    expect(screen.getByText("ST01-001 · ST01 · LR+")).toBeInTheDocument();
    expect(apiMock.listCardTrash).toHaveBeenCalledWith("");
  });

  it("restaurar chama a rota certa, recarrega a lixeira e avisa a aba", async () => {
    apiMock.listCardTrash.mockResolvedValueOnce(trash()).mockResolvedValue(trash({ models: [] }));
    apiMock.restoreCard.mockResolvedValue({ restored: 2 });
    const onRestored = vi.fn();
    render(<AdminCardTrashPanel onRestored={onRestored} />);
    fireEvent.click(screen.getByRole("button", { name: /lixeira/i }));
    await screen.findByText("GD01-001 · GD01 · 2 impressão(ões)");

    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar" })[0]);
    await waitFor(() => expect(onRestored).toHaveBeenCalled());
    expect(apiMock.restoreCard).toHaveBeenCalledWith("m1");
    expect(apiMock.restoreCardPrint).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("GD01-001 · GD01 · 2 impressão(ões)")).not.toBeInTheDocument());
  });

  it("lixeira vazia diz que não há nada oculto", async () => {
    apiMock.listCardTrash.mockResolvedValue(trash({ models: [], prints: [] }));
    render(<AdminCardTrashPanel />);
    fireEvent.click(screen.getByRole("button", { name: /lixeira/i }));
    await screen.findByText("Nada oculto.");
  });
});
