import type { CardDef, CardInstance, Duration, GameEvent, GameState, PlayerId, StatKey, Zone } from "./types";
import { effectiveAp, effectiveCost, effectiveHp, effectivePilotDef, hasKeyword, hasTrait, otherPlayer, pairedPilotFollowEvents, satisfiesLinkCondition, trashCardDef } from "./types";
import { findCard, findCardOwner } from "./events";
import { payResourceCostEvents } from "./costs";
import { EX_BASE_TOKEN, TOKEN_EX_RESOURCE_CODE } from "./setup";
import { selfHealReactionEvents } from "./keywords";
import { incomingDamage, type DamageSource } from "./damageLayer";
import { shieldAreaEffectReduction } from "./shieldArea";

/**
 * "Effect Spec" — formalização da Camada 3 (texto livre → lógica) proposta
 * em docs/18: uma estrutura declarativa intermediária entre o `effectEn`
 * bruto do `CardModel` e os eventos executáveis do motor, em vez de pular
 * direto pra uma closure JS opaca.
 *
 * Por que isso importa: dá pra revisar um `EffectSpec` lado a lado com o
 * texto oficial da carta (mesma lógica de "validável e confiável" já usada
 * no motor de estatísticas), e dá um checkpoint natural de cobertura por
 * carta/por wave (ex.: "174 cartas de ST01-04+GD01 precisam de EffectSpec,
 * X já têm"). Autoria carta a carta é trabalho da Fase 1, passo 3
 * ("Escolher 1 deck de teste") — este arquivo só define a forma, ainda não
 * tem nenhum `EffectSpec` de carta real.
 *
 * Toda keyword oficial (Blocker, First Strike, Support, Repair, Breach,
 * Suppression, High-Maneuver, Once per Turn) já é tratada automaticamente
 * pelo motor (combat.ts / keywords.ts) — não precisa de EffectSpec. Isso
 * fica só pro texto bespoke dentro de `textSectionsJson[].text`.
 */

export type PlayerRef = PlayerId | "controller" | "opponent";

export function resolvePlayerRef(ref: PlayerRef, controller: PlayerId): PlayerId {
  if (ref === "controller") return controller;
  if (ref === "opponent") return otherPlayer(controller);
  return ref;
}

/** W8 — limite de EX Resources em jogo (FAQ GD05-018 Q351) */
export const MAX_EX_RESOURCES = 5;

export type TargetRef =
  | { kind: "self" }
  /** a Unit pareada com a fonte — se a fonte JÁ é Unit, é ela mesma; se é Pilot,
   *  é `pairedUnitId`. Usado por efeito de Pilot cujo texto diz "this Unit"
   *  (ex. ST03-011 Char Aznable 【Attack】). Lança se a fonte é Pilot sem par. */
  | { kind: "pairedUnit" }
  | { kind: "instance"; instanceId: string }
  /** grupo de alvo nomeado, resolvido antes pelo seletor de UI/IA e colocado em EffectContext.targets — sempre usa só group[0], mesmo que o array tenha mais de 1 entrada (ver docs/18, escopo do seletor de UI). */
  | { kind: "named"; name: string }
  /**
   * Lote 4 (docs/debates 2026-09-13) — "Choose 1 to 2 ..."/"Choose 2 ..." (GD01-044/112/114):
   * mesma escolha externa de "named" (o jogador/IA escolhe QUAIS candidatos do pool
   * de `targetScope`/`targetFilter`), mas consome o array INTEIRO de
   * `ctx.targets[name]` (0..`EffectSpec.targetCount.max`), não só `group[0]`.
   * Ver `EffectSpec.targetCount` pra cardinalidade.
   */
  | {
      kind: "namedGroup";
      name: string;
    }
  /** grupo de alvo COLETIVO, computado dinamicamente a partir de `ctx.state` — não precisa de escolha externa, porque o próprio padrão já define quem entra (ex.: "toda Unit amiga com Link ativo agora"). Ver docs/18, lacuna #5. */
  | { kind: "group"; group: TargetGroup }
  /** W2c — GD03-110 "Choose 1 Pilot paired with an enemy Unit …": o Piloto pareado com a Unit escolhida em `name` */
  | { kind: "pairedPilotOf"; name: string }
  /** W4 — GD04-001 "a blue Pilot paired with this Unit": o Piloto pareado com a fonte (vazio se não há) */
  | { kind: "selfPairedPilot" };


/**
 * Padrões de alvo em grupo hoje usados por cartas reais: ST01-016 Asticassia
 * ("All friendly Link Units") e ST02-003 Gundam Heavyarms ("all enemy Units
 * that are Lv.3 or lower"). Novo padrão = novo membro desta union, não uma
 * reescrita do desenho — mesma filosofia dos outros campos estruturados do
 * DSL (`link`, `staticAbilities`).
 */
export type TargetGroup =
  | { kind: "allFriendlyLinkUnits" }
  /** GD02-107 All-Range Attack — "Deal 1 damage to all enemy Units other than Link Units". */
  | {
      kind: "allEnemyUnits";
      /** W12 — ST12-001/003 "all enemy Units with 5 or less AP" */
      maxAp?: number;
      maxLevel?: number;
      excludeLinkUnits?: boolean;
      /** W14b — GD07-036 "all enemy Units with <Blocker>" (própria ou concedida) */
      hasKeyword?: string;
      /** W7 — GD05-036 "all enemy Units whose Lv. is equal to or lower than that Unit": Lv. do alvo nomeado `ctx.targets[maxLevelOf]` */
      maxLevelOf?: string;
    }
  /** GD01-102 The Path to Victory or Defeat / ST07-009 Setsuna — "All friendly Units [with trait] ..." */
  | {
      kind: "allFriendlyUnits";
      maxLevel?: number;
      trait?: string;
      /** W13a — GD06-065 "all your (Dianna Counter)/(Militia) Units with <Blocker>" */
      anyTraits?: string[];
      hasKeyword?: string;
    }
  /**
   * GD01-024 Wing Gundam Zero ("Deal 3 damage to all Units that are Lv.5 or
   * lower"), GD01-027 Big Zam / GD01-108 Strategic Arms ("all Units with
   * <Blocker>") — texto oficial "all Units" (sem "enemy"/"friendly") atinge
   * AMBOS os lados do tabuleiro. `hasKeyword` filtra por keyword própria OU
   * concedida (mesma checagem de `defaultTargetFilterResolver`).
   */
  | {
      kind: "allUnits";
      maxLevel?: number;
      /** W6 — ST09-003 "all Units with 5 or less AP" */
      maxAp?: number;
      hasKeyword?: string;
      /** GD03-112 — "all Units paired with a Pilot" */
      paired?: boolean;
    }
  /** W2b — GD03-041 "Deal 3 damage to all Bases" (dos 2 lados) */
  | { kind: "allBases" }
  /**
   * ST08-006 Penelope — "reveal 1 (Earth Federation) Unit card from your hand.
   * Return to the bottom of your deck." Não existe `targetScope` pra mão ainda
   * (só battleArea/baseSection via enemyUnit/friendlyUnit/anyUnit/ownResource),
   * então isto resolve automaticamente pra 1ª Unit da mão do controller que
   * casa o trait — sem escolha interativa, mesma simplificação documentada de
   * `returnTrashToDeckAndShuffle` (GD01-003). Resolve pra `[]` (no-op) se não
   * houver carta assim — o "if you do" da carta é modelado pelo `condition`
   * (predicate `controllerHandHasUnitWithTrait:<trait>`), não por esta função.
   */
  | { kind: "firstOwnHandUnitWithTrait"; trait: string }
  /**
   * GD02-111 Decisive Last Resort — "Choose 6 purple Unit cards from your trash. Exile them
   * from the game." Mesma simplificação documentada de `returnTrashToDeckAndShuffle` (GD01-003):
   * saem do jogo pra sempre, a identidade específica das 6 não muda o resultado, então resolve
   * pras primeiras `count` cartas da lixeira que casam o filtro — sem escolha interativa. O
   * "if you do" (só exilar se houver 6+ elegíveis) é modelado pelo `condition` do spec
   * (`controllerTrashUnitColorCountAtLeast`), não aqui.
   */
  | { kind: "firstNInTrash"; count: number; filter: CardDefFilter; /** W12 — trash de quem (padrão: controlador) */ player?: PlayerRef }
  /** W4 — GD04-043 "Choose 1 enemy Base" (no máximo 1 Base por jogador — sem escolha) */
  | { kind: "enemyBase" }
  /** W5 — GD04-069 (aproximação de "choose 1 of your (Militia) Units" no fim do turno): a 1ª descansada com o trait */
  | { kind: "firstRestedFriendlyUnitWithTrait"; trait: string }
  /** W11 — EB01-059 "All players each choose 1 of their Resources. Set them as active.": um Resource descansado (todos pagam igual) */
  | { kind: "firstRestedResourceOf"; player: PlayerRef };


function isLinkUnit(state: GameState, unit: CardInstance): boolean {
  if (!unit.pairedPilotId) return false;
  const pilot = findCard(state, unit.pairedPilotId);
  return satisfiesLinkCondition(effectivePilotDef(pilot), unit.def);
}

/**
 * W2c (C7) — quantidade por contagem: o valor final é `amount` × contagem (ex. `amount: -1` + contagem
 * de (AEUG) no trash = "AP-1 for each"). Avaliada na hora do efeito.
 */
export type AmountFrom =
  /** GD03-033 — "for each 4 AP this Unit has" (AP efetivo da fonte / div, arredondado pra baixo) */
  | { kind: "selfApDiv"; div: number }
  /** GD03-071 — "For each (AEUG) Unit card in your trash" */
  | {
      kind: "controllerTrashCount";
      filter: CardDefFilter;
      /** W14a — GD07-117 "for every 4 (MF) Unit cards in your trash" (contagem / div, arredondada pra baixo) */
      div?: number;
    }
  /** GD03-107 — "equal to the number of friendly Unit tokens in play" */
  | { kind: "friendlyUnitTokenCount" }
  /**
   * W4 — GD04-116 "Place the top 2 cards … Deal damage equal to the number of (Minerva Squad) cards
   * placed": conta nas N do topo AGORA — o spec põe o dano ANTES do `millToTrash` nas actions.
   */
  | { kind: "topOfDeckTraitCount"; n: number; trait: string }
  /** W5 (C6) — GD04-100 "by an amount equal to the cost paid": o valor do evento da reação */
  | { kind: "reactionAmount" }
  /** W5 — GD04-036 "equal to the number of Units rested with this effect": quantos foram escolhidos em `name` */
  | { kind: "namedCount"; name: string }
  /** W12 — ST14-011 "by an amount equal to the number of rested enemy Units" */
  | { kind: "enemyRestedUnitCount" }
  /** W13a — GD06-130 "by an amount equal to the number of friendly (Dianna Counter)/(Militia) Units" */
  | { kind: "friendlyUnitWithAnyTraitCount"; traits: string[] }
  /** W13b — GD06-118 "the number of white Units with <Blocker> you have in play" */
  | { kind: "friendlyUnitCount"; color?: string; keyword?: string }
  /** GD07-096 — "for every 4 of your Lv.": o Lv. do jogador (Resources em jogo) / div, arredondado pra baixo */
  | { kind: "controllerLevelDiv"; div: number };

function resolveAmount(call: { amount: number; amountFrom?: AmountFrom }, ctx: EffectContext): number {
  const from = call.amountFrom;
  if (!from) return call.amount;
  if (from.kind === "selfApDiv") {
    const source = findCard(ctx.state, ctx.sourceInstanceId);
    return call.amount * Math.floor(effectiveAp(source, ctx.state) / from.div);
  }
  if (from.kind === "controllerTrashCount") {
    const count = ctx.state.players[ctx.controller].trash.filter((c) => matchesCardDefFilter(trashCardDef(ctx.state, c), from.filter)).length;
    return call.amount * (from.div ? Math.floor(count / from.div) : count);
  }
  if (from.kind === "controllerLevelDiv") return call.amount * Math.floor(ctx.state.players[ctx.controller].resourceArea.length / from.div);
  if (from.kind === "reactionAmount") return call.amount * Number(ctx.targets.reactionAmount?.[0] ?? 0);
  if (from.kind === "enemyRestedUnitCount") {
    return call.amount * ctx.state.players[otherPlayer(ctx.controller)].battleArea.filter((c) => c.def.cardType === "UNIT" && c.rested).length;
  }
  if (from.kind === "namedCount") return call.amount * (ctx.targets[from.name]?.length ?? 0);
  if (from.kind === "friendlyUnitCount") {
    return (
      call.amount *
      ctx.state.players[ctx.controller].battleArea.filter(
        (c) => c.def.cardType === "UNIT" && (!from.color || c.def.color === from.color) && (!from.keyword || hasKeyword(c, from.keyword, ctx.state)),
      ).length
    );
  }
  if (from.kind === "friendlyUnitWithAnyTraitCount") {
    return (
      call.amount *
      ctx.state.players[ctx.controller].battleArea.filter((c) => c.def.cardType === "UNIT" && from.traits.some((t) => hasTrait(c, t, ctx.state))).length
    );
  }
  if (from.kind === "topOfDeckTraitCount") {
    return call.amount * ctx.state.players[ctx.controller].deck.slice(0, from.n).filter((c) => hasTrait(c, from.trait, ctx.state)).length;
  }
  return call.amount * ctx.state.players[ctx.controller].battleArea.filter((c) => c.def.cardType === "UNIT" && !!c.def.isToken).length;
}

function resolveTargetGroup(group: TargetGroup, ctx: EffectContext): string[] {
  if (group.kind === "allFriendlyLinkUnits") {
    const owner = ctx.state.players[ctx.controller];
    return owner.battleArea.filter((u) => u.def.cardType === "UNIT" && isLinkUnit(ctx.state, u)).map((u) => u.instanceId);
  }
  if (group.kind === "allFriendlyUnits") {
    const owner = ctx.state.players[ctx.controller];
    return owner.battleArea
      .filter(
        (u) =>
          u.def.cardType === "UNIT" &&
          (group.maxLevel === undefined || (u.def.level ?? 0) <= group.maxLevel) &&
          (!group.trait || hasTrait(u, group.trait, ctx.state)) &&
          (!group.anyTraits || group.anyTraits.some((t) => hasTrait(u, t, ctx.state))) &&
          (!group.hasKeyword || hasKeyword(u, group.hasKeyword, ctx.state)),
      )
      .map((u) => u.instanceId);
  }
  if (group.kind === "allUnits") {
    const bothSides = [...ctx.state.players.A.battleArea, ...ctx.state.players.B.battleArea];
    return bothSides
      .filter((u) => u.def.cardType === "UNIT")
      .filter((u) => group.maxLevel === undefined || (u.def.level ?? 0) <= group.maxLevel)
      .filter((u) => group.maxAp === undefined || effectiveAp(u, ctx.state) <= group.maxAp)
      .filter((u) => !group.hasKeyword || hasKeyword(u, group.hasKeyword, ctx.state))
      .filter((u) => !group.paired || !!u.pairedPilotId)
      .map((u) => u.instanceId);
  }
  if (group.kind === "allBases") {
    return [...(ctx.state.players.A.baseSection ?? []), ...(ctx.state.players.B.baseSection ?? [])].map((b) => b.instanceId);
  }
  if (group.kind === "firstOwnHandUnitWithTrait") {
    const owner = ctx.state.players[ctx.controller];
    const match = owner.hand.find((c) => c.def.cardType === "UNIT" && hasTrait(c, group.trait, ctx.state));
    return match ? [match.instanceId] : [];
  }
  if (group.kind === "firstRestedFriendlyUnitWithTrait") {
    const unit = ctx.state.players[ctx.controller].battleArea.find(
      (c) => c.def.cardType === "UNIT" && c.rested && hasTrait(c, group.trait, ctx.state),
    );
    return unit ? [unit.instanceId] : [];
  }
  if (group.kind === "enemyBase") {
    return (ctx.state.players[otherPlayer(ctx.controller)].baseSection ?? []).map((b) => b.instanceId);
  }
  if (group.kind === "firstRestedResourceOf") {
    const resource = ctx.state.players[resolvePlayerRef(group.player, ctx.controller)].resourceArea.find((r) => r.rested);
    return resource ? [resource.instanceId] : [];
  }
  if (group.kind === "firstNInTrash") {
    const owner = ctx.state.players[resolvePlayerRef(group.player ?? "controller", ctx.controller)];
    const eligible = owner.trash.filter((c) => matchesCardDefFilter(trashCardDef(ctx.state, c), group.filter)).map((c) => c.instanceId);
    // W9 — o jogador escolhe quais (CR 10-2-2-1 / Q194); sem escolha (bot, fluxo antigo), as N primeiras
    const chosen = (ctx.targets.trashExile ?? []).filter((id) => eligible.includes(id)).slice(0, group.count);
    return [...chosen, ...eligible.filter((id) => !chosen.includes(id))].slice(0, group.count);
  }
  const opponent = ctx.state.players[otherPlayer(ctx.controller)];
  const refId = group.maxLevelOf ? ctx.targets[group.maxLevelOf]?.[0] : undefined;
  if (group.maxLevelOf && !refId) return [];
  const maxLevel = refId ? (findCard(ctx.state, refId).def.level ?? 0) : group.maxLevel;
  return opponent.battleArea
    .filter((u) => u.def.cardType === "UNIT" && (maxLevel === undefined || (u.def.level ?? 0) <= maxLevel))
    .filter((u) => !group.excludeLinkUnits || !isLinkUnit(ctx.state, u))
    .filter((u) => !group.hasKeyword || hasKeyword(u, group.hasKeyword, ctx.state))
    .filter((u) => group.maxAp === undefined || effectiveAp(u, ctx.state) <= group.maxAp)
    .map((u) => u.instanceId);
}

