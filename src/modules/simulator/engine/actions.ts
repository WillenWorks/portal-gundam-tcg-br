import type { AttackTarget, DestroyedInBattle, GameState, PendingCombatTriggerChoice, PendingDecision, PlayerId, QueuedTrigger } from "./types";
import { isHiddenCard, type ViewGameState } from "./viewState";
import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "./effectSpec";
import { actionsBeforeChoice, commandCostUnpayable, costRestsSecondaryTarget, costTargetShortfall, specNeedsNamedTarget, exileCostShortfall, isFollowUpTrigger, specNeedsChoice, trashExileChoice } from "./effectSpec";
import { applyEvent, applyEvents, findCard } from "./events";
import { canPayLevel, deployCard, playCommand } from "./deploy";
import { costRestsSelf, specResourceCost } from "./costs";
import { declareAttack, proceedToBlockStep, activateBlocker, skipBlock, passAction, resolveDamageStep, resolveBattleEndStep, endBattleIfParticipantGone } from "./combat";
import { advanceToMainPhase, beginEndPhaseActionStep, finishEndPhaseAndAdvance, passEndPhaseAction } from "./phases";
import { burstEligibleShieldIds, dispatchTrigger, findTriggerSpecs, specOncePerTurnMarker, specsListenTo } from "./dispatcher";
import {
  attachQueuedTriggers,
  awaitingFollowUpOf,
  collectDestroyedInBattle,
  dispatchAfterMain,
  deferOrDispatchAbilities,
  openCostStage,
  payCostThenDefer,
  dispatchCommandActivated,
  dispatchDestroyedFromEffect,
  dispatchDestroyedTriggers,
  drainQueuedTriggers,
  filterDispatchableSpecs,
  dispatchReactions,
  delayedListeners,
  reactionListeners,
  runEndOfTurnReactions,
  queueEntryOptionsSignature,
  refreshQueueEntry,
} from "./abilityDispatch";
import { activateSupport } from "./keywords";
import { finishGameSetup, mulliganNonce, redrawMulliganHand, TOKEN_EX_RESOURCE_CODE } from "./setup";
import { createRng } from "./rng";
import { effectiveCost, effectiveHp, hasKeyword, otherPlayer, pairedPilotFollowEvents } from "./types";
import { incomingDamage } from "./damageLayer";

/**
 * Passo 4 (docs/18, "UI mínima de sandbox" + decisão do Willen de testar com
 * 2 abas reais): uma única ação de jogador vira uma requisição de rede
 * (HTTP), não uma chamada de função direta como nos testes. Este arquivo é a
 * "borda" do motor puro pro mundo com rede: agrupa toda ação que um jogador
 * pode declarar num único tipo serializável (`PlayerAction`) e um único
 * reducer (`applyPlayerAction`) que sabe pra qual função do motor cada uma
 * mapeia — o `server/matchStore.ts` (Node, com estado) chama isso, nunca as
 * funções do motor direto, pra ter só 1 lugar checando autorização.
 *
 * Autorização: funções do motor como `deployCard`/`playCommand`/`passAction`
 * já recebem um `player` e se autovalidam (dono da carta, jogador ativo,
 * prioridade do Action Step). As que NÃO recebem `player` explícito
 * (`declareAttack`, `activateBlocker`, `skipBlock`) são checadas aqui antes
 * de chamar — sem isso, a sessão do jogador B poderia declarar ataque com
 * uma Unit do jogador A só sabendo o `instanceId` dela.
 *
 * Auto-encadeamento: alguns passos do motor não são decisão nenhuma, só
 * avanço de estado (Attack Step -> Block Step ao declarar ataque; Action
 * Step -> Damage Step -> Battle End assim que os dois passam de combate;
 * Action Step da End Phase -> Repair/descarte/troca de turno assim que os
 * dois passam de fim de turno) — pra não obrigar o cliente a fazer 3-4
 * requisições HTTP pra 1 ataque (ou pra 1 fim de turno), essa borda já
 * encadeia isso, do mesmo jeito que `runAttack()` já fazia em
 * `st01VsSt02Match.test.ts`.
 *
 * docs/19, Sessão 2 — decisões interativas: 【Burst】 de shield quebrada
 * agora PAUSA o Damage Step e vira uma `PendingDecision` do defensor
 * (`GameState.pendingDecision`), resolvida por `resolveBurstDecision`
 * (ativar/recusar) em vez do `chooseBurst` fixo `() => false` de antes.
 * Habilidades ativadas (【Activate·Main】 de Tallgeese/White Base/Asticassia,
 * `<Support N>`) têm `activateAbility`. `resolveTriggerOrder` existe pro
 * caso de gatilhos simultâneos, mas nenhum EffectSpec de ST01/ST02 dispara
 * 2 triggers de cartas diferentes no mesmo evento ainda, então o motor
 * nunca chega a emitir esse `PendingDecision` na prática (o tipo está
 * pronto pra quando um card assim entrar).
 */
export type PlayerAction =
  | {
      kind: "deployCard";
      cardInstanceId: string;
      resourceInstanceIds?: string[];
      pairWithUnitId?: string;
      sacrificeInstanceId?: string;
      targets?: Record<string, string[]>;
    }
  | {
      kind: "playCommand";
      cardInstanceId: string;
      trigger: "Main" | "Action";
      resourceInstanceIds?: string[];
      /** W9 — ST10-014: carta da mão descartada pro custo alternativo */
      altCostDiscardId?: string;
      targets?: Record<string, string[]>;
    }
  | { kind: "declareAttack"; attackerId: string; target: AttackTarget }
  | { kind: "activateBlocker"; blockerId: string }
  | { kind: "skipBlock" }
  | { kind: "passAction" }
  | { kind: "finishTurn" }
  | { kind: "passEndPhaseAction" }
  /**
   * 【Activate·Main】 / `<Support N>` de uma carta em campo. Se a carta tem um
   * EffectSpec de trigger "Activate·Main", ele é despachado (com `targets`);
   * senão, se tiver `<Support>`, cai em `activateSupport()` (alvo em
   * `targets.target[0]`). `abilityIndex` reservado pra cartas com mais de
   * uma habilidade ativada (nenhuma de ST01/ST02 tem — default 0).
   */
  | {
      kind: "activateAbility";
      sourceInstanceId: string;
      abilityIndex?: number;
      targets?: Record<string, string[]>;
      /** recursos escolhidos pra pagar o custo `④`/`②` da habilidade (evita gastar o EX Resource). */
      resourceInstanceIds?: string[];
    }
  /** Resolve a `PendingDecision` de 【Burst】 do defensor (ver `passAction`). `activate: false` = manda a shield pro trash. */
  | { kind: "resolveBurstDecision"; activate: boolean; targets?: Record<string, string[]> }
  /** Resolve a `PendingDecision` de ordenação de gatilhos simultâneos (ordem em que os efeitos resolvem). */
  | { kind: "resolveTriggerOrder"; orderedSpecIds: string[] }
  /**
   * Resolve a `PendingDecision.abilityResolution` (gatilhos de 【When Paired】 /
   * 【Attack】 / … resolvidos num momento separado). A ORDEM do array é a ordem
   * escolhida pelo jogador. `activate: false` pula um efeito `optional`.
   * `targetIds` alimenta `ctx.targets.target`.
   */
  | {
      kind: "resolveAbility";
      /**
       * `secondaryTargetIds` (docs/47 Fase 5) — resposta pro `secondaryTarget`
       * da entrada da fila, se houver (ST05-010 Mikazuki Augus 【When Paired】).
       * Igual a `targetIds`: 0 ou 1 id, virando `ctx.targets[secondaryTarget.name]`.
       */
      resolutions: Array<{ specId: string; activate: boolean; targetIds: string[]; secondaryTargetIds?: string[]; trashExileIds?: string[] }>;
    }
  /**
   * Resolve a `PendingDecision.mulligan` de início de partida (Comprehensive
   * Rules 6-2 / ruling oficial). `keep: false` = troca a mão (mão inteira pro
   * fundo do deck, re-embaralha, compra 5). Sequencial: ao resolver o 1º
   * jogador o motor seta o mulligan do 2º; ao resolver o 2º, coloca os 6
   * shields de cada lado + EX Base + EX Resource e avança pra Main Phase.
   */
  | { kind: "resolveMulligan"; keep: boolean }
  /**
   * Resolve a `PendingDecision.zoneOverflow` (V2, docs/27 — Battle Area com
   * mais de 6 Units): `instanceId` é a Unit própria escolhida pra ir pro
   * trash (rules management, não é "destruída" — mesma regra da Base
   * excedente).
   */
  | { kind: "resolveZoneOverflow"; instanceId: string };

/**
 * Aplica uma `PlayerAction` declarada por `actingPlayer`. Lança erro (motivo
 * legível, igual ao resto do motor) se a ação for ilegal — quem chama decide
 * o que fazer com isso (a rota HTTP devolve 400 com a mensagem).
 *
 * V2 (docs/27): toda ação passa por `enforceZoneLimits` antes de voltar —
 * único ponto de checagem de rules management (limite de 6 Units na Battle
 * Area), igual este arquivo já é o único ponto de checagem de autorização
 * (ver docstring de `PlayerAction` acima). Cobre `deployCard` (jogar da mão)
 * E qualquer `EffectSpec` que use `spawnToken`/`spawnTokenByOwnUnitCount`
 * (White Base, Corsica Base) sem precisar de checagem própria em cada um.
 */
