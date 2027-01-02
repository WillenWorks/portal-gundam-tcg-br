import { describe, expect, it } from "vitest";
import {
  archetypeColors,
  archetypeDetail,
  archetypeRows,
  cardUsage,
  decklist,
  exportLists,
  filters,
  filterTournaments,
  paginate,
  placementLabel,
  player,
  similarEntries,
  slugify,
  sourceOf,
  summary,
  tournamentCard,
  tournamentDetail,
  pickKeyCards,
  VedaIndex,
  type RawCard,
  type RawEntry,
  type RawTournament,
  type VedaData,
} from "./vedaCore.ts";

const card = (id: string, code: string, cardType: string, color: string, cost: number, level = cost): [string, RawCard] => [
  id,
  { cardModelId: `m-${code}`, code, nameEn: code, namePt: null, cardType, color, level, cost, imageUrl: null },
];

const t = (id: string, extra: Partial<RawTournament> = {}): RawTournament => ({
  id,
  name: `Torneio ${id}`,
  organizer: null,
  country: null,
  city: null,
  uf: null,
  season: "GD05",
  tier: "SMALL_OFFICIAL",
  sourceUrl: null,
  participantCount: null,
  roundCount: null,
  date: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-10-10T00:00:00.000Z",
  ...extra,
});

const e = (id: string, tournamentId: string, playerName: string, placement: number | null, archetype: string | null, deckSnapshotId: string | null, wins: number | null = null, losses: number | null = null): RawEntry => ({
  id, tournamentId, playerName, placement, wins, losses, draws: null, archetype, deckSnapshotId,
});

function fixture(): VedaIndex {
  const data: VedaData = {
    seasons: [{ code: "GD05", name: "GD05 — Freedom Ascension", isCurrent: true }],
    tournaments: [
      t("sp", { name: "Locals @ Tamer Shop — 2026-10-09", organizer: "Tamer Shop", country: "Brasil", city: "São Paulo", uf: "SP", date: "2026-10-09T00:00:00.000Z", sourceUrl: "https://gundam.digilab.cards/tournament/10555", participantCount: 12 }),
      t("us", { name: "Milwaukee Regional", tier: "LARGE_OFFICIAL", sourceUrl: "https://deckbuilder.egmanevents.com/gundam/tournaments#x", date: "2026-10-04T00:00:00.000Z" }),
      t("old", { season: "GD04", date: "2026-05-01T00:00:00.000Z" }),
    ],
    entries: [
      e("e1", "sp", "Hidantony", 1, "Purple / Red Banshee", "s1", 3, 0),
      e("e2", "sp", "Dantte", 2, "Blue / Purple Strike Freedom", null, 2, 1),
      e("e3", "sp", "Mechanick", 12, "Red / White MF", null, 0, 3),
      e("e4", "us", "Ana Souza", 1, "Banshee", "s2"),
      e("e5", "us", "Hidantony", 4, "Purple / Red Banshee", "s3"),
      e("e6", "old", "Zé", 1, "Zeon Aggro", "s4"),
    ],
    snapshots: new Map([
      ["s1", [{ cardId: "c1", quantity: 4 }, { cardId: "c2", quantity: 4 }, { cardId: "c3", quantity: 2 }]],
      ["s2", [{ cardId: "c1", quantity: 3 }, { cardId: "c2", quantity: 4 }]],
      ["s3", [{ cardId: "c1b", quantity: 4 }, { cardId: "c3", quantity: 1 }]],
      ["s4", [{ cardId: "c4", quantity: 4 }]],
    ]),
    cards: new Map([
      card("c1", "ST12-006", "UNIT", "Purple", 4),
      card("c1b", "ST12-006", "UNIT", "Purple", 4), // outra impressão da mesma carta
      card("c2", "ST12-012", "PILOT", "Red", 1),
      card("c3", "GD05-110", "COMMAND", "Red", 2),
      card("c4", "GD01-008", "UNIT", "Green", 3),
    ]),
  };
  return new VedaIndex(data);
}

describe("vedaCore — utilitários", () => {
  it("slug sem acento e fonte pelo link", () => {
    expect(slugify("São Paulo / Zé Aggro")).toBe("sao-paulo-ze-aggro");
    expect(sourceOf("https://gundam.digilab.cards/tournament/1").id).toBe("digilab");
    expect(sourceOf("https://deckbuilder.egmanevents.com/gundam/tournaments#a").id).toBe("egman");
    expect(sourceOf(null).id).toBe("manual");
    expect(placementLabel(1)).toBe("1º");
    expect(placementLabel(null)).toBe("—");
  });

  it("cores do arquétipo pelo rótulo ou pela lista", () => {
    expect(archetypeColors("Purple / Red Banshee", null)).toEqual(["Purple", "Red"]);
    expect(archetypeColors("Banshee", [{ card: card("x", "A", "UNIT", "Purple", 1)[1], quantity: 8 }, { card: card("y", "B", "UNIT", "Red", 1)[1], quantity: 4 }, { card: card("z", "C", "UNIT", "Blue", 1)[1], quantity: 1 }])).toEqual(["Purple", "Red"]);
  });

  it("paginação limita e informa se há mais", () => {
    const p = paginate([1, 2, 3, 4, 5], 2, 2);
    expect(p).toEqual({ items: [3, 4], total: 5, offset: 2, limit: 2, hasMore: true });
    expect(paginate([1], 0, 1000).limit).toBe(100);
  });
});

