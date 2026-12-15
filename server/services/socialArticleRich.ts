/* Artigo do site no padrão do artigo de rating e curva da Academia, para o Boletim do Meta e as Últimas notícias
 * (resultados da semana): seções com texto, tabelas e a arte certa no meio de cada uma (nada de galeria solta no fim),
 * capa larga com arte de carta (nunca o slide do Instagram dentro da capa), convite para o simulador e as fontes.
 * Os números vêm do mesmo índice do Veda que gerou o post. Os builders de markdown são puros (testados). */
import type { PrismaClient } from "@prisma/client";
import { SocialPostType } from "@prisma/client";
import { cardPath } from "../../src/lib/cardPath.ts";
import { cardInclusion, filterTournaments, type RawEntry, type VedaIndex } from "../vedaCore.ts";
import { buildWeeklyReport, dayMonth, type WeeklyReport, type WeeklyTournament } from "./socialContent.ts";
import type { WideCoverCard } from "./socialSlides.ts";

export type RichArticle = {
  /** corpo do artigo: vai entre o texto da legenda e a assinatura */
  body: string;
  cover: { title: string; subtitle: string; cards: WideCoverCard[] };
  /** artes desenhadas só para o artigo (o post saiu como Reel): gravadas na metadata para não redesenhar */
  articleImages?: string[];
  /** total de listas das artes acima (artes de outro recálculo não são reaproveitadas) */
  articleImagesLists?: number;
};

export type RichPost = { id: string; type: string; title: string | null; mediaUrls: string[]; imageUrl: string | null; metadata: string | null };

const RICH_TYPES = new Set<string>([SocialPostType.META_INSIGHT, SocialPostType.TOURNAMENT_REPORT]);
export const richArticleWanted = (type: string) => RICH_TYPES.has(type);