export function applyPlayerAction(
  state: GameState,
  actingPlayer: PlayerId,
  action: PlayerAction,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  let result = applyPlayerActionInner(state, actingPlayer, action, specs, predicateResolver, targetFilterResolver);
  // W8 — GD05-018 "When one of your EX Resources is exiled from the game": 1× por ação/pagamento (FAQ), cada cópia
  result = dispatchExResourceExiled(state, result, specs, predicateResolver, targetFilterResolver);
  // W8 — GD05-017: batalha iniciada por efeito, só com o Damage Step — roda quando nada mais espera decisão
  if (result.combat?.damageOnly && result.combat.step === "damage" && !result.pendingDecision.A && !result.pendingDecision.B && !result.gameOver) {
    result = runDamageStep(result, result.combat.attackingPlayer, specs, predicateResolver, targetFilterResolver);
  }
  const settle = (s: GameState) => enforceDeckOut(enforceZoneLimits(enforceLethalDamage(s, specs, predicateResolver, targetFilterResolver)));
  result = settle(result);
  // teto só de segurança: na prática uma retomada chega a um passo em que alguém age
  for (let i = 0; i < 4 && isStalled(result); i++) result = settle(resumeStalledStep(result, specs, predicateResolver, targetFilterResolver));
  return result;
}

/**
 * Ninguém pode agir e o jogo não acabou: um passo ficou no meio porque a última decisão veio de um efeito EM CADEIA, que
 * o fluxo de `resolveAbility` não reconhece pela origem. Ex. (fuzz de 31/12/2026): "at the end of your turn" pareia um
 * Piloto → 【When Linked】 com escolha; ou destrói a Unit → 【Destroyed】 com escolha; ou põe tokens → excesso de Units.
 */
function isStalled(state: GameState): boolean {
  if (state.gameOver || state.pendingDecision.A || state.pendingDecision.B) return false;
  return state.combat?.step === "attack" || state.combat?.step === "damage" || pausedInEndStep(state);
}

/** Continua o passo parado: Attack Step → Block Step; Damage Step → fila/Battle End; End Step → próximo turno. */
function resumeStalledStep(state: GameState, specs: EffectSpec[], predicateResolver?: PredicateResolver, targetFilterResolver?: TargetFilterResolver): GameState {
  if (state.combat?.step === "attack") return proceedToBlockStep(state);
  if (state.combat?.step === "damage") return finishDamageStep(state, state.combat.attackingPlayer, specs, predicateResolver, targetFilterResolver);
  return finishEndPhaseAndAdvance(state);
}

/**
 * Comprehensive Rules 1-2-2-2 / 7-3-1-1 / 11-2-1-2: quem fica sem cartas no deck é derrotado na verificação de regras
 * (não só ao precisar comprar com o deck já vazio); efeito que compra ou manda do deck pro trash também conta.
 * 11-2-1: todos os que cumprem a condição são derrotados juntos — os dois sem deck = sem vencedor.
 */
function enforceDeckOut(state: GameState): GameState {
  if (state.gameOver || state.pendingDecision.A?.kind === "mulligan" || state.pendingDecision.B?.kind === "mulligan") return state;
  const out = (["A", "B"] as const).filter((p) => state.players[p].deck.length === 0);
  if (out.length === 0) return state;
  const winner = out.length === 2 ? null : out[0] === "A" ? "B" : "A";
  return applyEvent(state, { type: "GAME_OVER", winner, reason: "deckOut" });
}

/**
 * Damage Step + 【Burst】 + 【Destroyed】 + Battle End de uma batalha que chegou ao Damage Step — depois que os dois
 * passaram o Action Step, ou numa batalha iniciada por efeito só com o Damage Step (W8, GD05-017).
 */
function runDamageStep(
  stateAtDamage: GameState,
  actingPlayer: PlayerId,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  const beforeDamage = stateAtDamage;
  let next = resolveDamageStep(stateAtDamage);
  if (next.gameOver) return next; // GAME_OVER pode disparar dentro do próprio Damage Step

  // 【Destroyed】 (docs/44): Units que morreram neste Damage Step — capturado
  // ANTES de qualquer dispatch (o snapshot `beforeDamage` ainda tem o
  // `pairedPilotId`, que o 【During Pair】【Destroyed】 de Miguel's Ginn checa).
  const destroyed = collectDestroyedInBattle(beforeDamage, next);

  const defendingPlayer = beforeDamage.combat!.defendingPlayer;
  const burstIds = burstEligibleShieldIds(beforeDamage, next, defendingPlayer, specs);
  if (burstIds.length > 0) {
    // PAUSA autoritativa (docs/19, Sessão 2): combate fica parado no Damage
    // Step, o defensor decide via `resolveBurstDecision`. 【Burst】 primeiro,
    // 【Destroyed】 depois (ver `resolveBurstDecision`); o Battle End só roda
    // quando as duas filas esvaziam.
    return setPendingBurst(next, defendingPlayer, burstIds, destroyed);
  }

  next = dispatchDestroyedTriggers(next, destroyed, specs, { predicateResolver, targetFilterResolver });
  return finishDamageStep(next, actingPlayer, specs, predicateResolver, targetFilterResolver);
}

/** W8 — EX Resource do jogador que saiu do jogo nesta ação (pagamento ou efeito) → reação `exResourceExiled` */
function dispatchExResourceExiled(
  before: GameState,
  after: GameState,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  // índice em cache: varrer as specs (milhares) a cada ação aplicada era ~19% do tempo dos rollouts do bot
  if (after.gameOver || !specsListenTo(specs, "exResourceExiled")) return after;
  let next = after;
  for (const p of [after.activePlayer, otherPlayer(after.activePlayer)]) {
    const exBefore = before.players[p].resourceArea.filter((r) => r.def.code === TOKEN_EX_RESOURCE_CODE).map((r) => r.instanceId);
    if (!exBefore.some((id) => next.players[p].exile.some((c) => c.instanceId === id))) continue;
    const sources = next.players[p].battleArea
      .filter((c) => findTriggerSpecs(specs, c.def.code, "Reaction:exResourceExiled").length > 0)
      .map((c) => ({ code: c.def.code, instanceId: c.instanceId }));
    if (sources.length === 0) continue;
    if (next.pendingDecision.A || next.pendingDecision.B) {
      next = attachQueuedTriggers(next, [{ owner: p, trigger: "Reaction:exResourceExiled", sources }]);
      continue;
    }
    next = deferOrDispatchAbilities(next, p, "Reaction:exResourceExiled", sources, specs, { predicateResolver, targetFilterResolver });
  }
  return next;
}

/** destruir uma Unit pode derrubar o HP de outra (aura que some) — repete até estabilizar, com teto */
const MAX_LETHAL_PASSES = 8;

/**
 * CR 2-8-2 / 11-1-2 / 11-3-1 — rules management: card com HP restante zero é destruído na
 * hora, inclusive quando o HP caiu DEPOIS do dano (bônus "during this turn" que expirou, Link
 * desfeito, aura que sumiu). Dano de combate e de efeito já destroem no momento do dano; isto
 * é a rede pro que muda o HP sem dano novo. Só com o estado assentado — sem decisão pendente e
 * fora de combate (o Damage Step tem a ordem própria de destruição e 【Destroyed】).
 */
function enforceLethalDamage(
  state: GameState,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  let next = state;
  for (let pass = 0; pass < MAX_LETHAL_PASSES; pass++) {
    if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B || next.combat) return next;
    const current = next;
    const lethal = (["A", "B"] as PlayerId[]).flatMap((p) =>
      [...current.players[p].battleArea.filter((c) => c.def.cardType === "UNIT"), ...current.players[p].baseSection].filter(
        (c) => c.damage > 0 && c.damage >= effectiveHp(c, current),
      ),
    );
    if (lethal.length === 0) return next;
    const before = next;
    for (const card of lethal) {
      next = applyEvent(next, { type: "DESTROY_CARD", instanceId: card.instanceId });
      next = applyEvents(next, pairedPilotFollowEvents(card));
    }
    next = dispatchDestroyedFromEffect(before, next, specs, { predicateResolver, targetFilterResolver });
  }
  return next;
}

