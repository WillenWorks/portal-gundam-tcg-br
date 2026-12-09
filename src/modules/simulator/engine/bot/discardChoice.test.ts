import { describe, expect, it } from "vitest";
import type { CardInstance } from "../types";
import { handKeepValue } from "./discardChoice";
import { real } from "./puzzles/fixtures";

const card = (code: string): CardInstance =>
  ({ instanceId: code, def: real(code), owner: "A", zone: "hand", rested: false, damage: 0, statModifiers: [], keywordGrants: [], usedKeywordsThisTurn: [] }) as unknown as CardInstance;

describe("handKeepValue", () => {
  it("Unit de nível alto vale mais na mão que Command e Piloto", () => {
    expect(handKeepValue(card("GD05-033"))).toBeGreaterThan(handKeepValue(card("GD05-120")));
    expect(handKeepValue(card("GD05-033"))).toBeGreaterThan(handKeepValue(card("GD05-097")));
  });
});