const pct = (v: number) => `${Math.round(v * 100)}%`;
const DAY_MS = 24 * 3600_000;
const httpsImage = (url: string | null | undefined): url is string => !!url && /^https:\/\//i.test(url);
const slideImages = (post: RichPost) => [...new Set([post.imageUrl, ...(post.mediaUrls ?? [])].filter((u): u is string => !!u && !/\.mp4$/i.test(u)))];
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const md = (s: string) => s.replace(/([\\[\]*_|`])/g, "\\$1");
const placeLabel = (p: number) => `${p}º`;

function readMeta(metadata: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(metadata || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const SIMULATOR_SECTION = (lead: string) => `## Teste no simulador

${lead} O Anaheim Hub tem tudo isso de graça:

1. **Monte o deck no [Deckbuilder](/deckbuilder)**: a análise mostra a curva de nível e custo e a chance de abrir com uma jogada barata.
2. **Jogue contra o Zero System no [simulador](/simulador)**: partidas rápidas contra o bot mostram como a lista se comporta.
3. **Quer praticar com calma?** Use o [modo treino](/simulador/treino).`;

// ---------- cartas das capas ----------

type DeckRow = { card: { code: string; nameEn: string; cardType: string; level: number | null; imageUrl: string | null }; quantity: number };

/** A Unidade "de capa" de uma lista: a de nível mais alto (desempate: mais cópias). */
export function aceOfDeck(deck: DeckRow[] | null): WideCoverCard | null {
  const units = (deck ?? []).filter((d) => d.card.cardType === "UNIT" && httpsImage(d.card.imageUrl));
  const best = units.sort((a, b) => (b.card.level ?? 0) - (a.card.level ?? 0) || b.quantity - a.quantity || a.card.code.localeCompare(b.card.code))[0];
  return best ? { name: best.card.nameEn, imageUrl: best.card.imageUrl! } : null;
}

/** A Unidade que representa o arquétipo: entre as que aparecem em pelo menos metade das listas, a de nível mais alto. */
function archetypeFace(ix: VedaIndex, entries: RawEntry[]): WideCoverCard | null {
  const units = cardInclusion(ix, entries).filter((c) => c.card.cardType === "UNIT" && httpsImage(c.card.imageUrl));
  const pool = units.filter((c) => c.inclusion >= 0.5);
  const best = (pool.length ? pool : units).sort((a, b) => (b.card.level ?? 0) - (a.card.level ?? 0) || b.inclusion - a.inclusion)[0];
  return best ? { name: best.card.name, imageUrl: best.card.imageUrl! } : null;
}

const uniqueCards = (cards: Array<WideCoverCard | null>, max = 4) => {
  const seen = new Set<string>();
  return cards.filter((c): c is WideCoverCard => !!c && !seen.has(c.imageUrl) && !!seen.add(c.imageUrl)).slice(0, max);
};

// ---------- Últimas notícias (resultados da semana) ----------

export type TournamentArticleInput = {
  report: WeeklyReport;
  /** slides do carrossel na ordem do gerador: capa, um por torneio em destaque, pizza (se houver), fechamento */
  slides: string[];
  /** lista campeã de cada torneio (id do torneio → id da inscrição), quando há lista */
  championLists: Record<string, string>;
};

const tournamentTitle = (t: WeeklyTournament) => [t.store || t.event, [t.city ? `${t.city}${t.uf ? `-${t.uf}` : ""}` : null, dayMonth(t.date)].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
const archetypeLink = (a: { name: string; slug: string } | null) => (a ? `[${md(a.name)}](/arquetipos/${a.slug})` : "deck não informado");

export function tournamentArticleBody({ report, slides, championLists }: TournamentArticleInput): string {
  const featured = report.featured;
  const hasPie = report.mostPlayed.length >= 2;
  // os slides só entram no lugar certo se o carrossel bate com o relatório (senão vão juntos no fim)
  const aligned = slides.length === featured.length + 2 + (hasPie ? 1 : 0);
  const img = (i: number, alt: string) => (aligned && slides[i] ? `\n\n![${alt}](${slides[i]})` : "");
  const total = featured.length + report.others.length;
  const parts: string[] = [];

  parts.push(`## A semana em números

| Torneios | Jogadores | Cidades |
|---|---|---|
| ${total} | ${report.totalPlayers} | ${report.cities.map(md).join(", ") || "—"} |${img(0, `Torneios do Brasil de ${dayMonth(report.from)} a ${dayMonth(report.to)}`)}`);

  const blocks = featured.map((t, i) => {
    const champ = t.top.find((p) => p.placement === 1) ?? null;
    const lead = `${md(t.event)} com ${t.players} ${t.players === 1 ? "jogador" : "jogadores"}.` + (champ ? ` **${md(champ.player)}** venceu com ${archetypeLink(champ.archetype)}${champ.record ? ` (${champ.record})` : ""}.` : "");
    const table = t.top.length
      ? `\n\n| Colocação | Jogador | Deck |\n|---|---|---|\n${t.top.map((p) => `| ${placeLabel(p.placement)} | ${md(p.player)} | ${p.archetype ? md(p.archetype.name) : "—"} |`).join("\n")}`
      : "";
    const links = [`[Resultado completo](/torneios/${t.id})`, championLists[t.id] ? `[lista campeã](/torneios/${t.id}/lista/${championLists[t.id]})` : null].filter(Boolean).join(" · ");
    return `### ${md(tournamentTitle(t))}\n\n${lead}${table}${img(i + 1, `Top 4 do torneio ${tournamentTitle(t)}`)}\n\n${links}`;
  });
  parts.push(`## Os campeões\n\n${blocks.join("\n\n")}`);

  if (report.others.length) {
    parts.push(
      `## Outros torneios da semana\n\n${report.others
        .map((t) => {
          const champ = t.top.find((p) => p.placement === 1);
          return `- [${md(tournamentTitle(t))}](/torneios/${t.id})${champ ? `: ${md(champ.player)}, com ${champ.archetype ? md(champ.archetype.name) : "deck não informado"}` : ""}`;
        })
        .join("\n")}`,
    );
  }

  if (hasPie) {
    parts.push(`## Os decks mais jogados

Entre as listas com arquétipo informado:

| Deck | Listas | Participação |
|---|---|---|
${report.mostPlayed.map((p) => `| ${archetypeLink(p.archetype)} | ${p.lists} | ${pct(p.share)} |`).join("\n")}${img(featured.length + 1, "Os decks mais jogados da semana")}`);
  }

  if (report.champions.length) {
    const top = report.champions[0];
    parts.push(`## Quem levou os títulos

${report.champions.map((c) => `- ${archetypeLink(c.archetype)}: ${c.wins} ${c.wins === 1 ? "título" : "títulos"}`).join("\n")}${
      top.wins > 1 ? `\n\n${md(top.archetype.name)} foi o deck que mais venceu na semana.` : ""
    }${img(slides.length - 1, "Resumo da semana")}`);
  }

  parts.push(SIMULATOR_SECTION("Viu uma lista campeã que chamou atenção? Abra a lista no site, monte a sua versão e veja como ela joga."));
  parts.push("**Jogou algum desses torneios? Conta pra gente no Instagram [@anaheimhub](https://www.instagram.com/anaheimhub/).**");
  if (!aligned && slides.length) parts.push(`## As artes do post\n\n${slides.map((u, i) => `![Arte ${i + 1} de ${slides.length}](${u})`).join("\n\n")}`);
  parts.push(
    `## Fontes\n\n${[
      ...[...featured, ...report.others].map((t) => `- [${md(tournamentTitle(t))}](/torneios/${t.id})`),
      "- [Todos os torneios no Anaheim Hub](/torneios)",
      "- [Metagame regional](/metagame/regional)",
    ].join("\n")}`,
  );
  return parts.join("\n\n");
}

