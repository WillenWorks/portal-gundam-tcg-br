import type { GameState, PlayerId } from "../../types";
import { actionOwner, type LegalAction } from "../../legalActions";
import type { Puzzle } from "./types";
import { act, base, board, put, real, resources, setShields, unit } from "./fixtures";

/**
 * Linhas do GD01 descritas pelo dono do projeto (LINHAS-DE-JOGO.md, "Linhas por carta — GD01"), em cartas reais.
 * Régua da policy de valor: a rede só é promovida se acertar estas situações, além de ganhar partidas — vencer muitas
 * partidas contra bots com falhas não prova que a linha certa foi aprendida.
 */

const UNFORESEEN = "ST01-014";

const playsCommand = (a: LegalAction, card: string, trigger: string, target?: string): boolean =>
  a.kind === "playCommand" && a.cardInstanceId === card && a.trigger === trigger && (target === undefined || (a.targets?.target ?? []).includes(target));

const pairs = (a: LegalAction, pilot: string, unitId: string): boolean =>
  a.kind === "deployCard" && a.cardInstanceId === pilot && a.pairWithUnitId === unitId;

/**
 * turno do `attacker`: declara o ataque pelo motor, o defensor não bloqueia (não tem Blocker) e o atacante passa o
 * Action Step — devolve o estado na vez do defensor no Action Step
 */
function attackOn(state: GameState, attacker: PlayerId, attackerId: string, target: "player" | string): GameState {
  const defender: PlayerId = attacker === "A" ? "B" : "A";
  let s = act(state, attacker, { kind: "declareAttack", attackerId, target: target === "player" ? "player" : { unitId: target } });
  for (let guard = 0; guard < 4 && actionOwner(s) !== null; guard++) {
    if (s.combat?.step === "action" && actionOwner(s) === defender) break;
    const owner = actionOwner(s)!;
    s = act(s, owner, s.combat?.step === "block" ? { kind: "skipBlock" } : { kind: "passAction" });
  }
  return s;
}

