import { describe, expect, it } from "vitest";
import { aggregateLines, aggregatePilotReports, cleanAnswers, questionsFor } from "./pilotReportQuestions";

describe("cleanAnswers", () => {
  it("mantém só respostas válidas", () => {
    expect(cleanAnswers("card", "review", { role: "early", power: 4, copies: "9", turn: 3, extra: "x" })).toEqual({ role: "early", power: 4 });
  });

  it("recusa escala fora de 1–5 ou quebrada", () => {
    expect(cleanAnswers("card", "review", { power: 6 })).toBeNull();
    expect(cleanAnswers("card", "review", { power: 2.5 })).toBeNull();
    expect(cleanAnswers("card", "review", null)).toBeNull();
  });

  it("palpite de spoiler usa as perguntas do modo prediction", () => {
    const first = questionsFor("card", "prediction")[0];
    expect(first.label).toContain("meta");
    const value = first.kind === "choice" ? first.options[0].value : 3;
    expect(cleanAnswers("card", "prediction", { [first.id]: value })).toEqual({ [first.id]: value });
    expect(cleanAnswers("card", "review", { [first.id]: value })).toBeNull();
  });
});

describe("aggregatePilotReports", () => {
  const logged = (answers: Record<string, unknown>) => ({ answers, weight: 1 });
  const anon = (answers: Record<string, unknown>) => ({ answers, weight: 0.5 });

  it("só aparece com 5 respostas", () => {
    const four = [1, 2, 3, 4].map(() => logged({ power: 3 }));
    expect(aggregatePilotReports("card", "review", four)).toBeNull();
    expect(aggregatePilotReports("card", "review", [...four, logged({ power: 3 })])?.n).toBe(5);
  });

  it("pondera 1 logado e 0,5 sem conta", () => {
    const agg = aggregatePilotReports("card", "review", [
      logged({ role: "early", power: 5 }),
      logged({ role: "early", power: 5 }),
      anon({ role: "defense", power: 1 }),
      anon({ role: "defense", power: 1 }),
      anon({ role: "defense", power: 1 }),
    ])!;
    expect(agg.n).toBe(5);
    expect(agg.weight).toBe(3.5);
    const role = agg.questions.find((q) => q.id === "role");
    expect(role?.kind === "choice" && role.options[0]).toMatchObject({ value: "early", share: 2 / 3.5 });
    const power = agg.questions.find((q) => q.id === "power");
    // (5+5+0,5+0,5+0,5) / 3,5 = 3,29 → 3,3
    expect(power?.kind === "scale" && power.average).toBe(3.3);
  });

  it("pergunta que ninguém respondeu fica de fora", () => {
    const agg = aggregatePilotReports("card", "review", [1, 2, 3, 4, 5].map(() => logged({ power: 2 })))!;
    expect(agg.questions.map((q) => q.id)).toEqual(["power"]);
    expect(aggregateLines(agg)[0]).toContain("média 2 de 5");
  });
});
