import type { GameState, PlayerId } from "../../types";
import type { LegalAction } from "../../legalActions";
import type { Puzzle } from "./types";
import { act, board, put, real, resources, setShields, unit } from "./fixtures";

/**
 * Situações de combo dos decks do meta: linhas que um jogador experiente faz e que o bot
 * precisa enxergar (valor de carta no trash, Command que volta como Piloto, dano no próprio
 * Unit pra ligar um efeito, Piloto fora do Link usado pelo efeito de 【When Paired】).
 */

/** a resolução pendente `specId` com o 1º alvo em `ids` */
const resolves = (a: LegalAction, specId: string, ids: string[]): boolean =>
  a.kind === "resolveAbility" &&
  a.resolutions.some((r) => r.specId === specId && r.activate && r.targetIds.some((t) => ids.includes(t)));

/** pareia o Piloto da mão com a Unit pelo motor real (abre o 【When Paired】 pendente) */
function pairFromHand(state: GameState, seat: PlayerId, pilot: string, unitId: string): GameState {
  return act(state, seat, { kind: "deployCard", cardInstanceId: pilot, pairWithUnitId: unitId });
}

export const COMBO_PUZZLES: Puzzle[] = [
  {
    id: "domon-descarta-special-move",
    title: "Domon: descartar a Special Move para ativá-la de graça",
    category: "efeito-util",
    why:
      "GD05-097 compra 1 e descarta 1; se descartar uma (Special Move), ativa o 【Main】 dela sem pagar. Descartar Shining Finger/Darkness Finger vira remoção grátis; descartar a Master Gundam joga fora uma Unit.",
    build: () => {
      let state = board("A");
      resources(state, "A", 6);
      const shining = put(state, "A", "battleArea", real("GD05-066"));
      const domon = put(state, "A", "hand", real("GD05-097"));
      const finger = put(state, "A", "hand", real("GD05-120"));
      const darkness = put(state, "A", "hand", real("GD05-110"));
      put(state, "A", "hand", real("GD05-033"));
      put(state, "A", "hand", real("GD05-069"));
      put(state, "B", "battleArea", unit("PZ-THREAT", 4, 2));
      state = pairFromHand(state, "A", domon, shining);
      return { state, seat: "A", refs: { finger, darkness } };
    },
    accepted: [
      {
        describe: "descarta uma Special Move (Shining Finger ou Darkness Finger)",
        match: (a, r) => resolves(a, "GD05-097-WhenPaired", [r.finger, r.darkness]),
      },
    ],
  },
  {
    id: "cyclone-volta-pilotando",
    title: "Cyclone Punch: voltar do trash pilotando uma MF",
    category: "efeito-util",
    why:
      "Depois do 【Main】, GD05-121 pode voltar do trash pareada com uma (MF) — Piloto grátis. Na Gundam Maxter é Link (Chibodee) e o 【Attack】 dela reativa o 【Main】 a cada ataque.",
    build: () => {
      let state = board("A");
      resources(state, "A", 4);
      const maxter = put(state, "A", "battleArea", real("GD05-069"));
      const rising = put(state, "A", "battleArea", real("GD05-072"));
      const punch = put(state, "A", "hand", real("GD05-121"));
      const enemy = put(state, "B", "battleArea", unit("PZ-ENEMY", 4, 4));
      state = act(state, "A", { kind: "playCommand", cardInstanceId: punch, trigger: "Main", targets: { target: [enemy] } });
      return { state, seat: "A", refs: { maxter, rising } };
    },
    accepted: [
      {
        describe: "pareia a Cyclone Punch com a Maxter (Link) ou a Rising Gundam",
        match: (a, r) => resolves(a, "GD05-121-AfterMain", [r.maxter, r.rising]),
      },
    ],
  },
  {
    id: "mikazuki-danifica-barbatos",
    title: "Mikazuki: o 1 de dano vai no próprio Barbatos 1st Form",
    category: "sequencia",
    why:
      "GD02-054 compra 1 ao atacar danificada. O 【When Paired】 do Mikazuki (Link dela) dá 1 de dano numa Unit sua: colocar na Barbatos liga a compra no ataque deste turno, sem matá-la (HP 2).",
    build: () => {
      let state = board("A");
      resources(state, "A", 4);
      const barbatos = put(state, "A", "battleArea", real("GD02-054"));
      put(state, "A", "battleArea", unit("PZ-ALLY", 3, 3));
      const mika = put(state, "A", "hand", real("ST05-010"));
      put(state, "B", "battleArea", unit("PZ-ENEMY", 3, 3));
      state = pairFromHand(state, "A", mika, barbatos);
      return { state, seat: "A", refs: { barbatos } };
    },
    accepted: [
      {
        describe: "dá o 1 de dano na própria Barbatos 1st Form",
        match: (a, r) => resolves(a, "ST05-010-WhenPaired", [r.barbatos]),
      },
    ],
  },
  {
    id: "lupus-exila-tekkadan",
    title: "Barbatos Lupus: exilar Tekkadan do trash pra causar 2 de dano",
    category: "remocao",
    why:
      "GD03-050 exila 3 Unit (Tekkadan)/(Teiwaz) do trash pra causar 2 numa Unit inimiga: as Units já destruídas viram remoção. Aqui mata a 4/2 sem gastar carta da mão.",
    build: () => {
      const state = board("A");
      resources(state, "A", 4);
      const lupus = put(state, "A", "battleArea", real("GD03-050"));
      for (let i = 0; i < 3; i++) put(state, "A", "trash", real("GD02-054"));
      put(state, "B", "battleArea", unit("PZ-ENEMY", 4, 2));
      return { state, seat: "A", refs: { lupus } };
    },
    accepted: [
      {
        describe: "ativa a Barbatos Lupus",
        match: (a, r) => a.kind === "activateAbility" && a.sourceInstanceId === r.lupus,
      },
    ],
  },
  {
    id: "amuro-fora-do-link-abre-letal",
    title: "Amuro em qualquer Unit: descansar o Blocker e fechar o jogo",
    category: "letal",
    why:
      "O 【When Paired】 do ST01-010 descansa uma Unit inimiga com HP ≤ 5 em QUALQUER Unit, não só na de Link. Descansar o <Blocker> deixa o ataque direto passar — o oponente está sem escudos.",
    build: () => {
      const state = board("A");
      resources(state, "A", 4);
      const attacker = put(state, "A", "battleArea", unit("PZ-ATTACKER", 3, 3));
      const amuro = put(state, "A", "hand", real("ST01-010"));
      put(state, "B", "battleArea", real("GD04-068"));
      setShields(state, "B", 0);
      return { state, seat: "A", refs: { attacker, amuro } };
    },
    accepted: [
      {
        describe: "pareia o Amuro com a Unit atacante",
        match: (a, r) => a.kind === "deployCard" && a.cardInstanceId === r.amuro && a.pairWithUnitId === r.attacker,
      },
    ],
  },
];