describe("vedaCore — respostas", () => {
  const ix = fixture();

  it("lista filtra por temporada, UF, fonte e busca; mais recente primeiro", () => {
    expect(filterTournaments(ix, { season: "GD05" }).map((x) => x.id)).toEqual(["sp", "us"]);
    expect(filterTournaments(ix, { uf: "sp" }).map((x) => x.id)).toEqual(["sp"]);
    expect(filterTournaments(ix, { source: "egman" }).map((x) => x.id)).toEqual(["us"]);
    expect(filterTournaments(ix, { q: "tamer" }).map((x) => x.id)).toEqual(["sp"]);
    const c = tournamentCard(ix, ix.byId.get("sp")!);
    expect(c.winner?.player).toEqual({ name: "Hidantony", slug: "hidantony" });
    expect(c.winner?.archetype).toEqual({ name: "Purple / Red Banshee", slug: "purple-red-banshee", colors: ["Purple", "Red"] });
    expect(c).toMatchObject({ entriesCount: 3, decklistsCount: 1, source: { id: "digilab" }, place: { city: "São Paulo", uf: "SP", store: "Tamer Shop" } });
  });

  it("report do torneio: classificação com placar e quebra do meta", () => {
    const d = tournamentDetail(ix, "sp")!;
    expect(d.standings.map((s) => [s.placementLabel, s.player.name, s.record, s.hasDecklist])).toEqual([
      ["1º", "Hidantony", "3-0", true],
      ["2º", "Dantte", "2-1", false],
      ["12º", "Mechanick", "0-3", false],
    ]);
    expect(d.meta).toHaveLength(3);
    expect(d.meta[0].share).toBeCloseTo(1 / 3);
    expect(tournamentDetail(ix, "nao-existe")).toBeNull();
    // só quem tem decklist recebe miniaturas
    expect(d.standings[0].keyCards?.length).toBeGreaterThan(0);
    expect(d.standings[1].keyCards).toBeUndefined();
  });

  it("cartas-chave: Units com mais cópias, depois maior nível; sem Units usa o resto (menos Resource)", () => {
    const card = (code: string, cardType: string, level: number | null) => ({ cardModelId: code, code, nameEn: code, namePt: null, cardType, color: "Blue", level, cost: 1, imageUrl: null });
    const deck = [
      { card: card("U-LV2", "UNIT", 2), quantity: 4 },
      { card: card("U-LV6", "UNIT", 6), quantity: 4 },
      { card: card("U-LV7", "UNIT", 7), quantity: 2 },
      { card: card("U-LV1", "UNIT", 1), quantity: 3 },
      { card: card("P-1", "PILOT", null), quantity: 4 },
    ];
    expect(pickKeyCards(deck).map((c) => c.code)).toEqual(["U-LV6", "U-LV2", "U-LV1"]);
    expect(pickKeyCards([{ card: card("R", "RESOURCE", null), quantity: 10 }, { card: card("C", "COMMAND", 2), quantity: 2 }]).map((c) => c.code)).toEqual(["C"]);
  });

  it("decklist agrupada por tipo, com curva e código para o deckbuilder", () => {
    const l = decklist(ix, "e1")!;
    expect(l.groups.map((g) => [g.cardType, g.count])).toEqual([["UNIT", 4], ["PILOT", 4], ["COMMAND", 2]]);
    expect(l.curve).toEqual({ "4": 4, "1": 4, "2": 2 });
    expect(l.deckCode).toBe("ST12-006:4,ST12-012:4,GD05-110:2");
    expect(l.groups[0].cards[0].cardModelId).toBe("m-ST12-006");
    expect(decklist(ix, "e2")).toBeNull(); // sem lista informada
  });

  it("jogador reúne os torneios pelo slug do nome", () => {
    const p = player(ix, "hidantony")!;
    expect(p).toMatchObject({ tournaments: 2, wins: 1, top8: 2 });
    expect(p.results.map((r) => r.tournamentId)).toEqual(["sp", "us"]);
    expect(p.archetypes[0]).toMatchObject({ count: 2, archetype: { slug: "purple-red-banshee" } });
    expect(player(ix, "ninguem")).toBeNull();
  });

  it("arquétipos: presença, top 8 e títulos; detalhe com cartas núcleo", () => {
    const rows = archetypeRows(ix, { season: "GD05" });
    const banshee = rows.find((r) => r.archetype.slug === "purple-red-banshee")!;
    expect(banshee).toMatchObject({ lists: 3, wins: 2, bestPlacement: 1 }); // "Banshee" (Egman) cai no mesmo slug pelas cores da lista
    expect(banshee.top8Share).toBe(1);
    const d = archetypeDetail(ix, "purple-red-banshee", { season: "GD05" })!;
    const st12006 = d.cards.find((c) => c.card.code === "ST12-006")!;
    expect(st12006).toMatchObject({ inclusion: 1, tier: "core" });
    expect(d.sample).toMatchObject({ lists: 3, tournaments: 2, small: true });
    expect(d.sampleDecklists[0]).toMatchObject({ entryId: "e1", tournamentId: "sp" });
  });

  it("o mesmo deck com dois nomes vira um arquétipo só, com o endereço antigo valendo", () => {
    const card = (id: string, color: string): [string, RawCard] => [id, { cardModelId: id, code: id, nameEn: id, namePt: null, cardType: "UNIT", color, level: 3, cost: 3, imageUrl: null }];
    const ix = new VedaIndex({
      seasons: [{ code: "GD05", name: "GD05", isCurrent: true }],
      tournaments: [t("a"), t("b")],
      entries: [e("e1", "a", "Ana", 1, "Shining Gundam", "s1"), e("e2", "a", "Beto", 2, "Red / White MF", "s1"), e("e3", "b", "Caio", 1, "Red / White ZZ / Aerial Ping", "s1")],
      snapshots: new Map([["s1", [{ cardId: "r", quantity: 4 }, { cardId: "w", quantity: 4 }]]]),
      cards: new Map([card("r", "Red"), card("w", "White")]),
    });
    const rows = archetypeRows(ix, { season: "GD05" });
    expect(rows.map((r) => [r.archetype.slug, r.archetype.name, r.lists, r.otherNames])).toEqual([
      ["red-white-shining-gundam", "Shining Gundam", 2, ["Red / White MF"]],
      ["red-white-zz-aerial-ping", "Red / White ZZ / Aerial Ping", 1, undefined],
    ]);
    expect(archetypeDetail(ix, "red-white-mf", { season: "GD05" })?.row).toMatchObject({ lists: 2, archetype: { slug: "red-white-shining-gundam" } });
  });

  it("uso da carta em torneios junta impressões diferentes do mesmo código", () => {
    const u = cardUsage(ix, "m-ST12-006", { season: "GD05" })!;
    expect(u).toMatchObject({ lists: 3, inclusion: 1 });
    expect(u.avgCopies).toBeCloseTo(11 / 3);
    expect(u.archetypes[0]).toMatchObject({ lists: 3, inclusion: 1 });
  });

  it("resumo, filtros e exportação para o bot", () => {
    const s = summary(ix);
    expect(s.sample).toMatchObject({ tournaments: 3, lists: 4 });
    expect(s.players).toBe(5);
    expect(s.sources.map((x) => x.id).sort()).toEqual(["digilab", "egman", "manual"]);
    expect(filters(ix).ufs).toEqual([{ uf: "SP", cities: ["São Paulo"] }]);
    const lists = exportLists(ix, { season: "GD05" });
    expect(lists).toHaveLength(3);
    expect(lists.find((l) => l.player === "Ana Souza")).toMatchObject({ format: "GD05", eventType: "Large Official Event", placing: 1, main: { "ST12-006": 3, "ST12-012": 4 }, source: "egman" });
  });
});