/** Resolve pra exatamente 1 instanceId — usado por quem sabe que o alvo é sempre singular ("self", "pairedUnit", "instance", "named"). */
function resolveTarget(
  ref: Exclude<TargetRef, { kind: "group" } | { kind: "namedGroup" } | { kind: "pairedPilotOf" } | { kind: "selfPairedPilot" }>,
  ctx: EffectContext,
): string {
  switch (ref.kind) {
    case "self":
      return ctx.sourceInstanceId;
    case "pairedUnit": {
      const source = findCard(ctx.state, ctx.sourceInstanceId);
      if (source.def.cardType === "UNIT") return ctx.sourceInstanceId;
      if (source.pairedUnitId) return source.pairedUnitId;
      throw new Error("Alvo \"pairedUnit\": a fonte não é Unit e não tem Unit pareada");
    }
    case "instance":
      return ref.instanceId;
    case "named": {
      const group = ctx.targets[ref.name];
      if (!group || group.length === 0) {
        throw new Error(`Alvo nomeado "${ref.name}" não foi resolvido antes da execução do efeito`);
      }
      return group[0];
    }
  }
}

/** Resolve pra 0+ instanceIds — usado por toda primitiva que consome `TargetRef` (única fonte de verdade pra aplicar a mesma ação a um GRUPO inteiro de alvos, não só a 1). */
/** W7 — ids de um `TargetRef` no contexto (exportado pra quem despacha continuações, ex. `activateMainOf`) */
export function resolveCallTargetIds(ref: TargetRef, ctx: EffectContext): string[] {
  return resolveTargetIds(ref, ctx);
}

function resolveTargetIds(ref: TargetRef, ctx: EffectContext): string[] {
  if (ref.kind === "group") return resolveTargetGroup(ref.group, ctx);
  // Lote 4 — "namedGroup" consome TODO o array escolhido (0..max), nunca lança:
  // 0 escolhidos é uma escolha legal ("Choose 1 to 2 ..." com o jogador optando por menos).
  if (ref.kind === "namedGroup") return ctx.targets[ref.name] ?? [];
  if (ref.kind === "selfPairedPilot") {
    const pilotId = findCard(ctx.state, ctx.sourceInstanceId).pairedPilotId;
    return pilotId ? [pilotId] : [];
  }
  if (ref.kind === "pairedPilotOf") {
    const unitId = ctx.targets[ref.name]?.[0];
    const pilotId = unitId ? findCard(ctx.state, unitId).pairedPilotId : undefined;
    return pilotId ? [pilotId] : [];
  }
  return [resolveTarget(ref, ctx)];
}

/**
 * GD02-064 Gundam Leopard — "During your turn, while there are 7 or more cards in your
 * trash, this Unit can't receive effect damage from enemy Commands." Diferente da proteção
 * de dano de BATALHA (`combat.ts`) — esta é checada no PRÓPRIO `damageUnit`, único caminho de
 * dano de efeito no motor. A fonte do dano (`ctx.sourceInstanceId`) precisa existir e ser
 * INIMIGA do dono do alvo pra contar como "enemy Commands".
 */
/** W5 (C2) — origem do dano de um efeito, pra camada de dano */
function effectSource(ctx: EffectContext): DamageSource {
  return { kind: "effect", controller: ctx.controller, sourceId: ctx.sourceInstanceId };
}

function isProtectedFromEffectDamage(target: CardInstance, ctx: EffectContext): boolean {
  const prot = target.def.innateEffectDamageProtection;
  if (!prot) return false;
  if (!ctx.sourceInstanceId) return false;
  const source = findCard(ctx.state, ctx.sourceInstanceId);
  if (source.owner === target.owner) return false; // só protege de fonte INIMIGA
  if (source.def.cardType !== prot.fromCardType) return false;
  if (prot.duringYourTurnOnly && target.owner !== ctx.state.activePlayer) return false;
  if (prot.requiresTrashCountAtLeast !== undefined && ctx.state.players[target.owner].trash.length < prot.requiresTrashCountAtLeast) return false;
  return true;
}