function applyPlayerActionInner(
  state: GameState,
  actingPlayer: PlayerId,
  action: PlayerAction,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  // Decisão interativa pendente trava tudo (docs/19, Sessão 2): enquanto o
  // defensor não resolve o Burst (ou quem controla não ordena os gatilhos),
  // nenhuma outra ação — de nenhum dos dois — avança o estado.
  if (state.pendingDecision[otherPlayer(actingPlayer)]) {
    throw new Error("Aguardando o oponente resolver uma decisão pendente (Mulligan / Burst / ordem de gatilhos)");
  }
  const myPending = state.pendingDecision[actingPlayer];
  if (myPending) {
    if (myPending.kind === "burst" && action.kind !== "resolveBurstDecision") {
      throw new Error("Resolva a decisão de 【Burst】 pendente antes de qualquer outra ação");
    }
    if (myPending.kind === "triggerOrder" && action.kind !== "resolveTriggerOrder") {
      throw new Error("Ordene os gatilhos simultâneos pendentes antes de qualquer outra ação");
    }
    if (myPending.kind === "abilityResolution" && action.kind !== "resolveAbility") {
      throw new Error("Resolva o efeito de habilidade pendente antes de qualquer outra ação");
    }
    if (myPending.kind === "mulligan" && action.kind !== "resolveMulligan") {
      throw new Error("Decida seu Mulligan antes de qualquer outra ação");
    }
    if (myPending.kind === "zoneOverflow" && action.kind !== "resolveZoneOverflow") {
      throw new Error("Escolha qual Unit vai pro trash (Battle Area acima do limite de 6) antes de qualquer outra ação");
    }
  }

  switch (action.kind) {
    case "deployCard":
      return deployCard(state, actingPlayer, action.cardInstanceId, {
        resourceInstanceIds: action.resourceInstanceIds,
        pairWithUnitId: action.pairWithUnitId,
        sacrificeInstanceId: action.sacrificeInstanceId,
        specs,
        targets: action.targets,
        predicateResolver,
        targetFilterResolver,
      });

    case "playCommand":
      return playCommand(state, actingPlayer, action.cardInstanceId, action.trigger, specs, {
        resourceInstanceIds: action.resourceInstanceIds,
        altCostDiscardId: action.altCostDiscardId,
        targets: action.targets,
        predicateResolver,
        targetFilterResolver,
      });

    case "declareAttack": {
      const attacker = findCard(state, action.attackerId);
      if (attacker.owner !== actingPlayer) {
        throw new Error("Só é possível declarar ataque com uma Unit própria");
      }
      let next = declareAttack(state, action.attackerId, action.target);
      // 【Attack】 do atacante + do Piloto pareado (a habilidade do Pilot dispara
      // quando a Unit pareada ataca). Pausa se optativo/precisa de alvo (ex.:
      // ST01-011 Suletta — "Choose 1 of your Resources. Set it as active.").
      const pilotId = attacker.pairedPilotId;
      next = deferOrDispatchAbilities(
        next,
        actingPlayer,
        "Attack",
        [
          { code: attacker.def.code, instanceId: action.attackerId },
          ...(pilotId ? [{ code: findCard(next, pilotId).def.code, instanceId: pilotId }] : []),
        ],
        specs,
        { predicateResolver, targetFilterResolver },
      );
      // W2a (C1) — "when one of your (other) Units attacks" (GD03-002): simultâneo ao 【Attack】
      // W14b — "This Unit gains the following effect during this turn: ■【Attack】…" (GD07-098): gatilho atrasado
      // W13a/W13b — "When this Unit is attacked" (GD06-001): a Unit escolhida como alvo, do lado do defensor (depois das do atacante)
      const attackedTarget = next.combat && next.combat.currentTarget !== "player" ? next.combat.currentTarget.unitId : undefined;
      const defender = otherPlayer(actingPlayer);
      const attackReactions: QueuedTrigger[] = [
        {
          owner: actingPlayer,
          trigger: "Reaction:attack",
          sources: reactionListeners(next, { event: "attack", subjectId: action.attackerId, owner: actingPlayer }, specs, targetFilterResolver),
        },
        {
          owner: actingPlayer,
          trigger: "Delayed:attack",
          sources: delayedListeners(next, { event: "attack", subjectId: action.attackerId, owner: actingPlayer }, specs, targetFilterResolver),
        },
        {
          owner: defender,
          trigger: "Reaction:attacked",
          sources:
            attackedTarget && specsListenTo(specs, "attacked")
              ? reactionListeners(next, { event: "attacked", subjectId: attackedTarget, owner: defender }, specs, targetFilterResolver)
              : [],
        },
      ].filter((q) => q.sources.length > 0);
      if (next.pendingDecision[actingPlayer]) return attachQueuedTriggers(next, attackReactions); // pausou pra escolher (segue no resolveAbility)
      next = drainQueuedTriggers(next, attackReactions, specs, { predicateResolver, targetFilterResolver });
      if (next.pendingDecision.A || next.pendingDecision.B) return next;
      // Attack Step -> Block Step não é decisão de ninguém, é avanço automático.
      return proceedToBlockStep(next);
    }

    case "activateBlocker": {
      const combat = state.combat;
      if (!combat) throw new Error("Nenhum combate em andamento");
      if (actingPlayer !== combat.defendingPlayer) {
        throw new Error("Só quem está defendendo pode ativar <Blocker>");
      }
      // W13b — "When this Unit activates <Blocker>" (GD06-097)
      const blocked = activateBlocker(state, action.blockerId);
      const reacted = dispatchReactions(blocked, [{ event: "blockerActivated", subjectId: action.blockerId, owner: actingPlayer }], specs, {
        predicateResolver,
        targetFilterResolver,
      });
      return reacted.gameOver ? reacted : endBattleIfParticipantGone(reacted);
    }

    case "skipBlock": {
      const combat = state.combat;
      if (!combat) throw new Error("Nenhum combate em andamento");
      if (actingPlayer !== combat.defendingPlayer) {
        throw new Error("Só quem está defendendo pode decidir não bloquear");
      }
      return skipBlock(state);
    }

    case "passAction": {
      // passAction() já valida internamente que `actingPlayer` tem a prioridade
      // do Action Step agora (combat.actionPriority) — não precisa checar de novo aqui.
      const next = passAction(state, actingPlayer);
      if (next.combat?.step !== "damage") return next; // ainda falta o outro jogador passar
      return runDamageStep(next, actingPlayer, specs, predicateResolver, targetFilterResolver);
    }

    case "finishTurn": {
      if (state.combat) throw new Error("Não é possível passar o turno durante um combate em andamento");
      if (state.phase !== "main") throw new Error("Só é possível passar o turno na Main Phase");
      if (state.activePlayer !== actingPlayer) throw new Error("Só o jogador ativo pode passar o turno");
      // Não encerra o turno direto: entra no Action Step da End Phase (Comprehensive
      // Rules 7-6), que dá a mesma chance de prioridade alternada que o Action Step
      // de uma batalha tem — só depois que os dois passarem (`passEndPhaseAction`
      // abaixo) é que Repair/descarte/troca de turno realmente rodam.
      return beginEndPhaseActionStep(state);
    }

    case "passEndPhaseAction": {
      // passEndPhaseAction() já valida internamente que `actingPlayer` tem a
      // prioridade do Action Step da End Phase agora — não precisa checar de novo aqui.
      let next = passEndPhaseAction(state, actingPlayer);
      if (next.endPhaseAction) return next; // ainda falta o outro jogador passar
      // W2a (C1) — "at the end of the turn" (End Step, antes do Repair). Só efeito sem escolha:
      // uma pausa aqui travaria a troca de turno (nenhuma carta de fim de turno pede escolha hoje).
      next = runEndOfTurnReactions(next, specs, predicateResolver, targetFilterResolver);
      if (next.gameOver) return next;
      // uma reação em cascata pediu escolha (ex. GD03-069 ativa a Unit → GD03-098 reage): o End Step
      // espera a decisão; `resolveAbility` retoma o fim de turno (ver `pausedInEndStep`)
      if (next.pendingDecision.A || next.pendingDecision.B) return next;
      return finishEndPhaseAndAdvance(next);
    }

    case "activateAbility": {
      const source = findCard(state, action.sourceInstanceId);
      if (source.owner !== actingPlayer) throw new Error("Só dá pra ativar habilidade de uma carta própria");

      // 【Activate·Main】 (Main Phase, fora de combate) ou 【Activate·Action】 no
      // Action Step — de uma batalha OU da End Phase (Comprehensive Rules: os dois
      // Action Steps aceitam as mesmas jogadas, mesmo critério de `playCommand`).
      const inBattleActionStep = state.combat?.step === "action";
      const inEndPhaseActionStep = state.endPhaseAction !== null;
      const inActionStep = inBattleActionStep || inEndPhaseActionStep;
      const trigger = inActionStep ? "Activate·Action" : "Activate·Main";
      if (!inActionStep) {
        if (state.phase !== "main") throw new Error("【Activate·Main】 só pode ser ativado na Main Phase");
        if (state.combat) throw new Error("【Activate·Main】 não pode ser ativado durante um combate");
        if (state.activePlayer !== actingPlayer) throw new Error("Só o jogador ativo pode ativar 【Activate·Main】");
      } else {
        const priority = inBattleActionStep ? state.combat!.actionPriority : state.endPhaseAction!.priority;
        if (priority !== actingPlayer) throw new Error("Não é a prioridade desse jogador no Action Step");
      }

      // 9-3/9-4: ativar no Action Step passa a vez ao oponente e quebra a sequência de passes
      const announced = (s: GameState) =>
        applyEvents(s, [
          { type: "ABILITY_ACTIVATED", player: actingPlayer, instanceId: action.sourceInstanceId, trigger },
          ...(inActionStep ? [{ type: "ACTION_STEP_ACTED" as const, player: actingPlayer }] : []),
        ]);
      const abilitySpecs = findTriggerSpecs(specs, source.def.code, trigger);
      if (abilitySpecs.length > 0) {
        // W2c — sem isto a ativação virava no-op silencioso (e o bot podia repetir sem fim)
        const usable = abilitySpecs.filter(
          (s) =>
            !(s.oncePerTurn && source.usedKeywordsThisTurn.includes(specOncePerTurnMarker(s))) &&
            !(source.def.oncePerTurn && source.usedKeywordsThisTurn.includes(trigger)),
        );
        if (usable.length === 0) throw new Error(`${source.def.code}: 【Once per Turn】 já usado neste turno`);
        const unpayable = usable.find((s) => exileCostShortfall(state, s, actingPlayer));
        if (unpayable) throw new Error(`${source.def.code}: não há cartas suficientes no trash pra pagar o custo de exilar`);
        if (usable.some((s) => costTargetShortfall(state, s, actingPlayer, targetFilterResolver, action.sourceInstanceId))) {
          throw new Error(`${source.def.code}: não há Unit elegível pra descansar no custo`);
        }
        // W5 — custo "Rest 1 of your … Units": sem a Unit do custo escolhida, vira decisão (alvo + Unit do custo)
        const costTarget = usable.find(costRestsSecondaryTarget)?.secondaryTarget?.name;
        // auditoria A25 — escolha fora do tabuleiro (trash/deck/mão: GD04-067) também vira decisão quando não veio pronta
        const choiceMissing =
          (usable.some(specNeedsChoice) && !action.targets) ||
          // W9 — custo/efeito de exilar do trash com mais elegíveis que o necessário: o jogador escolhe quais
          (usable.some((s) => trashExileChoice(state, s, actingPlayer)) && !action.targets?.trashExile);
        // custo com escolha e sem a Unit do custo na ação: primeiro só o custo (o alvo do efeito vem depois de pagar)
        const costSpec = usable.find(costRestsSecondaryTarget);
        if (costTarget && costSpec && !action.targets?.[costTarget]?.length) {
          return openCostStage(announced(state), actingPlayer, trigger, costSpec, action.sourceInstanceId, specs, { predicateResolver, targetFilterResolver });
        }
        // demais custos ("Rest this Base：", "②：", "Exile N … from your trash：", "Discard 1：") com escolha no efeito:
        // o custo se paga ANTES de escolher o alvo — se o próprio custo pede escolha (exílio), ela vem primeiro
        const payFirst = usable.find((s) => (s.cost ?? []).length > 0 && (specNeedsNamedTarget(s) || specNeedsChoice(s)));
        // escolhas já prontas na ação (bot/legado) seguem de uma vez, como antes
        const preChosen = Object.values(action.targets ?? {}).some((ids) => ids.length > 0);
        if (payFirst && !preChosen) {
          if (trashExileChoice(state, payFirst, actingPlayer, []) && !action.targets?.trashExile) {
            return openCostStage(announced(state), actingPlayer, trigger, payFirst, action.sourceInstanceId, specs, { predicateResolver, targetFilterResolver });
          }
          return payCostThenDefer(announced(state), actingPlayer, trigger, payFirst, action.sourceInstanceId, {
            targets: action.targets,
            costResourceIds: action.resourceInstanceIds,
            predicateResolver,
            targetFilterResolver,
          });
        }
        if (choiceMissing) {
          return deferOrDispatchAbilities(announced(state), actingPlayer, trigger, [{ code: source.def.code, instanceId: action.sourceInstanceId }], specs, {
            predicateResolver,
            targetFilterResolver,
          });
        }
        // V0 (docs/25): mesma filtragem de `playCommand` — spec com alvo
        // ilegal/não escolhido lança, spec sem alvo legal nenhum sai do lote.
        // Achado (Sprint 2 Lote 11, revalidação GD02-011 Moebius): faltavam
        // `predicateResolver`/`sourceInstanceId` (últimos 2 params) — qualquer
        // spec de Activate cujo `targetScope`/`condition` dependa da FONTE (ex.
        // `battlingBaseOrShield`, `level<=self`, `selfIsDamaged` via `resolveSelfUnit`)
        // sempre computava pool vazia aqui e saía do lote em silêncio (sem
        // lançar — "spec sem alvo legal nenhum sai do lote" já cobria o
        // sintoma), mesmo com alvo legal de verdade no board.
        const dispatchable = filterDispatchableSpecs(
          state,
          source.def.code,
          trigger,
          specs,
          actingPlayer,
          action.targets?.target,
          targetFilterResolver,
          predicateResolver,
          action.sourceInstanceId,
        );
        // Ativação aceita sem nenhum spec despachável (ex.: GD05-079 sem outra (G Team)/(Preventer) em
        // campo — a condição é checada na resolução) ainda GASTA o 【Once per Turn】. Sem isto o
        // `dispatchTrigger` recebia lista vazia, nada era marcado e a ativação continuava legal: o bot
        // reativava sem fim (travamentos da Bot matrix GD05, run 38918657397).
        if (dispatchable.length === 0) {
          let spent = announced(state);
          for (const s of usable) {
            if (s.oncePerTurn) {
              spent = applyEvent(spent, { type: "MARK_KEYWORD_USED", instanceId: action.sourceInstanceId, keyword: specOncePerTurnMarker(s) });
            }
          }
          if (source.def.oncePerTurn) {
            spent = applyEvent(spent, { type: "MARK_KEYWORD_USED", instanceId: action.sourceInstanceId, keyword: trigger });
          }
          return spent;
        }
        return dispatchTrigger(announced(state), action.sourceInstanceId, trigger, dispatchable, {
          targets: action.targets,
          costResourceIds: action.resourceInstanceIds,
          predicateResolver,
          targetFilterResolver,
          allSpecs: specs,
        });
      }

      // Sem EffectSpec de 【Activate·Main】 — cai em `<Support N>` (keyword de motor).
      // <Support> é 【Activate·Main】: nunca vale em Action Step (batalha ou End Phase).
      if (trigger === "Activate·Main" && hasKeyword(source, "Support", state)) {
        const supportTargetId = action.targets?.target?.[0];
        if (!supportTargetId) throw new Error("<Support> precisa de uma Unit amiga alvo (targets.target[0])");
        return activateSupport(announced(state), action.sourceInstanceId, supportTargetId);
      }

      throw new Error(`${source.def.code} não tem ${trigger === "Activate·Main" ? "【Activate·Main】 nem <Support>" : "【Activate·Action】"} pra ativar`);
    }

    case "resolveBurstDecision": {
      const decision = state.pendingDecision[actingPlayer];
      if (!decision || decision.kind !== "burst") {
        throw new Error("Não há decisão de 【Burst】 pendente pra esse jogador");
      }
      let next = applyEvent(state, { type: "CLEAR_PENDING_DECISION", player: actingPlayer });
      if (action.activate) {
        next = applyEvent(next, { type: "ABILITY_ACTIVATED", player: actingPlayer, instanceId: decision.cardInstanceId, trigger: "Burst" });
        // V0 (docs/25): alguns 【Burst】 reaproveitam a ação do 【Main】 da mesma
        // carta (ex.: Siege Ploy, Unforeseen Incident) e por isso também podem
        // precisar de alvo nomeado — mesma filtragem de `playCommand`. Mesmo
        // fix de `sourceInstanceId`/`predicateResolver` do `activateAbility`
        // acima (Sprint 2 Lote 11) — sem isso, um Burst cujo alvo dependa da
        // fonte (ex. `level<=self`) também sairia do lote em silêncio.
        const dispatchable = filterDispatchableSpecs(
          next,
          decision.cardDef.code,
          "Burst",
          specs,
          actingPlayer,
          action.targets?.target,
          targetFilterResolver,
          predicateResolver,
          decision.cardInstanceId,
        );
        // "Choose 1 … from your trash" (GD02-103/117, GD03-017, GD04-114) é escolha do jogador: pausa na fila como
        // o 【Deploy】 faz. Antes ia direto ao dispatch sem a escolha e o 【Burst】 não fazia nada (camada 1 de Burst).
        next =
          dispatchable.some(specNeedsChoice) && !action.targets
            ? deferOrDispatchAbilities(next, actingPlayer, "Burst", [{ code: decision.cardDef.code, instanceId: decision.cardInstanceId }], dispatchable, {
                predicateResolver,
                targetFilterResolver,
              })
            : dispatchTrigger(next, decision.cardInstanceId, "Burst", dispatchable, {
                targets: action.targets ?? {},
                predicateResolver,
                targetFilterResolver,
                allSpecs: specs,
              });
        // rulings Q376/Q397 — "【Burst】Activate this card's 【Main】" ativa o 【Main】 do Command: conta para
        // "When you activate a Command's 【Main】/【Action】" (GD04-066). Não é "play" (Q42), então quem
        // exige "play … using an EX Resource" (GD04-020/085) segue sem reagir (sem pagamento, sem EX).
        if (decision.cardDef.cardType === "COMMAND" && dispatchable.some((s) => s.sourceText.includes("Activate this card's 【Main】"))) {
          next = dispatchCommandActivated(next, decision.cardInstanceId, specs, { predicateResolver, targetFilterResolver });
        }
        // W8 — o 【Burst】 abriu uma continuação (GD05-089 "deploy it as a Unit instead") ou pausou num gatilho
        // encadeado (【Deploy】 com alvo da Base que o 【Burst】 pôs em campo — ST03-015 Rewloola): a fila de 【Burst】,
        // os 【Destroyed】 deste Damage Step e o Battle End esperam por ela (retomados no fim da `resolveAbility`).
        // Antes só a continuação `Then:`/`Mode:` esperava; com o 【Deploy】 os 【Destroyed】 disparavam por cima — e um
        // 【Destroyed】 do oponente que pausa deixava decisão pendente nos dois lados (achado da matriz de confrontos).
        const followUp = next.pendingDecision[actingPlayer];
        if (followUp?.kind === "abilityResolution" && !followUp.burstContinuation) {
          return applyEvent(next, {
            type: "SET_PENDING_DECISION",
            player: actingPlayer,
            decision: { ...followUp, burstContinuation: { queuedInstanceIds: decision.queuedInstanceIds, pendingDestroyed: decision.pendingDestroyed ?? [] } },
          });
        }
      }
      if (decision.queuedInstanceIds.length > 0) {
        return setPendingBurst(next, actingPlayer, decision.queuedInstanceIds, decision.pendingDestroyed ?? []);
      }
      // Fila de 【Burst】 esvaziou: agora os 【Destroyed】 do MESMO Damage Step
      // (docs/44) — não-pausantes inline, pausante (Char's Zaku Ⅱ) vira
      // `abilityResolution` resolvida antes do Battle End (que agora também
      // checa `combat.pendingTriggerChoices` — docs/47 Fase 6).
      if (!next.gameOver && next.combat?.step === "damage") {
        next = dispatchDestroyedTriggers(next, decision.pendingDestroyed ?? [], specs, {
          predicateResolver,
          targetFilterResolver,
        });
        next = finishDamageStep(next, actingPlayer, specs, predicateResolver, targetFilterResolver);
      }
      return next;
    }

    case "resolveTriggerOrder": {
      const decision = state.pendingDecision[actingPlayer];
      if (!decision || decision.kind !== "triggerOrder") {
        throw new Error("Não há gatilhos simultâneos pendentes pra ordenar");
      }
      const pending = [...decision.triggers.map((t) => t.specId)].sort();
      const given = [...action.orderedSpecIds].sort();
      if (pending.length !== given.length || pending.some((id, i) => id !== given[i])) {
        throw new Error("A ordem precisa listar exatamente os gatilhos pendentes, sem repetir nem faltar");
      }
      let next = applyEvent(state, { type: "CLEAR_PENDING_DECISION", player: actingPlayer });
      for (const specId of action.orderedSpecIds) {
        const trig = decision.triggers.find((t) => t.specId === specId)!;
        // filtra `specs` pro spec exato — dispatchTrigger roda todos os specs de
        // (cardCode, trigger); aqui a gente já sabe qual é a ordem escolhida.
        // NOTA (V0, docs/25): este caminho não passa pela filtragem de alvo —
        // gatilhos simultâneos (2+ cards no MESMO evento) não têm nenhum spec
        // com alvo nomeado hoje em ST01/ST02 (confirmado nos testes), então
        // nunca dispara na prática. Fica registrado: se uma carta futura
        // precisar de alvo AQUI, aplicar o mesmo `filterDispatchableSpecs`
        // usado em `playCommand`/`activateAbility`/`resolveBurstDecision`.
        next = dispatchTrigger(next, trig.instanceId, trig.trigger, specs.filter((s) => s.id === specId), {
          predicateResolver,
          targetFilterResolver,
          allSpecs: specs,
        });
      }
      if (decision.queuedTriggers?.length && !next.gameOver) {
        if (next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, decision.queuedTriggers);
        next = drainQueuedTriggers(next, decision.queuedTriggers, specs, { predicateResolver, targetFilterResolver });
      }
      return next;
    }

    case "resolveAbility": {
      const decision = state.pendingDecision[actingPlayer];
      if (!decision || decision.kind !== "abilityResolution") {
        throw new Error("Não há efeito de habilidade pendente pra resolver");
      }
      const queueIds = [...decision.queue.map((q) => q.specId)].sort();
      const givenIds = [...action.resolutions.map((r) => r.specId)].sort();
      if (queueIds.length !== givenIds.length || queueIds.some((id, i) => id !== givenIds[i])) {
        throw new Error("As resoluções precisam listar exatamente os efeitos pendentes");
      }
      let next = applyEvent(state, { type: "CLEAR_PENDING_DECISION", player: actingPlayer });
      // W7 (C9) — numa continuação (`Mode:`/`Then:`), a retomada do fluxo segue a habilidade de origem
      const flowTrigger = decision.parentTrigger ?? decision.trigger;
      // a ORDEM do array `resolutions` é a ordem escolhida pelo jogador.
      const commandSources = new Set<string>();
      // CR 10-1-6-5 — efeitos simultâneos resolvem um por vez e a escolha de cada um é feita na hora: depois do
      // 1º, se as opções de um dos seguintes mudaram (alvo novo, alvo que saiu, topo do deck diferente), a escolha
      // mandada junto não vale — reabre a decisão com os que faltam, recalculados. Command (【Main】/【Action】) e
      // continuação ("Then"/modo) são um texto só, não efeitos simultâneos: seguem como antes.
      const refreshable = decision.queue.length > 1 && flowTrigger !== "Main" && flowTrigger !== "Action" && !isFollowUpTrigger(decision.trigger);
      const refreshOpts = { predicateResolver, targetFilterResolver };
      for (let ri = 0; ri < action.resolutions.length; ri++) {
        const r = action.resolutions[ri];
        const q = decision.queue.find((x) => x.specId === r.specId)!;
        if (refreshable && ri > 0 && !next.gameOver && !next.pendingDecision.A && !next.pendingDecision.B) {
          const fresh = refreshQueueEntry(next, q, specs, refreshOpts);
          if (queueEntryOptionsSignature(fresh) !== queueEntryOptionsSignature(q)) {
            const remaining = action.resolutions
              .slice(ri)
              .map((rr) => refreshQueueEntry(next, decision.queue.find((x) => x.specId === rr.specId)!, specs, refreshOpts));
            return applyEvent(next, { type: "SET_PENDING_DECISION", player: actingPlayer, decision: { ...decision, queue: remaining } });
          }
        }
        const deckReveal = q.deckTopReveal;
        const handChoice = q.handChoice;
        const handDiscard = q.handDiscard;
        const deckReorder = q.deckReorder;
        const enumChoice = q.enumChoice;
        const trashSearch = q.trashSearch;
        // docs/47 Fase 5 — 2º pool de alvo (ST05-010 Mikazuki Augus 【When Paired】).
        const secondaryIds = r.secondaryTargetIds ?? [];

        // etapa de custo: paga o custo com as escolhas dele (Unit do custo, cartas a exilar) e abre a escolha do efeito
        if (q.costStage) {
          const spec = specs.find((s) => s.id === r.specId);
          if (!spec) throw new Error(`Custo sem definição pra ${r.specId}`);
          const st = q.secondaryTarget;
          const costTargets: Record<string, string[]> = {};
          if (st) {
            const want = Math.min(st.count ?? 1, st.legalTargets.length);
            if (secondaryIds.length !== want || new Set(secondaryIds).size !== secondaryIds.length || !secondaryIds.every((id) => st.legalTargets.includes(id))) {
              throw new Error(`Custo inválido pra ${r.specId} — escolha ${want} Unit${want > 1 ? "s" : ""} diferente${want > 1 ? "s" : ""} para pagar o custo.`);
            }
            costTargets[st.name] = secondaryIds;
          }
          const exileChoice = r.trashExileIds ?? [];
          if (q.trashExile && exileChoice.length > 0) {
            const legal = q.trashExile.legalTrashIds;
            if (exileChoice.length !== q.trashExile.count || new Set(exileChoice).size !== exileChoice.length || !exileChoice.every((id) => legal.includes(id))) {
              throw new Error(`Exílio inválido pra ${r.specId} — escolha ${q.trashExile.count} carta(s) elegíveis do trash.`);
            }
            costTargets.trashExile = exileChoice;
          }
          next = payCostThenDefer(next, actingPlayer, decision.trigger, spec, q.sourceInstanceId, { targets: costTargets, predicateResolver, targetFilterResolver });
          // Command (ST13-015): sem escolha de alvo depois do custo (nenhum alvo legal), o efeito já resolveu — a carta
          // vai pro trash agora; com a escolha aberta, fica na mão até ela resolver (CR 3-4-4)
          const effectStage = next.pendingDecision[actingPlayer];
          const awaitingEffect = effectStage?.kind === "abilityResolution" && effectStage.queue.some((e) => e.sourceInstanceId === q.sourceInstanceId);
          if (!awaitingEffect && (flowTrigger === "Main" || flowTrigger === "Action")) commandSources.add(q.sourceInstanceId);
          continue;
        }
        // a Command jogada vai pro trash depois da resolução mesmo quando o efeito não acontece (pulado, sem alvo
        // escolhido) — CR 3-4-4; marcada antes dos `continue` abaixo
        if (flowTrigger === "Main" || flowTrigger === "Action") commandSources.add(q.sourceInstanceId);

        // "Não revelar" ainda dispara `lookAtTopFilterReveal` (as N cartas vão
        // pro fundo). `handDiscard`/`deckReorder`/`enumChoice` são MANDATÓRIOS
        // (não é "may") — não caem nos `continue` de skip; a validação abaixo
        // exige a escolha. `trashSearch` (GD01-067) é como `deckReveal` — "não
        // escolher" é um caminho legal (nada sai da lixeira, sem custo nenhum).
        // "you may discard …" recusado: pula antes das validações de escolha obrigatória (descarte /
        // reordenação / opção só são exigidos quando o efeito ativa). `deckTopReveal`/`trashSearch`
        // ficam de fora: "não revelar" ainda resolve o efeito (as cartas do topo vão pro fundo).
        if (q.optional && !r.activate && (handDiscard || deckReorder || enumChoice)) continue;
        if (!deckReveal && !handDiscard && !deckReorder && !enumChoice && !trashSearch) {
          // pulado, ou "Choose 1 ..." sem alvo/carta escolhida = nada acontece (regra oficial).
          if (!r.activate) continue;
          if ((q.needsTarget || handChoice) && r.targetIds.length === 0) {
            // …mas o que vem antes do "Choose" acontece (EB01-089/GD01-125 "Add 1 of your Shields to your hand. Then, …")
            const spec = specs.find((s) => s.id === r.specId);
            const lead = spec && !(spec.cost ?? []).length ? actionsBeforeChoice(spec) : [];
            if (spec && lead.length > 0) {
              next = dispatchTrigger(next, q.sourceInstanceId, decision.trigger, [{ ...spec, actions: lead, condition: undefined, condition2: undefined }], {
                targets: {},
                predicateResolver,
                targetFilterResolver,
                allSpecs: specs,
              });
            }
            continue;
          }
          // "Choose 1 X AND 1 Y" (ST05-010) — os 2 alvos são exigidos JUNTOS;
          // sem o 2º (nenhum legal, ou o jogador não escolheu), o efeito inteiro
          // não ativa, mesmo com o 1º já escolhido (senão `resolveTargetIds`
          // lança "alvo nomeado não foi resolvido" pro 2º ao compilar as actions).
          // W2c — exceto o 2º alvo de cláusula seguinte ("If you do, choose …", GD03-039).
          if (q.secondaryTarget && !q.secondaryTarget.sequential && secondaryIds.length === 0) continue;
        }

        // V0 (docs/25): os candidatos legais foram calculados no servidor ao
        // montar a fila (`deferOrDispatchAbilities`) — nunca confia cegamente no
        // que o cliente manda de volta aqui.
        if (q.needsTarget && r.targetIds.length > 0 && !r.targetIds.every((id) => q.legalTargets.includes(id))) {
          throw new Error(`Alvo inválido pra ${r.specId} — não está entre os alvos legais.`);
        }
        // Lote 4 (docs/debates 2026-09-13) — "Choose 1 to 2"/"Choose 2 ...": nunca mais
        // que `max`, sem repetir. Não força um piso mínimo aqui (mesma leniência já
        // existente pra alvo singular — cliente pode sempre "declinar").
        if (q.targetCount && (r.targetIds.length > q.targetCount.max || new Set(r.targetIds).size !== r.targetIds.length)) {
          throw new Error(`Escolha de alvos inválida pra ${r.specId} — no máximo ${q.targetCount.max}, sem repetir.`);
        }
        if (handChoice && r.targetIds.length > 0 && !r.targetIds.every((id) => handChoice.legalHandIds.includes(id))) {
          throw new Error(`Carta inválida pra ${r.specId} — não está entre as cartas elegíveis da mão.`);
        }
        if (deckReveal && r.targetIds.length > 0 && !r.targetIds.every((id) => deckReveal.revealableIds.includes(id))) {
          throw new Error(`Carta inválida pra ${r.specId} — não está entre as cartas reveláveis do topo do deck.`);
        }
        if (deckReveal && (r.targetIds.length > (deckReveal.max ?? 1) || new Set(r.targetIds).size !== r.targetIds.length)) {
          throw new Error(`Escolha inválida pra ${r.specId} — revele no máximo ${deckReveal.max ?? 1} carta(s), sem repetir.`);
        }
        if (handDiscard) {
          const want = Math.min(handDiscard.n, handDiscard.legalHandIds.length);
          if (r.targetIds.length !== want || !r.targetIds.every((id) => handDiscard.legalHandIds.includes(id))) {
            throw new Error(`Descarte inválido pra ${r.specId} — escolha ${want} carta(s) da mão.`);
          }
        }
        if (deckReorder) {
          const topIds = deckReorder.topCards.map((c) => c.instanceId);
          const want = Math.min(deckReorder.slots.length, topIds.length);
          if (r.targetIds.length !== want || new Set(r.targetIds).size !== r.targetIds.length || !r.targetIds.every((id) => topIds.includes(id))) {
            throw new Error(`Reordenação inválida pra ${r.specId} — atribua as ${want} carta(s) do topo, sem repetir.`);
          }
        }
        if (enumChoice) {
          const values = enumChoice.options.map((o) => o.value);
          if (r.targetIds.length !== 1 || !values.includes(r.targetIds[0])) {
            throw new Error(`Escolha inválida pra ${r.specId} — opções: ${values.join(" / ")}.`);
          }
        }
        if (trashSearch && r.targetIds.length > 0 && !r.targetIds.every((id) => trashSearch.legalTrashIds.includes(id))) {
          throw new Error(`Carta inválida pra ${r.specId} — não está entre as cartas elegíveis da lixeira.`);
        }
        // W9 — cartas do trash a exilar: exatamente N, sem repetir, entre as elegíveis (sem escolha = as N primeiras)
        const exileIds = r.trashExileIds ?? [];
        if (q.trashExile && exileIds.length > 0) {
          const legal = q.trashExile.legalTrashIds;
          if (exileIds.length !== q.trashExile.count || new Set(exileIds).size !== exileIds.length || !exileIds.every((id) => legal.includes(id))) {
            throw new Error(`Exílio inválido pra ${r.specId} — escolha ${q.trashExile.count} carta(s) elegíveis do trash.`);
          }
        }
        // W8 — GD05-124 (FAQ Q419): a Base substitui no máximo UMA das Units do custo
        if (q.secondaryTarget && secondaryIds.filter((id) => findCard(next, id).def.cardType === "BASE").length > 1) {
          throw new Error(`Custo inválido pra ${r.specId} — a Base só substitui uma das Units.`);
        }
        // W8 — custo "Rest N of your Units": exatamente N, sem repetir
        if (q.secondaryTarget?.count && r.activate && (secondaryIds.length !== q.secondaryTarget.count || new Set(secondaryIds).size !== secondaryIds.length)) {
          throw new Error(`Custo inválido pra ${r.specId} — escolha ${q.secondaryTarget.count} Units diferentes.`);
        }
        if (q.secondaryTarget?.uniqueNames && r.activate && new Set(secondaryIds.map((id) => findCard(next, id).def.nameEn)).size !== secondaryIds.length) {
          throw new Error(`Custo inválido pra ${r.specId} — as Units precisam ter nomes diferentes.`);
        }
        if (q.secondaryTarget && secondaryIds.length > 0 && !secondaryIds.every((id) => q.secondaryTarget!.legalTargets.includes(id))) {
          throw new Error(`Alvo secundário inválido pra ${r.specId} — não está entre os alvos legais.`);
        }

        // Só `target` — NUNCA aliasar pra `shield`: um EffectSpec que combina
        // `addShieldToHand` + alvo nomeado (ex. ST03-015 Rewloola "Add 1 Shield
        // to hand. Then, choose 1 enemy Unit... deal 1 damage") teria a Unit
        // inimiga escolhida entrando como "qual shield adicionar", movendo a
        // Unit pra mão e nunca devolvendo o shield real. `addShieldToHand` cai
        // no fallback "primeiros N shields" (shield é face-down, a escolha não
        // carrega informação).
        // W7 (C9) — escolha enum (modo, token, posição) não é alvo em campo: não vira `target` (o modo escolhido
        // repassaria o valor "1"/"2" como id de carta pro gatilho `Mode:<n>`)
        const targets: Record<string, string[]> = enumChoice ? {} : { target: r.targetIds };
        if (handChoice) targets.deploy = r.targetIds;
        if (deckReveal) targets.reveal = r.targetIds;
        if (handDiscard) targets.discard = r.targetIds;
        if (deckReorder) deckReorder.slots.forEach((slot, i) => { targets[slot.name] = r.targetIds[i] ? [r.targetIds[i]] : []; });
        if (enumChoice) targets[enumChoice.key] = r.targetIds;
        if (trashSearch) targets.trashSearch = r.targetIds;
        if (q.trashExile && exileIds.length > 0) targets.trashExile = exileIds;
        if (q.secondaryTarget) targets[q.secondaryTarget.name] = secondaryIds;
        // Lote 5 (docs/debates 2026-09-13) — GD01-005: alvo(s) que o motor já
        // resolveu (ex. `formerPairedPilot`, ver `DestroyedInBattle.formerPairedPilotId`),
        // não escolhidos pelo jogador.
        if (q.implicitTargets) Object.assign(targets, q.implicitTargets);

        // docs/47 Fase 6 — entrada "crua" (sem EffectSpec correspondente):
        // `q.combatTrigger` vem de `CombatTrigger.action` (Sinanju/Akihiro
        // Altland), não de `specs` — compila o evento direto, sem `dispatchTrigger`.
        if (q.combatTrigger) {
          const chosenId = r.targetIds[0];
          if (chosenId) {
            if (q.combatTrigger.action.kind === "damageChosenEnemyUnit") {
              // W5 (C2) — dano de efeito do gatilho de combate passa pela camada de dano
              const hit = incomingDamage(next, findCard(next, chosenId), q.combatTrigger.action.amount, {
                kind: "effect",
                controller: actingPlayer,
                sourceId: q.sourceInstanceId,
              });
              next = applyEvent(next, { type: "DAMAGE_UNIT", instanceId: chosenId, amount: hit.amount, consume: hit.consume });
              const target = findCard(next, chosenId);
              if (hit.amount > 0 && target.damage >= effectiveHp(target, next)) {
                const beforeDestroy = next;
                next = applyEvent(next, { type: "DESTROY_CARD", instanceId: chosenId });
                next = applyEvents(next, pairedPilotFollowEvents(target));
                next = dispatchDestroyedFromEffect(beforeDestroy, next, specs, { predicateResolver, targetFilterResolver });
              }
            } else {
              // retrieveFromTrash — "Add it to your hand."
              next = applyEvent(next, { type: "MOVE_CARD", instanceId: chosenId, toZone: "hand" });
            }
          }
          continue;
        }

        // custo já pago na etapa anterior (`costStage`): só o efeito
        const toDispatch = specs
          .filter((s) => s.id === r.specId)
          .map((s) => (q.costPaid ? { ...s, cost: undefined, ...(costRestsSecondaryTarget(s) ? { secondaryTarget: undefined } : {}) } : s));
        next = dispatchTrigger(next, q.sourceInstanceId, decision.trigger, toDispatch, {
          targets,
          predicateResolver,
          targetFilterResolver,
          allSpecs: specs,
        });
      }

      // Command 【Main】/【Action】 que pausou pra escolha (ST04-012 Striker Pack):
      // Comprehensive Rules 3-4-4 — a carta vai pro trash depois do efeito
      // resolver. `playCommand` faz isso no fluxo síncrono; aqui é o fluxo
      // pausado.
      for (const srcId of commandSources) {
        // W7 (C9) — o modo escolhido pausou pra alvo: a Command fica na mão até ele resolver (CR 3-4-4)
        if (awaitingFollowUpOf(next, srcId)) continue;
        const src = next.players.A.hand.concat(next.players.B.hand).find((c) => c.instanceId === srcId);
        if (src && src.def.cardType === "COMMAND") {
          next = applyEvent(next, { type: "MOVE_CARD", instanceId: srcId, toZone: "trash" });
          next = dispatchCommandActivated(next, srcId, specs, { predicateResolver, targetFilterResolver });
          // W7 — "After activating this card's 【Main】…" (a Command já está no trash)
          if (flowTrigger === "Main" || flowTrigger === "Action") {
            next = dispatchAfterMain(next, srcId, specs, { predicateResolver, targetFilterResolver }, flowTrigger);
          }
        }
      }
      // W7 (C9) — a resolução abriu uma continuação ("If you do, choose …", alvo do modo): ela herda a origem e as
      // filas desta decisão; a retomada do fluxo (Block/Damage Step, filas) espera a continuação resolver
      const followUp = (["A", "B"] as PlayerId[]).find((p) => {
        const d = next.pendingDecision[p];
        return d?.kind === "abilityResolution" && isFollowUpTrigger(d.trigger);
      });
      if (followUp) {
        const d = next.pendingDecision[followUp] as Extract<PendingDecision, { kind: "abilityResolution" }>;
        return applyEvent(next, {
          type: "SET_PENDING_DECISION",
          player: followUp,
          decision: {
            ...d,
            parentTrigger: d.parentTrigger ?? flowTrigger,
            ...(decision.burstContinuation && !d.burstContinuation ? { burstContinuation: decision.burstContinuation } : {}),
            queuedTriggers: [...(d.queuedTriggers ?? []), ...(decision.queuedTriggers ?? [])],
            ...(decision.queuedDestroyed && !d.queuedDestroyed ? { queuedDestroyed: decision.queuedDestroyed } : {}),
          },
        });
      }
      // docs/45 — 【Destroyed】 cross-player enfileirado (efeito AoE que matou
      // Units-com-【Destroyed】-que-pausa dos dois lados): agora que a decisão do
      // jogador ativo fechou, dispara a do oponente (FIFO).
      if (decision.queuedDestroyed && !next.gameOver && !next.pendingDecision.A && !next.pendingDecision.B) {
        const qd = decision.queuedDestroyed;
        next = deferOrDispatchAbilities(next, qd.owner, "Destroyed", qd.sources, specs, {
          predicateResolver,
          targetFilterResolver,
        });
        if (next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, decision.queuedTriggers ?? []);
      }
      // gatilhos do mesmo evento que esperavam esta decisão (ex.: 【When Linked】 depois do 【When Paired】)
      if (decision.queuedTriggers?.length && !next.gameOver) {
        if (next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, decision.queuedTriggers);
        next = drainQueuedTriggers(next, decision.queuedTriggers, specs, { predicateResolver, targetFilterResolver });
        // W11 — continuação que esperava na fila (EB01-023: a do oponente atrás da do controlador) herda a origem,
        // senão a retomada do fluxo (Block Step…) nunca acontece quando ela resolver
        if (next.pendingDecision.A || next.pendingDecision.B) return inheritFlowTrigger(next, flowTrigger);
      }
      // W8 — continuação de 【Burst】 resolvida: segue a fila de 【Burst】, depois os 【Destroyed】 e o Battle End
      if (decision.burstContinuation && !next.gameOver && !next.pendingDecision.A && !next.pendingDecision.B) {
        const { queuedInstanceIds, pendingDestroyed } = decision.burstContinuation;
        if (queuedInstanceIds.length > 0) return setPendingBurst(next, actingPlayer, queuedInstanceIds, pendingDestroyed);
        if (next.combat?.step === "damage") {
          next = dispatchDestroyedTriggers(next, pendingDestroyed, specs, { predicateResolver, targetFilterResolver });
          return finishDamageStep(next, actingPlayer, specs, predicateResolver, targetFilterResolver);
        }
        return next;
      }
      // veio de 【Attack】: o combate estava parado no Attack Step -> segue pro Block Step.
      if ((flowTrigger === "Attack" || flowTrigger === "Reaction:attack") && !next.gameOver && next.combat?.step === "attack") {
        return proceedToBlockStep(next);
      }
      // veio de 【Destroyed】 (Char's Zaku Ⅱ, docs/44), 【Deploy】 encadeado por
      // 【Burst】 (docs/47 Fase 4 — ST02-015/ST03-015/GD01-129, achado por
      // fuzzing: `resolveBurstDecision` já tratava o caso sem pausa, faltava o
      // espelho aqui) ou escolha de gatilho de combate (docs/47 Fase 6 —
      // Sinanju/Akihiro Altland): o combate estava parado no Damage Step
      // esperando esta escolha -> `finishDamageStep` fecha o Battle End Step
      // (ou pausa de novo, se sobrou mais alguma coisa — Burst→Destroyed→
      // CombatTrigger→BattleEnd, mesma ordem de sempre).
      if (flowTrigger === "Destroyed" || flowTrigger === "Deploy" || flowTrigger === "CombatTrigger") {
        return finishDamageStep(next, actingPlayer, specs, predicateResolver, targetFilterResolver);
      }
      // W2b — reação de combate: o combate estava parado no Damage Step -> segue a fila/Battle End
      // W7 — e gatilho atrasado (`Delayed:`), ex. o 【Destroyed】 concedido pelo GD05-104 numa Unit destruída em batalha
      if ((flowTrigger.startsWith("Reaction:") || flowTrigger.startsWith("Delayed:")) && next.combat?.step === "damage") {
        return finishDamageStep(next, actingPlayer, specs, predicateResolver, targetFilterResolver);
      }
      // W2a — a decisão veio de uma reação no End Step: retoma o fim de turno
      if ((flowTrigger.startsWith("Reaction:") || flowTrigger.startsWith("Delayed:")) && pausedInEndStep(next) && !next.pendingDecision.A && !next.pendingDecision.B && !next.gameOver) {
        return finishEndPhaseAndAdvance(next);
      }
      return next;
    }

    case "resolveMulligan": {
      const decision = state.pendingDecision[actingPlayer];
      if (!decision || decision.kind !== "mulligan") {
        throw new Error("Não há Mulligan pendente pra esse jogador");
      }
      let next = applyEvent(state, { type: "CLEAR_PENDING_DECISION", player: actingPlayer });
      next = applyEvent(next, { type: "MULLIGAN_RESOLVED", player: actingPlayer, redraw: !action.keep });
      if (!action.keep) {
        // shuffle + redraw ficam no reducer (não há evento SHUFFLE), sobre o
        // clone que `applyEvent` acabou de devolver — determinístico via seed.
        redrawMulliganHand(next.players[actingPlayer], createRng(next.seed ^ mulliganNonce(actingPlayer)));
      }
      // Fluxo sequencial (ruling: "starting with Player One"): `activePlayer` é
      // sempre o 1º jogador até a 1ª troca de turno.
      if (actingPlayer === next.activePlayer) {
        // 1º jogador decidiu -> passa a vez pro 2º.
        return applyEvent(next, {
          type: "SET_PENDING_DECISION",
          player: otherPlayer(actingPlayer),
          decision: { kind: "mulligan" },
        });
      }
      // 2º jogador decidiu -> fecha o setup (6 shields cada + EX Base + EX
      // Resource do 2º) e entra na Main Phase.
      next = finishGameSetup(next);
      return advanceToMainPhase(next);
    }

    case "resolveZoneOverflow": {
      const decision = state.pendingDecision[actingPlayer];
      if (!decision || decision.kind !== "zoneOverflow") {
        throw new Error("Não há excesso de Units pendente pra resolver");
      }
      // Server-authoritative (mesmo padrão de `resolveAbility`, V0 docs/25):
      // nunca confia cegamente no `instanceId` que o cliente manda.
      if (!decision.legalTargets.includes(action.instanceId)) {
        throw new Error("Essa Unit não está entre as elegíveis pra ir pro trash");
      }
      let next = applyEvent(state, { type: "CLEAR_PENDING_DECISION", player: actingPlayer });
      // MOVE_CARD, nunca DESTROY_CARD — rules management, não é "destruída"
      // (mesma regra já aplicada à Base excedente em `deployCard`).
      next = applyEvent(next, { type: "MOVE_CARD", instanceId: action.instanceId, toZone: "trash" });
      return next;
    }
  }
}

