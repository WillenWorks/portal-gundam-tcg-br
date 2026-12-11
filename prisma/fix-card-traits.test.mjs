import { describe, expect, it } from "vitest";
import { cleanTraits, planTraitFix } from "./fix-card-traits.mjs";

describe("traits do catálogo pelo texto oficial", () => {
  it("põe a trait que faltava (GD01-083 Guel's Dilanza)", () => {
    expect(planTraitFix({ traits: [], trait: null }, ["Academy"])).toMatchObject({ traits: ["Academy"], trait: "Academy" });
  });

  it("troca a grafia antiga pela oficial", () => {
    expect(planTraitFix({ traits: ["Zeon", "Battleship"], trait: "Zeon | Battleship" }, ["Zeon", "Warship"])).toMatchObject({ traits: ["Zeon", "Warship"], trait: "Zeon | Warship" });
    expect(cleanTraits(["Titans", "CyberNewtype", "Cyber Newtype"])).toEqual(["Titans", "Cyber-Newtype"]);
  });

  it('tira o "-" de carta sem trait', () => {
    expect(planTraitFix({ traits: ["-"], trait: "-" }, [])).toMatchObject({ traits: [], trait: null });
  });

  it("carta fora do arquivo oficial só passa pelos apelidos", () => {
    expect(planTraitFix({ traits: ["Earth Federation", "08th MS Team"], trait: "Earth Federation | 08th MS Team" }, undefined)).toBeNull();
    expect(planTraitFix({ traits: ["Neo Zeon", "CyberNewtype"], trait: "Neo Zeon | CyberNewtype" }, undefined)).toMatchObject({ traits: ["Neo Zeon", "Cyber-Newtype"] });
  });

  it("não apaga trait quando o oficial veio sem nenhuma", () => {
    expect(planTraitFix({ traits: ["Clan"], trait: "Clan" }, [])).toMatchObject({ keep: true });
  });

  it("acerta a string quando só ela está fora", () => {
    expect(planTraitFix({ traits: ["Zeon", "Marine"], trait: null }, ["Zeon", "Marine"])).toMatchObject({ trait: "Zeon | Marine" });
    expect(planTraitFix({ traits: ["Zeon", "Marine"], trait: "Zeon | Marine" }, ["Zeon", "Marine"])).toBeNull();
  });
});
