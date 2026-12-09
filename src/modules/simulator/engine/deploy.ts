import type { CardDef, GameEvent, GameState, PlayerId, QueuedTrigger } from "./types";
import { effectiveDeployCost, effectiveLevel, effectivePilotDef, hasTrait, pairedPilotFollowEvents, satisfiesLinkCondition } from "./types";
import { applyEvent, applyEvents, findCard } from "./events";
import type { EffectContext, EffectSpec, PredicateResolver, TargetFilterResolver } from "./effectSpec";
import { callsNeedChoice, commandCostUnpayable,
  commandMissingRequiredTarget, commandHasNoAvailableMode, exileCostChoiceFirst, specActiveCalls } from "./effectSpec";
import { dispatchTrigger, findTriggerSpecs } from "./dispatcher";
import {
  awaitingFollowUpOf,
  deferOrDispatchAbilities,
  dispatchAfterMain,
  dispatchAnyPairingFromEffect,
  dispatchCommandActivated,
  dispatchDestroyedFromEffect,
  drainQueuedTriggers,
  filterDispatchableSpecs,
  openCostStage,
  attachQueuedTriggers,
  unitDeployedEntries,
} from "./abilityDispatch";
import { TOKEN_EX_RESOURCE_CODE } from "./setup";
import { payResourceCostEvents } from "./costs";

/**
 * "Jogar carta da mão" (Main Phase) — a peça que faltava desde o passo 2
 * (`fullGame.test.ts` colocava Units direto na Battle Area por mutação de
 * teste, nunca via jogada real; ver comentário no topo daquele arquivo).
 * Fechada nesta wave (docs/18, "Motor de jogo real + gaps documentados",
 * decisão tomada com o Willen em 2026-08-28) porque sem isso uma "partida
 * real" não é de fato real — Units apareciam no campo sem pagar custo, sem
 * checar limite de zona, sem Pilot parear de verdade.
 *
 * Regras confirmadas contra a fonte oficial antes de implementar (Comprehensive
 * Rules v1.8.0, `gundam-gcg.com/en/pdf/comprehensiverules_en.pdf`, e o Play
 * Guide oficial, conferidos em 2026-08-28 — ver docs/18 "Onde mexer"):
 * - Custo: resta N Recursos active da Resource Area, N = `CardDef.cost`. Cor
 *   não importa, só quantidade.
 * - Nível: só pode jogar a carta se `resourceArea.length >= CardDef.level`
 *   (conta todos os recursos em campo, active ou rested — não é o custo,
 *   é um requisito prévio e separado).
 * - Base Section comporta só 1 Base por vez: deployar uma nova com uma já
 *   presente manda a antiga pro trash automaticamente — e essa troca
 *   explicitamente NÃO conta como "destruída" (não dispara gatilho
 *   Destroyed), por isso usamos MOVE_CARD direto, nunca DESTROY_CARD.
 * - Pilot nunca fica despareado em campo: jogar um Pilot da mão exige
 *   escolher, no mesmo ato, uma Unit amiga na Battle Area ainda sem Pilot.
 * - Battle Area comporta no máx. 6 *Units* — Pilots pareados também moram
 *   nessa zona (mesma convenção já usada nos testes existentes, ver
 *   `st01.test.ts`), então o limite conta só `cardType === "UNIT"`, nunca
 *   Pilots.
 * - Command puro não usa esta função — ver `playCommand()` abaixo (ele resolve
 *   o efeito e só depois vai pro trash, Comprehensive Rules 3-4-4). Já um card
 *   Command/Pilot (`CardDef.pilotMode`, ex. ST01-012) pode vir por aqui QUANDO
 *   o jogador escolhe o modo Pilot (pareado) — o modo Command dele continua
 *   indo por `playCommand()`. Quem decide o modo é a UI/o teste (ao passar ou
 *   não `pairWithUnitId`), o motor não infere.
 */

