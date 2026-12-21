// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePhaseBannerQueue } from "./usePhaseBannerQueue";

describe("usePhaseBannerQueue — fila dos banners de fase", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sem banner na fila, a espera libera na hora", async () => {
    const { result } = renderHook(() => usePhaseBannerQueue());
    expect(result.current.hasQueuedPhaseBanners()).toBe(false);
    await expect(result.current.waitForPhaseBanners()).resolves.toBeUndefined();
  });

  it("o ref muda NA HORA ao enfileirar: a espera logo depois já vê a fila (spec de cadência, P3)", () => {
    const { result } = renderHook(() => usePhaseBannerQueue());
    act(() => result.current.enqueuePhaseBanners(["FASE DE AÇÕES", "FIM DE TURNO"]));
    expect(result.current.hasQueuedPhaseBanners()).toBe(true);
    expect(result.current.phaseBannerQueue).toEqual(["FASE DE AÇÕES", "FIM DE TURNO"]);
  });

  it("mostra um por vez e só libera quem espera quando a fila esvazia", async () => {
    const { result } = renderHook(() => usePhaseBannerQueue());
    act(() => result.current.enqueuePhaseBanners(["A", "B"]));
    let released = false;
    const wait = result.current.waitForPhaseBanners().then(() => {
      released = true;
    });
    act(() => result.current.handlePhaseBannerDone());
    expect(result.current.phaseBannerQueue).toEqual(["B"]);
    await Promise.resolve();
    expect(released).toBe(false);
    act(() => result.current.handlePhaseBannerDone());
    await wait;
    expect(released).toBe(true);
    expect(result.current.hasQueuedPhaseBanners()).toBe(false);
  });

  it("timeout de segurança proporcional à fila: nunca trava a partida", async () => {
    const { result } = renderHook(() => usePhaseBannerQueue());
    act(() => result.current.enqueuePhaseBanners(["A", "B", "C", "D"]));
    let released = false;
    void result.current.waitForPhaseBanners().then(() => {
      released = true;
    });
    await vi.advanceTimersByTimeAsync(4 * 1200 - 1);
    expect(released).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(released).toBe(true);
  });
});
