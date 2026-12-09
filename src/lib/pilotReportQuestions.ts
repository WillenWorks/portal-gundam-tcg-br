/* Relatório de Piloto: perguntas do formulário da comunidade (cartas e decks), definidas aqui no código.
 * O mesmo arquivo serve ao site (formulário) e à API (validação e agregação). Sem recompensa prometida. */

export type PilotItemType = "card" | "archetype";
/** review = carta/deck já jogável; prediction = spoiler (carta em prévia), guardado à parte para o "Previsão × realidade" */
export type PilotReportMode = "review" | "prediction";

export type ChoiceQuestion = { id: string; kind: "choice"; label: string; options: Array<{ value: string; label: string }> };
export type ScaleQuestion = { id: string; kind: "scale"; label: string; min: 1; max: 5; minLabel: string; maxLabel: string };
export type PilotQuestion = ChoiceQuestion | ScaleQuestion;

const scale = (id: string, label: string, minLabel: string, maxLabel: string): ScaleQuestion => ({ id, kind: "scale", label, min: 1, max: 5, minLabel, maxLabel });

export const PILOT_QUESTIONS: Record<`${PilotItemType}:${PilotReportMode}`, PilotQuestion[]> = {
  "card:review": [
    {
      id: "role",
      kind: "choice",
      label: "Qual o papel dela no deck?",
      options: [
        { value: "early", label: "Pressão no começo" },
        { value: "defense", label: "Defesa / segurar o jogo" },
        { value: "finisher", label: "Fechar o jogo" },
        { value: "support", label: "Suporte / recurso" },
        { value: "tech", label: "Resposta para um matchup" },
      ],
    },
    scale("power", "Quanto ela pesa no deck?", "Quase nada", "Carta central"),
    {
      id: "copies",
      kind: "choice",
      label: "Quantas cópias você usa?",
      options: [
        { value: "0", label: "Não uso" },
        { value: "1", label: "1 cópia" },
        { value: "2", label: "2 cópias" },
        { value: "3", label: "3 cópias" },
        { value: "4", label: "4 cópias" },
      ],
    },
    {
      id: "turn",
      kind: "choice",
      label: "Em que turno você costuma jogá-la?",
      options: [
        { value: "1-2", label: "Turno 1–2" },
        { value: "3-4", label: "Turno 3–4" },
        { value: "5-6", label: "Turno 5–6" },
        { value: "7+", label: "Turno 7 ou depois" },
        { value: "resposta", label: "Quando precisa responder" },
      ],
    },
  ],
  "card:prediction": [
    {
      id: "impact",
      kind: "choice",
      label: "Como imagina que essa carta vai influenciar o meta?",
      options: [
        { value: "none", label: "Não muda nada" },
        { value: "niche", label: "Entra em um deck específico" },
        { value: "staple", label: "Vira presença comum na cor" },
        { value: "shake", label: "Muda o meta" },
      ],
    },
    {
      id: "deckColor",
      kind: "choice",
      label: "Em qual deck você usaria?",
      options: [
        { value: "blue", label: "Azul" },
        { value: "green", label: "Verde" },
        { value: "red", label: "Vermelho" },
        { value: "white", label: "Branco" },
        { value: "purple", label: "Roxo" },
        { value: "none", label: "Em nenhum" },
      ],
    },
    {
      id: "when",
      kind: "choice",
      label: "Quando você jogaria?",
      options: [
        { value: "early", label: "No começo, para pressionar" },
        { value: "mid", label: "No meio do jogo" },
        { value: "late", label: "Para fechar o jogo" },
        { value: "answer", label: "Como resposta" },
      ],
    },
    scale("power", "Que força você dá para ela?", "Fraca", "Muito forte"),
  ],
  "archetype:review": [
    scale("power", "Quão forte o deck está no meta?", "Fraco", "Muito forte"),
    scale("difficulty", "Quão difícil é de pilotar?", "Fácil", "Muito difícil"),
    {
      id: "speed",
      kind: "choice",
      label: "Como o deck vence?",
      options: [
        { value: "aggro", label: "Rápido, com pressão" },
        { value: "midrange", label: "No meio do jogo, trocando bem" },
        { value: "control", label: "Segurando e vencendo no fim" },
        { value: "combo", label: "Com uma combinação de cartas" },
      ],
    },
  ],
  "archetype:prediction": [],
};

