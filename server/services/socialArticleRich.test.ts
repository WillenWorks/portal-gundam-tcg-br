import { describe, expect, it } from "vitest";
import { richMarkdown } from "./socialArticle.ts";
import { aceOfDeck, metaArticleBody, metaSnapshotFromMeta, richArticleWanted, tournamentArticleBody } from "./socialArticleRich.ts";
import type { WeeklyReport } from "./socialContent.ts";

const arch = (name: string) => ({ name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), colors: [] });

const report: WeeklyReport = {
  from: "2026-12-07",
  to: "2026-12-13",
  featured: [
    {
      id: "t1",
      event: "Locals",
      store: "Gladiators",
      city: "Curitiba",
      uf: "PR",
      date: "2026-12-12",
      players: 8,
      tier: "LOCAL" as never,
      top: [
        { placement: 1, player: "Johann", archetype: arch("Blue / Green Nu Gundam"), record: "4-0" },
        { placement: 2, player: "Ana", archetype: null, record: null },
      ],
    },
    { id: "t2", event: "Locals", store: "Meruru", city: "Curitiba", uf: "PR", date: "2026-12-12", players: 7, tier: "LOCAL" as never, top: [{ placement: 1, player: "Eddie", archetype: arch("Blue / White Strike Freedom"), record: null }] },
  ],
  others: [],
  totalPlayers: 15,
  cities: ["Curitiba-PR"],
  champions: [
    { archetype: arch("Blue / Green Nu Gundam"), wins: 1 },
    { archetype: arch("Blue / White Strike Freedom"), wins: 1 },
  ],
  mostPlayed: [
    { archetype: arch("Blue / Green Nu Gundam"), lists: 3, share: 0.5 },
    { archetype: arch("Blue / White Strike Freedom"), lists: 3, share: 0.5 },
  ],
};

describe("artigo em seções das Últimas notícias", () => {
  const slides = ["/s/1.jpg", "/s/2.jpg", "/s/3.jpg", "/s/4.jpg", "/s/5.jpg"];

  it("cada slide entra na sua seção, com tabelas, links e o convite para o simulador", () => {
    const body = tournamentArticleBody({ report, slides, championLists: { t1: "e1" } });
    expect(body).toContain("| 2 | 15 | Curitiba-PR |");
    expect(body.indexOf("](/s/1.jpg)")).toBeLessThan(body.indexOf("### Gladiators"));
    expect(body.indexOf("### Gladiators")).toBeLessThan(body.indexOf("](/s/2.jpg)"));
    expect(body.indexOf("### Meruru")).toBeLessThan(body.indexOf("](/s/3.jpg)"));
    expect(body.indexOf("## Os decks mais jogados")).toBeLessThan(body.indexOf("](/s/4.jpg)"));
    expect(body.indexOf("## Quem levou os títulos")).toBeLessThan(body.indexOf("](/s/5.jpg)"));
    expect(body).toContain("**Johann** venceu com [Blue / Green Nu Gundam](/arquetipos/blue-green-nu-gundam) (4-0)");
    expect(body).toContain("[lista campeã](/torneios/t1/lista/e1)");
    expect(body).not.toContain("/torneios/t2/lista/");
    expect(body).toContain("[simulador](/simulador)");
    expect(body).not.toContain("## As artes do post");
  });

  it("carrossel que não bate com o relatório: as artes vão juntas no fim, sem quebrar", () => {
    const body = tournamentArticleBody({ report, slides: slides.slice(0, 3), championLists: {} });
    expect(body).toContain("## As artes do post");
    expect(body.indexOf("## As artes do post")).toBeGreaterThan(body.indexOf("## Teste no simulador"));
  });
});

