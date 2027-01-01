import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import patterns from "./cardKeywordPatterns.json" with { type: "json" };
import { EFFECT_KEYWORDS, TRIGGER_KEYWORDS, effectKeywordsIn, keywordFilterName, triggerKeywordsIn } from "./cardKeywords.ts";
import { parseCardEffects } from "./gundam-card-effects.ts";

const ASH = "This card's name is also treated as [Asemu Asuno].\n【Burst】Add this card to your hand.\n【When Linked】All enemy Units get AP-1 during this turn.";

describe("keywords da carta", () => {
  it("nome de Piloto entre colchetes não é keyword", () => {
    const parsed = parseCardEffects(ASH, "");
    expect(parsed.triggerKeywords).toEqual(["Burst", "When Linked"]);
    expect([parsed.keywordTags, parsed.effectKeywords]).toEqual([[], []]);
    expect(parsed.keywordMeta.map((item) => item.base)).toEqual(["Burst", "When Linked"]);
  });

  it("efeito sem o número no filtro; com o número no selo da carta", () => {
    const parsed = parseCardEffects("<Breach 3> (texto)\n【During Pair･(Asuno Family) Pilot】This Unit gains <Repair 2>.", "");
    expect(parsed.keywordTags).toEqual(["Repair", "Breach"]);
    expect(parsed.effectKeywords).toEqual(["Breach 3", "Repair 2"]);
    expect(parsed.triggerKeywords).toEqual(["During Pair"]);
  });

  it("Activate･Main é um gatilho só e marca a habilidade principal", () => {
    const parsed = parseCardEffects("【Activate･Main】【Once per Turn】Draw 1.", "");
    expect(parsed.triggerKeywords).toEqual(["Activate", "Once per Turn"]);
    expect([parsed.hasMain, parsed.hasAction, parsed.oncePerTurn]).toEqual([true, false, true]);
    expect(triggerKeywordsIn("[ActivateMain] <Support 2>")).toEqual(["Activate"]);
    expect(triggerKeywordsIn("【Main】/【Action】Draw 1.")).toEqual(["Main", "Action"]);
  });

  it("gatilho no texto corrido não conta", () => {
    expect(triggerKeywordsIn("[Burst] Deploy this card. When this Unit attacks or is destroyed, rest it.")).toEqual(["Burst"]);
  });

  it("filtro aceita o nome, o número e os símbolos", () => {
    expect(["Breach 3", "<Blocker>", "Activate･Main", "first strike", "【Deploy】", "High-Maneuver", "When Paired"].map(keywordFilterName)).toEqual([
      "Breach", "Blocker", "Activate", "First Strike", "Deploy", "High-Maneuver", "When Paired",
    ]);
    expect(keywordFilterName("Link")).toBe("Link");
  });

  it("a migration 0046 usa os mesmos nomes, na mesma ordem", () => {
    const sql = readFileSync(new URL("../../prisma/migrations/0046_series_e_keywords_unicas/migration.sql", import.meta.url), "utf8");
    const rows = [...sql.matchAll(/\(\d+,'(effect|trigger)','([^']+)','([^']+)'\)/g)];
    expect(rows.map((m) => m[2])).toEqual([...EFFECT_KEYWORDS, ...TRIGGER_KEYWORDS]);
    const all: Record<string, string> = { ...patterns.effect, ...patterns.trigger };
    for (const [, , name, pattern] of rows) expect(pattern.replaceAll("\\y", "\\b")).toBe(all[name]);
    expect(effectKeywordsIn("This Unit gains [High Manuever].")).toEqual(["High-Maneuver"]);
  });
});