export interface DeployOptions {
  /** instanceIds de Recursos active a restar pra pagar o custo; se omitido, o motor escolhe os N primeiros active (ordem determinística do array) */
  resourceInstanceIds?: string[];
  /** obrigatório pra jogar um Pilot: Unit amiga na Battle Area ainda sem Pilot pareado */
  pairWithUnitId?: string;
  /** EffectSpecs conhecidos pra disparar Deploy/When Paired automaticamente após o deploy */
  specs?: EffectSpec[];
  /** grupos de alvo já resolvidos, repassados pro dispatcher (ver dispatcher.ts) */
  targets?: Record<string, string[]>;
  predicateResolver?: PredicateResolver;
  targetFilterResolver?: TargetFilterResolver;
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-002: instanceId de uma Unit amiga (Link
   * Unit, batendo com `CardDef.alternateDeploySacrifice`) que o jogador escolhe
   * DESTRUIR pra jogar esta carta como se tivesse 0 Lv. e custo. Ausente = deploy
   * normal (paga custo/nível de verdade).
   */
  sacrificeInstanceId?: string;
  /** instanceIds de cartas na mão a descartar para deploy alternativo por descarte */
  discardInstanceIds?: string[];
}

export function canPayLevel(state: GameState, player: PlayerId, def: CardDef): boolean {
  return state.players[player].resourceArea.length >= effectiveLevel(def, state, player);
}

// Pagamento de custo de recurso (EX Resource sai do jogo, Recurso normal só resta) foi
// extraído pra costs.ts (payResourceCostEvents) — reaproveitado também pela primitiva de
// DSL `payResourceCost` (ver effectSpec.ts, docs/18 lacuna #4, ex. ST02-006 Tallgeese "④").
function payCostEvents(
  state: GameState,
  player: PlayerId,
  def: CardDef,
  resourceInstanceIds?: string[],
  pairWithUnitId?: string,
): GameEvent[] {
  return payResourceCostEvents(state, player, effectiveDeployCost(def, state, player, pairWithUnitId), resourceInstanceIds);
}

