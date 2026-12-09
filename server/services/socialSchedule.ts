/* Agenda dos posts do Instagram (funções puras, sem banco).
 *
 * Semana padrão (12:00, horário de Brasília), equilibrada entre posts só de dados (saem sozinhos se ninguém descartar)
 * e posts de análise (esperam as dicas do instrutor na Mesa):
 *   seg  Últimas Notícias      torneios do Brasil da semana anterior, com a pizza dos decks        (dados)
 *   ter  Academia              uma regra explicada, com fonte                                       (instrutor)
 *   qua  Spoiler analisado     carta revelada + previsões da comunidade; sem spoiler → carta da semana (instrutor)
 *   qui  Manual do Piloto      carta mais usada nos torneios                                        (instrutor)
 *   sex  Deck em destaque                                                                           (dados)
 *   sáb  Relatório de Teste    Zero System, nas semanas pares; Boletim do Meta nas ímpares          (dados)
 *   dom  sem post do feed (o spoiler diário segue o próprio caminho)
 * Sem material (ex.: poucas partidas no simulador), o dia usa o formato reserva (fallbackFor).
 * O rascunho sai SOCIAL_DRAFT_LEAD_HOURS antes; o de análise sai SOCIAL_INSTRUCTOR_LEAD_HOURS antes (padrão 48 h),
 * para dar tempo de escrever as dicas.
 *
 * Variáveis (todas opcionais):
 *   SOCIAL_POST_PLAN="1:TOURNAMENT_REPORT,6:TEST_REPORT|META_INSIGHT"  dia (0 = domingo … 6 = sábado) e formato;
 *                                 "A|B" alterna por semana (A nas pares, B nas ímpares)
 *   SOCIAL_POST_DAYS="1,3,5"      só os dias (formato padrão de cada dia); ignorado quando há SOCIAL_POST_PLAN
 *   SOCIAL_POST_TIME="12:00"      horário de publicação em Brasília
 *   SOCIAL_DRAFT_LEAD_HOURS="4"   quantas horas antes o rascunho é gerado
 *   SOCIAL_INSTRUCTOR_LEAD_HOURS="48"  idem, para os posts que esperam as dicas do instrutor */

export const SOCIAL_TIME_ZONE = "America/Sao_Paulo";

export const SOCIAL_PLAN_TYPES = [
  "TOURNAMENT_REPORT",
  "CARD_SPOTLIGHT",
  "DECK_FEATURE",
  "ACADEMY",
  "PILOT_MANUAL",
  "SPOILER_ANALYSIS",
  "META_INSIGHT",
  "TEST_REPORT",
] as const;
export type SocialPlanType = (typeof SOCIAL_PLAN_TYPES)[number];
const DEFAULT_PLAN: Record<number, SocialPlanType> = {
  1: "TOURNAMENT_REPORT",
  2: "ACADEMY",
  3: "SPOILER_ANALYSIS",
  4: "PILOT_MANUAL",
  5: "DECK_FEATURE",
  6: "TEST_REPORT",
};
const DEFAULT_ALTERNATE: Record<number, SocialPlanType> = { 6: "META_INSIGHT" };
/** formato padrão de um dia escolhido só por SOCIAL_POST_DAYS (sem plano) */
const DAY_DEFAULT: Record<number, SocialPlanType> = { 1: "TOURNAMENT_REPORT", 3: "CARD_SPOTLIGHT", 5: "DECK_FEATURE" };

/** Posts que esperam as dicas do instrutor (mesma lista de instructorDesk.ts). */
export const INSTRUCTOR_PLAN_TYPES: ReadonlySet<SocialPlanType> = new Set(["ACADEMY", "PILOT_MANUAL", "SPOILER_ANALYSIS"]);

/** Formato reserva quando o do dia não tem material (ex.: nenhum spoiler novo). */
const FALLBACK: Partial<Record<SocialPlanType, SocialPlanType>> = {
  SPOILER_ANALYSIS: "CARD_SPOTLIGHT",
  PILOT_MANUAL: "CARD_SPOTLIGHT",
  ACADEMY: "CARD_SPOTLIGHT",
  TEST_REPORT: "META_INSIGHT",
  META_INSIGHT: "CARD_SPOTLIGHT",
};
export const fallbackFor = (type: SocialPlanType): SocialPlanType | undefined => FALLBACK[type];