describe("artigo em seções do Boletim do Meta", () => {
  const input = {
    from: "2026-11-14",
    to: "2026-12-12",
    lists: 129,
    previousLists: 243,
    shares: [
      { name: "Red / White MF", slug: "red-white-mf", lists: 24, share: 0.19, previousShare: 0.14 },
      { name: "Blue / White Strike Freedom Blockers", slug: "bw-sf", lists: 8, share: 0.06, previousShare: 0.13 },
      { name: "Blue / Red Orb", slug: "blue-red-orb", lists: 9, share: 0.07, previousShare: null },
    ],
    images: ["/s/pizza.jpg", "/s/tabela.jpg"],
    coreCards: { "red-white-mf": [{ code: "GD06-001", name: "Mobile Fighter", copies: 4 }] },
  };

  it("tabelas, leitura da variação, artes, cartas com link e método", () => {
    const body = metaArticleBody(input);
    expect(body).toContain("**129 listas**");
    expect(body).toContain("| 1 | [Red / White MF](/arquetipos/red-white-mf) | 24 | 19% |");
    expect(body).toContain("| Blue / Red Orb | 7% | — | novo |");
    expect(body).toContain("Red / White MF foi quem mais cresceu (+5 pontos).");
    expect(body).toContain("Blue / White Strike Freedom Blockers foi quem mais perdeu espaço (-7 pontos).");
    expect(body.indexOf("## Quem está no meta")).toBeLessThan(body.indexOf("](/s/pizza.jpg)"));
    expect(body.indexOf("## Subiu ou caiu")).toBeLessThan(body.indexOf("](/s/tabela.jpg)"));
    expect(body).toContain("[Mobile Fighter](/cards/gd06-001) (4x)");
    expect(body).toContain("## Como fizemos as contas");
  });

  it("sem artes desenhadas, o texto segue sem imagem quebrada", () => {
    expect(metaArticleBody({ ...input, images: [] })).not.toContain("![");
  });
});

describe("peças do artigo em seções", () => {
  it("só Boletim do Meta e Últimas notícias", () => {
    expect(richArticleWanted("META_INSIGHT")).toBe(true);
    expect(richArticleWanted("TOURNAMENT_REPORT")).toBe(true);
    expect(richArticleWanted("ACADEMY")).toBe(false);
  });

  it("carta de capa da lista: a Unidade de nível mais alto, com arte https", () => {
    const row = (code: string, cardType: string, level: number, quantity: number, imageUrl: string | null = `https://cdn/${code}.webp`) => ({ card: { code, nameEn: code, cardType, level, imageUrl }, quantity });
    expect(aceOfDeck([row("A", "UNIT", 3, 4), row("B", "UNIT", 6, 2), row("C", "PILOT", 7, 4), row("D", "UNIT", 7, 1, null)])).toEqual({ name: "B", imageUrl: "https://cdn/B.webp" });
    expect(aceOfDeck(null)).toBeNull();
  });

  it("o texto da legenda abre, o corpo segue e a assinatura fecha (sem a galeria antiga)", () => {
    const post = { id: "p", type: "META_INSIGHT", title: "Boletim", caption: "Gancho.\n\nTexto.\n\n#MetaGundam #AnaheimHub", imageUrl: "/a.jpg", mediaUrls: ["/a.jpg", "/b.jpg"], metadata: JSON.stringify({ sources: [{ label: "x", url: "/x" }] }) };
    const out = richMarkdown(post, { body: "## Corpo" });
    expect(out.contentMd.startsWith("Gancho.\n\nTexto.\n\n## Corpo")).toBe(true);
    expect(out.contentMd).not.toContain("## As artes do post");
    expect(out.contentMd).not.toContain("## Fontes\n\n- [x]");
    expect(out.contentMd).toMatch(/\*Equipe[^*]*Instagram\.\*$/);
  });
});

describe("números do Boletim congelados no dia do post", () => {
  const slugOf = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  it("post antigo: refaz as linhas a partir dos facts da legenda (+ Outros)", () => {
    const snap = metaSnapshotFromMeta(
      {
        facts: [
          "Período: 2026-11-14 a 2026-12-12 (Brasil), 129 listas com arquétipo; período anterior: 243 listas",
          "Red / White MF: 19% das listas (24), +5 pontos contra o período anterior",
          "Blue / Red Orb: 7% das listas (9)",
        ],
      },
      slugOf,
    )!;
    expect(snap).toMatchObject({ from: "2026-11-14", to: "2026-12-12", lists: 129, previousLists: 243 });
    expect(snap.shares[0]).toMatchObject({ name: "Red / White MF", slug: "red-white-mf", lists: 24 });
    expect(Math.round(snap.shares[0].previousShare! * 100)).toBe(14);
    expect(snap.shares[1].previousShare).toBeNull();
    expect(snap.shares[2]).toMatchObject({ name: "Outros", lists: 96 });
  });

  it("post novo: usa o metaSnapshot gravado; sem dados, null", () => {
    const metaSnapshot = { from: "a", to: "b", lists: 10, previousLists: 5, shares: [{ name: "X", slug: "x", lists: 10, share: 1, previousShare: null }] };
    expect(metaSnapshotFromMeta({ metaSnapshot }, slugOf)).toEqual(metaSnapshot);
    expect(metaSnapshotFromMeta({}, slugOf)).toBeNull();
  });
});
