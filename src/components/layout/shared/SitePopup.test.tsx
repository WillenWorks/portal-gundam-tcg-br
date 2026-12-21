// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({ getPublicSiteConfig: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { POPUP_DELAY_MS, POPUP_SEEN_KEY, SitePopup, shouldShowPopup } from "./SitePopup";
import { AdminPopupEditor } from "@/components/admin/AdminPopupEditor";

const popup = {
  active: true,
  id: "ranqueada-beta-2026-12",
  badge: "Novidade · Beta",
  title: "A ranqueada abriu!",
  message: "Primeiro parágrafo.\n\nSegundo parágrafo.",
  link: "/simulador",
  linkText: "Jogar a ranqueada",
  secondaryLink: "/articles/ranqueada-no-simulador-beta",
  secondaryLinkText: "Como funciona",
};

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
  apiMock.getPublicSiteConfig.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function mountAndWait() {
  render(<SitePopup />);
  await act(async () => {
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(POPUP_DELAY_MS + 50);
  });
}

describe("SitePopup", () => {
  it("abre uma vez, com os parágrafos e os dois botões, e marca o id como visto", async () => {
    apiMock.getPublicSiteConfig.mockResolvedValue({ popup });
    await mountAndWait();
    const dialog = screen.getByTestId("site-popup");
    expect(dialog).toHaveTextContent("A ranqueada abriu!");
    expect(dialog).toHaveTextContent("Novidade · Beta");
    expect(screen.getByText("Segundo parágrafo.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Jogar a ranqueada" })).toHaveAttribute("href", "/simulador");
    expect(screen.getByRole("link", { name: "Como funciona" })).toHaveAttribute("href", "/articles/ranqueada-no-simulador-beta");
    expect(JSON.parse(window.localStorage.getItem(POPUP_SEEN_KEY)!)).toEqual(["ranqueada-beta-2026-12"]);

    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    cleanup();
    await mountAndWait();
    expect(screen.queryByTestId("site-popup")).not.toBeInTheDocument();
  });

  it("id novo aparece de novo para quem já viu o anterior", async () => {
    window.localStorage.setItem(POPUP_SEEN_KEY, JSON.stringify(["campanha-antiga"]));
    apiMock.getPublicSiteConfig.mockResolvedValue({ popup });
    await mountAndWait();
    expect(screen.getByTestId("site-popup")).toBeInTheDocument();
  });

  it("não abre dentro da partida, no admin nem no login, nem desligado", () => {
    expect(shouldShowPopup(popup, "/simulador/partida/abc", [])).toBe(false);
    expect(shouldShowPopup(popup, "/admin", [])).toBe(false);
    expect(shouldShowPopup(popup, "/login", [])).toBe(false);
    expect(shouldShowPopup({ ...popup, active: false }, "/", [])).toBe(false);
    expect(shouldShowPopup({ ...popup, message: " " }, "/", [])).toBe(false);
    expect(shouldShowPopup(popup, "/simulador", [])).toBe(true);
  });
});

describe("AdminPopupEditor", () => {
  it("edita os campos e salva", () => {
    vi.useRealTimers();
    const onChange = vi.fn();
    const onSave = vi.fn();
    render(<AdminPopupEditor value={popup} onChange={onChange} onSave={onSave} saving={false} />);
    fireEvent.change(screen.getByPlaceholderText("Ex: ranqueada-beta-2026-12"), { target: { value: "nova-campanha" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...popup, id: "nova-campanha" });
    fireEvent.click(screen.getByRole("switch", { name: "Popup ativo" }));
    expect(onChange).toHaveBeenLastCalledWith({ ...popup, active: false });
    fireEvent.click(screen.getByRole("button", { name: "Salvar popup" }));
    expect(onSave).toHaveBeenCalled();
  });
});