export type PrimitiveCall =
  | { op: "draw"; player: PlayerRef; n: number }
  | { op: "discard"; player: PlayerRef; instanceIds: string[] }
  /** "discard N" onde a(s) carta(s) são escolha do jogador — lê `ctx.targets[name]`
   *  (mesmo padrão de alvo nomeado). Ex.: ST04-002 Strike Gundam "Draw 1. Then,
   *  discard 1." No-op se nada foi escolhido (o dispatcher pausa pra escolha).
   *  Lote 5 (docs/debates 2026-09-13) — GD01-023 "Discard 1 (Zeon)/(Neo Zeon)
   *  Unit card" (CUSTO, não ação): `filter?` restringe a escolha por CardDefFilter
   *  (ausente = qualquer carta da mão, comportamento de antes). Validado de novo
   *  em `compilePrimitive` (defesa em profundidade, mesmo padrão de `searchTrashToHand`). */
  | { op: "discardNamed"; player: PlayerRef; name: string; n: number; filter?: CardDefFilter }
  | { op: "damageShield"; player: PlayerRef; count: number }
  | { op: "destroy"; target: TargetRef }
  | { op: "moveZone"; target: TargetRef; toZone: Zone }
  | { op: "modifyStat"; target: TargetRef; stat: StatKey; amount: number; duration: Duration; amountFrom?: AmountFrom }
  | {
      op: "grantKeyword";
      target: TargetRef;
      keyword: string;
      duration: Duration;
      /** W13b — GD06-084 "gains the same number of <Breach 1> as the number of …": valor da keyword pela contagem (0 = nada) */
      valueFrom?: AmountFrom;
    }
  | { op: "rest"; target: TargetRef }
  | { op: "setActive"; target: TargetRef }
  | { op: "heal"; target: TargetRef; amount: number }
  /** dano direto numa Unit/Base (ex.: "Deal 1 damage to it") — destrói automaticamente se o dano acumulado bater o HP efetivo (Comprehensive Rules 5-5-2), igual à checagem já feita em combat.ts pro dano de batalha */
  | { op: "damageUnit"; target: TargetRef; amount: number; amountFrom?: AmountFrom }
  /**
   * GD02-011 Moebius — "Choose 1 enemy Base/enemy Shield this Unit is battling. Deal 6
   * damage to it." Alvo sempre vem de `targetScope: "battlingBaseOrShield"`, que só
   * inclui Base/Shield de verdade — o handler decide a REGRA pela zona atual do alvo
   * resolvido: Base acumula dano normal (igual `damageUnit`, `DAMAGE_UNIT`/`DAMAGE_BASE`
   * são o MESMO evento na prática — ver `events.ts`); Shield tem "1 HP" (Comprehensive
   * Rules — qualquer dano destrói inteiro, mesma regra de `shieldDamageEvents`/
   * `breachEvents`), então destrói direto, sem acumular/checar `effectiveHp`.
   */
  | { op: "damageBattlingBaseOrShield"; target: TargetRef; amount: number }
  /** custo de recurso genérico (docs/18, lacuna #4) — resta N Recursos active do controller (ou os instanceIds dados), EX Resource sai do jogo (mesma regra de deploy.ts/costs.ts). Ex.: ST02-006 Tallgeese "④", ST01-015 White Base "②". */
  | { op: "payResourceCost"; player: PlayerRef; n: number; resourceInstanceIds?: string[] }
  /** cria 1+ instância nova a partir de um CardDef (docs/18, lacuna #3 — "criar instância nova"). Ex.: ST02-002 Wing Gundam (Bird Mode) "Place 1 EX Resource". */
  | { op: "spawnToken"; def: CardDef; player: PlayerRef; zone: Zone; count?: number; rested?: boolean }
  /** variante de spawnToken que escolhe QUAL CardDef instanciar contando as próprias Units em campo (ex.: ST01-015 White Base — Gundam/Guncannon/Guntank token conforme 0/1/2+ Units já em jogo). `thresholds` é avaliado em ordem crescente de `maxUnits`; o 1º cuja contagem atual seja <= maxUnits vence. */
  | { op: "spawnTokenByOwnUnitCount"; player: PlayerRef; zone: Zone; thresholds: { maxUnits: number; def: CardDef }[] }
  /** W13b — GD06-021 "Choose 1 of your Unit tokens. Deploy 1 rested Unit token of the same kind." (token novo, sem dano/efeitos — Q498) */
  | { op: "spawnTokenCopy"; target: TargetRef; rested?: boolean }
  /** reordena 1 carta já revelada (via peekAndReorderDeck) de volta pro topo ou pro fundo do próprio deck, sem trocar de zona. Ex.: ST02-015 Saint Gabriel Institute. Com `target.kind: "named"` é interativo (camada de decisão, `deckReorder`). */
  /** W6 — `trash`: ST09-010/GD03-097 "look at the top 2 … return 1 to the top. Place the remaining card into your trash." */
  | { op: "moveWithinDeck"; target: TargetRef; position: "top" | "bottom" | "trash" }
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-003 "Choose 12 cards from your trash. Return
   * them to their owner's deck and shuffle it." Sem escolha real de QUAIS cartas quando a
   * lixeira tem mais de `count` (simplificação documentada, mesmo espírito do auto-alvo de
   * `CombatTrigger`): pega sempre as `count` primeiras da lixeira, determinístico. No-op se
   * a lixeira estiver vazia. O "if you do" da carta usa o predicate
   * `controllerTrashCountAtLeast:1` no `condition` (avaliado ANTES desta ação rodar).
   */
  | { op: "returnTrashToDeckAndShuffle"; player: PlayerRef; count: number }
  /**
   * "deploy 1 [A] or 1 [B] Unit token" — o jogador escolhe QUAL token invocar
   * (ex. ST04-012 Striker Pack 【Main】: Sword Strike ou Launcher Strike). A
   * escolha vem em `ctx.targets[key]` (0 ou 1 valor de `options[].value`),
   * resolvida pela camada de decisão (`enumChoice`). Sem escolha → `options[0]`
   * (default defensivo — a camada de decisão sempre força a escolha). */
  | { op: "spawnTokenChoice"; player: PlayerRef; zone: Zone; key: string; options: { value: string; label: string; def: CardDef }[]; /** W13a — GD06-109 "Deploy 1 rested …" */ rested?: boolean }
  /**
   * W7 (C9) — "choose 1 of the following effects and activate it: ■… ■…" (GD05-102/106). A escolha é ENUM
   * (`enumChoice`); o modo escolhido roda depois como gatilho próprio `Mode:<value>` da mesma carta
   * (`dispatchTrigger`), com alvo/escolhas próprios — o alvo de um modo só é pedido depois do modo.
   */
  | {
      op: "chooseMode";
      key: string;
      /** `decidedBy: "opponent"` (C10) — a continuação desse modo é decidida pelo oponente do controlador */
      options: { value: string; label: string; decidedBy?: "controller" | "opponent" }[];
    }
  /**
   * W7 (C9) — "If you do, choose …"/"Then, …" que depende de uma escolha anterior do MESMO efeito (descarte, carta
   * do trash): roda depois como gatilho `Then:<n>` da mesma carta, pedindo a própria escolha (uma fila só não carrega
   * descarte + alvo juntos — limitação E4). Fica dentro do `condition.then` quando o "if you do" depende de algo.
   */
  | {
      op: "thenTrigger";
      trigger: string;
      /**
       * W7 (C10) — "that enemy player may discard 1", "all enemy players each choose 1 of their Units": a escolha
       * da continuação é do OPONENTE. O efeito continua sendo do controlador (`controller`/`opponent` nas
       * primitivas resolvem pelo dono da carta); só a `PendingDecision` vai pro oponente.
       */
      decidedBy?: "controller" | "opponent";
      /**
       * W12 — ST12-013 "You and that player each choose 1 of your own Units": este passo só ESCOLHE o alvo (pede
       * `ctx.targets.target`), que segue pra continuação como `previousTarget`.
       */
      carry?: TargetRef;
    }
  /**
   * W7 — "Place 1 (rested) Resource" (GD01-025/107, GD05-106, EB01-021): CR 3-6-1, Resource sai do topo do
   * RESOURCE DECK (não é EX Resource, que sai do jogo ao pagar). Resource deck vazio: não acontece nada.
   */
  | { op: "placeResourceFromDeck"; player: PlayerRef; rested?: boolean }
  /**
   * W7 — "Activate 【Main】 on the card paired with this Unit" (GD05-035/044/069/076) e "you may activate its 【Main】"
   * (GD05-097, a Command descartada): roda o 【Main】 da carta (`card`) como continuação, sem pagar custo e sem
   * movê-la; conta como "ativou o 【Main】 de uma Command" (rulings Q376/Q397).
   */
  | { op: "activateMainOf"; card: TargetRef; /** W13a — GD06-066 "Activate 【Action】 on the card paired with this Unit" (padrão: Main) */ trigger?: "Main" | "Action" }
  /** W8 — GD05-017 "Begin a battle between this Unit and it and only perform the damage step" (CR 5-22-3) */
  | { op: "beginDamageOnlyBattle"; target: TargetRef; /** W12 — ST12-013: a Unit amiga escolhida (padrão: a fonte) */ attacker?: TargetRef }
  /** W8 — GD05-089 "you may deploy it as an (AP3･HP3) Unit instead. (Don't treat it as a Pilot.)" */
  | { op: "deployAsUnit"; target: TargetRef; ap: number; hp: number }
  /**
   * W7 — "Destroy the first N cards in that player's shield area" (GD05-107). A 1ª carta da área de escudo é a
   * Base, se houver (CR 13-1-2-2); depois os escudos do topo. Escudo destruído por efeito oferece o 【Burst】 ao
   * dono (CR 13-2-5-1) — `dispatchTrigger` abre a decisão.
   */
  | { op: "destroyFirstShieldAreaCards"; player: PlayerRef; count: number }
  /**
   * W7 — "deal N damage to the first card in your opponent's shield area" (GD05-033): Base (dano de efeito, pela
   * camada de dano) ou o escudo do topo (qualquer dano destrói o escudo). Sem Base nem escudo, nada.
   */
  | { op: "damageFirstShieldAreaCard"; player: PlayerRef; amount: number }
  /**
   * "Add N of your Shields to your hand" — o 【Deploy】 que TODA Base do jogo
   * tem (91/91 no dataset oficial, sem exceção; ver docs/18). Como shields
   * são face-down e o dono não vê a identidade (`viewState.ts`), a escolha de
   * "qual shield" não carrega informação nenhuma: usa `ctx.targets.shield` se
   * vier (permite a UI oferecer a escolha no futuro), senão pega os N
   * primeiros. **No-op se o jogador não tem shield — a Base ainda é
   * deployada normalmente** (o texto não é "may", mas "não dá pra fazer" =
   * pula).
   */
  | { op: "addShieldToHand"; player: PlayerRef; count: number }
  /** ST02-013 Peaceful Timbre — impede que shields recebam dano de Units inimigas até o level dado, durante esta batalha (docs/18, lacuna #7). Não-op fora de combate. */
  | { op: "preventShieldDamage"; maxAttackerLevel?: number; /** W13a — GD06-106 "enemy Units with 6 or less AP" */ maxAttackerAp?: number }
  /**
   * ST03-014 The Blue Giant 【Action】 — "Choose 1 friendly Unit. It can't receive
   * battle damage from enemy Units with 2 or less AP during this battle." Instala
   * `CombatState.unitDamageProtection` pra a Unit escolhida (`target` nomeado).
   * Não-op fora de combate. `maxAttackerAp` inclusivo.
   */
  /** GD02-105 Valedictorian — "can't receive battle damage from enemy Units during this battle" (SEM teto de AP/Level, protege de QUALQUER atacante). */
  | { op: "preventUnitBattleDamage"; target: TargetRef; maxAttackerAp?: number; maxAttackerLevel?: number; unconditional?: boolean }
  /**
   * ST04-011 Athrun Zala 【When Linked】 — "During this turn, this Unit may choose
   * an active enemy Unit that is Lv.5 or lower as its attack target." Instala
   * `CardInstance.attackTargetRelaxUntilTurn` na Unit alvo (normalmente
   * `{ kind: "pairedUnit" }` — "this Unit" no texto do Pilot), válido só no
   * turno atual. GD01-043/GD01-110 usam o mesmo relaxamento mas por AP, não
   * nível ("... com 4/6 ou menos AP") — `maxLevel`/`maxAp` são independentes,
   * quem autora passa só o que o texto oficial pede.
   */
  | {
      op: "grantAttackTargetRelax";
      target: TargetRef;
      maxLevel?: number;
      maxAp?: number;
      apAtMostSelf?: boolean;
      levelAtMostSelf?: boolean;
      unpairedOnly?: boolean;
      damagedOnly?: boolean;
      /** W11 — EB01-066 "an active enemy Unit with <Blocker>" */
      keyword?: string;
    }
  /** GD02-040 Gundam Ashtaron 【Deploy】 — ver `CardInstance.battleDamageImmunityUntilTurn`. */
  | { op: "grantBattleDamageImmunityUntilTurn"; target: TargetRef; maxAttackerHp: number }
  /**
   * W5 (C2) — GD04-093 "reduce the next damage it receives by 2", 113 "During this battle, reduce battle
   * damage it receives by 3", 119 "It can't receive effect damage from enemy Units during this turn".
   * Só dano de inimigo (ver `DamageReduction`).
   */
  | {
      op: "grantDamageModifier";
      target: TargetRef;
      amount?: number;
      /** W14b — GD07-102 "increase the next damage it receives by 1" */
      increase?: number;
      immune?: boolean;
      kind?: "battle" | "effect";
      scope: "next" | "turn" | "battle";
      enemyOnly?: boolean;
      sourceUnitOnly?: boolean;
      sourceMaxLevel?: number;
      /** W13b — GD06-093 "from an enemy Unit whose Lv. is equal to or lower than it" */
      sourceLevelAtMostTarget?: boolean;
    }
  /**
   * GD04-067 "Choose 1 Unit card with <keywords> from your trash. During this turn, this Unit gets AP+1 and all
   * <keywords> on that Unit card." Rulings: Q277 (pode ser o trash do OPONENTE), Q276 (só keywords IMPRESSAS),
   * CR 13-1-2-5 (valores somam). Escolha em `ctx.targets.trashSearch` (mesma UI de busca no trash).
   */
  | { op: "copyKeywordsFromTrashCard"; keywords: string[]; apBonus: number }
  /** GD04-101 "During this turn, friendly Units can't be destroyed by enemy effects." (ver PlayerState) */
  | { op: "protectFriendlyUnitsFromEnemyDestroyEffects" }
  /**
   * Auditoria A3 — ST07-013 "Change the attack target of the battling enemy Unit to it.": só com uma Unit
   * INIMIGA atacando agora (combate em andamento); o alvo antigo deixa de estar em batalha (CR 5-22-2).
   */
  | { op: "changeAttackTarget"; target: TargetRef }
  /** W5 (C5) — GD04-021 "pair that card from your trash with one of your Units": a carta (Command com 【Pilot】) vira Piloto */
  | { op: "pairCardFromTrashAsPilot"; card: TargetRef; unit: TargetRef }
  /**
   * W5 — "During this turn, when <X> destroys/deals battle damage …": arma o spec `specId` (gatilho
   * `Delayed:<evento>`, com `reaction`) até o fim do turno. `subject` = só eventos dessa carta (GD04-035/115);
   * sem `subject`, vale o `reaction.subject`/`subjectFilter` do lado do controlador (GD04-002).
   */
  | { op: "grantDelayedReaction"; specId: string; subject?: TargetRef; /** W12 — ST12-014 "during this battle" */ battleOnly?: boolean }
  /** W5 (C6) — GD04-110 "Deploy 1 EX Base." (a Base atual sai: token é removido, carta vai pro trash) */
  | { op: "deployExBase"; player: PlayerRef }
  /** W5 (C2) — GD04-087/095 "battle damage <from> would receive is dealt to <to> instead" */
  | { op: "redirectBattleDamage"; from: TargetRef; to: TargetRef; scope: "turn" | "battle" }
  /**
   * ST04-015 Archangel 【Activate･Main】 — "It can't attack during this turn."
   * Marca `CardInstance.cannotAttackUntilTurn = turno atual` na Unit alvo;
   * `declareAttack` barra enquanto for o mesmo turno.
   */
  | { op: "preventAttackThisTurn"; target: TargetRef }
  /** W12 — ST11-014 "Enemy Units can't choose it as their attack target this turn." */
  | { op: "preventBeingAttackTarget"; target: TargetRef }
  /**
   * ST08-009 Jegan Ground Type-A 【Deploy】 — "It won't be set as active during
   * the start phase of your opponent's next turn." Marca
   * `CardInstance.cannotActivateUntilTurn = state.turnNumber + 1` na Unit alvo
   * (Jegan sempre resolve isto no turno de quem o controla — "o próximo turno
   * do oponente" é sempre o turno seguinte); `computeStartPhaseEvents` barra
   * o `SET_ACTIVE` enquanto for o mesmo turno.
   */
  | { op: "preventActivationNextTurn"; target: TargetRef }
  /**
   * "Look at the top N cards of your deck. You may reveal 1 <filtro> card among
   * them and add it to your hand. Return the remaining cards randomly to the
   * bottom of your deck." — ST03-006 Char's Zaku Ⅱ 【Destroyed】 (docs/41,
   * primitiva nova). A carta revelada vem em `ctx.targets[revealName]` (0 ou 1
   * instanceId, escolhido antes pela camada de decisão — mesmo padrão de
   * `peekAndReorderDeck` + "named"); precisa estar no topo N e casar `filter`,
   * senão lança. Sem escolha (`optional`, jogador declina) → todas as N vão pro
   * fundo. Ordenação pro fundo segue a ordem do topo (mesma limitação de
   * `moveWithinDeck`; a aleatoriedade só esconde info de quem já olhou). */
  | {
      op: "lookAtTopFilterReveal";
      player: PlayerRef;
      count: number;
      filter: CardDefFilter;
      revealName?: string;
      /** W7 — GD05-052 "place the top 3 cards of your deck into your trash. Add 1 … you placed": o resto vai pro trash, não pro fundo */
      /** W11 — "keep": as não reveladas ficam onde estão (EB01-023/078 "return … to the top or bottom" vem na continuação) */
      restTo?: "bottom" | "trash" | "keep";
      /** W11 — EB01-067 "reveal 1 … and return it to the top of your deck" (padrão: mão) */
      /** W13b — GD06-042 "You may pair 1 (Biological CPU) Pilot card among them with this Unit" (sem custo, Q513) */
      revealTo?: "hand" | "top" | "pairWithSelf";
      /** W12 — ST13-011 "whose Lv. is equal to or lower than this Unit" (a Unit da fonte; num Piloto, a pareada) */
      maxLevelOfSelfUnit?: boolean;
      /** W14b — GD07-024 "You may reveal 1 to 2 … cards among them and add them to your hand" (padrão: 1) */
      maxReveal?: number;
    }
  /**
   * "You may deploy 1 <filtro> card from your hand." disparado por gatilho
   * (【When Paired】 de ST03-010 Full Frontal, docs/41) — deploy SEM pagar custo
   * de ação nem de recurso, mas validando que a carta escolhida
   * (`ctx.targets[deployName]`) está na mão, é Unit e casa `filter` (trait/level).
   * O limite de 6 Units NÃO bloqueia (igual a `deployCard`: excesso resolvido
   * depois por rules management). Sem escolha → no-op. */
  | { op: "deployFromHandTriggered"; player: PlayerRef; filter: CardDefFilter; deployName?: string }
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-045 "Look at the top 3 cards of your
   * deck. You may deploy 1 <filtro> Unit card among them. Return the remaining
   * cards randomly to the bottom of your deck." Mesmo padrão de `lookAtTopFilterReveal`
   * (topo N, filtro, escolha em `ctx.targets[deployName]`, resto pro fundo em ordem
   * fixa — mesma aproximação de "aleatório" já documentada ali), só que o destino
   * da carta escolhida é `battleArea` direto (deploy), não a mão.
   */
  | { op: "deployFromTopFilterReveal"; player: PlayerRef; count: number; filter: CardDefFilter; deployName?: string }
  /**
   * Lote 5 — GD01-067 "Choose 1 <filtro> card from your trash. Add it to your
   * hand." Busca na LIXEIRA (zona sempre visível, sem "topo N" — todo o trash é
   * elegível) — diferente de `lookAtTopFilterReveal` (deck, só topo N) e de
   * `deployFromHandTriggered` (mão, destino é campo). Escolha em `ctx.targets[name]`
   * (0 ou 1 instanceId); sem escolha = no-op (nada sai da lixeira).
   */
  | { op: "searchTrashToHand"; player: PlayerRef; filter: CardDefFilter; name?: string }
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-023 "choose 1 (Newtype) Pilot card that
   * is Lv.3 or lower from your trash. Pair it with this Unit." Mesmo padrão de
   * `searchTrashToHand` (busca em ZONA INTEIRA, filtro, escolha em `ctx.targets[name]`,
   * padrão `"trashSearch"`), mas o destino é PAREAR com a fonte do efeito
   * (`ctx.sourceInstanceId`), não a mão — a carta escolhida precisa ser um Pilot
   * (`filter` garante isso, ex. `{cardType:"PILOT", ...}`).
   */
  | { op: "pairFromTrashSearch"; player: PlayerRef; filter: CardDefFilter; name?: string }
  /** GD02-071 Gundam Mk-II (AEUG) — "you may pair 1 (AEUG) Pilot card from your hand with this Unit." Mesmo padrão de `pairFromTrashSearch`, zona HAND em vez de trash. Escolha resolvida pela camada `handChoice` (`ctx.targets.deploy`), mesmo mecanismo de `deployFromHandTriggered` — não `trashSearch`, apesar do nome parecido com `pairFromTrashSearch`. */
  | { op: "pairFromHandSearch"; player: PlayerRef; filter: CardDefFilter; name?: string }
  /**
   * GD02-096 Desil Galette / GD02-110 Awakened Power — "Choose 1 <filtro> Unit card
   * from your trash. Pay its cost to deploy it." Diferente de `deployFromHandTriggered`/
   * `deployFromTopFilterReveal` (deploy SEM pagar custo, gatilho automático): aqui o
   * custo é o `CardDef.cost` da carta ESCOLHIDA (variável, só conhecido depois da
   * escolha) — resta os N primeiros Recursos active do controller (mesmo fallback
   * determinístico de `payResourceCostEvents`/`deployCard` sem `resourceInstanceIds`
   * explícito). NÃO checa o nível do jogador (`canPayLevel`) — é um efeito de carta
   * ("pay its cost to deploy it"), não a jogada normal da Main Phase (Comprehensive
   * Rules 7 só amarra o requisito de nível à ação de jogar da mão). NÃO encadeia o
   * 【Deploy】 da carta recém-deployada (mesma simplificação já aceita por
   * `deployFromHandTriggered`/`deployFromTopFilterReveal` — nenhuma delas dispara
   * automaticamente). Zona é TRASH (busca em zona inteira, não "topo N") — reusa o
   * MESMO shape `trashSearch` de `searchTrashToHand`/`pairFromTrashSearch` na camada
   * de decisão; escolha em `ctx.targets[deployName ?? "trashSearch"]`.
   */
  /** W6 — `free`: ST09-001 "Choose 1 Unit card … from your trash. Deploy it." (sem pagar o custo) */
  | { op: "deployFromTrashPayingCost"; player: PlayerRef; filter: CardDefFilter; deployName?: string; free?: boolean; rested?: boolean }
  /**
   * Lote 5 — GD01-039 "Look at the top card of your deck. Return it to the top
   * or bottom of your deck." Ao contrário de `moveWithinDeck` (posição FIXA,
   * decidida por quem autora), aqui a POSIÇÃO em si é a escolha do jogador —
   * reaproveita o mesmo mecanismo de `spawnTokenChoice` (escolha enum, `enumChoice`
   * na camada de decisão), só que as opções são sempre "top"/"bottom" fixas (não
   * precisa de `CardDef` por opção). Sempre atua sobre o TOPO do deck agora (só
   * 1 carta — sem ambiguidade de qual).
   */
  | {
      op: "moveTopCardToChosenPosition";
      player: PlayerRef;
      optionsKey: string;
      /** W4 — GD04-026 "Return it to the top of your deck or place it into your trash." (padrão: topo/fundo) */
      positions?: Array<"top" | "bottom" | "trash">;
    }
  /**
   * "【Burst】Deploy this card." — coloca a PRÓPRIA carta (BASE → baseSection,
   * UNIT → battleArea) em campo, aplicando a regra de 1 Base (a Base atual vai
   * pro trash, ou pro exílio se for token). Depois disso o `dispatcher.ts`
   * ENCADEIA o 【Deploy】 da carta (Add 1 Shield / token / dano). Sem esta
   * primitiva o Burst usava `moveZone self → baseSection`, que não trocava a
   * Base nem disparava o 【Deploy】 (docs/47 Classe B). */
  | { op: "deployThisCard" }
  /** ST07-001 Gundam Exia — "Place the top N cards of your deck into your trash. If you place a <trait> card with this effect, draw 1." */
  | { op: "millToTrash"; player: PlayerRef; count: number; drawIfTraitMilled?: string };

/**
 * Filtro sobre um `CardDef` — usado pelas primitivas que escolhem carta por
 * característica (não por instância já em campo). `anyTrait` casa se o def tem
 * QUALQUER um dos traits (traits do dataset vêm como "Zeon", "Neo Zeon"; o
 * texto oficial usa "(Zeon)/(Neo Zeon)" — normalize os parênteses ao montar o
 * spec). `maxLevel`/`minLevel` inclusivos.
 */
export interface CardDefFilter {
  cardType?: CardDef["cardType"];
  /** Lote 2 (docs/debates 2026-09-13) — GD01-109 "Unit card/Pilot card" (2 tipos possíveis, OR). Mutuamente exclusivo com `cardType` na prática (cartas reais só usam 1 dos 2), mas ambos coexistem sem conflito se algum dia precisar. */
  anyCardType?: CardDef["cardType"][];
  anyTrait?: string[];
  maxLevel?: number;
  minLevel?: number;
  /** GD02-112 Momentary Respite — "1 purple Pilot card from your trash". Cor IMPRESSA da carta, não trait. */
  color?: CardDef["color"];
  /** GD02-088 — "1 card with \"AGE Device\" in its card name" (nome impresso em inglês contém o trecho). */
  nameContains?: string;
  /** GD02-088 — "1 green (EF) Unit card/1 card with \"AGE Device\"…": casa se QUALQUER um dos filtros casar (além dos campos acima). */
  anyOf?: CardDefFilter[];
  /** W4 — GD04-094 "1 purple Unit card with <Suppression>" (keyword impressa da carta) */
  hasKeyword?: string;
  /** W6 — ST09-002 "without \"Force Impulse Gundam\" in its card name" */
  notNameContains?: string;
}