/** Peso de cada resposta: conta logada vale 1, anônima 0,5. */
export const PILOT_WEIGHT_LOGGED = 1;
export const PILOT_WEIGHT_ANONYMOUS = 0.5;
/** "A comunidade diz" só aparece com pelo menos 5 respostas (e o n fica visível). */
export const PILOT_MIN_RESPONSES = 5;
export const PILOT_TIP_MAX = 1200;

export const PILOT_CONSENT_TEXT =
  "Concordo que minhas respostas, sem meu nome, entrem nas estatísticas do site, nos posts do Anaheim Hub e no treino do simulador.";
export const PILOT_QUOTE_CONSENT_TEXT = "Pode citar a minha dica em post, com o meu apelido.";

export function questionsFor(itemType: PilotItemType, mode: PilotReportMode): PilotQuestion[] {
  return PILOT_QUESTIONS[`${itemType}:${mode}`] ?? [];
}

/** Respostas válidas (o resto é descartado). Pelo menos uma pergunta respondida. */
export function cleanAnswers(itemType: PilotItemType, mode: PilotReportMode, raw: unknown): Record<string, string | number> | null {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string | number> = {};
  for (const q of questionsFor(itemType, mode)) {
    const v = input[q.id];
    if (q.kind === "choice" && typeof v === "string" && q.options.some((o) => o.value === v)) out[q.id] = v;
    if (q.kind === "scale" && typeof v === "number" && Number.isInteger(v) && v >= q.min && v <= q.max) out[q.id] = v;
  }
  return Object.keys(out).length ? out : null;
}

export type PilotAggregate = {
  n: number;
  /** soma dos pesos (0,5 / 1) */
  weight: number;
  questions: Array<
    | { id: string; label: string; kind: "choice"; options: Array<{ value: string; label: string; share: number }> }
    | { id: string; label: string; kind: "scale"; average: number; minLabel: string; maxLabel: string }
  >;
};

/** Média e distribuição ponderadas. `null` abaixo de 5 respostas. */
export function aggregatePilotReports(
  itemType: PilotItemType,
  mode: PilotReportMode,
  reports: Array<{ answers: Record<string, unknown>; weight: number }>,
  min = PILOT_MIN_RESPONSES,
): PilotAggregate | null {
  if (reports.length < min) return null;
  const weight = reports.reduce((s, r) => s + r.weight, 0);
  const questions: PilotAggregate["questions"] = [];
  for (const q of questionsFor(itemType, mode)) {
    const answered = reports.filter((r) => r.answers[q.id] !== undefined);
    const w = answered.reduce((s, r) => s + r.weight, 0);
    if (!w) continue;
    if (q.kind === "choice") {
      questions.push({
        id: q.id,
        label: q.label,
        kind: "choice",
        options: q.options
          .map((o) => ({ ...o, share: answered.filter((r) => r.answers[q.id] === o.value).reduce((s, r) => s + r.weight, 0) / w }))
          .sort((a, b) => b.share - a.share),
      });
    } else {
      const avg = answered.reduce((s, r) => s + Number(r.answers[q.id]) * r.weight, 0) / w;
      questions.push({ id: q.id, label: q.label, kind: "scale", average: Math.round(avg * 10) / 10, minLabel: q.minLabel, maxLabel: q.maxLabel });
    }
  }
  return { n: reports.length, weight, questions };
}

/** Frases curtas do agregado (para posts e para a Mesa do instrutor). */
export function aggregateLines(agg: PilotAggregate): string[] {
  return agg.questions.map((q) =>
    q.kind === "choice"
      ? `${q.label} ${q.options.filter((o) => o.share > 0).slice(0, 2).map((o) => `${o.label} (${Math.round(o.share * 100)}%)`).join(", ")}`
      : `${q.label} média ${String(q.average).replace(".", ",")} de 5`,
  );
}