/**
 * V2 (docs/27) — Comprehensive Rules: no máx. 6 Units na Battle Area por
 * jogador. Roda depois de QUALQUER `PlayerAction` (nunca bloqueia a ação que
 * causou o excesso — a carta/token sempre entra em campo primeiro); se algum
 * jogador está acima do limite e ainda não tem decisão pendente, pausa e pede
 * a escolha. Único ponto de checagem — nem `deployCard` nem o primitive
 * `spawnToken` precisam saber desta regra.
 */
/** a continuação (`Then:`/`Mode:`) pendente sem origem passa a lembrar `flowTrigger` (ver `parentTrigger`) */
function inheritFlowTrigger(state: GameState, flowTrigger: string): GameState {
  if (isFollowUpTrigger(flowTrigger)) return state;
  let next = state;
  for (const p of ["A", "B"] as PlayerId[]) {
    const d = next.pendingDecision[p];
    if (d?.kind !== "abilityResolution" || !isFollowUpTrigger(d.trigger) || d.parentTrigger) continue;
    next = applyEvent(next, { type: "SET_PENDING_DECISION", player: p, decision: { ...d, parentTrigger: flowTrigger } });
  }
  return next;
}

function enforceZoneLimits(state: GameState): GameState {
  let next = state;
  for (const player of ["A", "B"] as PlayerId[]) {
    // Só UMA decisão pendente por vez, no jogo inteiro (invariante de checkStateInvariants):
    // se qualquer um dos dois lados já tem decisão pendente, resolve essa primeiro — o próximo
    // enforceZoneLimits (depois da ação que resolver a pendente) pega o excesso.
    if (next.pendingDecision.A || next.pendingDecision.B) continue;
    const units = next.players[player].battleArea.filter((c) => c.def.cardType === "UNIT");
    if (units.length <= 6) continue;
    next = applyEvent(next, {
      type: "SET_PENDING_DECISION",
      player,
      decision: { kind: "zoneOverflow", zone: "battleArea", legalTargets: units.map((u) => u.instanceId) },
    });
  }
  return next;
}