/** W5 — o custo descansa a Unit escolhida no 2º alvo (GD04-006/122/125 "Rest 1 of your … Units:") */
export function costRestsSecondaryTarget(spec: EffectSpec): boolean {
  const name = spec.secondaryTarget?.name;
  // W12 — ST13-010 "Destroy 1 friendly Unit token:" é custo do mesmo jeito que "Rest 1 friendly Unit:"
  return (
    !!name &&
    (spec.cost ?? []).some(
      (c) => (c.op === "rest" || c.op === "destroy") && (c.target.kind === "named" || c.target.kind === "namedGroup") && c.target.name === name,
    )
  );
}

/** W5 — custo "Rest 1 of your … Units" sem nenhuma Unit elegível */
export function costTargetShortfall(
  state: GameState,
  spec: EffectSpec,
  controller: PlayerId,
  resolveFilter?: TargetFilterResolver,
  sourceInstanceId?: string,
): boolean {
  if (!costRestsSecondaryTarget(spec) || !spec.secondaryTarget) return false;
  const st = spec.secondaryTarget;
  const legal = computeLegalTargets(state, { targetScope: st.targetScope, targetFilter: st.targetFilter }, controller, resolveFilter, sourceInstanceId);
  const available = st.uniqueNames ? new Set(legal.map((id) => findCard(state, id).def.nameEn)).size : legal.length;
  return available < (st.count ?? 1);
}

/**
 * W9 — "exile N … cards from your trash" com mais de N elegíveis: o jogador escolhe quais (antes era sempre as N
 * primeiras — aproximação geral). Olha custo + chamadas ativas; `undefined` = não há escolha a fazer.
 */
export function trashExileChoice(
  state: GameState,
  spec: EffectSpec,
  controller: PlayerId,
  activeCalls?: PrimitiveCall[],
): { legalTrashIds: string[]; count: number } | undefined {
  const calls = [...(spec.cost ?? []), ...(activeCalls ?? [...(spec.actions ?? []), ...(spec.condition?.then ?? [])])];
  for (const c of calls) {
    if (c.op !== "moveZone" || c.toZone !== "exile" || c.target.kind !== "group" || c.target.group.kind !== "firstNInTrash") continue;
    const group = c.target.group;
    const legalTrashIds = state.players[resolvePlayerRef(group.player ?? "controller", controller)].trash
      .filter((card) => matchesCardDefFilter(trashCardDef(state, card), group.filter))
      .map((card) => card.instanceId);
    if (legalTrashIds.length > group.count) return { legalTrashIds, count: group.count };
  }
  return undefined;
}

/**
 * "Choose N … cards from your trash. Exile them. If you do, choose …" (ST13-015) / "Exile N … from your trash：…": o
 * exílio do CUSTO tem escolha a fazer (mais elegíveis que o necessário). Nesse caso a jogada escolhe as cartas primeiro
 * e o alvo do efeito só depois de pagar — o menu não pré-escolhe alvo.
 */
export function exileCostChoiceFirst(state: GameState, spec: EffectSpec, controller: PlayerId): boolean {
  return (spec.cost ?? []).length > 0 && Boolean(trashExileChoice(state, spec, controller, []));
}

/** W2c (C3) — custo "exile N <filtro> cards from your trash" (moveZone → exile de `firstNInTrash`) sem cartas suficientes. */
export function exileCostShortfall(state: GameState, spec: EffectSpec, controller: PlayerId): boolean {
  return (spec.cost ?? []).some((c) => {
    if (c.op !== "moveZone" || c.toZone !== "exile" || c.target.kind !== "group" || c.target.group.kind !== "firstNInTrash") return false;
    const group = c.target.group;
    return state.players[controller].trash.filter((card) => matchesCardDefFilter(trashCardDef(state, card), group.filter)).length < group.count;
  });
}

/**
 * BUG-BM8YZN — Command com custo de exilar do trash sem cartas suficientes (ST13-015 com < 3 Units) não pode ser jogada:
 * o custo tem de ser pago por inteiro (Q121 da GD01-003, "You cannot activate it if you cannot choose 12 cards").
 */
export function commandCostUnpayable(state: GameState, controller: PlayerId, cardCode: string, trigger: string, allSpecs: EffectSpec[]): boolean {
  return allSpecs.some((s) => s.cardCode === cardCode && s.trigger === trigger && exileCostShortfall(state, s, controller));
}

/** Q538 — "Choose 1 X. Then, …" separado em dois specs: sem alvo para o primeiro, a Command não pode ser jogada. */
export function commandMissingRequiredTarget(
  state: GameState,
  controller: PlayerId,
  cardCode: string,
  trigger: string,
  allSpecs: EffectSpec[],
  targetFilterResolver?: TargetFilterResolver,
  sourceInstanceId?: string,
): boolean {
  return allSpecs.some(
    (s) => s.cardCode === cardCode && s.trigger === trigger && s.targetRequiredToPlay && computeLegalTargets(state, s, controller, targetFilterResolver, sourceInstanceId).length === 0,
  );
}

/** W12 — filtro do `lookAtTopFilterReveal` com o Lv. máximo dinâmico ("equal to or lower than this Unit", ST13-011) */
export function revealFilter(
  call: Extract<PrimitiveCall, { op: "lookAtTopFilterReveal" }>,
  state: GameState,
  sourceInstanceId: string,
): CardDefFilter {
  if (!call.maxLevelOfSelfUnit) return call.filter;
  const source = findCard(state, sourceInstanceId);
  const unit = source.def.cardType === "UNIT" ? source : source.pairedUnitId ? findCard(state, source.pairedUnitId) : undefined;
  return { ...call.filter, maxLevel: unit?.def.level ?? -1 };
}

export function matchesCardDefFilter(def: CardDef, filter: CardDefFilter): boolean {
  if (filter.nameContains && !def.nameEn.includes(filter.nameContains)) return false;
  if (filter.notNameContains && def.nameEn.includes(filter.notNameContains)) return false;
  if (filter.anyOf && filter.anyOf.length > 0 && !filter.anyOf.some((f) => matchesCardDefFilter(def, f))) return false;
  if (filter.cardType && def.cardType !== filter.cardType) return false;
  if (filter.anyCardType && filter.anyCardType.length > 0 && !filter.anyCardType.includes(def.cardType)) return false;
  if (filter.color && def.color !== filter.color) return false;
  if (filter.hasKeyword && !(def.effectKeywords ?? []).includes(filter.hasKeyword)) return false;
  if (filter.anyTrait && filter.anyTrait.length > 0) {
    const traits = def.traits ?? [];
    if (!filter.anyTrait.some((t) => traits.includes(t))) return false;
  }
  if (filter.maxLevel !== undefined && (def.level ?? 0) > filter.maxLevel) return false;
  if (filter.minLevel !== undefined && (def.level ?? 0) < filter.minLevel) return false;
  return true;
}

export interface EffectContext {
  state: GameState;
  controller: PlayerId;
  sourceInstanceId: string;
  turnNumber: number;
  /** grupos de alvo já resolvidos (por seletor externo) antes de rodar o efeito */
  targets: Record<string, string[]>;
  /**
   * Recursos escolhidos pelo jogador pra pagar `payResourceCost` de uma
   * habilidade ativada (`activateAbility`) — evita o motor pegar os N primeiros
   * active (que inclui o EX Resource, sempre no índice 0). `undefined` =
   * comportamento antigo (auto-pick). O `resourceInstanceIds` da própria
   * primitiva (raro) ainda tem prioridade.
   */
  costResourceIds?: string[];
}

/**
 * Traduz uma única primitiva em 0+ GameEvent. Não muta nada — só lê
 * `ctx.state` pra resolver referência (ex.: saber quem é dono de uma
 * instância) e devolve eventos, que quem chama aplica com `applyEvents`.
 */
