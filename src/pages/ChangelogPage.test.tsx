// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("@/components/layout/public/PublicShell", () => ({ PublicShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
import ChangelogPage, { parseChangelog } from "./ChangelogPage";

describe("Novidades", () => {
  it("[Não lançado] sem conteúdo não aparece; com conteúdo, aparece", () => {
    const empty = parseChangelog("# T\n\nintro\n\n## [Não lançado]\n\n_Nada ainda._\n\n---\n\n## [1.0.0] — 2026-01-01\n\n- item\n");
    expect(empty.sections.map((section) => section.heading)).toEqual(["[1.0.0] — 2026-01-01"]);
    const full = parseChangelog("## [Não lançado]\n\n- algo vindo aí\n\n## [1.0.0] — 2026-01-01\n\n- item\n");
    expect(full.sections).toHaveLength(2);
  });

  it("a página não mostra o recado de quem edita o arquivo nem 'v' antes de texto", () => {
    render(<ChangelogPage />);
    expect(screen.queryByText(/Nada ainda/)).toBeNull();
    expect(screen.queryByText(/^vNão lançado/i)).toBeNull();
    expect(screen.getByRole("heading", { name: "v2.5.0" })).toBeInTheDocument();
  });
});
