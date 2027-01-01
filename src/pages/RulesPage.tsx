/* Base de regras v11 — navegação hierárquica (grupo temático → categoria → pergunta),
 * glossário canônico de keywords e mecânicas oficiais (CR seção 13), diagramas visuais
 * de fluxo (turno e batalha) e busca integrada. Segue preferência de conta (PT_BR / EN). */
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { BookOpen, ChevronRight, Copy, Sparkles, Search, ExternalLink } from "lucide-react";
import { toast } from "sonner";

import { PublicShell } from "@/components/layout/PublicShell";
import { RulesAssistantBox } from "@/components/rules/RulesAssistantBox";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, mapApiRule, type RulingFilters } from "@/lib/api";
import { translateRuleTitle } from "@/lib/ruleLabels";
import type { RuleEntry } from "@/modules/core/types";
import { useCardLanguage } from "@/i18n/useCardLanguage";
import { ALL_KEYWORDS, getKeywordDefinition } from "@/i18n/keywords";
import { keywordFilterName } from "@/lib/cardKeywords";
import type { KeywordCategory } from "@/i18n/types";
import { KeywordTooltip } from "@/i18n/KeywordTooltip";

const defaultFilters: RulingFilters = { q: "", sourceType: "", relatedKeyword: "", title: "", sort: "updated_desc" };
const sourceLabels: Record<string, string> = { OFFICIAL_RULES: "Official Rules", OFFICIAL_FAQ: "Official FAQ", COMMUNITY_EXPLAINER: "Community Explainer" };

// Mesma ordem de leitura do Comprehensive Rules oficial (secoes 6 -> 7 -> 8 -> 13 ->
// 5 -> 9/10/11), nao ordem alfabetica arbitraria -- assim quem esta aprendendo segue
// a progressao natural do jogo. relatedPhase sem correspondencia aqui cai no grupo
// "Outras" no final, nada fica escondido.
const PHASE_GROUPS: Array<{ key: string; label: string; phases: string[] }> = [
  { key: "preparing", label: "Preparação", phases: ["preparing_to_play"] },
  { key: "turn", label: "Fluxo do Turno", phases: ["turn_flow", "start_phase", "draw_phase", "resource_phase", "main_phase", "end_phase"] },
  { key: "battle", label: "Batalha", phases: ["battle", "action_step"] },
  { key: "keywords", label: "Keywords", phases: ["keywords"] },
  { key: "terminology", label: "Terminologia", phases: ["terminology"] },
  { key: "engine", label: "Motor de Regras", phases: ["effects", "rules_management"] },
];

/** Categorias para filtragem no Glossário de Keywords */
const GLOSSARY_CATEGORIES: Array<{ key: KeywordCategory | "all"; labelPt: string; labelEn: string }> = [
  { key: "all", labelPt: "Todas as categorias", labelEn: "All categories" },
  { key: "effect_keyword", labelPt: "Keywords de Efeito", labelEn: "Effect Keywords" },
  { key: "trigger_keyword", labelPt: "Gatilhos de Ativação", labelEn: "Trigger Keywords" },
  { key: "mechanic", labelPt: "Mecânicas de Jogo", labelEn: "Game Mechanics" },
  { key: "phase_or_step", labelPt: "Fases e Etapas", labelEn: "Phases & Steps" },
];

/** Diagrama visual por mecânica -- só pros grupos com uma sequência linear de passos
 *  clara no Comprehensive Rules oficial (Turno, Batalha). Conteúdo vem direto das
 *  rulings oficiais já cadastradas (turn_flow, end_phase, battle), não é invenção. */
type FlowStep = { label: string; detail?: string };
type MechanicDiagram = { title: string; steps: FlowStep[]; notes?: string[] };

