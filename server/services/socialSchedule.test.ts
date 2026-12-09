import { describe, expect, it } from "vitest";
import { draftSlotDue, dueDraftSlots, formatSlot, isOddWeek, nextSlot, postTypeFor, previousWeekRange, readSocialScheduleConfig, slotKeyFor, todaySlot } from "./socialSchedule";

const config = readSocialScheduleConfig({});
// agenda antiga (seg/qua/sex), usada nos testes de horário
const mwf = readSocialScheduleConfig({ SOCIAL_POST_DAYS: "1,3,5" });

describe("agenda do Instagram", () => {
  it("padrão: semana de segunda a sábado às 12:00, rascunho 4 h antes (48 h nos de análise)", () => {
    expect(config).toEqual({
      days: [1, 2, 3, 4, 5, 6],
      plan: { 1: "TOURNAMENT_REPORT", 2: "ACADEMY", 3: "SPOILER_ANALYSIS", 4: "PILOT_MANUAL", 5: "DECK_FEATURE", 6: "TEST_REPORT" },
      alternate: { 6: "META_INSIGHT" },
      hour: 12,
      minute: 0,
      leadHours: 4,
      instructorLeadHours: 48,
    });
    expect(mwf.plan).toEqual({ 1: "TOURNAMENT_REPORT", 3: "CARD_SPOTLIGHT", 5: "DECK_FEATURE" });
  });

  it("sábado alterna Zero System e Boletim do Meta; SOCIAL_POST_PLAN aceita A|B", () => {
    const sat1 = new Date("2026-10-31T15:00:00Z");
    const sat2 = new Date("2026-11-07T15:00:00Z");
    expect(isOddWeek(sat1)).not.toBe(isOddWeek(sat2));
    expect(new Set([postTypeFor(sat1, config), postTypeFor(sat2, config)])).toEqual(new Set(["TEST_REPORT", "META_INSIGHT"]));
    const custom = readSocialScheduleConfig({ SOCIAL_POST_PLAN: "0:DECK_FEATURE|ACADEMY" });
    expect(custom.alternate).toEqual({ 0: "ACADEMY" });
  });

  it("rascunho de análise sai 48 h antes, com formato reserva; o de dados só no dia", () => {
    // domingo 25/10 13:00 em Brasília: terça (Academia) já entra; segunda (torneios, 4 h) ainda não
    const due = dueDraftSlots(new Date("2026-10-25T16:00:00Z"), config);
    expect(due.map((d) => [slotKeyFor(d.slot), d.type, d.fallback])).toEqual([["2026-10-27", "ACADEMY", "CARD_SPOTLIGHT"]]);
    // segunda 08:00: torneios de hoje e Academia de terça; quarta (spoiler, 48 h) ainda não
    const monday = dueDraftSlots(new Date("2026-10-26T11:00:00Z"), config).map((d) => d.type);
    expect(monday).toEqual(["TOURNAMENT_REPORT", "ACADEMY"]);
  });

  it("ignora valores inválidos nas variáveis", () => {
    expect(readSocialScheduleConfig({ SOCIAL_POST_DAYS: "9,x", SOCIAL_POST_TIME: "25:99", SOCIAL_DRAFT_LEAD_HOURS: "-3", SOCIAL_INSTRUCTOR_LEAD_HOURS: "500" })).toEqual(config);
    expect(readSocialScheduleConfig({ SOCIAL_POST_DAYS: "2,4", SOCIAL_POST_TIME: "19:30" })).toMatchObject({ days: [2, 4], plan: { 2: "CARD_SPOTLIGHT", 4: "CARD_SPOTLIGHT" }, hour: 19, minute: 30 });
    expect(readSocialScheduleConfig({ SOCIAL_POST_PLAN: "9:DECK_FEATURE,x:y,2:OUTRO" })).toMatchObject({ days: [1, 2, 3, 4, 5, 6] });
  });

  it("horário de hoje em UTC (Brasília é UTC−3)", () => {
    // segunda-feira, 26/10/2026, 08:00 em Brasília
    const monday = new Date("2026-10-26T11:00:00Z");
    expect(todaySlot(monday, config)?.toISOString()).toBe("2026-10-26T15:00:00.000Z");
    // domingo não é dia de post
    expect(todaySlot(new Date("2026-10-25T11:00:00Z"), config)).toBeNull();
  });

  it("dia da agenda usa a data de Brasília, não a de UTC", () => {
    // 23:30 de sexta em Brasília já é sábado em UTC
    expect(slotKeyFor(new Date("2026-10-31T02:30:00Z"))).toBe("2026-10-30");
  });

  it("rascunho só a partir de 4 h antes e até o fim do dia", () => {
    expect(draftSlotDue(new Date("2026-10-26T10:59:00Z"), mwf)).toBeNull(); // 07:59
    expect(draftSlotDue(new Date("2026-10-26T11:00:00Z"), mwf)?.toISOString()).toBe("2026-10-26T15:00:00.000Z"); // 08:00
    expect(draftSlotDue(new Date("2026-10-26T22:00:00Z"), mwf)?.toISOString()).toBe("2026-10-26T15:00:00.000Z"); // 19:00
    expect(draftSlotDue(new Date("2026-10-27T15:00:00Z"), mwf)).toBeNull(); // terça
  });

  it("próximo horário pula para o próximo dia de post", () => {
    // sexta 30/10 às 13:00 (já passou o horário) → segunda 02/11 12:00
    expect(nextSlot(new Date("2026-10-30T16:00:00Z"), mwf)?.toISOString()).toBe("2026-11-02T15:00:00.000Z");
    // segunda às 09:00 → hoje mesmo
    expect(nextSlot(new Date("2026-10-26T12:00:00Z"), mwf)?.toISOString()).toBe("2026-10-26T15:00:00.000Z");
  });

  it("formata em português no fuso de Brasília", () => {
    expect(formatSlot(new Date("2026-10-26T15:00:00Z"))).toContain("12:00");
  });

  it("formato de cada dia (e o plano pode mudar)", () => {
    expect(postTypeFor(new Date("2026-10-26T15:00:00Z"), config)).toBe("TOURNAMENT_REPORT");
    expect(postTypeFor(new Date("2026-10-27T15:00:00Z"), config)).toBe("ACADEMY");
    expect(postTypeFor(new Date("2026-10-28T15:00:00Z"), config)).toBe("SPOILER_ANALYSIS");
    expect(postTypeFor(new Date("2026-10-29T15:00:00Z"), config)).toBe("PILOT_MANUAL");
    expect(postTypeFor(new Date("2026-10-30T15:00:00Z"), config)).toBe("DECK_FEATURE");
    expect(postTypeFor(new Date("2026-10-28T15:00:00Z"), mwf)).toBe("CARD_SPOTLIGHT");
    const custom = readSocialScheduleConfig({ SOCIAL_POST_PLAN: "0:DECK_FEATURE, 2:TOURNAMENT_REPORT" });
    expect(custom.days).toEqual([0, 2]);
    expect(postTypeFor(new Date("2026-10-27T15:00:00Z"), custom)).toBe("TOURNAMENT_REPORT");
  });

  it("semana anterior ao post de segunda: segunda a domingo, pela data de Brasília", () => {
    expect(previousWeekRange(new Date("2026-10-26T15:00:00Z"))).toEqual({ from: "2026-10-19", to: "2026-10-25" });
    // 22:00 de domingo em Brasília (já é segunda em UTC) ainda conta como a semana do domingo
    expect(previousWeekRange(new Date("2026-11-02T01:00:00Z"))).toEqual({ from: "2026-10-19", to: "2026-10-25" });
  });
});