export type SocialScheduleConfig = {
  days: number[];
  /** formato do post de cada dia da agenda */
  plan: Record<number, SocialPlanType>;
  /** formato das semanas ímpares, nos dias que alternam */
  alternate: Record<number, SocialPlanType>;
  hour: number;
  minute: number;
  leadHours: number;
  instructorLeadHours: number;
};

const isWeekday = (d: number) => Number.isInteger(d) && d >= 0 && d <= 6;

const isPlanType = (t: string | undefined): t is SocialPlanType => !!t && (SOCIAL_PLAN_TYPES as readonly string[]).includes(t);

function readPlan(env: NodeJS.ProcessEnv): { plan: Record<number, SocialPlanType>; alternate: Record<number, SocialPlanType> } | null {
  const raw = env.SOCIAL_POST_PLAN?.trim();
  if (!raw) return null;
  const plan: Record<number, SocialPlanType> = {};
  const alternate: Record<number, SocialPlanType> = {};
  for (const item of raw.split(",")) {
    const [day, types] = item.split(":").map((v) => v.trim());
    const [type, alt] = (types ?? "").split("|").map((v) => v.trim());
    const d = Number(day);
    if (!isWeekday(d) || !isPlanType(type)) continue;
    plan[d] = type;
    if (isPlanType(alt)) alternate[d] = alt;
  }
  return Object.keys(plan).length ? { plan, alternate } : null;
}

export function readSocialScheduleConfig(env: NodeJS.ProcessEnv = process.env): SocialScheduleConfig {
  let chosen = readPlan(env);
  if (!chosen) {
    const days = env.SOCIAL_POST_DAYS?.trim()
      ? env.SOCIAL_POST_DAYS.split(",").map((d) => Number(d.trim())).filter(isWeekday)
      : [];
    chosen = days.length
      ? { plan: Object.fromEntries(days.map((d) => [d, DAY_DEFAULT[d] ?? "CARD_SPOTLIGHT"])), alternate: {} }
      : { plan: { ...DEFAULT_PLAN }, alternate: { ...DEFAULT_ALTERNATE } };
  }
  const [h, m] = String(env.SOCIAL_POST_TIME ?? "12:00").split(":").map((v) => Number(v));
  const lead = Number(env.SOCIAL_DRAFT_LEAD_HOURS ?? "4");
  const instructorLead = Number(env.SOCIAL_INSTRUCTOR_LEAD_HOURS ?? "48");
  return {
    days: Object.keys(chosen.plan).map(Number).sort(),
    plan: chosen.plan,
    alternate: chosen.alternate,
    hour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 12,
    minute: Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0,
    leadHours: Number.isFinite(lead) && lead >= 0 && lead <= 48 ? lead : 4,
    instructorLeadHours: Number.isFinite(instructorLead) && instructorLead >= 0 && instructorLead <= 96 ? instructorLead : 48,
  };
}

/** Data local (Brasília) de um instante: ano, mês, dia, dia da semana e o deslocamento em minutos para UTC. */
function localParts(at: Date, timeZone = SOCIAL_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const asUtc = Date.UTC(year, month - 1, day, Number(get("hour")), Number(get("minute")), Number(get("second")));
  const offsetMinutes = Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { year, month, day, weekday, offsetMinutes };
}

/** Instante (UTC) de um horário local de Brasília num dado dia. */
function localTimeToDate(year: number, month: number, day: number, hour: number, minute: number): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const { offsetMinutes } = localParts(guess);
  return new Date(guess.getTime() - offsetMinutes * 60_000);
}

