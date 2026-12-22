// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({ getRankedMatch: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));
import { RANKED_POLL_MS, RANKED_POLL_TRIES, RankedMatchDelta } from "./RankedMatchDelta";

const result = { matchId: "m1", seasonCode: "GD06", outcome: "loss", before: 1000, delta: -20, after: 980 };
beforeEach(() => {
  vi.useFakeTimers();
  apiMock.getRankedMatch.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("RankedMatchDelta", () => {
  it("espera o servidor contar e mostra a variação e o rating novo", async () => {
    apiMock.getRankedMatch.mockResolvedValueOnce({ result: null }).mockRejectedValueOnce(new Error("rede")).mockResolvedValue({ result });
    render(<RankedMatchDelta matchId="m1" counts />);
    await advance(0);
    expect(screen.getByText("Calculando rating…")).toBeInTheDocument();
    await advance(RANKED_POLL_MS * 2);
    expect(screen.getByText("−20")).toBeInTheDocument();
    expect(screen.getByText("1000 → 980")).toBeInTheDocument();
    await advance(RANKED_POLL_MS * 5);
    expect(apiMock.getRankedMatch).toHaveBeenCalledTimes(3);
  });

  it("para de perguntar depois do limite e manda ver no ranking", async () => {
    apiMock.getRankedMatch.mockResolvedValue({ result: null });
    render(<RankedMatchDelta matchId="m1" counts />);
    await advance(RANKED_POLL_MS * (RANKED_POLL_TRIES + 5));
    expect(apiMock.getRankedMatch).toHaveBeenCalledTimes(RANKED_POLL_TRIES);
    expect(screen.getByText(/aparece no ranking/)).toBeInTheDocument();
  });

  it("erro do simulador: avisa que não conta e nem pergunta", async () => {
    render(<RankedMatchDelta matchId="m1" counts={false} />);
    await advance(RANKED_POLL_MS);
    expect(screen.getByText(/não mexe no rating/)).toBeInTheDocument();
    expect(apiMock.getRankedMatch).not.toHaveBeenCalled();
  });
});