export function compilePrimitive(call: PrimitiveCall, ctx: EffectContext): GameEvent[] {
  switch (call.op) {
    case "draw": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const events: GameEvent[] = [];
      const deck = ctx.state.players[player].deck;
      for (let i = 0; i < call.n && i < deck.length; i++) {
        events.push({ type: "DRAW_CARD", player, from: "deck", instanceId: deck[i]?.instanceId ?? null });
      }
      return events;
    }
    case "discard": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      return [{ type: "DISCARD_TO_HAND_LIMIT", player, instanceIds: call.instanceIds }];
    }
    case "discardNamed": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = (ctx.targets[call.name] ?? []).slice(0, call.n);
      if (chosen.length === 0) return [];
      if (call.filter) {
        for (const id of chosen) {
          const card = findCard(ctx.state, id);
          if (!matchesCardDefFilter(card.def, call.filter)) {
            throw new Error(`discardNamed: "${card.def.code}" não casa o filtro do custo`);
          }
        }
      }
      // W7 (C10) — "They discard 1": descarte do oponente por efeito do controlador fica registrado no turno
      return [
        {
          type: "DISCARD_TO_HAND_LIMIT",
          player,
          instanceIds: chosen,
          ...(player !== ctx.controller ? { byEnemyEffectTurn: ctx.turnNumber } : {}),
        },
      ];
    }
    case "damageShield": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      // W12 — ST11-006: escudo "tem 1 HP": dano de efeito inimigo reduzido a 0 não derruba
      if (player !== ctx.controller && shieldAreaEffectReduction(ctx.state, player) >= 1) return [];
      return [{ type: "DAMAGE_SHIELD", player, count: call.count }];
    }
    case "destroy": {
      const events: GameEvent[] = [];
      for (const instanceId of resolveTargetIds(call.target, ctx)) {
        // GD04-101 (ruling Q287): Unit amiga protegida não é destruída por efeito INIMIGO que destrói
        const victim = findCard(ctx.state, instanceId);
        const victimSide = ctx.state.players[victim.owner];
        if (victim.owner !== ctx.controller && victim.def.cardType === "UNIT" && victimSide.indestructibleByEnemyEffectsTurn === ctx.turnNumber) continue;
        events.push({ type: "DESTROY_CARD", instanceId });
        events.push(...pairedPilotFollowEvents(findCard(ctx.state, instanceId)));
      }
      return events;
    }
    case "moveZone": {
      return resolveTargetIds(call.target, ctx).map((instanceId): GameEvent => ({ type: "MOVE_CARD", instanceId, toZone: call.toZone }));
    }
    case "modifyStat": {
      const events: GameEvent[] = [];
      const amount = resolveAmount(call, ctx);
      if (call.amountFrom && amount === 0) return events;
      for (const instanceId of resolveTargetIds(call.target, ctx)) {
        events.push({
          type: "MODIFY_STAT",
          instanceId,
          modifier: { stat: call.stat, amount, duration: call.duration, appliedOnTurn: ctx.turnNumber, appliedBy: ctx.controller },
        });
        // GD02-009 Calamity Gundam — "when this Unit's AP is reduced by an enemy effect,
        // choose 1 rested enemy Unit. Deal 2 damage to it." Sem sistema de escolha REAL
        // pra reação (não passa pelo dispatcher normal) — auto-mira a 1ª Unit inimiga
        // rested legal, mesma simplificação documentada já usada em combatTriggers antigos.
        const target = findCard(ctx.state, instanceId);
        const reaction = call.stat === "ap" && amount < 0 ? target.def.onApReducedByEnemy : undefined;
        if (reaction && target.owner !== ctx.controller) {
          const usageMarker = "onApReducedByEnemy";
          if (!reaction.oncePerTurn || !target.usedKeywordsThisTurn.includes(usageMarker)) {
            if (reaction.oncePerTurn) events.push({ type: "MARK_KEYWORD_USED", instanceId, keyword: usageMarker });
            const enemyUnit = ctx.state.players[target.owner === "A" ? "B" : "A"].battleArea.find((c) => c.def.cardType === "UNIT" && c.rested);
            if (enemyUnit) events.push({ type: "DAMAGE_UNIT", instanceId: enemyUnit.instanceId, amount: reaction.reactDamage });
          }
        }
      }
      return events;
    }
    case "grantKeyword": {
      if (call.valueFrom) {
        const value = resolveAmount({ amount: 1, amountFrom: call.valueFrom }, ctx);
        if (value <= 0) return [];
        return resolveTargetIds(call.target, ctx).map(
          (instanceId): GameEvent => ({
            type: "GRANT_KEYWORD",
            instanceId,
            grant: { keyword: `${call.keyword} ${value}`, duration: call.duration, appliedOnTurn: ctx.turnNumber },
          }),
        );
      }
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({
          type: "GRANT_KEYWORD",
          instanceId,
          grant: { keyword: call.keyword, duration: call.duration, appliedOnTurn: ctx.turnNumber },
        }),
      );
    }
    case "rest": {
      return resolveTargetIds(call.target, ctx).map((instanceId): GameEvent => ({ type: "REST_CARD", instanceId }));
    }
    case "setActive": {
      // W13b — GD06-037 "Enemy Units can't be set as active by enemy effects": Unit do controlador do efeito, com uma
      // Reginlaze Julia (pareada) do lado do oponente dele
      const blocked = (id: string) => {
        const card = findCard(ctx.state, id);
        if (card.def.cardType !== "UNIT" || card.zone !== "battleArea" || card.owner !== ctx.controller) return false;
        return ctx.state.players[otherPlayer(ctx.controller)].battleArea.some(
          (c) => !!c.def.preventsEnemySelfSetActive && (c.def.preventsEnemySelfSetActive.condition !== "duringPair" || !!c.pairedPilotId),
        );
      };
      const ids = resolveTargetIds(call.target, ctx).filter((id) => !blocked(id));
      const events: GameEvent[] = ids.map((instanceId): GameEvent => ({ type: "SET_ACTIVE", instanceId }));
      // W12 — ST14-015 "if you have not set one of your Resources as active with an effect this turn"
      for (const id of ids) {
        const card = findCard(ctx.state, id);
        if (card.zone === "resourceArea" && card.rested) events.push({ type: "MARK_RESOURCE_SET_ACTIVE_BY_EFFECT", player: card.owner, turn: ctx.turnNumber });
      }
      return events;
    }
    case "heal": {
      const events: GameEvent[] = [];
      for (const instanceId of resolveTargetIds(call.target, ctx)) {
        events.push({ type: "HEAL_UNIT", instanceId, amount: call.amount });
        events.push(...selfHealReactionEvents(findCard(ctx.state, instanceId), ctx.state));
      }
      return events;
    }
    case "grantDamageModifier": {
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({
          type: "GRANT_DAMAGE_MODIFIER",
          instanceId,
          modifier: {
            amount: call.amount,
            ...(call.increase ? { increase: call.increase } : {}),
            immune: call.immune,
            kind: call.kind,
            scope: call.scope,
            enemyOnly: call.enemyOnly,
            sourceUnitOnly: call.sourceUnitOnly,
            sourceMaxLevel: call.sourceMaxLevel,
            sourceLevelAtMostTarget: call.sourceLevelAtMostTarget,
            turn: ctx.turnNumber,
          },
        }),
      );
    }
    case "copyKeywordsFromTrashCard": {
      const chosen = ctx.targets.trashSearch?.[0];
      if (!chosen) return [];
      const card = [...ctx.state.players.A.trash, ...ctx.state.players.B.trash].find((c) => c.instanceId === chosen);
      if (!card || card.def.cardType !== "UNIT") throw new Error(`copyKeywordsFromTrashCard: "${chosen}" não é Unit em nenhum trash`);
      const self = ctx.sourceInstanceId;
      const events: GameEvent[] = [
        { type: "MODIFY_STAT", instanceId: self, modifier: { stat: "ap", amount: call.apBonus, duration: "endOfTurn", appliedOnTurn: ctx.turnNumber, appliedBy: ctx.controller } },
      ];
      for (const keyword of call.keywords) {
        if (!(card.def.effectKeywords ?? []).includes(keyword)) continue;
        // com valor (<Breach 3>) leva o valor impresso; `keywordValue` soma com o que a Unit já tem
        const tag = (card.def.keywordTags ?? []).find((t) => t === keyword || t.startsWith(`${keyword} `)) ?? keyword;
        events.push({ type: "GRANT_KEYWORD", instanceId: self, grant: { keyword: tag, duration: "endOfTurn", appliedOnTurn: ctx.turnNumber } });
      }
      return events;
    }
    case "protectFriendlyUnitsFromEnemyDestroyEffects": {
      return [{ type: "SET_INDESTRUCTIBLE_BY_ENEMY_EFFECTS", player: ctx.controller, turn: ctx.turnNumber }];
    }
    case "changeAttackTarget": {
      const combat = ctx.state.combat;
      const [unitId] = resolveTargetIds(call.target, ctx);
      if (!combat || !unitId || combat.attackingPlayer === ctx.controller) return [];
      return [{ type: "ATTACK_TARGET_CHANGED", unitId }];
    }
    case "pairCardFromTrashAsPilot": {
      const [cardId] = resolveTargetIds(call.card, ctx);
      const [unitId] = resolveTargetIds(call.unit, ctx);
      if (!cardId || !unitId) return [];
      const card = findCard(ctx.state, cardId);
      const unit = findCard(ctx.state, unitId);
      if (card.zone !== "trash" || !card.def.pilotMode || unit.zone !== "battleArea" || unit.pairedPilotId) return [];
      return [
        { type: "MOVE_CARD", instanceId: cardId, toZone: "battleArea" },
        { type: "PAIR_CARDS", pilotId: cardId, unitId, asPilotMode: card.def.cardType === "COMMAND" },
      ];
    }
    case "grantDelayedReaction": {
      // W7 — `subject` em grupo ("Choose 1 to 2 of your Units", GD05-002): um gatilho atrasado por Unit escolhida
      const subjectIds: Array<string | undefined> = call.subject ? resolveTargetIds(call.subject, ctx) : [undefined];
      return subjectIds.map(
        (subjectId): GameEvent => ({
          type: "ADD_DELAYED_REACTION",
          player: ctx.controller,
          entry: { specId: call.specId, sourceId: ctx.sourceInstanceId, subjectId, turn: ctx.turnNumber, ...(call.battleOnly ? { battleOnly: true } : {}) },
        }),
      );
    }
    case "deployExBase": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const existing = ctx.state.players[player].baseSection[0];
      const events: GameEvent[] = [];
      if (existing) {
        events.push(
          existing.def.isToken
            ? { type: "REMOVE_CARD_FROM_GAME", instanceId: existing.instanceId }
            : { type: "MOVE_CARD", instanceId: existing.instanceId, toZone: "trash" },
        );
      }
      events.push({ type: "SPAWN_TOKEN", player, def: EX_BASE_TOKEN, zone: "baseSection" });
      return events;
    }
    case "redirectBattleDamage": {
      const [fromId] = resolveTargetIds(call.from, ctx);
      const [toId] = resolveTargetIds(call.to, ctx);
      if (!fromId || !toId || fromId === toId) return [];
      return [{ type: "SET_BATTLE_DAMAGE_REDIRECT", instanceId: fromId, redirect: { toId, scope: call.scope, turn: ctx.turnNumber } }];
    }
    case "damageUnit": {
      const events: GameEvent[] = [];
      const amount = resolveAmount(call, ctx);
      if (amount <= 0) return events;
      for (const instanceId of resolveTargetIds(call.target, ctx)) {
        const card = findCard(ctx.state, instanceId);
        if (isProtectedFromEffectDamage(card, ctx)) continue;
        // W5 (C2) — redução/imunidade (`engine/damageLayer.ts`); o evento sai mesmo zerado pra consumir 1×/turno
        const hit = incomingDamage(ctx.state, card, amount, effectSource(ctx));
        events.push({ type: "DAMAGE_UNIT", instanceId, amount: hit.amount, consume: hit.consume });
        if (hit.amount <= 0) continue;
        // GD02-010 Raider Gundam — "when this Unit receives enemy effect damage, draw 1."
        if (card.def.onEffectDamageReceived && card.owner !== ctx.controller) {
          const usageMarker = "onEffectDamageReceived";
          if (!card.def.onEffectDamageReceived.oncePerTurn || !card.usedKeywordsThisTurn.includes(usageMarker)) {
            if (card.def.onEffectDamageReceived.oncePerTurn) events.push({ type: "MARK_KEYWORD_USED", instanceId, keyword: usageMarker });
            events.push({ type: "DRAW_CARD", player: card.owner, from: "deck", instanceId: ctx.state.players[card.owner].deck[0]?.instanceId ?? null });
          }
        }
        if (card.damage + hit.amount >= effectiveHp(card, ctx.state)) {
          events.push({ type: "DESTROY_CARD", instanceId });
          events.push(...pairedPilotFollowEvents(card));
        }
      }
      return events;
    }
    case "damageBattlingBaseOrShield": {
      const events: GameEvent[] = [];
      for (const instanceId of resolveTargetIds(call.target, ctx)) {
        const card = findCard(ctx.state, instanceId);
        if (card.zone === "shields") {
          // Shield "tem 1 HP" (Comprehensive Rules) — qualquer dano destrói inteiro,
          // não acumula (mesma regra de shieldDamageEvents/breachEvents em combat.ts).
          events.push({ type: "DESTROY_CARD", instanceId });
          continue;
        }
        // Base — dano acumulado normal, mesma fórmula/proteções de "damageUnit".
        if (isProtectedFromEffectDamage(card, ctx)) continue;
        const hit = incomingDamage(ctx.state, card, call.amount, effectSource(ctx));
        events.push({ type: "DAMAGE_UNIT", instanceId, amount: hit.amount, consume: hit.consume });
        if (hit.amount > 0 && card.damage + hit.amount >= effectiveHp(card, ctx.state)) {
          events.push({ type: "DESTROY_CARD", instanceId });
        }
      }
      return events;
    }
    case "payResourceCost": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      return payResourceCostEvents(ctx.state, player, call.n, call.resourceInstanceIds ?? ctx.costResourceIds);
    }
    case "spawnToken": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      // W8 — FAQ GD05-018 Q351: no máximo 5 EX Resources em jogo; o que passar disso não é colocado
      const exInPlay = ctx.state.players[player].resourceArea.filter((r) => r.def.code === TOKEN_EX_RESOURCE_CODE).length;
      const count = call.def.code === TOKEN_EX_RESOURCE_CODE ? Math.min(call.count ?? 1, Math.max(0, MAX_EX_RESOURCES - exInPlay)) : (call.count ?? 1);
      const events: GameEvent[] = Array.from(
        { length: count },
        (): GameEvent => ({ type: "SPAWN_TOKEN", player, def: call.def, zone: call.zone, rested: call.rested }),
      );
      // GD02-022 G-Exes — "when you place an EX Resource, choose 1 of your (AGE System)
      // Units. It gains <Breach 2> during this turn."
      if (call.def.code === TOKEN_EX_RESOURCE_CODE) {
        for (const listener of ctx.state.players[player].battleArea) {
          const reaction = listener.def.onExResourcePlaced;
          if (!reaction) continue;
          const usageMarker = "onExResourcePlaced";
          if (reaction.oncePerTurn && listener.usedKeywordsThisTurn.includes(usageMarker)) continue;
          const target = ctx.state.players[player].battleArea.find(
            (c) => c.def.cardType === "UNIT" && (!reaction.requiresTargetTrait || hasTrait(c, reaction.requiresTargetTrait, ctx.state)),
          );
          if (!target) continue;
          if (reaction.oncePerTurn) events.push({ type: "MARK_KEYWORD_USED", instanceId: listener.instanceId, keyword: usageMarker });
          events.push({
            type: "GRANT_KEYWORD",
            instanceId: target.instanceId,
            grant: { keyword: reaction.grantKeyword, duration: "endOfTurn", appliedOnTurn: ctx.turnNumber },
          });
        }
      }
      return events;
    }
    case "spawnTokenCopy": {
      return resolveTargetIds(call.target, ctx).flatMap((id): GameEvent[] => {
        const token = findCard(ctx.state, id);
        if (!token.def.isToken || token.zone !== "battleArea") return [];
        return [{ type: "SPAWN_TOKEN", player: ctx.controller, def: token.def, zone: "battleArea", rested: call.rested }];
      });
    }
    case "spawnTokenByOwnUnitCount": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const unitCount = ctx.state.players[player].battleArea.filter((c) => c.def.cardType === "UNIT").length;
      const sorted = [...call.thresholds].sort((a, b) => a.maxUnits - b.maxUnits);
      const match = sorted.find((t) => unitCount <= t.maxUnits);
      if (!match) return [];
      return [{ type: "SPAWN_TOKEN", player, def: match.def, zone: call.zone }];
    }
    case "moveWithinDeck": {
      // Reordenar o topo do deck é uma decisão de quem controla (ver
      // `peekAndReorderDeck`): se ninguém decidiu (`ctx.targets` sem a entrada
      // nomeada — ex. Burst→Base Deploy, que não passa pela camada de decisão),
      // é no-op, o deck fica como está — resultado legal, não erro.
      if (call.target.kind === "named" && !ctx.targets[call.target.name]?.length) return [];
      const position = call.position;
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent =>
          position === "trash" ? { type: "MOVE_CARD", instanceId, toZone: "trash" } : { type: "MOVE_WITHIN_DECK", instanceId, position },
      );
    }
    // W7 (C9) — a escolha em si não muda o estado; o modo escolhido é despachado pelo `dispatchTrigger`
    case "chooseMode":
    case "thenTrigger":
    case "activateMainOf":
      return [];
    case "deployAsUnit": {
      return resolveTargetIds(call.target, ctx).map((instanceId): GameEvent => ({ type: "DEPLOY_AS_UNIT", instanceId, ap: call.ap, hp: call.hp }));
    }
    case "beginDamageOnlyBattle": {
      const [targetId] = resolveTargetIds(call.target, ctx);
      const attackerId = call.attacker ? resolveTargetIds(call.attacker, ctx)[0] : ctx.sourceInstanceId;
      if (!attackerId) return [];
      const attacker = findCard(ctx.state, attackerId);
      if (!targetId || ctx.state.combat || attacker.zone !== "battleArea" || attacker.def.cardType !== "UNIT") return [];
      const target = findCard(ctx.state, targetId);
      if (target.zone !== "battleArea" || target.owner === attacker.owner) return [];
      return [{ type: "BEGIN_DAMAGE_ONLY_BATTLE", attackerId: attacker.instanceId, attackingPlayer: attacker.owner, defendingPlayer: target.owner, targetId }];
    }
    case "destroyFirstShieldAreaCards": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const side = ctx.state.players[player];
      const events: GameEvent[] = [];
      let left = call.count;
      const base = side.baseSection[0];
      if (base && left > 0) {
        events.push({ type: "DESTROY_CARD", instanceId: base.instanceId });
        left--;
      }
      const shields = Math.min(left, side.shields.length);
      if (shields > 0) events.push({ type: "DAMAGE_SHIELD", player, count: shields });
      return events;
    }
    case "damageFirstShieldAreaCard": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const side = ctx.state.players[player];
      const base = side.baseSection[0];
      // W12 — ST11-006: dano de efeito inimigo na área de escudo reduzido
      const amount = player !== ctx.controller ? call.amount - shieldAreaEffectReduction(ctx.state, player) : call.amount;
      if (amount <= 0) return [];
      if (base) {
        const hit = incomingDamage(ctx.state, base, amount, effectSource(ctx));
        const events: GameEvent[] = [{ type: "DAMAGE_BASE", instanceId: base.instanceId, amount: hit.amount, consume: hit.consume }];
        if (hit.amount > 0 && base.damage + hit.amount >= effectiveHp(base, ctx.state)) events.push({ type: "DESTROY_CARD", instanceId: base.instanceId });
        return events;
      }
      return side.shields.length > 0 ? [{ type: "DAMAGE_SHIELD", player, count: 1 }] : [];
    }
    case "placeResourceFromDeck": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const top = ctx.state.players[player].resourceDeck[0];
      if (!top) return [];
      const events: GameEvent[] = [{ type: "DRAW_CARD", player, from: "resourceDeck", instanceId: top.instanceId }];
      if (call.rested) events.push({ type: "REST_CARD", instanceId: top.instanceId });
      return events;
    }
    case "spawnTokenChoice": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = ctx.targets[call.key]?.[0];
      const match = call.options.find((o) => o.value === chosen) ?? call.options[0];
      return [{ type: "SPAWN_TOKEN", player, def: match.def, zone: call.zone, rested: call.rested }];
    }
    case "preventShieldDamage": {
      return [{ type: "SET_SHIELD_PROTECTION", maxAttackerLevel: call.maxAttackerLevel, maxAttackerAp: call.maxAttackerAp }];
    }
    case "preventUnitBattleDamage": {
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({
          type: "SET_UNIT_DAMAGE_PROTECTION",
          instanceId,
          maxAttackerAp: call.maxAttackerAp,
          maxAttackerLevel: call.maxAttackerLevel,
          unconditional: call.unconditional,
        }),
      );
    }
    case "grantAttackTargetRelax": {
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({
          type: "GRANT_ATTACK_TARGET_RELAX",
          instanceId,
          maxLevel: call.maxLevel,
          maxAp: call.maxAp,
          apAtMostSelf: call.apAtMostSelf,
          levelAtMostSelf: call.levelAtMostSelf,
          unpairedOnly: call.unpairedOnly,
          damagedOnly: call.damagedOnly,
          keyword: call.keyword,
          turn: ctx.turnNumber,
        }),
      );
    }
    case "grantBattleDamageImmunityUntilTurn": {
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({
          type: "GRANT_BATTLE_DAMAGE_IMMUNITY_UNTIL_TURN",
          instanceId,
          maxAttackerHp: call.maxAttackerHp,
          turn: ctx.turnNumber,
        }),
      );
    }
    case "preventAttackThisTurn": {
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({ type: "SET_CANNOT_ATTACK", instanceId, turn: ctx.turnNumber }),
      );
    }
    case "preventActivationNextTurn": {
      return resolveTargetIds(call.target, ctx).map(
        (instanceId): GameEvent => ({ type: "SET_CANNOT_ACTIVATE", instanceId, turn: ctx.turnNumber + 1 }),
      );
    }
    case "addShieldToHand": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const shields = ctx.state.players[player].shields;
      const chosen = ctx.targets.shield?.length
        ? ctx.targets.shield.slice(0, call.count)
        : shields.slice(0, call.count).map((s) => s.instanceId);
      return chosen.map((instanceId): GameEvent => ({ type: "MOVE_CARD", instanceId, toZone: "hand" }));
    }
    case "lookAtTopFilterReveal": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const top = ctx.state.players[player].deck.slice(0, call.count);
      const chosen = [...new Set(ctx.targets[call.revealName ?? "reveal"] ?? [])].slice(0, call.maxReveal ?? 1);
      const revealed = chosen[0];
      const events: GameEvent[] = [];
      // a 1ª pode ir pro topo ou ser pareada (`revealTo`); com `maxReveal`, todas vão pra mão
      for (const extra of chosen.slice(1)) {
        const card = top.find((c) => c.instanceId === extra);
        if (!card || !matchesCardDefFilter(card.def, revealFilter(call, ctx.state, ctx.sourceInstanceId))) {
          throw new Error(`lookAtTopFilterReveal: carta revelada "${extra}" não está no topo ${call.count} do deck ou não casa o filtro do efeito`);
        }
        events.push({ type: "MOVE_CARD", instanceId: extra, toZone: "hand" });
      }
      if (revealed) {
        const card = top.find((c) => c.instanceId === revealed);
        if (!card) throw new Error(`lookAtTopFilterReveal: carta revelada "${revealed}" não está no topo ${call.count} do deck`);
        if (!matchesCardDefFilter(card.def, revealFilter(call, ctx.state, ctx.sourceInstanceId))) {
          throw new Error(`lookAtTopFilterReveal: carta revelada "${card.def.code}" não casa o filtro exigido pelo efeito`);
        }
        if (call.revealTo === "pairWithSelf") {
          const unit = findCard(ctx.state, ctx.sourceInstanceId);
          if (unit.zone === "battleArea" && unit.def.cardType === "UNIT" && !unit.pairedPilotId && card.def.cardType === "PILOT") {
            events.push({ type: "MOVE_CARD", instanceId: revealed, toZone: "battleArea" }, { type: "PAIR_CARDS", pilotId: revealed, unitId: unit.instanceId, asPilotMode: false });
          } else {
            events.push({ type: "MOVE_WITHIN_DECK", instanceId: revealed, position: "bottom" });
          }
        } else if (call.revealTo !== "top") events.push({ type: "MOVE_CARD", instanceId: revealed, toZone: "hand" });
      }
      for (const card of top) {
        if (chosen.includes(card.instanceId) || call.restTo === "keep") continue;
        events.push(
          call.restTo === "trash"
            ? { type: "MOVE_CARD", instanceId: card.instanceId, toZone: "trash" }
            : { type: "MOVE_WITHIN_DECK", instanceId: card.instanceId, position: "bottom" },
        );
      }
      if (revealed && call.revealTo === "top") events.push({ type: "MOVE_WITHIN_DECK", instanceId: revealed, position: "top" });
      return events;
    }
    case "preventBeingAttackTarget": {
      return resolveTargetIds(call.target, ctx).map((instanceId): GameEvent => ({ type: "PREVENT_BEING_ATTACK_TARGET", instanceId, turn: ctx.turnNumber }));
    }
    case "deployThisCard": {
      const source = findCard(ctx.state, ctx.sourceInstanceId);
      if (source.def.cardType === "BASE") {
        const events: GameEvent[] = [];
        const existing = ctx.state.players[source.owner].baseSection[0];
        if (existing && existing.instanceId !== ctx.sourceInstanceId) {
          events.push(
            existing.def.isToken
              ? { type: "REMOVE_CARD_FROM_GAME", instanceId: existing.instanceId }
              : { type: "MOVE_CARD", instanceId: existing.instanceId, toZone: "trash" },
          );
        }
        events.push({ type: "MOVE_CARD", instanceId: ctx.sourceInstanceId, toZone: "baseSection" });
        return events;
      }
      if (source.def.cardType === "UNIT") {
        return [{ type: "MOVE_CARD", instanceId: ctx.sourceInstanceId, toZone: "battleArea" }];
      }
      throw new Error(`deployThisCard: ${source.def.code} não é BASE nem UNIT`);
    }
    case "deployFromHandTriggered": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = ctx.targets[call.deployName ?? "deploy"]?.[0];
      if (!chosen) return [];
      const card = ctx.state.players[player].hand.find((c) => c.instanceId === chosen);
      if (!card) throw new Error(`deployFromHandTriggered: carta "${chosen}" não está na mão de ${player}`);
      if (!matchesCardDefFilter(card.def, call.filter)) {
        throw new Error(`deployFromHandTriggered: "${card.def.code}" não casa o filtro do efeito`);
      }
      // W8 — GD05-130: Base da mão entra no lugar da atual (token sai do jogo, carta vai pro trash)
      if (card.def.cardType === "BASE" && call.filter.cardType === "BASE") {
        const existing = ctx.state.players[player].baseSection[0];
        const replace: GameEvent[] = existing
          ? [existing.def.isToken ? { type: "REMOVE_CARD_FROM_GAME", instanceId: existing.instanceId } : { type: "MOVE_CARD", instanceId: existing.instanceId, toZone: "trash" }]
          : [];
        return [...replace, { type: "MOVE_CARD", instanceId: chosen, toZone: "baseSection" }];
      }
      if (card.def.cardType !== "UNIT") throw new Error(`deployFromHandTriggered: "${card.def.code}" não é Unit`);
      return [{ type: "MOVE_CARD", instanceId: chosen, toZone: "battleArea" }];
    }
    case "deployFromTopFilterReveal": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const top = ctx.state.players[player].deck.slice(0, call.count);
      // "reveal" (não "deploy") — mesma chave que `resolveAbility` já escreve pra
      // QUALQUER escolha baseada em `q.deckTopReveal` (compartilhada com `lookAtTopFilterReveal`).
      const chosen = ctx.targets[call.deployName ?? "reveal"]?.[0];
      const events: GameEvent[] = [];
      if (chosen) {
        const card = top.find((c) => c.instanceId === chosen);
        if (!card) throw new Error(`deployFromTopFilterReveal: carta "${chosen}" não está no topo ${call.count} do deck`);
        if (card.def.cardType !== "UNIT") throw new Error(`deployFromTopFilterReveal: "${card.def.code}" não é Unit`);
        if (!matchesCardDefFilter(card.def, call.filter)) {
          throw new Error(`deployFromTopFilterReveal: "${card.def.code}" não casa o filtro do efeito`);
        }
        events.push({ type: "MOVE_CARD", instanceId: chosen, toZone: "battleArea" });
      }
      for (const card of top) {
        if (card.instanceId === chosen) continue;
        events.push({ type: "MOVE_WITHIN_DECK", instanceId: card.instanceId, position: "bottom" });
      }
      return events;
    }
    case "searchTrashToHand": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = ctx.targets[call.name ?? "trashSearch"]?.[0];
      if (!chosen) return [];
      const card = ctx.state.players[player].trash.find((c) => c.instanceId === chosen);
      if (!card) throw new Error(`searchTrashToHand: carta "${chosen}" não está na lixeira de ${player}`);
      if (!matchesCardDefFilter(trashCardDef(ctx.state, card), call.filter)) {
        throw new Error(`searchTrashToHand: "${card.def.code}" não casa o filtro do efeito`);
      }
      return [{ type: "MOVE_CARD", instanceId: chosen, toZone: "hand" }];
    }
    case "pairFromTrashSearch": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = ctx.targets[call.name ?? "trashSearch"]?.[0];
      if (!chosen) return [];
      const card = ctx.state.players[player].trash.find((c) => c.instanceId === chosen);
      if (!card) throw new Error(`pairFromTrashSearch: carta "${chosen}" não está na lixeira de ${player}`);
      if (!matchesCardDefFilter(trashCardDef(ctx.state, card), call.filter)) {
        throw new Error(`pairFromTrashSearch: "${card.def.code}" não casa o filtro do efeito`);
      }
      return [
        { type: "MOVE_CARD", instanceId: chosen, toZone: "battleArea" },
        { type: "PAIR_CARDS", pilotId: chosen, unitId: ctx.sourceInstanceId, asPilotMode: false },
      ];
    }
    case "pairFromHandSearch": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      // Busca em HAND (não trash) — a camada de decisão usa o shape `handChoice`
      // (mesmo de `deployFromHandTriggered`), que escreve em `ctx.targets.deploy`,
      // não `trashSearch` (achado da revalidação Sprint 2 Fase 7 — GD02-071 só
      // funcionava via `resolveEffectSpec` direto de teste, nunca pelo caminho
      // real da UI, porque `abilityDispatch.ts` não tinha um branch pra este op).
      const chosen = ctx.targets[call.name ?? "deploy"]?.[0];
      if (!chosen) return [];
      const card = ctx.state.players[player].hand.find((c) => c.instanceId === chosen);
      if (!card) throw new Error(`pairFromHandSearch: carta "${chosen}" não está na mão de ${player}`);
      if (!matchesCardDefFilter(card.def, call.filter)) {
        throw new Error(`pairFromHandSearch: "${card.def.code}" não casa o filtro do efeito`);
      }
      return [
        { type: "MOVE_CARD", instanceId: chosen, toZone: "battleArea" },
        { type: "PAIR_CARDS", pilotId: chosen, unitId: ctx.sourceInstanceId, asPilotMode: false },
      ];
    }
    case "deployFromTrashPayingCost": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = ctx.targets[call.deployName ?? "trashSearch"]?.[0];
      if (!chosen) return [];
      const card = ctx.state.players[player].trash.find((c) => c.instanceId === chosen);
      if (!card) throw new Error(`deployFromTrashPayingCost: carta "${chosen}" não está na lixeira de ${player}`);
      // W8 — GD05-093 "choose 1 (Neo Zeon) Base card from your trash. Deploy it.": Base entra no lugar da atual
      if (card.def.cardType === "BASE" && call.filter.cardType === "BASE") {
        if (!matchesCardDefFilter(card.def, call.filter)) throw new Error(`deployFromTrashPayingCost: "${card.def.code}" não casa o filtro do efeito`);
        const baseCost = call.free ? 0 : Math.max(0, effectiveCost(card.def, ctx.state, player));
        const existing = ctx.state.players[player].baseSection[0];
        const replace: GameEvent[] = existing
          ? [existing.def.isToken ? { type: "REMOVE_CARD_FROM_GAME", instanceId: existing.instanceId } : { type: "MOVE_CARD", instanceId: existing.instanceId, toZone: "trash" }]
          : [];
        return [...payResourceCostEvents(ctx.state, player, baseCost), ...replace, { type: "MOVE_CARD", instanceId: chosen, toZone: "baseSection" }];
      }
      if (card.def.cardType !== "UNIT") throw new Error(`deployFromTrashPayingCost: "${card.def.code}" não é Unit`);
      const inTrash = trashCardDef(ctx.state, card);
      if (!matchesCardDefFilter(inTrash, call.filter)) {
        throw new Error(`deployFromTrashPayingCost: "${card.def.code}" não casa o filtro do efeito`);
      }
      // GD03-058 — "This card in your trash gets cost -1."
      const cost = call.free ? 0 : Math.max(0, effectiveCost(inTrash, ctx.state, player) + (card.def.costModifierInTrash ?? 0));
      const deployed: GameEvent[] = [{ type: "MOVE_CARD", instanceId: chosen, toZone: "battleArea" }];
      // W12 — ST11-015 "Deploy it rested."
      if (call.rested) deployed.push({ type: "REST_CARD", instanceId: chosen });
      return [...payResourceCostEvents(ctx.state, player, cost), ...deployed];
    }
    case "moveTopCardToChosenPosition": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const top = ctx.state.players[player].deck[0];
      if (!top) return [];
      const chosen = ctx.targets[call.optionsKey]?.[0];
      const positions = call.positions ?? ["top", "bottom"];
      const pick = positions.find((p) => p === chosen) ?? positions[positions.length - 1];
      if (pick === "trash") return [{ type: "MOVE_CARD", instanceId: top.instanceId, toZone: "trash" }];
      return [{ type: "MOVE_WITHIN_DECK", instanceId: top.instanceId, position: pick }];
    }
    case "returnTrashToDeckAndShuffle": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const chosen = ctx.state.players[player].trash.slice(0, call.count);
      if (chosen.length === 0) return [];
      return [{ type: "RETURN_TRASH_TO_DECK_SHUFFLE", player, instanceIds: chosen.map((c) => c.instanceId) }];
    }
    case "millToTrash": {
      const player = resolvePlayerRef(call.player, ctx.controller);
      const deck = ctx.state.players[player].deck;
      const milled = deck.slice(0, call.count);
      const events: GameEvent[] = [];
      for (const card of milled) {
        events.push({ type: "MOVE_CARD", instanceId: card.instanceId, toZone: "trash" });
      }
      if (call.drawIfTraitMilled && milled.some((c) => hasTrait(c, call.drawIfTraitMilled!, ctx.state))) {
        events.push({ type: "DRAW_CARD", player, from: "deck", instanceId: null });
      }
      return events;
    }
  }
}

