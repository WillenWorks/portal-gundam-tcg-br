import { describe, expect, it, vi } from "vitest";
import {
  complementInstructorText,
  deskContext,
  deskProblems,
  describeProblems,
  linksIn,
  needsInstructor,
  numbersIn,
  saveInstructorText,
  unsupportedLinks,
  unsupportedNumbers,
} from "./instructorDesk.ts";

describe("travas da Mesa do instrutor", () => {
  it("lê números sem confundir com código de carta e trata 45,50% = 45.5", () => {
    expect(numbersIn("GD01-001 aparece em 45,50% dos tops; 3 cópias")).toEqual(["45.5", "3"]);
    expect(numbersIn("ver [carta](/cards/st01-005) e https://anaheimhub.com/torneios/123")).toEqual([]);
  });

  it("bloqueia número que não está nas dicas nem nos dados", () => {
    expect(unsupportedNumbers("Use 3 cópias; venceu 12 torneios", ["Jogo com 3 cópias", "Torneios: 8"])).toEqual(["12"]);
    expect(unsupportedNumbers("Venceu 8 torneios", ["Torneios: 8"])).toEqual([]);
  });

  it("links: só os das fontes ou os que o instrutor escreveu; anaheimhub.com absoluto vale o mesmo que o caminho", () => {
    expect(linksIn("[regra](https://anaheimhub.com/rules/12/) e https://x.com/a.")).toEqual(["/rules/12", "https://x.com/a"]);
    expect(unsupportedLinks("[regra](https://anaheimhub.com/rules/12)", ["/rules/12"])).toEqual([]);
    expect(unsupportedLinks("[inventado](/cards/gd09-999)", ["/rules/12"])).toEqual(["/cards/gd09-999"]);
  });

  it("deskProblems junta as duas travas e explica em português", () => {
    const ctx = deskContext({ title: "Manual do Piloto: Zaku", caption: "Top 8 em 5 torneios", metadata: JSON.stringify({ facts: ["custo 2"], sources: [{ label: "Regra", url: "/rules/7" }] }) });
    const p = deskProblems("Custa 2, top 8 em 5 torneios, [regra](/rules/7), 70% de vitória, [x](/rules/9)", "Gosto dele no turno 2", ctx);
    expect(p).toEqual({ numbers: ["70"], links: ["/rules/9"] });
    expect(describeProblems(p)).toMatch(/70.*\/rules\/9/);
  });

  it("só os tipos de análise precisam das dicas", () => {
    expect(needsInstructor("PILOT_MANUAL")).toBe(true);
    expect(needsInstructor("TOURNAMENT_REPORT")).toBe(false);
  });
});

function fakePrisma(post: Record<string, unknown>) {
  const update = vi.fn(async () => ({}));
  return { prisma: { socialMediaPost: { findUnique: vi.fn(async () => post), update } } as never, update };
}

describe("complementInstructorText", () => {
  it("guarda o rascunho, chama a IA e marca o número inventado", async () => {
    const { prisma, update } = fakePrisma({ title: "Academia: bloqueio", caption: "Bloqueio", metadata: null });
    const out = await complementInstructorText(prisma, "p1", " eu bloqueio cedo ", async () => ({ text: "Eu bloqueio cedo, em 90% dos casos.", changes: ["ortografia"], model: "teste" }));
    expect(update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { instructorDraft: "eu bloqueio cedo" } });
    expect(out.problems.numbers).toEqual(["90"]);
  });

  it("sem texto do instrutor não chama a IA", async () => {
    const generate = vi.fn();
    const { prisma } = fakePrisma({ title: "x", caption: "x", metadata: null });
    await expect(complementInstructorText(prisma, "p1", "  ", generate)).rejects.toThrow(/Escreva as dicas/);
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("saveInstructorText", () => {
  const post = { id: "p1", type: "PILOT_MANUAL", title: "Manual", caption: "Top 8 em 5 torneios", metadata: null, imageUrl: "/c.jpg", mediaUrls: ["/c.jpg", "/s2.jpg"], instructorDraft: null };

  it("post de análise sem dicas é recusado; número que não estava nas dicas (versão da IA) também", async () => {
    await expect(saveInstructorText(fakePrisma(post).prisma, "p1", { text: "" })).rejects.toThrow(/precisa das suas dicas/);
    await expect(saveInstructorText(fakePrisma(post).prisma, "p1", { text: "Ganha 99% das vezes", draft: "ganha quase sempre" })).rejects.toThrow(/99/);
  });

  it("número escrito pelo próprio instrutor passa", async () => {
    await expect(saveInstructorText(fakePrisma(post).prisma, "p1", { text: "Ganha 99% das vezes" })).resolves.toBeUndefined();
  });

  it("grava o texto e põe o slide da nota logo depois da capa", async () => {
    const { prisma, update } = fakePrisma(post);
    await saveInstructorText(prisma, "p1", { text: "Segure a carta até o turno 5." , draft: "segure ate o turno 5" }, { renderNoteSlide: async () => "/nota.jpg" });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ mediaUrls: ["/c.jpg", "/nota.jpg", "/s2.jpg"] }) }));
    expect(update).toHaveBeenLastCalledWith({ where: { id: "p1" }, data: { instructorText: "Segure a carta até o turno 5.", instructorDraft: "segure ate o turno 5" } });
  });
});