function tournamentCover(report: WeeklyReport, cards: WideCoverCard[]): RichArticle["cover"] {
  const total = report.featured.length + report.others.length;
  return {
    title: `Torneios do Brasil: ${dayMonth(report.from)} a ${dayMonth(report.to)}`,
    subtitle: [`${total} ${total === 1 ? "torneio" : "torneios"}`, `${report.totalPlayers} jogadores`, report.cities.length === 1 ? report.cities[0] : `${report.cities.length} cidades`].join(" · "),
    cards,
  };
}

function tournamentArticle(ix: VedaIndex, post: RichPost): RichArticle | null {
  const meta = readMeta(post.metadata);
  if (typeof meta.weekStart !== "string" || typeof meta.weekEnd !== "string") return null;
  const report = buildWeeklyReport(ix, { from: meta.weekStart, to: meta.weekEnd });
  if (!report.featured.length) return null;
  const championLists: Record<string, string> = {};
  const aces: Array<WideCoverCard | null> = [];
  for (const t of [...report.featured, ...report.others]) {
    const champ = (ix.entriesByTournament.get(t.id) ?? []).find((e) => e.placement === 1);
    if (!champ) continue;
    const deck = ix.deck(champ);
    if (deck?.length) championLists[t.id] = champ.id;
    aces.push(
      aceOfDeck(deck?.map((d) => ({ card: { code: d.card.code, nameEn: d.card.nameEn, cardType: d.card.cardType, level: d.card.level, imageUrl: d.card.imageUrl }, quantity: d.quantity })) ?? null) ??
        faceOfArchetype(ix, ix.archetypeOf(champ)?.slug ?? null, meta.weekEnd),
    );
  }
  return {
    body: tournamentArticleBody({ report, slides: slideImages(post), championLists }),
    cover: tournamentCover(report, uniqueCards(aces)),
  };
}

