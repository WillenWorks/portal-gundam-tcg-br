import { describe, expect, it } from "vitest";
import { NO_ROTATION, formatIssues, formatIssuesMessage, isCardInFormat, normalizeLegalSetCodes, setCodeOf, type FormatRule } from "./format-rotation.ts";

const rule: FormatRule = { seasonCode: "GD07", seasonName: "Temporada GD07", legalSetCodes: ["GD05", "GD06", "GD07", "ST09"] };

describe("format-rotation", () => {
  it("sem lista de coleções, tudo é legal (comportamento de antes da rotação)", () => {
    expect(isCardInFormat({ code: "GD01-001" }, NO_ROTATION)).toBe(true);
    expect(formatIssues([{ code: "GD01-001" }], { ...rule, legalSetCodes: [] })).toEqual([]);
  });

  it("carta é legal pelo código ou por qualquer reimpressão em coleção legal", () => {
    expect(isCardInFormat({ code: "GD06-010" }, rule)).toBe(true);
    expect(isCardInFormat({ code: "GD01-001" }, rule)).toBe(false);
    expect(isCardInFormat({ code: "GD01-001", printSetCodes: ["st09"] }, rule)).toBe(true);
  });

  it("recurso, EX Base, EX Resource e token nunca saem do formato", () => {
    expect(isCardInFormat({ code: "R-001" }, rule)).toBe(true);
    expect(isCardInFormat({ code: "EXB-001" }, rule)).toBe(true);
    expect(isCardInFormat({ code: "GD02-T01", cardType: "TOKEN" }, rule)).toBe(true);
  });

  it("lista cada carta fora do formato uma vez e monta a mensagem", () => {
    const issues = formatIssues(
      [{ code: "GD01-001", name: "Gundam" }, { code: "gd01-001" }, { code: "GD07-001" }, { code: "GD02-005" }],
      rule,
    );
    expect(issues).toEqual([
      { code: "GD01-001", name: "Gundam", setCode: "GD01" },
      { code: "GD02-005", name: null, setCode: "GD02" },
    ]);
    expect(formatIssuesMessage(issues, rule, 1)).toBe("Deck fora do formato da temporada Temporada GD07: GD01-001 e mais 1.");
  });

  it("normaliza a lista do admin (maiúsculas, sem repetidos, ordenada) e o código da coleção", () => {
    expect(normalizeLegalSetCodes([" gd07", "GD05", "gd07", 3, ""])).toEqual(["GD05", "GD07"]);
    expect(normalizeLegalSetCodes("GD07")).toEqual([]);
    expect(setCodeOf("st09-012")).toBe("ST09");
  });
});