/**
 * "Look at the top N cards of your deck" (ex.: ST02-015 Saint Gabriel
 * Institute) — leitura pura, sem evento: só devolve as N cartas do topo pra
 * quem for decidir a reordenação (UI/IA/teste) montar `ctx.targets` antes de
 * chamar `resolveEffectSpec` (mesmo padrão de "named" já usado por
 * "target"/"shield" em toda carta com escolha externa). A reordenação em si
 * é feita depois, via a primitiva `moveWithinDeck` (docs/18, lacuna #8).
 */
export function peekAndReorderDeck(state: GameState, player: PlayerId, n: number): CardInstance[] {
  return state.players[player].deck.slice(0, n);
}

export function compileActions(calls: PrimitiveCall[], ctx: EffectContext): GameEvent[] {
  return calls.flatMap((call) => compilePrimitive(call, ctx));
}

/**
 * Uma condição if/then/else. `predicate` é um id/descrição avaliado por um
 * `PredicateResolver` registrado externamente — a Fase 1 ainda não define
 * nenhum predicado real (isso nasce junto com o primeiro efeito bespoke
 * autorado, passo 3 do plano incremental).
 */
export interface EffectCondition {
  predicate: string;
  then: PrimitiveCall[];
  else?: PrimitiveCall[];
}

export type PredicateResolver = (predicate: string, ctx: EffectContext) => boolean;

/** Um efeito bespoke de uma carta específica, revisável lado a lado com o texto oficial. */
/**
 * W2a (C1) — evento que dispara um gatilho reativo ("when this Unit receives effect damage",
 * "when one of your Units is rested by an enemy effect"…). O spec usa `trigger: "Reaction:<event>"`
 * e descreve em `reaction` DE QUEM é o evento; o motor (`dispatchReactions`, abilityDispatch.ts)
 * detecta o evento e despacha pelo mesmo caminho de pausa/escolha dos outros gatilhos.
 */
export type ReactionEvent =
  | "effectDamage"
  | "restedByEffect"
  | "setActiveByEffect"
  | "pilotPaired"
  | "attack"
  | "endOfTurn"
  /** W2b — Damage Step: "when this Unit deals battle damage to an enemy Unit" (vítima = alvo implícito `battleVictim`) */
  | "battleDamageToEnemyUnit"
  /** W2b — "when this Unit destroys an enemy Unit with battle damage" */
  | "destroyedEnemyInBattle"
  /** W2b — "when this Unit destroys an enemy shield area card with battle damage" */
  | "destroyedShieldInBattle"
  /** W5 — "when <Unit> receives damage from an enemy" (batalha ou efeito; a carta do evento é quem recebeu) */
  | "damagedByEnemy"
  /** W5 — "when this Unit or one of your Units is deployed" (efeito, jogada da mão ou token) */
  | "unitDeployed"
  /** W5 (C6) — "when you play and activate a Command card" (a carta do evento é o Command, já no trash) */
  | "commandActivated"
  /** W5 (C6) — "when you place an EX Resource" (a carta do evento é o EX Resource novo) */
  | "exResourcePlaced"
  /** W5 (C6) — "when you pay ① or more for one of your Units' effects" (valor pago = `reactionAmount`) */
  | "paidForUnitEffect"
  /**
   * W7 (C9) — a Unit do evento foi destruída (batalha ou efeito). Só via gatilho atrasado (`grantDelayedReaction`
   * com `subject`): é o "It gains the following effect: ■【Destroyed】…" (GD05-104). `duringLink` do spec vale
   * pelo estado da Unit na destruição (`DestroyedInBattle.wasLinkUnit`).
   */
  | "destroyed"
  /** W7 — "When one of your Units is destroyed by an effect" (GD05-054): a carta do evento é a Unit destruída */
  | "destroyedByEffect"
  /** W8 — "When one of your EX Resources is exiled from the game" (GD05-018); detectado no fim da ação (1× por pagamento) */
  | "exResourceExiled"
  /** W8.5 — "When a friendly (Clan) Unit links" (ST06-015): pareamento que formou Link Unit; a carta do evento é a Unit */
  | "unitLinked"
  /** W8.5 — "When you draw with an effect" (ST08-011): 1× por efeito que comprou do deck; a carta do evento é a 1ª comprada */
  | "drewByEffect"
  /**
   * W12 — "when this Unit destroys an enemy Unit with damage" (ST12-001/003): dano de batalha OU de efeito da Unit
   * (ou do Piloto pareado com ela) — rulings Q436–Q439. A carta do evento é a Unit que destruiu.
   */
  | "destroyedEnemyWithDamage"
  /** W12 — ST13-012 "When an enemy Unit is destroyed with effect damage" (qualquer efeito; "destroy" sem dano não conta, Q459). A carta do evento é a Unit destruída; escutam as cartas do oponente dela. */
  | "enemyDestroyedByEffectDamage"
  /** W13b — GD06-001 "When this Unit is attacked": a Unit escolhida como alvo do ataque (lado do defensor) */
  | "attacked"
  /** W13b — GD06-097 "When this Unit activates <Blocker>" */
  | "blockerActivated"
  /**
   * W13b — GD06-020 "when one of your (Neo Zeon) Units destroys an enemy card with damage": Unit, Base ou escudo, com
   * dano de batalha ou de efeito da Unit (ou do Piloto pareado) — rulings Q496/Q497. A carta do evento é a Unit.
   */
  | "destroyedEnemyCardWithDamage";

