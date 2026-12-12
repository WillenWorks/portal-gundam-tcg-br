import { describe, expect, it } from "vitest";
import { sortLatestSetFirst, sortNewestFirstByCode, type SetReleaseDates } from "./cardsNewestOrder";

const row = (code: string, createdAt: string) => ({ code, createdAt: new Date(createdAt) });

describe("sortNewestFirstByCode", () => {
  it("dentro da mesma carga, ordena por código crescente mesmo com horários diferentes", () => {
    const rows = [
      row("T-030", "2026-10-31T14:48:10.965Z"),
      row("GD06-002", "2026-10-31T14:48:10.100Z"),
      row("GD06-001", "2026-10-31T14:48:10.500Z"),
    ];
    expect(sortNewestFirstByCode(rows).map((r) => r.code)).toEqual(["GD06-001", "GD06-002", "T-030"]);
  });

  it("o cadastro mais novo vem antes, mesmo com código maior", () => {
    const rows = [row("EB01-001", "2026-10-02T19:07:22.000Z"), row("GD06-130", "2026-10-31T14:48:10.000Z")];
    expect(sortNewestFirstByCode(rows).map((r) => r.code)).toEqual(["GD06-130", "EB01-001"]);
  });

  it("não altera a lista recebida", () => {
    const rows = [row("B", "2026-10-31T00:00:00.000Z"), row("A", "2026-10-31T00:00:00.000Z")];
    sortNewestFirstByCode(rows);
    expect(rows.map((r) => r.code)).toEqual(["B", "A"]);
  });
});

describe("sortLatestSetFirst", () => {
  const dates: SetReleaseDates = new Map<string, Date | null>([
    ["GD07", null],
    ["GD06", new Date("2026-10-30")],
    ["ST11", new Date("2026-09-25")],
    ["ST14", new Date("2026-09-25")],
    ["GD02", new Date("2025-10-24")],
    ["ST06", new Date("2025-10-24")],
    ["GD01", new Date("2025-07-25")],
  ]);
  const codes = (list: string[]) => sortLatestSetFirst(list.map((code) => ({ code })), dates).map((r) => r.code);

  it("coleção mais nova primeiro e número da carta decrescente dentro dela", () => {
    expect(codes(["GD06-001", "GD07-001", "GD06-130", "GD07-063", "GD01-060"])).toEqual(["GD07-063", "GD07-001", "GD06-130", "GD06-001", "GD01-060"]);
  });

  it("coleção sem data (pré-venda) vem antes das lançadas", () => {
    expect(codes(["GD06-130", "GD07-002"])).toEqual(["GD07-002", "GD06-130"]);
  });

  it("mesma data: booster antes de starter, e starter de número maior antes", () => {
    expect(codes(["ST06-001", "GD02-001", "ST11-016", "ST14-001"])).toEqual(["ST14-001", "ST11-016", "GD02-001", "ST06-001"]);
  });

  it("token e recurso sem coleção própria vão para o fim", () => {
    expect(codes(["T-030", "GD01-001", "R-001"])).toEqual(["GD01-001", "T-030", "R-001"]);
  });
});