export function slotKeyFor(slot: Date): string {
  const { year, month, day } = localParts(slot);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Horário de publicação de hoje (Brasília), se hoje for dia de post. */
export function todaySlot(now: Date, config: SocialScheduleConfig): Date | null {
  const { year, month, day, weekday } = localParts(now);
  if (!config.days.includes(weekday)) return null;
  return localTimeToDate(year, month, day, config.hour, config.minute);
}

/** Semana par ou ímpar (semanas de segunda a domingo, contadas desde 1970, pela data de Brasília). */
export function isOddWeek(slot: Date): boolean {
  const { year, month, day } = localParts(slot);
  const days = Math.floor(Date.UTC(year, month - 1, day) / (24 * 3600_000));
  // 01/01/1970 foi quinta: +3 faz a semana começar na segunda
  return Math.floor((days + 3) / 7) % 2 === 1;
}

/** Formato do post de um horário da agenda (dia da semana em Brasília; dias que alternam trocam nas semanas ímpares). */
export function postTypeFor(slot: Date, config: SocialScheduleConfig): SocialPlanType {
  const weekday = localParts(slot).weekday;
  const alt = config.alternate?.[weekday];
  if (alt && isOddWeek(slot)) return alt;
  return config.plan[weekday] ?? "CARD_SPOTLIGHT";
}

/** Com quantas horas de antecedência sai o rascunho desse formato. */
export const leadHoursFor = (type: SocialPlanType, config: SocialScheduleConfig) =>
  INSTRUCTOR_PLAN_TYPES.has(type) ? Math.max(config.leadHours, config.instructorLeadHours ?? 48) : config.leadHours;

/** Segunda a domingo da semana anterior ao horário (Brasília), como datas AAAA-MM-DD, para o relatório de torneios. */
export function previousWeekRange(slot: Date): { from: string; to: string } {
  const { year, month, day, weekday } = localParts(slot);
  const today = Date.UTC(year, month - 1, day);
  const daysSinceMonday = (weekday + 6) % 7;
  const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
  const thisMonday = today - daysSinceMonday * 24 * 3600_000;
  return { from: fmt(thisMonday - 7 * 24 * 3600_000), to: fmt(thisMonday - 24 * 3600_000) };
}

/** Próximo horário de publicação a partir de agora (inclui hoje se ainda não passou). */
export function nextSlot(now: Date, config: SocialScheduleConfig): Date | null {
  if (!config.days.length) return null;
  for (let i = 0; i < 8; i += 1) {
    const probe = new Date(now.getTime() + i * 24 * 3600_000);
    const slot = todaySlot(probe, config);
    if (slot && slot.getTime() > now.getTime()) return slot;
  }
  return null;
}

/** Hoje é dia de post e já chegou a hora de gerar o rascunho? Devolve o horário de publicação (até o fim do dia). */
export function draftSlotDue(now: Date, config: SocialScheduleConfig): Date | null {
  const slot = todaySlot(now, config);
  if (!slot) return null;
  return now.getTime() >= slot.getTime() - config.leadHours * 3600_000 ? slot : null;
}

/**
 * Rascunhos que já devem existir agora: o de hoje (até o fim do dia) e os dos próximos dias cujo prazo de antecedência
 * chegou (os de análise saem com 48 h). Cada um com o formato e o formato reserva.
 */
export function dueDraftSlots(now: Date, config: SocialScheduleConfig): Array<{ slot: Date; type: SocialPlanType; fallback?: SocialPlanType }> {
  const out: Array<{ slot: Date; type: SocialPlanType; fallback?: SocialPlanType }> = [];
  for (let i = 0; i <= 4; i += 1) {
    const slot = todaySlot(new Date(now.getTime() + i * 24 * 3600_000), config);
    if (!slot) continue;
    const isToday = slotKeyFor(slot) === slotKeyFor(now);
    if (!isToday && slot.getTime() <= now.getTime()) continue;
    const type = postTypeFor(slot, config);
    if (now.getTime() >= slot.getTime() - leadHoursFor(type, config) * 3600_000) out.push({ slot, type, fallback: fallbackFor(type) });
  }
  return out;
}

/** Formata um horário em Brasília para mensagens (ex.: "seg., 27/10 12:00"). */
export function formatSlot(slot: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SOCIAL_TIME_ZONE,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(slot);
}
