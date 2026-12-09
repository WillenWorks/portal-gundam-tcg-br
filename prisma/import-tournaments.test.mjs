import { describe, expect, it } from "vitest";
import { matchEntries } from "./import-tournaments.mjs";

const old = (id, playerName, placement) => ({ id, playerName, placement });
const neu = (player, placement) => ({ player, placement });

describe("matchEntries", () => {
  it("reaproveita o id do mesmo jogador na mesma colocação, mesmo com acento e caixa diferentes", () => {
    expect(matchEntries([old("a", "João Silva", 1), old("b", "Nyann", 2)], [neu("Nyann", 2), neu("joao silva", 1)])).toEqual(["b", "a"]);
  });

  it("colocação corrigida na fonte: casa pelo nome quando ele é único", () => {
    expect(matchEntries([old("a", "Nyann", 3)], [neu("Nyann", 2)])).toEqual(["a"]);
  });

  it("jogador novo vira inscrição nova; nome repetido casa pela colocação e o que sobra fica com o outro", () => {
    const existing = [old("a", "JP", 5), old("b", "JP", 6)];
    expect(matchEntries(existing, [neu("JP", 5), neu("JP", 9), neu("Novo", 1)])).toEqual(["a", "b", null]);
  });

  it("nome repetido sem nenhuma colocação igual não casa por adivinhação", () => {
    const existing = [old("a", "JP", 5), old("b", "JP", 6)];
    expect(matchEntries(existing, [neu("JP", 9), neu("JP", 10)])).toEqual([null, null]);
  });

  it("anônimo só casa pela colocação exata", () => {
    expect(matchEntries([old("a", "Anonymous", 4)], [neu("Anonymous", 7)])).toEqual([null]);
    expect(matchEntries([old("a", "Anonymous", 4)], [neu("Anonymous", 4)])).toEqual(["a"]);
  });

  it("cada id antigo é usado uma vez só", () => {
    expect(matchEntries([old("a", "Nyann", 1)], [neu("Nyann", 1), neu("Nyann", 1)])).toEqual(["a", null]);
  });
});

describe("maskHiddenPlayers", () => {
  it("troca o nome de quem pediu para sair, pelo slug do perfil", async () => {
    const { maskHiddenPlayers } = await import("./import-tournaments.mjs");
    const out = maskHiddenPlayers([{ player: "João Silva", placement: 1 }, { player: "Nyann", placement: 2 }], new Set(["joao-silva"]));
    expect(out.map((e) => e.player)).toEqual(["Jogador oculto", "Nyann"]);
  });
});