const MECHANIC_DIAGRAMS: Record<string, MechanicDiagram[]> = {
  turn: [
    {
      title: "Fluxo do turno",
      steps: [
        { label: "Início", detail: "Ativa tudo que estava descansado" },
        { label: "Compra", detail: "Compra exatamente 1 carta" },
        { label: "Recurso", detail: "Coloca 1 Resource na área" },
        { label: "Principal", detail: "Joga carta, ativa efeito, ataca" },
        { label: "Final", detail: "4 etapas -- ver abaixo" },
      ],
      notes: ["Toda fase precisa esvaziar a fila de efeitos disparados antes do turno avançar pra próxima -- nunca ficam sobrepostas."],
    },
    {
      title: "Etapas da fase final",
      steps: [
        { label: "Ação", detail: "Jogador em espera age primeiro" },
        { label: "Final", detail: "Dispara efeitos de \"fim do turno\" (ex: Repair)" },
        { label: "Mão", detail: "Descarta até ficar com 10 cartas" },
        { label: "Limpeza", detail: "Efeitos temporários expiram aqui" },
      ],
    },
  ],
  battle: [
    {
      title: "Sequência de uma batalha",
      steps: [
        { label: "Ataque", detail: "Descansa a Unit, declara o alvo" },
        { label: "Bloqueio", detail: "Defensor pode redirecionar com Blocker" },
        { label: "Ação", detail: "Defensor age primeiro, depois alterna" },
        { label: "Dano", detail: "Normalmente simultâneo entre os dois lados" },
        { label: "Final da batalha", detail: "Efeitos \"durante esta batalha\" acabam aqui" },
      ],
      notes: [
        "Base tem prioridade sobre escudo: enquanto o oponente tiver uma Base em jogo, todo dano de ataque direto vai pra ela, não pro escudo.",
        "First Strike quebra a simultaneidade -- causa dano antes do outro lado, e se isso já destruir o alvo, o alvo nunca chega a bater de volta.",
        "Se atacante ou defensor sai da batalha antes da Etapa de Dano, ela pula direto pra Etapa Final da Batalha.",
      ],
    },
  ],
};

function MechanicFlow({ diagram }: { diagram: MechanicDiagram }) {
  return (
    <div className="border border-white/10 bg-slate-950/40 p-4 light:border-slate-300/80 light:bg-slate-50">
      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">{diagram.title}</p>
      <div className="mt-3 flex flex-wrap items-stretch gap-2">
        {diagram.steps.map((step, index) => (
          <div key={step.label} className="flex items-center gap-2">
            <div className="min-w-[140px] flex-1 border border-primary/30 bg-primary/5 p-3">
              <p className="text-[10px] uppercase tracking-[0.16em] text-primary">{String(index + 1).padStart(2, "0")}</p>
              <p className="mt-1 text-sm font-medium dark:text-white light:text-slate-900">{step.label}</p>
              {step.detail ? <p className="mt-1 text-xs leading-5 text-slate-500">{step.detail}</p> : null}
            </div>
            {index < diagram.steps.length - 1 ? <ChevronRight className="size-4 shrink-0 text-slate-600" /> : null}
          </div>
        ))}
      </div>
      {diagram.notes?.length ? (
        <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
          {diagram.notes.map((note) => <p key={note} className="text-xs leading-6 text-slate-400">▸ {note}</p>)}
        </div>
      ) : null}
    </div>
  );
}

// Lê os filtros da URL REAL (?relatedKeyword=Burst), não do hash
function readFiltersFromLocation(): RulingFilters {
  const params = new URLSearchParams(window.location.search);
  return { q: params.get("q") ?? "", sourceType: params.get("sourceType") ?? "", relatedKeyword: params.get("relatedKeyword") ?? "", title: params.get("title") ?? "", sort: params.get("sort") ?? "updated_desc" };
}

function buildHash(filters: RulingFilters) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
  const query = params.toString();
  return query ? `/rules?${query}` : "/rules";
}

function buildShareUrl(filters: RulingFilters) {
  return `${window.location.origin}${buildHash(filters)}`;
}