/** Joga uma carta Unit/Pilot/Base da mão (Comprehensive Rules 7 — Main Phase). */
export function deployCard(state: GameState, player: PlayerId, cardInstanceId: string, options: DeployOptions = {}): GameState {
  if (state.phase !== "main") throw new Error("Só é possível jogar carta da mão na Main Phase");
  if (state.activePlayer !== player) throw new Error("Só o jogador ativo pode jogar carta da mão");
  if (state.combat) throw new Error("Não é possível deployar Unit/Pilot/Base durante um combate em andamento");

  const card = findCard(state, cardInstanceId);
  if (card.owner !== player) throw new Error("Só é possível jogar carta da própria mão");
  if (card.zone !== "hand") throw new Error("Carta precisa estar na mão pra ser jogada");

  const def = card.def;
  // Command/Pilot (CardDef.pilotMode): `deployCard` só é o modo Pilot (pareado);
  // o modo Command continua indo por `playCommand`. Command puro nunca passa aqui.
  const playAsPilot = def.cardType === "PILOT" || (def.cardType === "COMMAND" && !!def.pilotMode);
  if (def.cardType === "COMMAND" && !def.pilotMode) throw new Error("Command não usa deployCard — ver playCommand()");
  if (def.cardType === "RESOURCE") throw new Error("Resource não é jogado da mão via deployCard — é comprado na Resource Phase");

  const base = state;
  let freeDeploy = false;
  const discardEvents: GameEvent[] = [];

  // Deploy alternativo por descarte de cartas da mão
  if (options.discardInstanceIds && options.discardInstanceIds.length > 0) {
    const alt = def.alternateDeploy;
    if (!alt || alt.kind !== "discard") {
      throw new Error(`${def.code} não tem deploy alternativo por descarte`);
    }
    const requiredCount = alt.discardCount ?? 1;
    if (options.discardInstanceIds.length !== requiredCount) {
      throw new Error(`Deploy alternativo de ${def.code} requer descarte de exatamente ${requiredCount} carta(s)`);
    }
    for (const discardId of options.discardInstanceIds) {
      if (discardId === cardInstanceId) {
        throw new Error("Não é possível descartar a própria carta sendo jogada");
      }
      const discCard = findCard(state, discardId);
      if (discCard.owner !== player || discCard.zone !== "hand") {
        throw new Error("As cartas descartadas precisam estar na mão do jogador");
      }
      discardEvents.push({ type: "MOVE_CARD", instanceId: discardId, toZone: "trash" });
    }
    freeDeploy = true;
  }

  // Deploy alternativo por sacrifício de Unit
  if (options.sacrificeInstanceId) {
    const altSac = def.alternateDeploySacrifice;
    const altGen = def.alternateDeploy && def.alternateDeploy.kind === "sacrifice" ? def.alternateDeploy : undefined;
    if (!altSac && !altGen) {
      throw new Error(`${def.code} não tem deploy alternativo por sacrifício de Unit`);
    }
    const sac = findCard(state, options.sacrificeInstanceId);
    if (sac.owner !== player || sac.zone !== "battleArea") {
      throw new Error("A Unit sacrificada precisa ser amiga e estar na Battle Area");
    }

    if (altSac) {
      const sacPilot = sac.pairedPilotId ? findCard(state, sac.pairedPilotId) : undefined;
      const sacIsLinkUnit = !!sacPilot && satisfiesLinkCondition(effectivePilotDef(sacPilot), sac.def);
      if (!sacIsLinkUnit || !sac.def.nameEn.includes(altSac.nameContains) || (sac.def.level ?? 0) !== altSac.level) {
        throw new Error(
          `A Unit sacrificada pra jogar ${def.code} precisa ser uma Link Unit com "${altSac.nameContains}" no nome e Lv.${altSac.level}`,
        );
      }
    } else if (altGen) {
      if (altGen.nameContains && !sac.def.nameEn.includes(altGen.nameContains)) {
        throw new Error(`A Unit sacrificada precisa conter "${altGen.nameContains}" no nome`);
      }
      if (altGen.level !== undefined && (sac.def.level ?? 0) !== altGen.level) {
        throw new Error(`A Unit sacrificada precisa ser de Lv.${altGen.level}`);
      }
      if (altGen.trait && !hasTrait(sac, altGen.trait, state)) {
        throw new Error(`A Unit sacrificada precisa ter o traço "${altGen.trait}"`);
      }
      if (altGen.requiresLink) {
        const sacPilot = sac.pairedPilotId ? findCard(state, sac.pairedPilotId) : undefined;
        const sacIsLinkUnit = !!sacPilot && satisfiesLinkCondition(effectivePilotDef(sacPilot), sac.def);
        if (!sacIsLinkUnit) {
          throw new Error("A Unit sacrificada precisa ser uma Link Unit");
        }
      }
    }
    freeDeploy = true;
  }

  if (!freeDeploy && !canPayLevel(base, player, def)) {
    throw new Error(
      `Nível insuficiente pra jogar ${def.code}: precisa de ${effectiveLevel(def, base, player)} recursos em campo, tem ${base.players[player].resourceArea.length}`,
    );
  }

  const played: GameEvent = {
    type: "CARD_PLAYED",
    player,
    instanceId: cardInstanceId,
    as: playAsPilot ? "pilot" : def.cardType === "BASE" ? "base" : "unit",
  };
  const events: GameEvent[] = [
    played,
    ...(freeDeploy
      ? discardEvents
      : payCostEvents(base, player, def, options.resourceInstanceIds, playAsPilot ? options.pairWithUnitId : undefined)),
  ];
  if (freeDeploy && options.sacrificeInstanceId) {
    const sacrificed = findCard(base, options.sacrificeInstanceId);
    events.push({ type: "DESTROY_CARD", instanceId: options.sacrificeInstanceId });
    // Se a unidade tinha piloto pareado, ele segue pro trash
    events.push(...pairedPilotFollowEvents(sacrificed));
  }

  if (def.cardType === "UNIT") {
    // V2 (docs/27): a jogada NUNCA é bloqueada pelo limite de 6 Units — a
    // regra oficial manda a 7ª entrar normalmente e o excesso ser resolvido
    // depois via rules management (`enforceZoneLimits`, actions.ts), igual à
    // Base logo abaixo. Bloquear aqui era o mesmo tipo de bug do Guntank/V0:
    // impedir a carta de ser jogada por causa de uma consequência que deveria
    // só ser tratada DEPOIS de ela entrar em campo.
    events.push({ type: "MOVE_CARD", instanceId: cardInstanceId, toZone: "battleArea" });
  } else if (def.cardType === "BASE") {
    const existing = base.players[player].baseSection[0];
    if (existing) {
      // regra confirmada: a Base excedente vai pro trash, mas NÃO é "destruída" —
      // por isso MOVE_CARD, nunca DESTROY_CARD (não dispara gatilho Destroyed).
      // Exceção: se a Base atual é um TOKEN (EX Base), ela é removida do jogo,
      // não vai pro trash (Comprehensive Rules — token que deixa o campo).
      events.push(
        existing.def.isToken
          ? { type: "REMOVE_CARD_FROM_GAME", instanceId: existing.instanceId }
          : { type: "MOVE_CARD", instanceId: existing.instanceId, toZone: "trash" },
      );
    }
    events.push({ type: "MOVE_CARD", instanceId: cardInstanceId, toZone: "baseSection" });
  } else if (playAsPilot) {
    if (!options.pairWithUnitId) throw new Error("Pilot precisa de uma Unit amiga escolhida pra parear ao ser jogado (Comprehensive Rules 3-3-1)");
    const unit = findCard(base, options.pairWithUnitId);
    if (unit.owner !== player || unit.zone !== "battleArea") {
      throw new Error("A Unit de pareamento precisa ser amiga e estar na Battle Area");
    }
    if (unit.def.cardType !== "UNIT") throw new Error("Só dá pra parear Pilot com Unit");
    if (unit.pairedPilotId) throw new Error("Essa Unit já tem um Pilot pareado");
    if (unit.def.cannotBePaired) throw new Error(`${unit.def.code}: esta Unit não pode ser pareada com um Pilot`);
    events.push({ type: "MOVE_CARD", instanceId: cardInstanceId, toZone: "battleArea" });
    events.push({
      type: "PAIR_CARDS",
      pilotId: cardInstanceId,
      unitId: options.pairWithUnitId,
      asPilotMode: def.cardType === "COMMAND",
    });
  }

  let next = applyEvents(base, events);

  const specs = options.specs ?? [];

  if (freeDeploy && options.sacrificeInstanceId) {
    // GD01-002: dispara o 【Destroyed】 da Unit sacrificada — a carta nova já está em
    // campo (evento acima), então uma pausa aqui (ex.: 【During Link】【Destroyed】 da
    // própria GD01-005) não deixa nada "pela metade".
    next = dispatchDestroyedFromEffect(base, next, specs, {
      predicateResolver: options.predicateResolver,
      targetFilterResolver: options.targetFilterResolver,
    });
    if (next.pendingDecision.A || next.pendingDecision.B) return next;
  }

  // Lote 5 (docs/debates 2026-09-13) — GD01-065: jogar um Pilot da mão (PAIR_CARDS
  // acima, só quando `playAsPilot`) pode reagir em Units do controller com
  // `CardDef.onAnyPairing` — no-op (collectNewPairings vazio) pra deploy de
  // Unit/Base, que não pareia nada.
  next = dispatchAnyPairingFromEffect(base, next, specs, {
    predicateResolver: options.predicateResolver,
    targetFilterResolver: options.targetFilterResolver,
  });
  if (next.pendingDecision.A || next.pendingDecision.B) return next;

  if (specs.length > 0) {
    // 【Deploy】 passa pelo MESMO mecanismo de pausa que 【When Paired】/【Attack】
    // (`deferOrDispatchAbilities`) — antes ia direto por `dispatchTrigger`, que
    // exige o alvo JÁ resolvido em `ctx.targets.target`; como nenhum caller
    // preenchia isso pra Deploy, qualquer carta com 【Deploy】 de alvo nomeado
    // (ex.: ST01-004 Guntank, "Choose 1 enemy Unit with 2 or less HP") quebrava
    // com "Alvo nomeado não foi resolvido" ao tentar resolver. Agora: sem alvo
    // legal -> a Base "Add 1 Shield"-style Deploy sem alvo nomeado continua
    // resolvendo na hora (não muda nada pra elas); com alvo nomeado -> pausa
    // como `PendingDecision.abilityResolution`, e se não houver alvo legal o
    // efeito simplesmente não ativa (Comprehensive Rules — não impede a carta
    // de ter sido jogada, ela já está em campo pelos eventos MOVE_CARD acima).
    next = deferOrDispatchAbilities(next, player, "Deploy", [{ code: def.code, instanceId: cardInstanceId }], specs, {
      targets: options.targets,
      predicateResolver: options.predicateResolver,
      targetFilterResolver: options.targetFilterResolver,
    });
    // W5 — "when this Unit or one of your Units is deployed" (GD04-033): reação da jogada da mão
    const deployedEntries = def.cardType === "UNIT" ? unitDeployedEntries(next, cardInstanceId, specs, options.targetFilterResolver) : [];
    // docs/45 — um 【Deploy】 que matou uma Unit com 【Destroyed】-que-pausa (ex.
    // Rewloola matando Char's Zaku Ⅱ) deixa `pendingDecision` setado: trava aqui.
    if (next.pendingDecision.A || next.pendingDecision.B) return deployedEntries.length ? attachQueuedTriggers(next, deployedEntries) : next;
    if (deployedEntries.length) {
      next = drainQueuedTriggers(next, deployedEntries, specs, {
        predicateResolver: options.predicateResolver,
        targetFilterResolver: options.targetFilterResolver,
      });
      if (next.pendingDecision.A || next.pendingDecision.B) return next;
    }
    if (playAsPilot && options.pairWithUnitId) {
      // 【When Paired】 (Unit e/ou Pilot, ST01-002 vs ST01-010) e, se o pareamento formar Link
      // Unit (3-2-6), 【When Linked】 — texto no Pilot ("this Unit" = a Unit pareada) OU na
      // própria Unit (ST06-001 GQuuuuuuX). Mesmo evento: se o When Paired pausar pra decisão, o
      // When Linked fica na fila da decisão (`queuedTriggers`) em vez de se perder.
      const pairedUnit = findCard(next, options.pairWithUnitId);
      const sources = [
        { code: pairedUnit.def.code, instanceId: options.pairWithUnitId },
        { code: def.code, instanceId: cardInstanceId },
      ];
      const entries: QueuedTrigger[] = [{ owner: player, trigger: "When Paired", sources }];
      if (satisfiesLinkCondition(effectivePilotDef(findCard(next, cardInstanceId)), pairedUnit.def)) {
        entries.push({ owner: player, trigger: "When Linked", sources });
      }
      next = drainQueuedTriggers(next, entries, specs, {
        targets: options.targets,
        predicateResolver: options.predicateResolver,
        targetFilterResolver: options.targetFilterResolver,
      });
    }
  }

  return next;
}