/**
 * `player` tem alguma jogada REAL disponível no Action Step atual (combate ou
 * fim de turno)? Usado pelo auto-pass (docs/19, Sessão 2, tarefa 4 — CR 7-6 /
 * 8-4): no servidor (`settleAutoPasses`, opt-in) e no cliente (auto-pass
 * incondicional quando não há jogada nenhuma). "Jogada real" = Command
 * 【Action】 jogável agora ou 【Activate·Action】 de carta em campo pagável.
 *
 * Direção do erro: esta função NUNCA pode dizer "não há jogada" quando há —
 * isso faria o auto-pass tirar uma jogada legal do jogador. Por isso nível e
 * custo usam `canPayLevel`/`effectiveCost` (os mesmos de `playCommand`), que
 * já aplicam reduções dinâmicas (`dynamicCost`/`dynamicLevel`, ex. GD01-016,
 * ST08-001). Toda redução nova de custo/nível TEM que entrar por esses dois
 * helpers, senão o auto-pass diverge do motor. O que não é checado aqui
 * (alvos legais, custos não-recurso como descarte/destruição) erra pro lado
 * seguro: conta como "tem jogada".
 *
 * Aceita `ViewGameState` (cliente): cartas ocultas são puladas — no cliente
 * só a mão do próprio viewer é conhecida, então chamar isto pro OPONENTE a
 * partir de uma view dá resposta incompleta (nunca vê a mão dele). As
 * condições de `dynamicCost`/`dynamicLevel` (`isBoardConditionMet`) só leem
 * zonas públicas (battleArea/baseSection/trash/combat), então o cast pra
 * `GameState` abaixo é seguro.
 */