export interface ReactionSpec {
  event: ReactionEvent;
  /**
   * De quem é o evento: `self` = a própria fonte (num Piloto, a Unit pareada — "this Unit");
   * `friendly` = qualquer carta do controller da fonte; `friendlyOther` = idem, menos a fonte
   * (e a Unit pareada, se a fonte é Piloto). A carta do evento vira o alvo implícito
   * `reactionSubject` (ex. filtro `level<=reactionSubject`).
   */
  subject: "self" | "friendly" | "friendlyOther";
  /** filtro de alvo (mesma sintaxe de `targetFilter`) aplicado à carta do evento — ex. "anyTrait:Tekkadan,Teiwaz" */
  subjectFilter?: string;
  /** "by an enemy effect" / "by one of your opponent's effects": quem controla o efeito é o oponente */
  byEnemyEffect?: boolean;
  /**
   * W14b — "with battle damage" / "receives battle damage": não vale pro dano de efeito, e o do <Breach> é de efeito
   * (Q151/Q539 "battle damage or damage from effects like <Breach>"). Sem isso, "with damage" (GD04-042, GD05-035/098).
   */
  battleDamageOnly?: boolean;
  /** "During your turn" / "During your opponent's turn" */
  turn?: "yours" | "opponents";
  /** W12 — ST12-001 "【During Pair･Lv.5 or Higher Pilot】": Lv. mínimo do Piloto pareado com a Unit da fonte (no momento do evento) */
  pairedPilotMinLevel?: number;
}

export interface EffectSpec {
  /** id legível — "<code>-<trigger>", ex.: "GD01-001-Deploy" */
  id: string;
  cardCode: string;
  /** W2a — gatilho reativo (ver `ReactionSpec`); exige `trigger: "Reaction:<event>"` */
  reaction?: ReactionSpec;
  /** 【Once per Turn】 deste gatilho (não da carta toda, ao contrário de `CardDef.oncePerTurn`) — marca `oncePerTurn:<trigger>` na fonte */
  oncePerTurn?: boolean;
  /** rótulo do textSectionsJson correspondente — "Deploy" | "Attack" | "Destroyed" | "Burst" | "Activate·Main" | "Activate·Action" | etc. */
  trigger: string;
  cost?: PrimitiveCall[];
  condition?: EffectCondition;
  /**
   * GD02-021 Gundam AGE-1 Normal — "You may discard 1 ... . If you do, place 1 EX Resource.
   * Then, if you are Lv.7 or higher, draw 1." Duas cláusulas "if" INDEPENDENTES na mesma carta
   * (a segunda não depende da primeira ter disparado) — `condition` sozinho só suporta 1 par
   * predicate→then/else. Avaliada separadamente, na mesma ordem cost→condition→condition2→actions.
   */
  condition2?: EffectCondition;
  actions: PrimitiveCall[];
  /** effectEn da seção correspondente — nunca effectPt (ver docs/18, cobertura de idioma) */
  sourceText: string;
  /**
   * `true` quando o texto oficial diz "You may ..." (o jogador escolhe ativar
   * ou pular). Default `false` = mandatório (resolve, ou não faz nada se não há
   * alvo legal). Nenhum efeito de ST01/ST02 é opcional.
   */
  optional?: boolean;
  /** A Command só pode ser jogada se este spec tiver alvo, mesmo que outro spec do gatilho não precise (Q538). */
  targetRequiredToPlay?: boolean;
  /**
   * `true` quando o texto oficial prefixa o gatilho com 【During Pair】 (ex.
   * ST04-009 Miguel's Ginn 【During Pair】【Destroyed】) — quem despacha só ativa
   * o efeito se a Unit fonte estava PAREADA no momento do gatilho. Hoje só
   * consultado por `dispatchDestroyedTriggers` (via `DestroyedInBattle.wasPaired`).
   */
  duringPair?: boolean;
  /**
   * Lote 5 (docs/debates 2026-09-13) — `true` quando o texto oficial prefixa o
   * gatilho com 【During Link】 (ex. GD01-005 Unicorn Gundam 【During Link】【Destroyed】)
   * — mais estrito que `duringPair`: exige que a Unit fonte satisfizesse a condição
   * de Link (Pilot pareado bate com `link` da Unit), não só estar pareada com
   * QUALQUER Pilot. Só consultado por `dispatchDestroyedTriggers`/`dispatchDestroyedFromEffect`
   * (via `DestroyedInBattle.wasLinkUnit`).
   */
  duringLink?: boolean;
  /**
   * O que `ctx.targets.target` deve ser — a UI usa pra montar a lista de alvos
   * possíveis quando o efeito pausa pra escolha. Default `"enemyUnit"`.
   * `"anyUnit"` — GD01-014/GD01-058/GD01-110, texto oficial "Choose 1 Unit"
   * (sem "enemy"/"friendly") — pool são as Units dos DOIS lados do tabuleiro.
   */
  /** GD02-075 Rick Dias (Red) / GD02-069 Zeta Gundam — "Choose 1 active friendly Base." */
  /** GD02-120 Aspiring Pilot — "Choose 1 of your (AEUG) Units/Bases." (pool = Units E Bases do controller, filtro de trait aplica aos dois.) */
  targetScope?: "enemyUnit" | "ownResource" | "friendlyUnit" | "anyUnit" | "friendlyBase" | "friendlyUnitOrBase" | "battlingBaseOrShield" | "enemyUnitOrBase";
  /**
   * W8.5 — habilidade de Unit que descansa a sua Base escolhida (GD02-069/075): uma Unit com `CardDef.restInsteadOfBase`
   * (GD03-079) entra como alvo alternativo, se houver Base elegível.
   */
  baseRestSubstitutable?: boolean;
  /**
   * Restrição do texto oficial ALÉM da categoria ampla de `targetScope` — ex.
   * "with 2 or less HP" (Guntank), "Lv.5 or lower" (Aerial), "rested"
   * (Thoroughly Damaged, Suletta Mercury — "Set 1 Resource as active" só faz
   * sentido num Recurso descansado). Resolvido por CANDIDATO (uma instância
   * por vez), não pelo `EffectContext` inteiro — ver `TargetFilterResolver`
   * e `computeLegalTargets`. Ausente = qualquer card do `targetScope` é
   * legal (comportamento de antes do V0, docs/24).
   */
  targetFilter?: string;
  /**
   * Lote 4 (docs/debates 2026-09-13) — cardinalidade da escolha de `ctx.targets.target`
   * quando as `actions`/`condition` usam `{ kind: "namedGroup", name: "target" }` em vez
   * de `"named"`. Ausente = escolha singular de sempre (1 alvo, `"named"`).
   * `min`/`max` ex.: GD01-044 "Choose 1 to 2" -> `{min:1,max:2}`; GD01-112/114
   * "Choose 2" -> `{min:2,max:2}` (mas o pool pode ter menos de `min` candidatos —
   * `resolveAbility`/bots então escolhem o que houver, nunca mais que `max`).
   * A UI de resolução hoje só oferece seleção SINGULAR (`AbilityResolutionModal.tsx`)
   * — um jogador humano escolhe no máximo 1 destes até a UI ganhar seletor múltiplo;
   * bots/testes escolhem o pool inteiro até `max` (`legalActions.ts`).
   */
  targetCount?: {
    min: number;
    max: number;
    /** W13b — GD06-118 "Choose a number of enemy Units up to the number of …": o máximo é a contagem na hora (teto `max`) */
    maxFrom?: AmountFrom;
  };
  /**
   * Lote 5 (docs/debates 2026-09-13) — 2º pool de alvo, com ESCOPO PRÓPRIO
   * (diferente do pool principal de `targetScope`/`targetFilter`/`ctx.targets.target`),
   * pra specs "Choose 1 X e 1 Y" onde X e Y são de lados/filtros diferentes
   * (ex. GD01-103 "1 friendly Unit e 1 enemy Unit", GD01-112 "2 friendly Units
   * ... choose 1 enemy Unit"). Consome `ctx.targets[name]` via `{kind:"named", name}`
   * nas `actions`/`condition` — só COMMAND (Main/Action) usa isto hoje: a carta
   * resolve com `action.targets` já pronto (não passa pela fila de PendingDecision),
   * então não precisou de mudança no formato de `PlayerAction`/`resolveAbility`,
   * só em `legalActions.ts` (enumeração gulosa: 1º alvo legal de cada pool).
   */
  secondaryTarget?: {
    name: string;
    targetScope: "enemyUnit" | "ownResource" | "friendlyUnit" | "anyUnit";
    targetFilter?: string;
    /**
     * W2c (GD03-039) — "Choose 1 X. Rest it. If you do, choose 1 Y …": a 2ª escolha é de uma cláusula
     * SEGUINTE, então sem Y legal o 1º efeito ainda acontece (sem isto o efeito inteiro era descartado,
     * regra do "Choose 1 X and 1 Y" da ST05-010). Quem usa condiciona o efeito do Y a `chosenNonEmpty`.
     */
    sequential?: boolean;
    /** W8 — GD05-001/038 "Rest 2/3 of your … Units:": quantas Units o 2º alvo exige (padrão 1) */
    count?: number;
    /** W13b — GD06-039 "Destroy 2 of your (Gundam Team) Units with unique card names": nomes diferentes entre as escolhidas */
    uniqueNames?: boolean;
  };
}

/**
 * Resolve um `targetFilter` (string) contra UM candidato — mesmo padrão de
 * extensão do `PredicateResolver` (id-string + resolver registrado), só que
 * por instância em vez de pelo `EffectContext` inteiro. Implementação real
 * em `content/predicates.ts` (`defaultTargetFilterResolver`) — mesmo motivo
 * do `defaultPredicateResolver`: única fonte, reusada por testes e servidor.
 */
/**
 * `sourceInstanceId` (Lote 5, docs/debates 2026-09-13) é opcional — só filtros
 * AUTO-REFERENTES à fonte (ex. "level<=self", GD01-093) precisam dele. Ausente
 * = filtro auto-referente não resolve (mesma postura de falhar alto/ignorar
 * já usada pros outros filtros ausentes de contexto).
 */
export type TargetFilterResolver = (
  filter: string,
  candidate: CardInstance,
  /** `targets`: alvos implícitos do gatilho (ex. `reactionSubject`, W2a) — só a fila de decisão passa */
  ctx: { state: GameState; sourceInstanceId?: string; targets?: Record<string, string[]> },
) => boolean;

/**
 * Enumera os alvos LEGAIS de `spec.targetScope` (+ `spec.targetFilter`, se
 * houver) no estado ATUAL — única fonte de verdade, chamada tanto pra montar
 * a lista que a UI mostra quanto pra VALIDAR o que o cliente manda de volta
 * (nunca confiar só na UI escondendo a opção ilegal — ver `docs/25`). Pool
 * sempre pequeno (Battle Area ≤6 Units, Resource Area ≤~15 cartas) — o custo
 * é desprezível; o cuidado real é só chamar isto nos pontos de DECISÃO
 * (`deferOrDispatchAbilities`, `resolveAbility`, `playCommand`/
 * `activateAbility`), nunca dentro de um loop de render.
 *
 * Lança se o spec declara `targetFilter` mas nenhum `resolveFilter` foi
 * passado — mesma postura de `resolveEffectSpec` pra `condition` (falhar
 * alto em vez de aplicar o filtro em silêncio).
 */
export function computeLegalTargets(
  state: GameState,
  spec: Pick<EffectSpec, "targetScope" | "targetFilter" | "baseRestSubstitutable"> & Partial<Pick<EffectSpec, "targetCount">>,
  controller: PlayerId,
  resolveFilter?: TargetFilterResolver,
  sourceInstanceId?: string,
  implicitTargets?: Record<string, string[]>,
): string[] {
  // W13b — GD06-118 "up to the number of …" com contagem 0: não há o que escolher (o efeito não ativa)
  if (spec.targetCount?.maxFrom && resolveTargetCount(state, spec, controller, sourceInstanceId)?.max === 0) return [];
  const scope = spec.targetScope ?? "enemyUnit";
  const pool: CardInstance[] =
    scope === "enemyUnit"
      ? state.players[otherPlayer(controller)].battleArea.filter((c) => c.def.cardType === "UNIT")
      : scope === "friendlyUnit"
        ? state.players[controller].battleArea.filter((c) => c.def.cardType === "UNIT")
        : scope === "anyUnit"
          ? [...state.players.A.battleArea, ...state.players.B.battleArea].filter((c) => c.def.cardType === "UNIT")
          : scope === "friendlyBase"
            ? state.players[controller].baseSection
            : scope === "friendlyUnitOrBase"
              ? [...state.players[controller].battleArea.filter((c) => c.def.cardType === "UNIT"), ...state.players[controller].baseSection]
              : scope === "enemyUnitOrBase"
                ? [
                    ...state.players[otherPlayer(controller)].battleArea.filter((c) => c.def.cardType === "UNIT"),
                    ...state.players[otherPlayer(controller)].baseSection,
                  ]
              : scope === "battlingBaseOrShield"
                ? (() => {
                    // GD02-011 Moebius — "Choose 1 enemy Base/enemy Shield this Unit is battling." Só existe
                    // pool quando `sourceInstanceId` é o ATACANTE de um combate contra o JOGADOR. A Unit
                    // batalha a 1ª carta da área de escudo, a mesma que levaria o dano no `resolveDamageStep`:
                    // a Base, se houver; senão o escudo do topo (os 2 primeiros com <Suppression>).
                    const combat = state.combat;
                    if (!combat || !sourceInstanceId || combat.attackerId !== sourceInstanceId || combat.currentTarget !== "player") return [];
                    const defender = state.players[combat.defendingPlayer];
                    if (defender.baseSection.length > 0) return defender.baseSection.slice(0, 1);
                    return defender.shields.slice(0, hasKeyword(findCard(state, sourceInstanceId), "Suppression", state) ? 2 : 1);
                  })()
                : state.players[controller].resourceArea;

  if (spec.targetFilter && !resolveFilter) {
    throw new Error(`EffectSpec com targetFilter "${spec.targetFilter}" mas nenhum TargetFilterResolver foi passado`);
  }
  const passes = (c: CardInstance) => !spec.targetFilter || resolveFilter!(spec.targetFilter, c, { state, sourceInstanceId, targets: implicitTargets });
  const legal = pool.filter(passes);
  // W8.5 — GD03-079 "When you rest your Base with one of your Units' effects, you may rest this Unit instead": só
  // quando há uma Base que poderia ser escolhida (FAQ Q425)
  if (scope === "friendlyBase" && spec.baseRestSubstitutable && legal.length > 0) {
    legal.push(
      ...state.players[controller].battleArea.filter(
        (c) => c.def.cardType === "UNIT" && !!c.def.restInsteadOfBase && c.instanceId !== sourceInstanceId && passes(c),
      ),
    );
  }
  return legal.map((c) => c.instanceId);
}

/**
 * `true` se algum `PrimitiveCall` de `calls` consome o alvo nomeado `"target"`.
 */
export function callsNeedNamedTarget(calls: PrimitiveCall[] | undefined): boolean {
  // W5 — qualquer campo TargetRef conta (`target`, mas também `from`/`to` de redirectBattleDamage,
  // `subject` de grantDelayedReaction, `unit` de pairCardFromTrashAsPilot)
  return (calls ?? []).some((call) =>
    Object.values(call).some((v) => {
      const ref = v as { kind?: string; name?: string } | null;
      // `pairedPilotOf` (GD03-110, GD04-099) escolhe a Unit em `target` e age no Piloto dela
      return (
        typeof ref === "object" &&
        ref !== null &&
        (ref.kind === "named" || ref.kind === "namedGroup" || ref.kind === "pairedPilotOf") &&
        ref.name === "target"
      );
    }),
  );
}