/** Carta de um arquétipo pelas listas dos 60 dias até `to` (quando a lista campeã não foi registrada). */
function faceOfArchetype(ix: VedaIndex, slug: string | null, to: string): WideCoverCard | null {
  if (!slug) return null;
  const from = new Date(new Date(`${to}T12:00:00Z`).getTime() - 60 * DAY_MS).toISOString().slice(0, 10);
  const entries = ix.entriesFor(filterTournaments(ix, { from, to })).filter((e) => e.deckSnapshotId && ix.archetypeOf(e)?.slug === slug);
  return entries.length ? archetypeFace(ix, entries) : null;
}

// ---------- Boletim do Meta ----------

export type MetaShareRow = { name: string; slug: string; lists: number; share: number; previousShare: number | null };
export type MetaArticleInput = {
  from: string;
  to: string;
  lists: number;
  previousLists: number;
  shares: MetaShareRow[];
  /** [pizza, subiu ou caiu] */
  images: string[];
  /** cartas que aparecem em quase toda lista dos arquétipos do topo (slug → cartas) */
  coreCards: Record<string, Array<{ code: string; name: string; copies: number }>>;
};

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;

export function metaArticleBody(m: MetaArticleInput): string {
  const top = m.shares.slice(0, 6);
  const delta = (s: MetaShareRow) => (s.previousShare == null ? null : Math.round((s.share - s.previousShare) * 100));
  const img = (i: number, alt: string) => (m.images[i] ? `\n\n![${alt}](${m.images[i]})` : "");
  const parts: string[] = [];

  parts.push(`## Quem está no meta

Base: **${m.lists} listas** com arquétipo informado em torneios do Brasil, de ${br(m.from)} a ${br(m.to)}${m.previousLists ? ` (no período anterior, ${m.previousLists} listas)` : ""}.

| # | Arquétipo | Listas | Participação |
|---|---|---|---|
${top.map((s, i) => `| ${i + 1} | ${archetypeLink(s)} | ${s.lists} | ${pct(s.share)} |`).join("\n")}${img(0, "Participação dos arquétipos no meta brasileiro")}`);

  const withDelta = top.map((s) => ({ s, d: delta(s) })).filter((x): x is { s: MetaShareRow; d: number } => x.d != null);
  const up = [...withDelta].sort((a, b) => b.d - a.d)[0];
  const down = [...withDelta].sort((a, b) => a.d - b.d)[0];
  const read = [
    up && up.d > 0 ? `${md(up.s.name)} foi quem mais cresceu (${signed(up.d)} pontos).` : null,
    down && down.d < 0 ? `${md(down.s.name)} foi quem mais perdeu espaço (${down.d} pontos).` : null,
  ].filter(Boolean);
  parts.push(`## Subiu ou caiu

Variação em pontos percentuais contra os 28 dias anteriores.

| Arquétipo | Agora | Antes | Variação |
|---|---|---|---|
${top.map((s) => {
  const d = delta(s);
  return `| ${md(s.name)} | ${pct(s.share)} | ${s.previousShare == null ? "—" : pct(s.previousShare)} | ${d == null ? "novo" : signed(d)} |`;
}).join("\n")}${read.length ? `\n\n${read.join(" ")}` : ""}${img(1, "Arquétipos que subiram e caíram no meta")}`);

  const featured = top.slice(0, 3).filter((s) => m.coreCards[s.slug]?.length);
  if (featured.length) {
    parts.push(
      `## As cartas do topo do meta\n\nO que aparece em quase toda lista dos arquétipos mais jogados:\n\n${featured
        .map((s) => `### ${archetypeLink(s)}\n\n${pct(s.share)} das listas. ${m.coreCards[s.slug].map((c) => `[${md(c.name)}](${cardPath({ code: c.code })}) (${c.copies}x)`).join(", ")}.`)
        .join("\n\n")}`,
    );
  }

  parts.push(SIMULATOR_SECTION("Saber o que está forte é metade do trabalho: a outra metade é treinar contra esses decks."));
  parts.push("**Qual desses arquétipos você mais enfrenta? Conta pra gente no Instagram [@anaheimhub](https://www.instagram.com/anaheimhub/).**");
  parts.push(`## Como fizemos as contas

- **Listas**: inscrições com arquétipo informado em torneios do Brasil registrados no Veda System do Anaheim Hub, de ${br(m.from)} a ${br(m.to)}. Veja os torneios em [Torneios](/torneios).
- **Participação**: listas do arquétipo divididas pelo total de listas com arquétipo no período.
- **Variação**: diferença, em pontos percentuais, para os 28 dias anteriores.
- **Cartas do topo**: cartas presentes em pelo menos 80% das listas do arquétipo no período, com o número de cópias mais comum.`);
  parts.push(`## Fontes\n\n${["- [Metagame regional](/metagame/regional)", ...top.map((s) => `- [${md(s.name)}](/arquetipos/${s.slug})`)].join("\n")}`);
  return parts.join("\n\n");
}

type MetaSnapshot = { from: string; to: string; lists: number; previousLists: number; shares: MetaShareRow[] };

const isShareRow = (x: unknown): x is MetaShareRow =>
  !!x && typeof (x as MetaShareRow).name === "string" && typeof (x as MetaShareRow).slug === "string" && typeof (x as MetaShareRow).lists === "number" && typeof (x as MetaShareRow).share === "number";

/**
 * Números do post: os gravados na geração (`metaSnapshot`) ou, nos posts de antes disso, os das linhas de `facts`
 * que a legenda usou ("Nome: 19% das listas (24), +5 pontos contra o período anterior").
 */
export function metaSnapshotFromMeta(meta: Record<string, unknown>, slugOf: (name: string) => string): MetaSnapshot | null {
  const saved = meta.metaSnapshot as Partial<MetaSnapshot> | undefined;
  if (saved && typeof saved.lists === "number" && Array.isArray(saved.shares) && saved.shares.every(isShareRow) && typeof saved.from === "string" && typeof saved.to === "string") {
    return { from: saved.from, to: saved.to, lists: saved.lists, previousLists: typeof saved.previousLists === "number" ? saved.previousLists : 0, shares: saved.shares };
  }
  const facts = Array.isArray(meta.facts) ? meta.facts.filter((f): f is string => typeof f === "string") : [];
  const head = /^Período: (\d{4}-\d{2}-\d{2}) a (\d{4}-\d{2}-\d{2}) \(Brasil\), (\d+) listas com arquétipo; período anterior: (\d+) listas/.exec(facts[0] ?? "");
  if (!head) return null;
  const lists = Number(head[3]);
  const shares: MetaShareRow[] = [];
  for (const f of facts.slice(1)) {
    const row = /^(.+): \d+% das listas \((\d+)\)(?:, ([+-]?\d+) pontos)?/.exec(f);
    if (!row) continue;
    const share = Number(row[2]) / Math.max(1, lists);
    shares.push({ name: row[1], slug: slugOf(row[1]), lists: Number(row[2]), share, previousShare: row[3] == null ? null : Math.max(0, share - Number(row[3]) / 100) });
  }
  if (!shares.length) return null;
  const rest = lists - shares.reduce((n, s) => n + s.lists, 0);
  if (rest > 0) shares.push({ name: "Outros", slug: "outros", lists: rest, share: rest / lists, previousShare: null });
  return { from: head[1], to: head[2], lists, previousLists: Number(head[4]), shares };
}

async function metaArticle(prisma: PrismaClient, ix: VedaIndex, post: RichPost, deps: RichDeps): Promise<RichArticle | null> {
  const meta = readMeta(post.metadata);
  if (typeof meta.to !== "string") return null;
  const series = await import("./socialSeries.ts");
  // os números do dia do post (os mesmos da legenda); só sem eles, o recálculo pelo índice
  const sources = Array.isArray(meta.sources) ? (meta.sources as Array<{ label?: unknown; url?: unknown }>) : [];
  const slugOf = (name: string) => {
    const hit = sources.find((s) => s.label === name && typeof s.url === "string" && String(s.url).startsWith("/arquetipos/"));
    return hit ? String(hit.url).slice("/arquetipos/".length) : name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  };
  const m: MetaSnapshot = metaSnapshotFromMeta(meta, slugOf) ?? series.metaShares(ix, new Date(`${meta.to}T12:00:00Z`));
  const top = m.shares.filter((s) => s.slug !== "outros").slice(0, 6);
  if (!top.length) return null;
  const entriesOf = (slug: string) => ix.entriesFor(filterTournaments(ix, { country: "brasil", from: m.from, to: m.to })).filter((e) => e.deckSnapshotId && ix.archetypeOf(e)?.slug === slug);
  const coreCards: MetaArticleInput["coreCards"] = {};
  const faces: Array<WideCoverCard | null> = [];
  for (const s of top.slice(0, 4)) {
    const entries = entriesOf(s.slug);
    // capa: a carta do arquétipo pelas listas do Brasil; sem decklist aqui, pelas listas de 60 dias de todo lugar
    faces.push((entries.length ? archetypeFace(ix, entries) : null) ?? faceOfArchetype(ix, s.slug, m.to));
    if (!entries.length) continue;
    coreCards[s.slug] = cardInclusion(ix, entries)
      .filter((c) => c.tier === "core" && c.card.cardType !== "RESOURCE")
      .slice(0, 6)
      .map((c) => ({ code: c.card.code, name: c.card.name, copies: c.card.quantity }));
  }
  // artes: o carrossel, se o post saiu em slides; senão as desenhadas antes para o artigo (com os mesmos números);
  // senão desenha agora
  let images = slideImages(post);
  let articleImages: string[] | undefined;
  if (images.length < 2 || (post.mediaUrls ?? []).some((u) => /\.mp4$/i.test(u))) {
    const saved = Array.isArray(meta.articleImages) && meta.articleImagesLists === m.lists ? meta.articleImages.filter((u): u is string => typeof u === "string") : [];
    images = saved.length >= 2 ? saved : await deps.renderSlides(series.metaBulletinSlides({ lists: m.lists, shares: m.shares.map((s) => ({ ...s })) }), `meta-artigo-${m.to}`);
    if (!saved.length && images.length) articleImages = images;
  }
  return {
    body: metaArticleBody({ ...m, shares: top, images, coreCards }),
    cover: { title: `${top[0].name} lidera o meta`, subtitle: `${m.lists} listas · Brasil · ${dayMonth(m.from)} a ${dayMonth(m.to)}`, cards: uniqueCards(faces) },
    articleImages,
    articleImagesLists: m.lists,
  };
}

// ---------- entrada ----------

export type RichDeps = {
  index?: VedaIndex;
  /** desenha slides para o artigo; devolve as URLs (vazio se o navegador falhar) */
  renderSlides: (slides: string[], fileStem: string) => Promise<string[]>;
};

const defaultRender: RichDeps["renderSlides"] = async (slides, fileStem) => (await import("./socialPublisherService.ts")).renderDraftSlides(fileStem, slides);

/** Artigo rico do post (Boletim do Meta e Últimas notícias); `null` para os outros tipos ou sem dados. */
export async function richSocialArticle(prisma: PrismaClient, post: RichPost, deps: Partial<RichDeps> = {}): Promise<RichArticle | null> {
  if (!richArticleWanted(post.type)) return null;
  const ix = deps.index ?? (await (await import("../vedaService.ts")).getVedaIndex(prisma));
  const full: RichDeps = { index: ix, renderSlides: deps.renderSlides ?? defaultRender };
  if (post.type === SocialPostType.TOURNAMENT_REPORT) return tournamentArticle(ix, post);
  return metaArticle(prisma, ix, post, full);
}
