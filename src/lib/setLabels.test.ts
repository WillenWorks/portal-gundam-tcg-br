import { describe, expect, it } from "vitest";
import { setSummary, setTypeLabel, sortSetsByRelease } from "./setLabels";

const pt = (a: string) => a;
const now = new Date("2026-12-31T12:00:00Z");

describe("rótulos das coleções", () => {
  it("nunca mostra o código do banco", () => {
    expect(setTypeLabel({ code: "GD07", setType: "BOOSTER_PACK" }, pt)).toBe("Booster");
    expect(setTypeLabel({ code: "ST01", setType: "STARTER_DECK" }, pt)).toBe("Starter Deck");
    expect(setTypeLabel({ code: "EXBP", setType: "OTHER" }, pt)).toBe("Promocional");
    expect(setTypeLabel({ code: "DBB-FA", setType: "OTHER" }, pt)).toBe("Produto especial");
  });
  it("sem descrição, a frase fala da coleção, não do sistema", () => {
    expect(setSummary({ code: "GD07", setType: "BOOSTER_PACK", releaseDate: "2027-01-29" }, pt, now)).toMatch(/^Booster ainda não lançado/);
    expect(setSummary({ code: "ST11", setType: "STARTER_DECK", releaseDate: "2026-09-25" }, pt, now)).toMatch(/^Starter Deck de Gundam Card Game/);
    expect(setSummary({ code: "GD01", shortDescription: "Texto do admin." }, pt, now)).toBe("Texto do admin.");
  });
  it("ordena da mais nova para a mais antiga, sem data no fim", () => {
    const list = [{ code: "GD01", releaseDate: "2025-07-25" }, { code: "X", releaseDate: null }, { code: "GD07", releaseDate: "2027-01-29" }, { code: "EB01", releaseDate: "2025-07-25" }];
    expect(sortSetsByRelease(list).map((s) => s.code)).toEqual(["GD07", "EB01", "GD01", "X"]);
  });
});