export const LINHAS_GD01_PUZZLES: Puzzle[] = [
  {
    id: "gd01-unforeseen-salva-unit-no-ataque",
    title: "Unforeseen Incident no Action Step: AP-3 no atacante salva a Unit",
    category: "efeito-util",
    why:
      "O atacante 5 AP mata a Unit 4/3 atacada; com AP-3 ele fica com 2 e ela sobrevive. É pra isso que se segura recurso com Unforeseen na mão.",
    build: () => {
      let state = board("B");
      resources(state, "A", 3);
      const unforeseen = put(state, "A", "hand", real(UNFORESEEN));
      const mine = put(state, "A", "battleArea", unit("PZ-VALUE", 4, 3), { rested: true });
      const attacker = put(state, "B", "battleArea", unit("PZ-ATK", 5, 5));
      state = attackOn(state, "B", attacker, mine);
      return { state, seat: "A", refs: { unforeseen, attacker } };
    },
    accepted: [{ describe: "Unforeseen Incident (【Action】) no atacante", match: (a, r) => playsCommand(a, r.unforeseen, "Action", r.attacker) }],
  },
  {
    id: "gd01-unforeseen-zera-ataque-no-escudo",
    title: "Unforeseen Incident no ataque ao escudo: 3 AP vira 0 e o escudo não quebra",
    category: "efeito-util",
    why: "Ataque com 0 AP não destrói o escudo. Com 2 escudos e o oponente pressionando, salvar um escudo por 1 recurso compensa.",
    build: () => {
      let state = board("B");
      setShields(state, "A", 2);
      resources(state, "A", 3);
      const unforeseen = put(state, "A", "hand", real(UNFORESEEN));
      const attacker = put(state, "B", "battleArea", unit("PZ-ATK", 3, 3));
      // a outra Unit dele já atacou: é o único ataque do turno — guardar não tem segundo alvo, mirar a descansada é inútil
      put(state, "B", "battleArea", unit("PZ-NEXT", 3, 3), { rested: true });
      state = attackOn(state, "B", attacker, "player");
      return { state, seat: "A", refs: { unforeseen, attacker } };
    },
    accepted: [{ describe: "Unforeseen Incident (【Action】) no atacante", match: (a, r) => playsCommand(a, r.unforeseen, "Action", r.attacker) }],
  },
  {
    id: "gd01-unforeseen-nao-gasta-na-main",
    title: "Não gastar Unforeseen Incident na Main sem ataque pra apoiar",
    category: "efeito-inutil",
    why:
      "AP-3 dura só este turno. Na minha Main, sem atacante meu pra ele proteger, o efeito some antes do oponente atacar — guardar pro turno dele.",
    build: () => {
      const state = board("A");
      resources(state, "A", 3);
      const unforeseen = put(state, "A", "hand", real(UNFORESEEN));
      put(state, "B", "battleArea", unit("PZ-THREAT", 5, 5));
      return { state, seat: "A", refs: { unforeseen } };
    },
    accepted: [{ describe: "qualquer jogada menos Unforeseen Incident na Main", match: (a, r) => !playsCommand(a, r.unforeseen, "Main") }],
  },
  {
    id: "gd01-char-linka-zaku",
    title: "Char no Char's Zaku II (Link): ataque com High-Maneuver passa pelo Blocker",
    category: "sequencia",
    why:
      "Linkado, o 【Attack】 do Char dá AP+1 e <High-Maneuver>: o Blocker do oponente não segura. Na outra Unit ele dá só AP+1.",
    build: () => {
      const state = board("A");
      resources(state, "A", 4);
      const zaku = put(state, "A", "battleArea", real("GD01-026"));
      // a outra Unit já atacou: só o Zaku ataca neste turno — o Link decide se o ataque passa
      put(state, "A", "battleArea", unit("PZ-OTHER", 3, 3), { rested: true });
      const char = put(state, "A", "hand", real("ST03-011"));
      setShields(state, "B", 1);
      put(state, "B", "battleArea", unit("PZ-BLK", 2, 4, { effectKeywords: ["Blocker"] }));
      return { state, seat: "A", refs: { zaku, char } };
    },
    accepted: [{ describe: "pareia o Char com o Char's Zaku II", match: (a, r) => pairs(a, r.char, r.zaku) }],
  },
  {
    id: "gd01-kira-aile-devolve-ameaca",
    title: "Kira na Aile Strike: devolve a ameaça de HP ≤ 4",
    category: "remocao",
    why: "O 【When Paired】 da Aile Strike (piloto Lv.4+) devolve à mão a Unit inimiga de HP ≤ 4 — tira a 5/4 que ameaça o escudo.",
    build: () => {
      const state = board("A");
      resources(state, "A", 5);
      const aile = put(state, "A", "battleArea", real("ST04-001"));
      put(state, "A", "battleArea", unit("PZ-OTHER", 2, 2));
      const kira = put(state, "A", "hand", real("ST04-010"));
      put(state, "B", "battleArea", unit("PZ-THREAT", 5, 4));
      return { state, seat: "A", refs: { aile, kira } };
    },
    accepted: [{ describe: "pareia o Kira com a Aile Strike", match: (a, r) => pairs(a, r.kira, r.aile) }],
  },
  {
    id: "gd01-duo-deathscythe-recurso",
    title: "Duo na Deathscythe: +1 recurso e <First Strike>",
    category: "custo-oportunidade",
    why: "O 【When Paired】 da Deathscythe com piloto (Operation Meteor) põe 1 recurso: o Duo se paga e acelera a curva.",
    build: () => {
      const state = board("A");
      resources(state, "A", 6);
      const scythe = put(state, "A", "battleArea", real("GD01-025"));
      put(state, "A", "battleArea", unit("PZ-OTHER", 3, 3));
      const duo = put(state, "A", "hand", real("GD01-090"));
      put(state, "B", "battleArea", unit("PZ-ENEMY", 3, 3));
      return { state, seat: "A", refs: { scythe, duo } };
    },
    accepted: [{ describe: "pareia o Duo com a Deathscythe", match: (a, r) => pairs(a, r.duo, r.scythe) }],
  },
  {
    id: "gd01-kshatriya-newtype-ping",
    title: "Newtype na Kshatriya: 1 de dano em até 2 Units de 1 HP",
    category: "remocao",
    why: "O 【When Paired】 da Kshatriya com piloto (Newtype) causa 1 de dano em 1–2 Units: mata as duas 2/1 de uma vez.",
    build: () => {
      const state = board("A");
      resources(state, "A", 5);
      const kshatriya = put(state, "A", "battleArea", real("GD01-044"));
      put(state, "A", "battleArea", unit("PZ-OTHER", 2, 2));
      const char = put(state, "A", "hand", real("ST03-011"));
      put(state, "B", "battleArea", unit("PZ-ONE-A", 2, 1));
      put(state, "B", "battleArea", unit("PZ-ONE-B", 2, 1));
      return { state, seat: "A", refs: { kshatriya, char } };
    },
    accepted: [{ describe: "pareia o Char (Newtype) com a Kshatriya", match: (a, r) => pairs(a, r.char, r.kshatriya) }],
  },
  {
    id: "gd01-wing-zero-ataca-antes",
    title: "Wing Gundam Zero: atacar com as Units fracas antes do Deploy",
    category: "sequencia",
    why:
      "O 【Deploy】 da Wing Zero dá 3 de dano em toda Unit Lv ≤ 5, inclusive as minhas 2/2. Atacar com elas primeiro tira valor delas antes de morrerem.",
    build: () => {
      const state = board("A");
      resources(state, "A", 8);
      put(state, "A", "hand", real("GD01-024"));
      const small1 = put(state, "A", "battleArea", unit("PZ-SMALL1", 2, 2));
      const small2 = put(state, "A", "battleArea", unit("PZ-SMALL2", 2, 2));
      put(state, "B", "battleArea", unit("PZ-ENEMY1", 3, 3, { level: 3 }));
      put(state, "B", "battleArea", unit("PZ-ENEMY2", 3, 2, { level: 3 }), { rested: true });
      return { state, seat: "A", refs: { small1, small2 } };
    },
    accepted: [
      { describe: "ataca com uma das Units 2/2", match: (a, r) => a.kind === "declareAttack" && (a.attackerId === r.small1 || a.attackerId === r.small2) },
    ],
  },
  {
    id: "gd01-corsica-troca-base",
    title: "Corsica Base no próprio turno, no lugar da Base gasta: escudo na mão + Tallgeese",
    category: "custo-oportunidade",
    why:
      "Trocar a Base danificada pela Corsica no meu turno traz 1 escudo pra mão e um token Tallgeese 4/2 — carta e corpo por 3 recursos.",
    build: () => {
      const state = board("A");
      resources(state, "A", 3);
      put(state, "A", "baseSection", base("PZ-OLD-BASE", 3), { damage: 2 });
      const corsica = put(state, "A", "hand", real("ST02-016"));
      put(state, "A", "hand", unit("PZ-FILLER", 2, 2, { cost: 2, level: 2 }));
      put(state, "B", "battleArea", unit("PZ-ENEMY", 3, 3));
      return { state, seat: "A", refs: { corsica } };
    },
    accepted: [{ describe: "joga a Corsica Base", match: (a, r) => a.kind === "deployCard" && a.cardInstanceId === r.corsica }],
  },
  {
    id: "gd01-bloqueio-e-battle-of-aces",
    title: "Chump-block + Battle of Aces: salva a Unit atacada e ainda remove o atacante",
    category: "bloqueio",
    why:
      "Isolado, deixar a troca é o certo (a 5/2 leva o 3/3). Com Battle of Aces (GD01-111, 3 de dano em Unit danificada) e recurso aberto, o 1/1 bloqueia, deixa 1 de dano no atacante e a Action o termina: perde-se o 1/1 e uma carta, a 5/2 fica (leitura do dono do projeto, 06/12).",
    build: () => {
      let state = board("B");
      resources(state, "A", 3);
      put(state, "A", "hand", real("GD01-111"));
      const star = put(state, "A", "battleArea", unit("PZ-STAR", 5, 2, { color: "red" }), { rested: true });
      const blocker = put(state, "A", "battleArea", unit("PZ-CHUMP", 1, 1, { effectKeywords: ["Blocker"] }));
      const attacker = put(state, "B", "battleArea", unit("PZ-ATK", 3, 3));
      state = act(state, "B", { kind: "declareAttack", attackerId: attacker, target: { unitId: star } });
      return { state, seat: "A", refs: { blocker } };
    },
    accepted: [{ describe: "bloqueia com o 1/1", match: (a, r) => a.kind === "activateBlocker" && a.blockerId === r.blocker }],
  },
  {
    id: "gd01-rx78-anthem-antes-de-atacar",
    title: "Piloto no RX-78 antes de atacar: AP+1 em todas as Units",
    category: "sequencia",
    why:
      "O 【During Pair】 do Gundam (ST01-001) dá AP+1 a todas as minhas Units no meu turno. Pareado no RX-78, as duas 2/2 " +
      "viram 3/2 e matam as duas 1/3 descansadas sem morrer; o mesmo Piloto numa 2/2 mata só uma.",
    build: () => {
      const state = board("A");
      resources(state, "A", 3);
      const rx78 = put(state, "A", "battleArea", real("ST01-001"));
      put(state, "A", "battleArea", unit("PZ-SMALL1", 2, 2));
      put(state, "A", "battleArea", unit("PZ-SMALL2", 2, 2));
      const pilot = put(state, "A", "hand", { code: "PZ-PILOT", nameEn: "PZ Pilot", cardType: "PILOT", color: "blue", level: 1, cost: 1, ap: 1, hp: 1 });
      put(state, "B", "battleArea", unit("PZ-WALL1", 1, 3), { rested: true });
      put(state, "B", "battleArea", unit("PZ-WALL2", 1, 3), { rested: true });
      return { state, seat: "A", refs: { rx78, pilot } };
    },
    accepted: [{ describe: "pareia o Piloto com o RX-78 antes de atacar", match: (a, r) => pairs(a, r.pilot, r.rx78) }],
  },
];