/** W9 — `CardDef.altPlayByDiscard`: valida a carta a descartar e devolve o def com Lv./custo alternativos */
export function altPlayDef(state: GameState, player: PlayerId, card: { def: CardDef; instanceId: string }, discardId: string): CardDef {
  const alt = card.def.altPlayByDiscard;
  if (!alt) throw new Error(`${card.def.code} não tem custo alternativo por descarte`);
  const discard = state.players[player].hand.find((c) => c.instanceId === discardId);
  if (!discard || discard.instanceId === card.instanceId || discard.def.cardType !== alt.cardType || !(discard.def.traits ?? []).includes(alt.trait)) {
    throw new Error(`${card.def.code}: a carta descartada precisa ser 1 ${alt.cardType} (${alt.trait}) da sua mão`);
  }
  return { ...card.def, level: alt.level, cost: alt.cost };
}

export interface PlayCommandOptions {
  resourceInstanceIds?: string[];
  /** W9 — custo alternativo por descarte (`CardDef.altPlayByDiscard`, ST10-014): a carta da mão descartada */
  altCostDiscardId?: string;
  targets?: Record<string, string[]>;
  predicateResolver?: PredicateResolver;
  targetFilterResolver?: TargetFilterResolver;
}

/**
 * Joga uma Command da mão. `trigger` distingue se é uma ativação 【Main】
 * (Main Phase, fora de combate) ou 【Action】 (Action Step de um combate,
 * respeitando a prioridade alternada — ver combat.ts). Comprehensive Rules
 * 3-4-4: a carta só vai pro trash depois do efeito terminar de resolver —
 * por isso o `dispatchTrigger` roda antes do MOVE_CARD final.
 */
