import { describe, expect, it } from "vitest";
import { ALL_EFFECT_SPECS } from "../../content";
import { getCardDefByCode } from "../../content/allCardDefs";
import { CARD_VOCAB_DIMS, CARD_VOCAB_SIZE, makeCardVocab, unclassifiedOps } from "./cardVocab";

const vocab = makeCardVocab(ALL_EFFECT_SPECS);
const dims = (code: string): string[] => {
  const def = getCardDefByCode(code);
  if (!def) throw new Error(`sem carta ${code}`);
  const v = vocab(def);
  return CARD_VOCAB_DIMS.filter((_, i) => v[i] > 0);
};

describe("cardVocab", () => {
  it("toda primitiva usada pelos specs tem família (op nova → classificar em OP_FAMILY)", () => {
    expect(unclassifiedOps(ALL_EFFECT_SPECS)).toEqual([]);
  });

  it("vetor de tamanho fixo e valores em [0, 1]", () => {
    const v = vocab(getCardDefByCode("GD01-001")!);
    expect(v.length).toBe(CARD_VOCAB_SIZE);
    for (const x of v) expect(x >= 0 && x <= 1).toBe(true);
  });

  it("lê o padrão, não o nome: remoção, trash, autodano, descarte", () => {
    expect(dims("GD05-110")).toEqual(expect.arrayContaining(["command", "danoInimigo", "gAction"])); // Darkness Finger
    expect(dims("GD03-050")).toEqual(expect.arrayContaining(["exilaDoTrash", "pedeTrash", "danoInimigo"])); // Lupus
    expect(dims("GD02-054")).toEqual(expect.arrayContaining(["querDanificado", "compra", "gAttack"])); // Barbatos 1st
    expect(dims("GD05-097")).toEqual(expect.arrayContaining(["descarte", "ativaCommand", "gPareado"])); // Domon
    expect(dims("ST01-010")).toEqual(expect.arrayContaining(["descansaInimigo", "gPareado"])); // Amuro
  });

  it("Burst padrão (escudo pra mão) não conta como efeito", () => {
    const isVanillaBurst = (s: (typeof ALL_EFFECT_SPECS)[number]) => s.actions.every((a) => a.op === "addShieldToHand" || a.op === "deployThisCard");
    const bursts = ALL_EFFECT_SPECS.filter((s) => s.trigger.startsWith("Burst"));
    const code = bursts.find((s) => bursts.filter((o) => o.cardCode === s.cardCode).every(isVanillaBurst) && !s.cost?.length && !s.condition)?.cardCode;
    expect(code).toBeTruthy();
    expect(dims(code!)).not.toContain("gBurstEfeito");
  });
});