export function playerHasActionStepPlay(
  state: GameState | ViewGameState,
  player: PlayerId,
  specs: EffectSpec[],
): boolean {
  const rulesState = state as GameState;
  const p = state.players[player];
  if (!p) return false;
  const activeResources = p.resourceArea.filter((r) => !isHiddenCard(r) && !r.rested).length;

  for (const card of p.hand) {
    if (isHiddenCard(card)) continue;
    if (card.def.cardType !== "COMMAND") continue;
    if (!card.def.triggerKeywords?.includes("Action")) continue;
    if (!canPayLevel(rulesState, player, card.def)) continue;
    if (activeResources < effectiveCost(card.def, rulesState, player)) continue;
    if (commandCostUnpayable(rulesState, player, card.def.code, "Action", specs)) continue;
    return true;
  }

  for (const zone of ["battleArea", "baseSection"] as const) {
    for (const card of p[zone]) {
      if (isHiddenCard(card)) continue;
      if (card.def.oncePerTurn && card.usedKeywordsThisTurn.includes("Activate·Action")) continue;
      const payable = findTriggerSpecs(specs, card.def.code, "Activate·Action").some(
        (spec) => !(costRestsSelf(spec) && card.rested) && activeResources >= specResourceCost(spec),
      );
      if (payable) return true;
    }
  }

  return false;
}