describe("similarEntries", () => {
  const snapshotOf = (...codes: string[]) => codes.map((code) => ({ cardId: code, quantity: 3 }));
  const ix = new VedaIndex({
    seasons: [],
    tournaments: [t("antigo", { date: "2026-01-01T00:00:00.000Z" }), t("novo", { date: "2026-10-01T00:00:00.000Z" })],
    entries: [
      e("parecida-antiga", "antigo", "Ana", 1, "Wing", "s1"),
      e("parecida-nova", "novo", "Bia", 2, "Wing", "s1"),
      e("diferente", "novo", "Caio", 3, "Zeon", "s2"),
      e("pelo-nome", "novo", "Duda", 4, "Unicorn", null),
    ],
    snapshots: new Map([["s1", snapshotOf("A", "B", "C")], ["s2", snapshotOf("X", "Y", "Z")]]),
    cards: new Map(["A", "B", "C", "X", "Y", "Z"].map((code) => card(code, code, "UNIT", "Blue", 1))),
  } as VedaData);

  it("acha por cartas em comum, do evento mais novo para o mais antigo", () => {
    expect(similarEntries(ix, { codes: ["A", "B", "C"], deckName: "" }).map((r) => r.id)).toEqual(["parecida-nova", "parecida-antiga"]);
  });

  it("exige ao menos 3 cartas quando o nome não bate", () => {
    expect(similarEntries(ix, { codes: ["A", "B"], deckName: "Meu deck" })).toEqual([]);
  });

  it("nome igual ao arquétipo vale com 1 carta ou sem lista cadastrada", () => {
    expect(similarEntries(ix, { codes: ["A"], deckName: "Wing Zero" }).map((r) => r.id)).toEqual(["parecida-nova", "parecida-antiga"]);
    expect(similarEntries(ix, { codes: [], deckName: "Unicorn" }).map((r) => r.id)).toEqual(["pelo-nome"]);
  });

  it("respeita o limite", () => {
    expect(similarEntries(ix, { codes: ["A", "B", "C"], deckName: "" }, 1).map((r) => r.id)).toEqual(["parecida-nova"]);
  });
});