// Item folha do accordion: mostra a PERGUNTA como gatilho e expande a RESPOSTA direto ali
function RuleRow({ item, isPt }: { item: RuleEntry; isPt: boolean }) {
  const hasExtra = Boolean(item.examplePlayPt) || Boolean(item.relatedCards?.length);
  const qText = isPt ? (item.questionPt || item.questionEn || item.title) : (item.questionEn || item.questionPt || item.title);
  const aText = isPt ? (item.answerPt || item.summaryPt || item.answerEn) : (item.answerEn || item.answerPt || item.summaryPt);

  return (
    <AccordionItem value={item.id} className="border-t border-white/10 first:border-t-0">
      <AccordionTrigger className="px-4 py-3 text-sm font-medium hover:no-underline dark:text-white light:text-slate-900 [&>svg]:mt-1">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left">
          <span className="min-w-0 flex-1">{qText}</span>
          {item.relatedKeyword ? (
            <KeywordTooltip keyword={item.relatedKeyword} showLink={false}>
              <Badge variant="outline" className="shrink-0 rounded-none border-accent/40 text-accent cursor-help">
                {item.relatedKeyword}
              </Badge>
            </KeywordTooltip>
          ) : null}
        </span>
      </AccordionTrigger>
      <AccordionContent className="px-4 pb-4 pt-0">
        <p className="text-sm leading-7 text-slate-300 dark:text-slate-300 light:text-slate-600">{aText || "Sem resposta cadastrada."}</p>
        {isPt && item.answerEn && item.answerPt && item.answerEn !== item.answerPt ? (
          <p className="mt-2 text-xs text-slate-500 italic">Original: {item.answerEn}</p>
        ) : null}
        {item.examplePlayPt ? (
          <p className="mt-3 text-sm leading-7 text-slate-400"><span className="text-xs uppercase tracking-[0.2em] text-slate-500">Exemplo: </span>{item.examplePlayPt}</p>
        ) : null}
        <Link href={`/rules/${item.id}`} className="mt-3 inline-block text-xs uppercase tracking-[0.18em] text-primary hover:underline">
          {hasExtra ? "Ver detalhe completo (carta e exemplo vinculados)" : "Ver detalhe completo"}
        </Link>
      </AccordionContent>
    </AccordionItem>
  );
}