/**
 * Grava a decisão de 【Burst】 do defensor pra 1ª shield da fila; o resto fica em
 * `queuedInstanceIds`. `pendingDestroyed` carrega os 【Destroyed】 do mesmo Damage
 * Step, disparados quando a fila de 【Burst】 esvazia (docs/44).
 */
function setPendingBurst(
  state: GameState,
  player: PlayerId,
  shieldIds: string[],
  pendingDestroyed: DestroyedInBattle[] = [],
): GameState {
  const [first, ...rest] = shieldIds;
  const card = findCard(state, first);
  return applyEvent(state, {
    type: "SET_PENDING_DECISION",
    player,
    decision: {
      kind: "burst",
      cardInstanceId: first,
      cardDef: card.def,
      choices: [],
      queuedInstanceIds: rest,
      pendingDestroyed,
    },
  });
}

/**
 * docs/47 Fase 6 — converte `combat.pendingTriggerChoices` (Sinanju
 * `damageChosenEnemyUnit`, Akihiro Altland `retrieveFromTrash`) numa pausa
 * `PendingDecision.abilityResolution`. Reusa os MESMOS campos de fila já
 * existentes (`needsTarget`/`legalTargets` — mesma UI de "escolha 1 alvo" já
 * usada por 【When Paired】/【Attack】; `trashSearch` — mesma UI de busca na
 * lixeira de GD01-067) pra não precisar de nenhuma mudança em
 * `AbilityResolutionModal.tsx`. `specId` é sintético, nunca existe em `specs`
 * — `resolveAbility` reconhece essas entradas pelo campo `combatTrigger` e
 * compila o `action` bruto direto, sem `dispatchTrigger`.
 */