/**
 * `true` se algum `PrimitiveCall` do spec (em `actions`, `condition.then` ou
 * `condition.else`) consome o alvo nomeado `"target"` (`ctx.targets.target`).
 * Usado pra decidir se um gatilho precisa de interação do jogador.
 */
export function specNeedsNamedTarget(spec: EffectSpec): boolean {
  return (
    callsNeedNamedTarget(spec.actions) ||
    callsNeedNamedTarget(spec.condition?.then) ||
    callsNeedNamedTarget(spec.condition?.else) ||
    callsNeedNamedTarget(spec.condition2?.then) ||
    callsNeedNamedTarget(spec.condition2?.else)
  );
}

/**
 * Primitivas que exigem uma ESCOLHA feita fora do "alvo em campo"
 * (`ctx.targets.target`, uma Unit/Recurso visível no tabuleiro):
 *  - `deployFromHandTriggered` (ST03-010) / `discardNamed` (ST04-002) → carta da MÃO
 *  - `lookAtTopFilterReveal` (ST03-006) / `moveWithinDeck` nomeado (ST02-015) → topo do DECK
 *  - `spawnTokenChoice` (ST04-012) → escolha ENUM (Sword / Launcher)
 * A camada de decisão (`abilityDispatch.ts`) monta `handChoice`/`deckTopReveal`/
 * `handDiscard`/`deckReorder`/`enumChoice` na fila da `PendingDecision` e marca
 * o gatilho como interativo mesmo quando `optional` é `false`.
 */
export type ChoicePrimitive =
  | Extract<PrimitiveCall, { op: "deployFromHandTriggered" }>
  | Extract<PrimitiveCall, { op: "lookAtTopFilterReveal" }>
  | Extract<PrimitiveCall, { op: "discardNamed" }>
  | Extract<PrimitiveCall, { op: "spawnTokenChoice" }>
  | Extract<PrimitiveCall, { op: "chooseMode" }>
  | Extract<PrimitiveCall, { op: "moveWithinDeck" }>
  | Extract<PrimitiveCall, { op: "deployFromTopFilterReveal" }>
  | Extract<PrimitiveCall, { op: "searchTrashToHand" }>
  | Extract<PrimitiveCall, { op: "pairFromTrashSearch" }>
  | Extract<PrimitiveCall, { op: "pairFromHandSearch" }>
  | Extract<PrimitiveCall, { op: "deployFromTrashPayingCost" }>
  | Extract<PrimitiveCall, { op: "moveTopCardToChosenPosition" }>
  | Extract<PrimitiveCall, { op: "copyKeywordsFromTrashCard" }>;

export function isChoicePrimitive(call: PrimitiveCall): call is ChoicePrimitive {
  switch (call.op) {
    case "deployFromHandTriggered":
    case "lookAtTopFilterReveal":
    case "discardNamed":
    case "spawnTokenChoice":
    case "chooseMode":
    case "deployFromTopFilterReveal":
    case "searchTrashToHand":
    case "pairFromTrashSearch":
    case "pairFromHandSearch":
    case "deployFromTrashPayingCost":
    case "moveTopCardToChosenPosition":
    case "copyKeywordsFromTrashCard":
      return true;
    case "moveWithinDeck":
      return call.target.kind === "named";
    default:
      return false;
  }
}

function specPrimitives(spec: EffectSpec): PrimitiveCall[] {
  return [
    ...(spec.cost ?? []),
    ...(spec.condition?.then ?? []),
    ...(spec.condition?.else ?? []),
    ...(spec.condition2?.then ?? []),
    ...(spec.condition2?.else ?? []),
    ...spec.actions,
  ];
}

export function callsChoicePrimitive(calls: PrimitiveCall[]): ChoicePrimitive | undefined {
  return calls.find(isChoicePrimitive);
}

export function callsNeedChoice(calls: PrimitiveCall[]): boolean {
  return callsChoicePrimitive(calls) !== undefined;
}

export function specChoicePrimitive(spec: EffectSpec): ChoicePrimitive | undefined {
  return specPrimitives(spec).find(isChoicePrimitive);
}

/** TODAS as primitivas de escolha do spec (ST02-015 tem 2 `moveWithinDeck` = 1 reordenação). */
export function specChoicePrimitives(spec: EffectSpec): ChoicePrimitive[] {
  return specPrimitives(spec).filter(isChoicePrimitive);
}

/**
 * "Add 1 of your Shields to your hand. Then, choose …" (EB01-089, GD01-125): as ações do começo, que não dependem
 * da escolha. Sem escolha (nenhum alvo/carta legal, ou o jogador não escolheu) o "Choose" não faz nada, mas o que
 * vem antes dele acontece. Para no 1º alvo nomeado, escolha ou continuação (`thenTrigger`).
 */
export function actionsBeforeChoice(spec: EffectSpec): PrimitiveCall[] {
  const out: PrimitiveCall[] = [];
  for (const call of spec.actions ?? []) {
    if (isChoicePrimitive(call) || call.op === "thenTrigger" || JSON.stringify(call).includes('"kind":"named"')) break;
    out.push(call);
  }
  return out;
}

/** `true` se o spec consome uma escolha de carta / enum (ver `specChoicePrimitive`). */
export function specNeedsChoice(spec: EffectSpec): boolean {
  return specChoicePrimitive(spec) !== undefined;
}

/**
 * Retorna as chamadas ativas de um EffectSpec considerando a avaliação dinâmica
 * de sua condição (se houver) no contexto atual.
 */
export function specActiveCalls(
  spec: EffectSpec,
  ctx: EffectContext,
  predicateResolver?: PredicateResolver,
): PrimitiveCall[] {
  const calls: PrimitiveCall[] = [...(spec.actions ?? [])];
  if (spec.condition) {
    if (predicateResolver) {
      const passes = predicateResolver(spec.condition.predicate, ctx);
      if (passes) {
        calls.push(...spec.condition.then);
      } else if (spec.condition.else) {
        calls.push(...spec.condition.else);
      }
    } else {
      // Sem resolver fornecido, assume a cláusula then
      calls.push(...spec.condition.then);
    }
  }
  // W6 — `condition2` também conta (mesma ordem de `resolveEffectSpec`): sem isto, spec com `actions: []` e 1ª
  // condição falsa era descartado antes da 2ª ser avaliada (`activeCalls.length === 0` em abilityDispatch)
  if (spec.condition2) {
    if (!predicateResolver) calls.push(...spec.condition2.then);
    else if (predicateResolver(spec.condition2.predicate, ctx)) calls.push(...spec.condition2.then);
    else if (spec.condition2.else) calls.push(...spec.condition2.else);
  }
  return calls;
}

/**
 * IDs de carta elegíveis pra o `discardNamed` de um spec: a mão atual de
 * `player` MAIS as cartas que serão compradas por `draw` ANTES do
 * `discardNamed` (ST04-002 "Draw 1. Then, discard 1." — dá pra descartar a
 * recém-comprada) MAIS as que um `moveZone` (toZone "hand") com alvo nomeado
 * IMPLÍCITO devolve à mão antes do `discardNamed` (GD01-005 "Return this
 * Unit's paired Pilot to its owner's hand. Then, discard 1." — `implicitTargets`
 * vem de `AbilityQueueEntry.implicitTargets`, ver `DestroyedInBattle.formerPairedPilotId`).
 * A ordem de ambos é determinística e o estado não muda entre montar a fila e
 * resolver.
 */
export function discardCandidateHandIds(
  spec: EffectSpec,
  state: GameState,
  player: PlayerId,
  implicitTargets?: Record<string, string[]>,
  /** chamadas ativas de `specActiveCalls` (actions + ramo da condição) — sem elas, só `actions` é olhado */
  activeCalls?: PrimitiveCall[],
): string[] {
  const hand = state.players[player].hand.map((c) => c.instanceId);
  let drawn = 0;
  const movedToHand: string[] = [];
  // ordem de execução de `resolveEffectSpec`: custo → ramo da condição → actions (E5 — a
  // compra dentro de `condition.then` antes do descarte era ignorada)
  const branch = activeCalls ? activeCalls.slice(spec.actions.length) : [];
  const ordered = [...(spec.cost ?? []), ...branch, ...spec.actions];
  for (const call of ordered) {
    if (call.op === "draw") drawn += call.n;
    if (call.op === "moveZone" && call.toZone === "hand" && call.target.kind === "named" && implicitTargets?.[call.target.name]) {
      movedToHand.push(...implicitTargets[call.target.name]);
    }
    if (call.op === "discardNamed") break;
  }
  const deckIds = state.players[player].deck.slice(0, Math.min(drawn, state.players[player].deck.length)).map((c) => c.instanceId);
  return [...hand, ...deckIds, ...movedToHand];
}

export function resolveEffectSpec(spec: EffectSpec, ctx: EffectContext, resolvePredicate?: PredicateResolver): GameEvent[] {
  const events: GameEvent[] = [];
  if (spec.cost) events.push(...compileActions(spec.cost, ctx));

  if (spec.condition) {
    if (!resolvePredicate) {
      throw new Error(`EffectSpec "${spec.id}" tem condição mas nenhum PredicateResolver foi passado`);
    }
    const result = resolvePredicate(spec.condition.predicate, ctx);
    events.push(...compileActions(result ? spec.condition.then : spec.condition.else ?? [], ctx));
  }

  if (spec.condition2) {
    if (!resolvePredicate) {
      throw new Error(`EffectSpec "${spec.id}" tem condition2 mas nenhum PredicateResolver foi passado`);
    }
    const result2 = resolvePredicate(spec.condition2.predicate, ctx);
    events.push(...compileActions(result2 ? spec.condition2.then : spec.condition2.else ?? [], ctx));
  }

  events.push(...compileActions(spec.actions, ctx));
  return events;
}

// re-exportado por conveniência pra quem só quer inspecionar dono/zona de um alvo antes de montar uma primitiva
export { findCard, findCardOwner };

/**
 * W7 (C9) — FAQ GD05-102/106: um modo que exige escolher alvo/carta só pode ser escolhido se houver o que escolher.
 * Devolve os valores de modo disponíveis do `chooseMode` de `spec` (os specs `Mode:<v>` da mesma carta).
 */
export function availableModeValues(
  state: GameState,
  spec: EffectSpec,
  controller: PlayerId,
  allSpecs: EffectSpec[],
  sourceInstanceId: string,
  resolveFilter?: TargetFilterResolver,
  predicateResolver?: PredicateResolver,
): string[] | null {
  const ctx: EffectContext = { state, controller, sourceInstanceId, turnNumber: state.turnNumber, targets: {} };
  const modeCall = specActiveCalls(spec, ctx, predicateResolver).find(
    (c): c is Extract<PrimitiveCall, { op: "chooseMode" }> => c.op === "chooseMode",
  );
  if (!modeCall) return null;
  return modeCall.options
    .filter((o) =>
      allSpecs
        .filter((s) => s.cardCode === spec.cardCode && s.trigger === `Mode:${o.value}`)
        .every((s) => {
          if (specNeedsNamedTarget(s) && computeLegalTargets(state, s, controller, resolveFilter, sourceInstanceId).length === 0) return false;
          // W12 — ST12-015 (Q451) "Choose 1 friendly Unit and 1 enemy Unit …": o 2º alvo também precisa existir
          const second = s.secondaryTarget;
          if (second && !second.sequential) {
            const pool = { targetScope: second.targetScope, targetFilter: second.targetFilter };
            if (computeLegalTargets(state, pool, controller, resolveFilter, sourceInstanceId).length === 0) return false;
          }
          for (const c of specActiveCalls(s, ctx, predicateResolver)) {
            if (c.op === "searchTrashToHand") {
              const p = resolvePlayerRef(c.player, controller);
              if (!state.players[p].trash.some((t) => matchesCardDefFilter(t.def, c.filter))) return false;
            }
          }
          return true;
        }),
    )
    .map((o) => o.value);
}

/** W7 — FAQ GD05-102/106: Command de "choose 1 of the following effects" sem nenhum modo escolhível não pode ser jogada */
export function commandHasNoAvailableMode(
  state: GameState,
  controller: PlayerId,
  cardCode: string,
  sourceInstanceId: string,
  trigger: string,
  allSpecs: EffectSpec[],
  resolveFilter?: TargetFilterResolver,
  predicateResolver?: PredicateResolver,
): boolean {
  return allSpecs
    .filter((s) => s.cardCode === cardCode && s.trigger === trigger)
    .some((s) => {
      const modes = availableModeValues(state, s, controller, allSpecs, sourceInstanceId, resolveFilter, predicateResolver);
      return modes !== null && modes.length === 0;
    });
}

/** W7 (C9) — gatilho de continuação de um efeito (modo escolhido ou "If you do …"), não um gatilho de regra */
export function isFollowUpTrigger(trigger: string): boolean {
  return trigger.startsWith("Mode:") || trigger.startsWith("Then:");
}

/** todos os `ReactionEvent` em runtime — o `Record` obriga a listar um evento novo aqui */
const REACTION_EVENTS: Record<ReactionEvent, true> = {
  effectDamage: true,
  restedByEffect: true,
  setActiveByEffect: true,
  pilotPaired: true,
  attack: true,
  endOfTurn: true,
  battleDamageToEnemyUnit: true,
  destroyedEnemyInBattle: true,
  destroyedShieldInBattle: true,
  damagedByEnemy: true,
  unitDeployed: true,
  commandActivated: true,
  exResourcePlaced: true,
  paidForUnitEffect: true,
  destroyed: true,
  destroyedByEffect: true,
  exResourceExiled: true,
  unitLinked: true,
  drewByEffect: true,
  destroyedEnemyWithDamage: true,
  enemyDestroyedByEffectDamage: true,
  attacked: true,
  blockerActivated: true,
  destroyedEnemyCardWithDamage: true,
};

/** rótulos de gatilho que o motor despacha pelo nome exato (`findTriggerSpecs`) */
const DISPATCHED_TRIGGERS = new Set([
  "Deploy",
  "Burst",
  "Attack",
  "Main",
  "Action",
  "Activate·Main",
  "Activate·Action",
  "Destroyed",
  "When Paired",
  "When Linked",
  "AnyPairing",
  "AfterMain",
  "AfterAction",
]);

/**
 * O gatilho tem uma grafia que o motor despacha? Uma grafia diferente ("Activate: Main", "EndOfTurn") não dá erro
 * nenhum: o spec só nunca é encontrado, e a habilidade some do jogo.
 */
export function isDispatchedTrigger(trigger: string): boolean {
  if (DISPATCHED_TRIGGERS.has(trigger)) return true;
  if (/^Then:\d+$/.test(trigger) || /^Mode:.+$/.test(trigger)) return true;
  const reactive = /^(Reaction|Delayed):(.+)$/.exec(trigger);
  return reactive !== null && reactive[2] in REACTION_EVENTS;
}

/**
 * W13b — a cardinalidade da escolha AGORA: com `targetCount.maxFrom` (GD06-118 "up to the number of white Units with
 * <Blocker> you have in play") o máximo é a contagem no estado atual. É o que a fila de decisão, o menu de jogadas e a
 * validação usam — a tela só deixa marcar até esse número.
 */
export function resolveTargetCount(
  state: GameState,
  spec: Pick<EffectSpec, "targetCount">,
  controller: PlayerId,
  sourceInstanceId?: string,
): { min: number; max: number } | undefined {
  const tc = spec.targetCount;
  if (!tc) return undefined;
  if (!tc.maxFrom) return { min: tc.min, max: tc.max };
  const ctx = { state, controller, sourceInstanceId: sourceInstanceId ?? "", targets: {}, turnNumber: state.turnNumber } as EffectContext;
  const max = Math.min(tc.max, Math.max(0, resolveAmount({ amount: 1, amountFrom: tc.maxFrom }, ctx)));
  return { min: Math.min(tc.min, max), max };
}