export function playCommand(
  state: GameState,
  player: PlayerId,
  cardInstanceId: string,
  trigger: "Main" | "Action",
  specs: EffectSpec[],
  options: PlayCommandOptions = {},
): GameState {
  const card = findCard(state, cardInstanceId);
  if (card.owner !== player) throw new Error("Só é possível jogar carta da própria mão");
  if (card.zone !== "hand") throw new Error("Carta precisa estar na mão pra ser jogada");
  if (card.def.cardType !== "COMMAND") throw new Error("playCommand só serve pra Command");
  if (!card.def.triggerKeywords?.includes(trigger)) {
    throw new Error(`${card.def.code} não tem gatilho 【${trigger}】`);
  }

  if (trigger === "Main") {
    if (state.phase !== "main" || state.combat) throw new Error("Command 【Main】 só pode ser jogada na Main Phase, fora de combate");
    if (state.activePlayer !== player) throw new Error("Só o jogador ativo pode jogar Command 【Main】");
  } else {
    // Command 【Action】 pode ser jogada em 2 momentos (Comprehensive Rules): o
    // Action Step de uma batalha (combat.ts) ou o Action Step da End Phase
    // (phases.ts, beginEndPhaseActionStep) — os dois usam a mesma mecânica de
    // prioridade alternada, só a origem do "quem tem prioridade agora" muda.
    const inBattleActionStep = state.combat?.step === "action";
    const inEndPhaseActionStep = state.endPhaseAction !== null;
    if (!inBattleActionStep && !inEndPhaseActionStep) {
      throw new Error("Command 【Action】 só pode ser jogada no Action Step (de uma batalha ou do fim de turno)");
    }
    const priority = inBattleActionStep ? state.combat!.actionPriority : state.endPhaseAction!.priority;
    if (priority !== player) throw new Error("Não é a prioridade desse jogador no Action Step");
  }

  // W9 — ST10-014: descarta 1 carta elegível e joga com Lv./custo alternativos
  const alt = options.altCostDiscardId ? altPlayDef(state, player, card, options.altCostDiscardId) : null;
  const payDef = alt ?? card.def;
  if (!canPayLevel(state, player, payDef)) {
    throw new Error(`Nível insuficiente pra jogar ${card.def.code}: precisa de ${effectiveLevel(payDef, state, player)} recursos em campo`);
  }
  if (alt && options.altCostDiscardId) state = applyEvent(state, { type: "DISCARD_TO_HAND_LIMIT", player, instanceIds: [options.altCostDiscardId] });

  if (commandHasNoAvailableMode(state, player, card.def.code, cardInstanceId, trigger, specs, options.targetFilterResolver, options.predicateResolver)) {
    throw new Error(`${card.def.code}: nenhum dos efeitos pode ser escolhido agora (não há alvo para nenhum modo)`);
  }
  if (commandMissingRequiredTarget(state, player, card.def.code, trigger, specs, options.targetFilterResolver, cardInstanceId)) {
    throw new Error(`${card.def.code}: não há alvo para jogar esta carta`);
  }
  if (commandCostUnpayable(state, player, card.def.code, trigger, specs)) {
    throw new Error(`${card.def.code}: não há cartas suficientes no trash pra pagar o custo de exilar`);
  }
  const costEvents = payCostEvents(state, player, payDef, options.resourceInstanceIds);
  // W5 (C6) — "using an EX Resource": o pagamento tirou um EX Resource do jogo. Só emite quando
  // muda algo (sem EX e sem marca antiga = nada), pra não poluir o log de toda Command jogada.
  const withEx = costEvents.some(
    (e) => e.type === "REMOVE_CARD_FROM_GAME" && findCard(state, e.instanceId).def.code === TOKEN_EX_RESOURCE_CODE,
  );
  if (withEx || card.paidWithExOnTurn !== undefined) {
    costEvents.push({ type: "MARK_COMMAND_PAYMENT", instanceId: cardInstanceId, withEx, turn: state.turnNumber });
  }
  // 9-3/9-4: jogar uma 【Action】 no Action Step passa a vez ao oponente e quebra a sequência de passes
  const acted: GameEvent[] = trigger === "Action" ? [{ type: "ACTION_STEP_ACTED", player }] : [];
  let next = applyEvents(state, [{ type: "CARD_PLAYED", player, instanceId: cardInstanceId, as: "command", trigger }, ...costEvents, ...acted]);

  // docs/47 Classe A — Command com escolha nomeada (ST04-012 Striker Pack 【Main】:
  // Sword ou Launcher): PAUSA pra a camada de decisão, igual `deployCard`. A
  // carta fica na mão até `resolveAbility` rodar o efeito e mandá-la pro trash
  // (CR 3-4-4). Sem `options.targets` = não veio pré-resolvida (teste/IA).
  const triggerSpecs = findTriggerSpecs(specs, card.def.code, trigger);
  const cmdCtx: EffectContext = {
    state: next,
    controller: player,
    sourceInstanceId: cardInstanceId,
    turnNumber: next.turnNumber,
    targets: options.targets ?? {},
  };
  // "Choose 3 Unit cards from your trash. Exile them. If you do, choose 1 enemy Unit" (ST13-015): com escolha no exílio
  // e nada pré-escolhido (o jogador, não o bot), primeiro as cartas do trash; o alvo vem depois de pagar
  const exileFirst = triggerSpecs.find((s) => exileCostChoiceFirst(next, s, player));
  const preChosen = Object.values(options.targets ?? {}).some((ids) => ids.length > 0);
  if (exileFirst && !preChosen) {
    return openCostStage(next, player, trigger, exileFirst, cardInstanceId, specs, {
      predicateResolver: options.predicateResolver,
      targetFilterResolver: options.targetFilterResolver,
    });
  }
  const needsChoice = triggerSpecs.some((s) => callsNeedChoice(specActiveCalls(s, cmdCtx, options.predicateResolver)));
  if (needsChoice && !options.targets) {
    next = deferOrDispatchAbilities(next, player, trigger, [{ code: card.def.code, instanceId: cardInstanceId }], specs, {
      predicateResolver: options.predicateResolver,
      targetFilterResolver: options.targetFilterResolver,
    });
    if (next.pendingDecision.A || next.pendingDecision.B) return next;
  }

  // V0 (docs/25): filtra ANTES de despachar — spec com alvo nomeado ilegal ou
  // não escolhido lança (o cliente devia ter restringido as opções); spec sem
  // NENHUM alvo legal agora sai do lote (efeito não ativa, a Command mesmo
  // assim resolve o resto e vai pro trash normalmente logo abaixo).
  const dispatchable = filterDispatchableSpecs(
    next,
    card.def.code,
    trigger,
    specs,
    player,
    options.targets?.target,
    options.targetFilterResolver,
    options.predicateResolver,
    cardInstanceId,
  );
  next = dispatchTrigger(next, cardInstanceId, trigger, dispatchable, {
    targets: options.targets,
    predicateResolver: options.predicateResolver,
    targetFilterResolver: options.targetFilterResolver,
    allSpecs: specs,
  });

  // a carta pode já ter se movido (nenhum EffectSpec de Command faz isso hoje,
  // mas o dispatcher não impede) — só manda pro trash se ainda estiver na mão.
  // W7 (C9) — o modo escolhido pausou pra alvo: a Command só vai pro trash quando ele resolver (`resolveAbility`)
  if (awaitingFollowUpOf(next, cardInstanceId)) return next;
  const stillInHand = next.players[player].hand.some((c) => c.instanceId === cardInstanceId);
  if (stillInHand) {
    next = applyEvents(next, [{ type: "MOVE_CARD", instanceId: cardInstanceId, toZone: "trash" }]);
  }
  // W5 (C6) — "when you play and activate a Command card"
  next = dispatchCommandActivated(next, cardInstanceId, specs, {
    predicateResolver: options.predicateResolver,
    targetFilterResolver: options.targetFilterResolver,
  });
  // W7 — "After activating this card's 【Main】, you may pair this card from your trash…"
  if (trigger !== "Main" && trigger !== "Action") return next;
  return dispatchAfterMain(
    next,
    cardInstanceId,
    specs,
    { predicateResolver: options.predicateResolver, targetFilterResolver: options.targetFilterResolver },
    trigger,
  );
}