function pauseForCombatTriggerChoices(state: GameState, player: PlayerId, choices: PendingCombatTriggerChoice[]): GameState {
  const queue = choices.map((choice, i) => {
    const specId = `${choice.sourceInstanceId}-combatTrigger-${i}`;
    const base = {
      sourceInstanceId: choice.sourceInstanceId,
      specId,
      label: choice.label,
      optional: false,
      combatTrigger: choice,
    };
    if (choice.action.kind === "retrieveFromTrash") {
      return { ...base, needsTarget: false, targetScope: "enemyUnit" as const, legalTargets: [], trashSearch: { legalTrashIds: choice.legalCandidates, label: choice.label } };
    }
    return { ...base, needsTarget: true, targetScope: "enemyUnit" as const, legalTargets: choice.legalCandidates };
  });
  const next = applyEvent(state, {
    type: "SET_PENDING_DECISION",
    player,
    decision: { kind: "abilityResolution", trigger: "CombatTrigger", queue },
  });
  if (next.combat) next.combat.pendingTriggerChoices = undefined;
  return next;
}

/**
 * docs/47 Fase 6 — ponto único de saída do Damage Step: Burst → Destroyed →
 * escolha de gatilho de combate (Sinanju/Akihiro Altland) → Battle End.
 * Chamado depois que o chamador já processou Burst/Destroyed pra este passo.
 */
function finishDamageStep(
  next: GameState,
  actingPlayer: PlayerId,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  if (next.gameOver) return next;
  if (next.pendingDecision[actingPlayer] || next.pendingDecision[otherPlayer(actingPlayer)]) return next;
  if (next.combat?.pendingTriggerChoices?.length) {
    return pauseForCombatTriggerChoices(next, next.combat.attackingPlayer, next.combat.pendingTriggerChoices);
  }
  if (next.combat?.step !== "damage") return next;
  // W2b — reações de combate ("when this Unit deals battle damage / destroys …"), uma por vez:
  // se uma pausa pra escolha, as seguintes ficam em `combat.pendingReactions` e voltam aqui
  // quando `resolveAbility` fecha a decisão.
  while (next.combat?.pendingReactions?.length) {
    const [occ, ...rest] = next.combat.pendingReactions;
    next = { ...next, combat: { ...next.combat, pendingReactions: rest } };
    next = dispatchReactions(next, [occ], specs, { predicateResolver, targetFilterResolver });
    if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return next;
    if (next.combat?.step !== "damage") return next;
  }
  return resolveBattleEndStep(next);
}

/** End Step pausado por decisão (W2a): Action Step do fim de turno já fechado, fora de combate, ainda na End Phase. */
function pausedInEndStep(state: GameState): boolean {
  return state.phase === "end" && state.endPhaseAction === null && !state.combat;
}