/** Destaque canônico da keyword quando filtrada */
function CanonicalKeywordBanner({
  keyword,
  isPt,
  onClear,
}: {
  keyword: string;
  isPt: boolean;
  onClear?: () => void;
}) {
  const def = getKeywordDefinition(keyword, isPt ? "PT_BR" : "EN");
  if (!def) return null;

  const categoryLabel = {
    effect_keyword: isPt ? "Keyword de Efeito" : "Effect Keyword",
    trigger_keyword: isPt ? "Gatilho de Ativação" : "Trigger Keyword",
    mechanic: isPt ? "Mecânica de Jogo" : "Game Mechanic",
    phase_or_step: isPt ? "Fase / Etapa" : "Phase / Step",
  }[def.category];

  return (
    <div className="panel-cut border border-accent/40 bg-accent/10 p-5 text-white shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-heading text-2xl uppercase tracking-wider text-accent">{def.name}</span>
            <span className="font-mono text-sm text-slate-400">{def.raw}</span>
            <Badge variant="outline" className="rounded-none border-accent/40 bg-accent/20 text-accent text-xs">
              {categoryLabel}
            </Badge>
            {def.rulesSection ? (
              <Badge variant="outline" className="rounded-none border-white/20 font-mono text-xs text-slate-300">
                {def.rulesSection}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-slate-200">
            {isPt ? def.descriptionPt : def.descriptionEn}
          </p>
          {(isPt ? def.examplePt : def.exampleEn) ? (
            <p className="text-xs leading-relaxed text-slate-400">
              <span className="font-semibold uppercase tracking-wider text-slate-500">
                {isPt ? "Exemplo prático: " : "Practical example: "}
              </span>
              {isPt ? def.examplePt : def.exampleEn}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/cards?keyword=${encodeURIComponent(keywordFilterName(def.name))}`}
            className="inline-flex items-center gap-1.5 rounded-none border border-primary/40 bg-primary/20 px-3 py-1.5 text-xs uppercase tracking-[0.16em] text-primary transition hover:bg-primary/30"
          >
            <span>{isPt ? "Ver cartas com esta keyword" : "View cards with this keyword"}</span>
            <ExternalLink className="size-3" />
          </Link>
          {onClear ? (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-3 py-1.5 text-xs uppercase tracking-[0.16em] text-slate-400 transition hover:text-white hover:bg-white/10"
            >
              {isPt ? "Limpar filtro" : "Clear filter"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Visão completa do Glossário Canônico de Keywords e Mecânicas */
function GlossarySection({
  isPt,
  onSelectKeyword,
}: {
  isPt: boolean;
  onSelectKeyword: (keyword: string) => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState<KeywordCategory | "all">("all");
  const [search, setSearch] = useState("");

  const filteredKeywords = useMemo(() => {
    return ALL_KEYWORDS.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const desc = (isPt ? item.descriptionPt : item.descriptionEn).toLowerCase();
      const name = item.name.toLowerCase();
      const raw = item.raw.toLowerCase();
      return name.includes(q) || raw.includes(q) || desc.includes(q);
    });
  }, [selectedCategory, search, isPt]);

  return (
    <div className="space-y-6">
      {/* Controles do Glossário */}
      <Card className="panel-cut rounded-none surface-panel">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isPt ? "Buscar keyword por nome ou efeito..." : "Search keyword by name or effect..."}
                className="pl-9 rounded-none h-10 text-sm"
              />
            </div>
            <span className="text-xs uppercase tracking-[0.2em] text-slate-400">
              {filteredKeywords.length} {isPt ? "termos encontrados" : "terms found"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
            {GLOSSARY_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setSelectedCategory(cat.key)}
                className={`rounded-none px-3 py-1.5 text-xs uppercase tracking-[0.16em] transition ${
                  selectedCategory === cat.key
                    ? "bg-primary text-primary-foreground font-semibold"
                    : "border border-white/15 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10"
                }`}
              >
                {isPt ? cat.labelPt : cat.labelEn}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Grid de Cards de Keywords */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filteredKeywords.map((item) => {
          const categoryLabel = {
            effect_keyword: isPt ? "Keyword de Efeito" : "Effect Keyword",
            trigger_keyword: isPt ? "Gatilho de Ativação" : "Trigger Keyword",
            mechanic: isPt ? "Mecânica de Jogo" : "Game Mechanic",
            phase_or_step: isPt ? "Fase / Etapa" : "Phase / Step",
          }[item.category];

          const description = isPt ? item.descriptionPt : item.descriptionEn;
          const example = isPt ? item.examplePt : item.exampleEn;

          return (
            <Card key={item.id} className="panel-cut rounded-none surface-panel flex flex-col justify-between">
              <CardContent className="p-5 space-y-3 flex-1 flex flex-col">
                <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
                  <div>
                    <span className="font-heading text-lg uppercase tracking-wide text-white">{item.name}</span>
                    <span className="ml-2 font-mono text-xs text-primary">{item.raw}</span>
                  </div>
                  <Badge variant="outline" className="shrink-0 rounded-none border-primary/30 text-[10px] uppercase text-primary">
                    {categoryLabel}
                  </Badge>
                </div>

                <p className="text-xs leading-relaxed text-slate-300 flex-1">{description}</p>

                {example ? (
                  <p className="text-[11px] leading-relaxed text-slate-400 bg-white/5 p-2 border-l-2 border-primary/50">
                    <span className="font-semibold text-slate-300">{isPt ? "Exemplo: " : "Example: "}</span>
                    {example}
                  </p>
                ) : null}

                <div className="flex items-center justify-between pt-3 border-t border-white/10 text-xs">
                  {item.rulesSection ? (
                    <span className="font-mono text-[11px] text-slate-500">{item.rulesSection}</span>
                  ) : <span />}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectKeyword(item.name.split(" ")[0])}
                      className="text-xs uppercase tracking-[0.14em] text-accent hover:underline flex items-center gap-1"
                    >
                      <span>{isPt ? "Ver rulings" : "View rulings"}</span>
                      <ChevronRight className="size-3" />
                    </button>
                    <Link
                      href={`/cards?keyword=${encodeURIComponent(keywordFilterName(item.name))}`}
                      className="text-xs uppercase tracking-[0.14em] text-slate-400 hover:text-white"
                      title={isPt ? "Ver cartas com esta keyword" : "View cards"}
                    >
                      <ExternalLink className="size-3" />
                    </Link>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export default function RulesPage() {
  const [location, navigate] = useLocation();
  const { isPt } = useCardLanguage();
  const [activeTab, setActiveTab] = useState<"browse" | "glossary">("browse");
  const [filters, setFilters] = useState<RulingFilters>(() => readFiltersFromLocation());
  const [rules, setRules] = useState<RuleEntry[]>([]);
  const [allRules, setAllRules] = useState<RuleEntry[]>([]);
  const [meta, setMeta] = useState<{ sourceTypes: string[]; relatedKeywords: string[]; titles: string[] }>({ sourceTypes: [], relatedKeywords: [], titles: [] });
  const [loading, setLoading] = useState(true);

  // Sincroniza estado quando a URL mudar externamente (por clique de links/tooltips)
  useEffect(() => {
    const fromUrl = readFiltersFromLocation();
    setFilters((prev) => {
      if (
        prev.q === fromUrl.q &&
        prev.sourceType === fromUrl.sourceType &&
        prev.relatedKeyword === fromUrl.relatedKeyword &&
        prev.title === fromUrl.title &&
        prev.sort === fromUrl.sort
      ) {
        return prev;
      }
      return fromUrl;
    });
  }, [location]);

  useEffect(() => { api.getRulingFilters().then(setMeta).catch(() => undefined); }, []);
  // Carrega tudo 1 vez, sem filtro -- alimenta a navegacao em accordion
  useEffect(() => { api.listRulings({ sort: "title_asc" }).then((result) => setAllRules(result.map(mapApiRule))).catch(() => undefined); }, []);
  useEffect(() => {
    setLoading(true);
    api.listRulings(filters).then((result) => setRules(result.map(mapApiRule))).finally(() => setLoading(false));
  }, [filters]);
  useEffect(() => { navigate(buildHash(filters), { replace: true }); }, [filters, navigate]);

  const activeFilters = useMemo(() => Object.entries(filters).filter(([key, value]) => value && key !== "sort").length, [filters]);
  const searchMode = activeFilters > 0;
  const setFilter = (key: keyof RulingFilters, value: string) => setFilters((state) => ({ ...state, [key]: value }));

  const copySearchLink = async () => {
    await navigator.clipboard.writeText(buildShareUrl(filters));
    toast.success("Link da busca copiado.");
  };

  // Agrupa: grupo tematico (fase do jogo) -> categoria (titulo) -> lista de perguntas.
  const grouped = useMemo(() => {
    const byPhase = new Map<string, RuleEntry[]>();
    for (const item of allRules) {
      const phase = item.relatedPhase || "other";
      if (!byPhase.has(phase)) byPhase.set(phase, []);
      byPhase.get(phase)!.push(item);
    }
    const knownPhases = new Set(PHASE_GROUPS.flatMap((g) => g.phases));
    const groups = PHASE_GROUPS.map((g) => {
      const items = g.phases.flatMap((p) => byPhase.get(p) || []);
      const byTitle = new Map<string, RuleEntry[]>();
      for (const item of items) {
        if (!byTitle.has(item.title)) byTitle.set(item.title, []);
        byTitle.get(item.title)!.push(item);
      }
      return { key: g.key, label: g.label, count: items.length, categories: [...byTitle.entries()].map(([title, rows]) => ({ title, rows })) };
    }).filter((g) => g.count > 0);
    const otherItems = [...byPhase.entries()].filter(([phase]) => !knownPhases.has(phase)).flatMap(([, items]) => items);
    if (otherItems.length) {
      // Separa FAQs de cartas de regras gerais
      const cardItems = otherItems.filter((item) => Boolean(item.cardCode || item.cardId || item.relatedCards?.length));
      const generalItems = otherItems.filter((item) => !item.cardCode && !item.cardId && !item.relatedCards?.length);

      if (generalItems.length) {
        const byTitle = new Map<string, RuleEntry[]>();
        for (const item of generalItems) {
          if (!byTitle.has(item.title)) byTitle.set(item.title, []);
          byTitle.get(item.title)!.push(item);
        }
        groups.push({ key: "other_general", label: "Regras Gerais / Diversas", count: generalItems.length, categories: [...byTitle.entries()].map(([title, rows]) => ({ title, rows })) });
      }

      if (cardItems.length) {
        const bySet = new Map<string, RuleEntry[]>();
        for (const item of cardItems) {
          const code = item.cardCode || item.relatedCards?.[0] || "";
          const setKey = code.split("-")[0] || "Outros";
          if (!bySet.has(setKey)) bySet.set(setKey, []);
          bySet.get(setKey)!.push(item);
        }
        const sortedSets = [...bySet.entries()].sort(([a], [b]) => a.localeCompare(b));
        groups.push({
          key: "card_faqs",
          label: "FAQs de Cartas por Coleção",
          count: cardItems.length,
          categories: sortedSets.map(([setKey, rows]) => ({
            title: `Coleção ${setKey} (${rows.length} ${rows.length === 1 ? "pergunta" : "perguntas"})`,
            rows,
          })),
        });
      }
    }
    return groups;
  }, [allRules]);

  return (
    <PublicShell ad title="Regras" description="Explicação mecânica em português das keywords, fases e situações de jogo — a keyword em si sempre fica em inglês, como aparece na carta. Baseado nas regras e FAQs oficiais, redigido do zero.">
      <div className="space-y-6">
        <RulesAssistantBox />

        {/* Painel Superior de Navegação & Filtros */}
        <Card className="panel-cut rounded-none surface-panel dark:text-white light:text-slate-900">
          <CardContent className="space-y-5 p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.24em] text-slate-400 dark:text-slate-400 light:text-slate-500">Base de regras & Glossário</p>
                <h2 className="mt-2 font-heading text-4xl uppercase">
                  {searchMode ? "Resultado da busca" : activeTab === "glossary" ? "Glossário de Keywords" : "Navegue por assunto"}
                </h2>
                <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300 dark:text-slate-300 light:text-slate-600">
                  {searchMode
                    ? `${rules.length} resultado(s) encontrado(s).`
                    : activeTab === "glossary"
                      ? "Dicionário canônico com todas as keywords, gatilhos e mecânicas oficiais com seções das Comprehensive Rules."
                      : "Organizado na mesma ordem do jogo: preparação, turno, batalha, keywords, terminologia."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Badge className="rounded-none border border-accent/40 bg-accent/10 text-accent">
                  {allRules.length} rulings oficiais
                </Badge>
                <Badge variant="outline" className="rounded-none border-primary/40 bg-primary/10 text-primary">
                  {ALL_KEYWORDS.length} keywords no glossário
                </Badge>
                <button
                  type="button"
                  onClick={copySearchLink}
                  className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-xs uppercase tracking-[0.18em] transition hover:bg-white/10 dark:text-white light:text-slate-900"
                >
                  <Copy className="mr-2 size-4" />Copiar busca
                </button>
              </div>
            </div>

            {/* Alternância de Abas Principais (quando não há busca ativa) */}
            {!searchMode && (
              <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("browse")}
                  className={`inline-flex items-center gap-2 rounded-none px-4 py-2 text-xs uppercase tracking-[0.18em] transition ${
                    activeTab === "browse"
                      ? "bg-primary text-primary-foreground font-semibold"
                      : "border border-white/15 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10"
                  }`}
                >
                  <BookOpen className="size-4" />
                  <span>Perguntas & Fluxo do Turno</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("glossary")}
                  className={`inline-flex items-center gap-2 rounded-none px-4 py-2 text-xs uppercase tracking-[0.18em] transition ${
                    activeTab === "glossary"
                      ? "bg-accent text-accent-foreground font-semibold"
                      : "border border-white/15 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10"
                  }`}
                >
                  <Sparkles className="size-4" />
                  <span>Glossário de Keywords & Mecânicas</span>
                </button>
              </div>
            )}

            {/* Linha de Busca e Seletores de Filtros */}
            <div className="grid gap-4 xl:grid-cols-5">
              <Input
                value={filters.q ?? ""}
                onChange={(event) => setFilter("q", event.target.value)}
                placeholder="Buscar por título, pergunta ou resposta"
                className="rounded-none xl:col-span-2"
              />
              <select
                value={filters.title ?? ""}
                onChange={(event) => setFilter("title", event.target.value)}
                className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm dark:text-white light:bg-white light:text-slate-900"
              >
                <option value="">Todas as categorias</option>
                {meta.titles.map((item) => (
                  <option key={item} value={item}>{translateRuleTitle(item)}</option>
                ))}
              </select>
              <select
                value={filters.sourceType ?? ""}
                onChange={(event) => setFilter("sourceType", event.target.value)}
                className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm dark:text-white light:bg-white light:text-slate-900"
              >
                <option value="">Todas as fontes</option>
                {meta.sourceTypes.map((item) => (
                  <option key={item} value={item}>{sourceLabels[item] || item}</option>
                ))}
              </select>
              <select
                value={filters.relatedKeyword ?? ""}
                onChange={(event) => setFilter("relatedKeyword", event.target.value)}
                className="h-10 rounded-none border border-white/15 bg-slate-950/70 px-3 text-sm dark:text-white light:bg-white light:text-slate-900"
              >
                <option value="">Todas as keywords</option>
                {meta.relatedKeywords.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>

            {searchMode ? (
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="outline" className="rounded-none border-white/20 text-slate-300 dark:text-slate-300 light:text-slate-600">
                  {activeFilters} filtro(s) ativo(s)
                </Badge>
                <button
                  type="button"
                  onClick={() => setFilters(defaultFilters)}
                  className="rounded-none border border-white/15 bg-white/5 px-4 py-2 text-xs uppercase tracking-[0.18em] transition hover:bg-white/10 dark:text-white light:text-slate-900"
                >
                  Limpar e voltar pra navegação
                </button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Destaque Canônico da Keyword quando filtrada */}
        {filters.relatedKeyword ? (
          <CanonicalKeywordBanner
            keyword={filters.relatedKeyword}
            isPt={isPt}
            onClear={() => setFilter("relatedKeyword", "")}
          />
        ) : null}

        {/* Conteúdo Principal */}
        {searchMode ? (
          loading ? (
            <p className="text-sm text-slate-400 dark:text-slate-400 light:text-slate-600">Buscando...</p>
          ) : !rules.length ? (
            <Card className="panel-cut rounded-none surface-panel">
              <CardContent className="p-8 text-center text-sm text-muted-portal">
                Nenhuma ruling encontrada com esse filtro. Veja a definição canônica acima ou limpe o filtro.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {rules.map((item) => (
                <Card key={item.id} className="panel-cut rounded-none surface-panel dark:text-white light:text-slate-900">
                  <CardContent className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="rounded-none border border-primary/40 bg-primary/10 text-primary">
                        {translateRuleTitle(item.title)}
                      </Badge>
                      <Badge variant="outline" className="rounded-none border-white/20 text-slate-300 dark:text-slate-300 light:text-slate-600">
                        {item.source}
                      </Badge>
                      {item.relatedKeyword ? (
                        <KeywordTooltip keyword={item.relatedKeyword} showLink={false}>
                          <Badge variant="outline" className="rounded-none border-accent/40 bg-accent/10 text-accent cursor-help">
                            {item.relatedKeyword}
                          </Badge>
                        </KeywordTooltip>
                      ) : null}
                    </div>
                    <p className="mt-4 text-sm font-medium leading-6 dark:text-white light:text-slate-900">
                      {item.questionPt || item.title}
                    </p>
                    <p className="mt-2 text-sm leading-7 text-slate-300 dark:text-slate-300 light:text-slate-600">
                      {item.summaryPt}
                    </p>
                    <div className="mt-4">
                      <Link
                        href={`/rules/${item.id}`}
                        className="inline-flex items-center rounded-none border border-white/15 bg-white/5 px-4 py-2 text-sm uppercase tracking-[0.18em] transition hover:bg-white/10 dark:text-white light:text-slate-900"
                      >
                        Abrir detalhe
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )
        ) : activeTab === "glossary" ? (
          <GlossarySection
            isPt={isPt}
            onSelectKeyword={(kw) => {
              setFilter("relatedKeyword", kw);
              setActiveTab("browse");
            }}
          />
        ) : (
          <Card className="panel-cut rounded-none surface-panel dark:text-white light:text-slate-900">
            <CardContent className="p-2 sm:p-4">
              <Accordion type="multiple" className="w-full">
                {grouped.map((group) => (
                  <AccordionItem key={group.key} value={group.key} className="border-white/10">
                    <AccordionTrigger className="px-3 text-lg uppercase tracking-wide hover:no-underline">
                      <span className="flex items-center gap-3">
                        <span>{group.label}</span>
                        <Badge variant="outline" className="rounded-none border-white/20 text-xs text-slate-400 dark:text-slate-400 light:text-slate-500">
                          {group.count}
                        </Badge>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="px-1">
                      {MECHANIC_DIAGRAMS[group.key] ? (
                        <div className="mb-3 space-y-3 px-2">
                          {MECHANIC_DIAGRAMS[group.key].map((diagram) => (
                            <MechanicFlow key={diagram.title} diagram={diagram} />
                          ))}
                        </div>
                      ) : null}
                      <Accordion type="multiple" className="w-full">
                        {group.categories.map((cat) => (
                          <AccordionItem key={cat.title} value={cat.title} className="border-white/5">
                            <AccordionTrigger className="px-3 py-2.5 text-sm text-slate-300 hover:no-underline dark:text-slate-300 light:text-slate-600">
                              <span className="flex items-center gap-3">
                                {translateRuleTitle(cat.title)}
                                <Badge variant="outline" className="rounded-none border-white/15 text-[11px] text-slate-500">
                                  {cat.rows.length}
                                </Badge>
                              </span>
                            </AccordionTrigger>
                            <AccordionContent className="p-0">
                              <Accordion type="multiple" className="w-full border-t border-white/10">
                                {cat.rows.map((row) => (
                                  <RuleRow key={row.id} item={row} isPt={isPt} />
                                ))}
                              </Accordion>
                            </AccordionContent>
                          </AccordionItem>
                        ))}
                      </Accordion>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        )}
      </div>
    </PublicShell>
  );
}
