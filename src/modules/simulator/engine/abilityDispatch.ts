/* "Dispara agora, ou PAUSA pra o jogador resolver" — vocabulário compartilhado
 * entre 【When Paired】 (ao parear Piloto, `deploy.ts`) e 【Attack】 (ao declarar
 * ataque, `actions.ts`), e reaproveitável por qualquer gatilho futuro que possa
 * ser optativo ou precisar de alvo escolhido num momento separado da ação.
 *
 * Regra: se algum EffectSpec do `trigger` é `optional` OU consome
 * `ctx.targets.target` E o alvo não veio pronto (`opts.targets`), grava
 * `PendingDecision.abilityResolution` pro `player` — o jogador ordena os efeitos
 * simultâneos, escolhe o alvo de cada um e ativa/pula os optativos. Os demais
 * (self / mandatório sem alvo) resolvem na hora, antes da pausa. */
import { dispatchTrigger, findTriggerSpecs, specOncePerTurnMarker, specsHaveReactions, specsListenTo } from "./dispatcher";
import {
  callsChoicePrimitive,
  callsNeedChoice,
  callsNeedNamedTarget,
  computeLegalTargets,
  costRestsSecondaryTarget,
  discardCandidateHandIds,
  availableModeValues,
  isFollowUpTrigger,
  matchesCardDefFilter,
  peekAndReorderDeck,
  revealFilter,
  resolvePlayerRef,
  specActiveCalls,
  specChoicePrimitive,
  specNeedsChoice,
  specNeedsNamedTarget,
  trashExileChoice,
} from "./effectSpec";
import type { EffectContext, EffectSpec, PredicateResolver, PrimitiveCall, ReactionEvent, TargetFilterResolver } from "./effectSpec";
import { compileActions, resolveTargetCount } from "./effectSpec";
import { applyEvent, applyEvents, findCard } from "./events";
import { TOKEN_EX_RESOURCE_CODE } from "./setup";
import type { CardInstance, DestroyedInBattle, GameEvent, GameState, PendingDecision, PlayerId, QueuedTrigger } from "./types";
import { effectivePilotDef, hasTrait, isActingAsPilot, otherPlayer, satisfiesLinkCondition, specPairGateOpen, trashCardDef } from "./types";

/**
 * Orçamento COMPARTILHADO (mesma referência ao longo de toda a árvore de
 * despacho de UMA ação de jogador) de quantos gatilhos já foram processados
 * — guarda de LARGURA (`MAX_QUEUE_BREADTH`), independente de recursão.
 * Objeto mutável de propósito: threadear um contador por valor por cima de
 * um motor de estado imutável obrigaria toda função de despacho (e seus
 * chamadores em deploy.ts/actions.ts/combat.ts) a devolver uma tupla
 * `{state, count}` em vez de só `GameState` — mudança bem maior que o guard
 * em si. O objeto é descartado no fim de cada ação; nunca sobrevive a ela.
 */
export interface TriggerQueueBudget {
  count: number;
}

/** W8 — GD05-124: Bases que podem ser descansadas no lugar de uma Unit no custo "Rest N of your Units" desta fonte */
export function substituteBasesForRestCost(state: GameState, player: PlayerId, spec: EffectSpec, sourceInstanceId: string): string[] {
  if (!costRestsSecondaryTarget(spec) || state.activePlayer !== player) return [];
  const source = findCard(state, sourceInstanceId);
  return (state.players[player].baseSection ?? [])
    .filter((b) => !b.rested && !!b.def.restInsteadOfUnitCost && hasTrait(source, b.def.restInsteadOfUnitCost.sourceTrait, state))
    .map((b) => b.instanceId);
}

/** W7 (C9) — há continuação pendente (modo escolhido, "If you do …") desta carta: a habilidade ainda não terminou */
export function awaitingFollowUpOf(state: GameState, sourceInstanceId: string): boolean {
  return (["A", "B"] as PlayerId[]).some((p) => {
    const d = state.pendingDecision[p];
    return d?.kind === "abilityResolution" && isFollowUpTrigger(d.trigger) && d.queue.some((q) => q.sourceInstanceId === sourceInstanceId);
  });
}

type AbilityQueueEntry = Extract<PendingDecision, { kind: "abilityResolution" }>["queue"][number];

/**
 * CR 10-1-6-5 — efeitos simultâneos do mesmo jogador resolvem UM POR VEZ, e cada escolha é feita na hora de
 * resolver. Depois que um efeito da fila resolve, as opções dos que faltam são recalculadas sobre o estado novo.
 * Entradas de custo/combate/continuação ficam como estão.
 */
export function refreshQueueEntry(
  state: GameState,
  q: AbilityQueueEntry,
  specs: EffectSpec[],
  opts: { targetFilterResolver?: TargetFilterResolver; predicateResolver?: PredicateResolver },
): AbilityQueueEntry {
  if (q.costStage || q.costPaid || q.combatTrigger) return q;
  const spec = specs.find((s) => s.id === q.specId);
  if (!spec) return q;
  let source: CardInstance;
  try {
    source = findCard(state, q.sourceInstanceId);
  } catch {
    return q; // saiu do jogo (removida): CR 10-1-6-4, o efeito segue com o que já tinha
  }
  const ctx: EffectContext = {
    state,
    controller: source.owner,
    sourceInstanceId: q.sourceInstanceId,
    turnNumber: state.turnNumber,
    targets: { ...(q.implicitTargets ?? {}) },
  };
  const activeCalls = specActiveCalls(spec, ctx, opts.predicateResolver);
  const fresh = buildQueueEntry(state, source.owner, spec, q.sourceInstanceId, opts.targetFilterResolver, activeCalls, q.implicitTargets, specs);
  return { ...fresh, optional: q.optional, label: q.label };
}

/** o que o jogador vê para escolher numa entrada da fila — mudou, a escolha feita antes não vale mais */
export function queueEntryOptionsSignature(q: AbilityQueueEntry): string {
  return JSON.stringify([
    q.needsTarget,
    q.legalTargets,
    q.secondaryTarget?.legalTargets,
    q.handChoice?.legalHandIds,
    q.handDiscard?.legalHandIds,
    q.trashSearch?.legalTrashIds,
    q.deckTopReveal?.revealableIds,
    q.deckReorder?.topCards.map((c) => c.instanceId),
    q.enumChoice?.options.map((o) => o.value),
    q.trashExile?.legalTrashIds,
  ]);
}

/**
 * Monta a entrada da fila de `abilityResolution` pra 1 spec interativo. Se o
 * spec usa `deployFromHandTriggered`/`lookAtTopFilterReveal`, calcula aqui (no
 * servidor, uma única vez) o conjunto de cartas elegíveis — `resolveAbility`
 * valida a escolha do cliente contra ele, nunca confia cegamente.
 */
function buildQueueEntry(
  state: GameState,
  player: PlayerId,
  spec: EffectSpec,
  sourceInstanceId: string,
  targetFilterResolver?: TargetFilterResolver,
  activeCalls?: PrimitiveCall[],
  implicitTargets?: Record<string, string[]>,
  /** W7 — todos os specs (modos disponíveis do `chooseMode`, FAQ GD05-102/106) */
  allSpecs?: EffectSpec[],
): AbilityQueueEntry {
  const needsTarget = activeCalls ? callsNeedNamedTarget(activeCalls) : specNeedsNamedTarget(spec);
  const entry: AbilityQueueEntry = {
    sourceInstanceId,
    specId: spec.id,
    label: spec.sourceText,
    optional: spec.optional ?? false,
    needsTarget,
    targetScope: spec.targetScope ?? "enemyUnit",
    legalTargets: needsTarget ? computeLegalTargets(state, spec, player, targetFilterResolver, sourceInstanceId, implicitTargets) : [],
    targetCount: resolveTargetCount(state, spec, player, sourceInstanceId),
    implicitTargets,
    // docs/47 Fase 5 — ST05-010 Mikazuki Augus 【When Paired】: 2º pool de alvo
    // com escopo PRÓPRIO, igual ao já usado por Command (GD01-103/112), agora
    // também no caminho de fila (gatilho automático pausado).
    secondaryTarget: spec.secondaryTarget
      ? {
          name: spec.secondaryTarget.name,
          targetScope: spec.secondaryTarget.targetScope,
          sequential: spec.secondaryTarget.sequential,
          ...(spec.secondaryTarget.count ? { count: spec.secondaryTarget.count } : {}),
          ...(spec.secondaryTarget.uniqueNames ? { uniqueNames: true } : {}),
          legalTargets: [
            ...computeLegalTargets(
              state,
              { targetScope: spec.secondaryTarget.targetScope, targetFilter: spec.secondaryTarget.targetFilter },
              player,
              targetFilterResolver,
              sourceInstanceId,
            ),
            ...substituteBasesForRestCost(state, player, spec, sourceInstanceId),
          ],
        }
      : undefined,
  };
  // W9 — "exile N … from your trash" com mais de N elegíveis: o jogador escolhe quais
  const exile = trashExileChoice(state, spec, player, activeCalls);
  if (exile) entry.trashExile = { ...exile, label: spec.sourceText };

  const choice = activeCalls ? callsChoicePrimitive(activeCalls) : specChoicePrimitive(spec);
  if (!choice) return entry;

  // GD02-071 Gundam Mk-II (AEUG) (`pairFromHandSearch`) reusa o MESMO shape de
  // `deployFromHandTriggered` — busca na MÃO inteira, só muda o destino (parear
  // com a fonte, não ir pra battleArea sozinha). Achado da revalidação Sprint 2
  // Fase 7: antes deste branch, o op nunca tinha uma entrada de fila própria —
  // `buildQueueEntry` caía no fallback de `moveWithinDeck`/`deckReorder` (só
  // funcionava via `resolveEffectSpec` chamado direto em teste, nunca pela UI real).
  if (choice.op === "deployFromHandTriggered" || choice.op === "pairFromHandSearch") {
    const chooser = resolvePlayerRef(choice.player, player);
    const wantsPilot = choice.op === "pairFromHandSearch";
    // W8 — GD05-130: `filter.cardType: "BASE"` deploya Base da mão
    const wantedType = wantsPilot ? "PILOT" : choice.filter.cardType === "BASE" ? "BASE" : "UNIT";
    const legalHandIds = state.players[chooser].hand
      .filter((c) => c.def.cardType === wantedType && matchesCardDefFilter(c.def, choice.filter))
      .map((c) => c.instanceId);
    return { ...entry, handChoice: { legalHandIds, label: spec.sourceText } };
  }

  if (choice.op === "lookAtTopFilterReveal") {
    const chooser = resolvePlayerRef(choice.player, player);
    const topCards = peekAndReorderDeck(state, chooser, choice.count);
    const filter = revealFilter(choice, state, sourceInstanceId);
    const revealableIds = topCards.filter((c) => matchesCardDefFilter(c.def, filter)).map((c) => c.instanceId);
    return {
      ...entry,
      deckTopReveal: { topCards, revealableIds, count: choice.count, label: spec.sourceText, ...(choice.maxReveal ? { max: choice.maxReveal } : {}) },
    };
  }

  if (choice.op === "discardNamed") {
    // W6 (GD05-111) — o Command em resolução ainda está na mão até o fim do efeito: não descarta a si mesmo
    const resolvingCommand = state.players[player].hand.find((c) => c.instanceId === entry.sourceInstanceId && c.def.cardType === "COMMAND");
    // W7 (C10) — "They discard 1": a mão é a de quem descarta (oponente do controlador), não a do controlador
    const discarder = resolvePlayerRef(choice.player, player);
    const rawCandidates = discardCandidateHandIds(spec, state, discarder, implicitTargets, activeCalls).filter(
      (id) => id !== resolvingCommand?.instanceId,
    );
    // Lote 5 (docs/debates 2026-09-13) — GD01-023 "Discard 1 (Zeon)/(Neo Zeon) Unit card"
    // (custo com filtro): restringe os candidatos, se o spec pedir.
    const legalHandIds = choice.filter ? rawCandidates.filter((id) => matchesCardDefFilter(findCard(state, id).def, choice.filter!)) : rawCandidates;
    // "If you discard a (Special Move) … with this effect" (GD05-097): o traço que rende o efeito extra, pra quem decide
    const rewardTrait = /^chosenHasTrait:discard:(.+)$/.exec(spec.condition?.predicate ?? "")?.[1];
    return {
      ...entry,
      handDiscard: {
        n: choice.n,
        legalHandIds,
        label: spec.sourceText,
        ...(rewardTrait ? { rewardTrait } : {}),
      },
    };
  }

  if (choice.op === "chooseMode") {
    const available = availableModeValues(state, spec, player, allSpecs ?? [], sourceInstanceId, targetFilterResolver) ?? [];
    return {
      ...entry,
      enumChoice: {
        key: choice.key,
        options: choice.options.filter((o) => !allSpecs || available.includes(o.value)).map((o) => ({ value: o.value, label: o.label })),
        label: spec.sourceText,
      },
    };
  }

  if (choice.op === "spawnTokenChoice") {
    return {
      ...entry,
      enumChoice: {
        key: choice.key,
        options: choice.options.map((o) => ({ value: o.value, label: o.label })),
        label: spec.sourceText,
      },
    };
  }

  // Lote 5 (docs/debates 2026-09-13) — GD01-045: mesmo shape de lookAtTopFilterReveal,
  // só que o destino da carta escolhida é battleArea (deploy), não a mão.
  if (choice.op === "deployFromTopFilterReveal") {
    const chooser = resolvePlayerRef(choice.player, player);
    const topCards = peekAndReorderDeck(state, chooser, choice.count);
    const revealableIds = topCards
      .filter((c) => c.def.cardType === "UNIT" && matchesCardDefFilter(c.def, choice.filter))
      .map((c) => c.instanceId);
    return { ...entry, deckTopReveal: { topCards, revealableIds, count: choice.count, label: spec.sourceText } };
  }

  // GD01-067 — busca na lixeira (zona inteira, sempre visível, sem "topo N").
  // GD01-023 (pairFromTrashSearch) reusa o MESMO shape — só muda o destino (parear
  // com a fonte, não ir pra mão), a candidatura/validação de escolha é idêntica.
  // GD02-096/GD02-110 (deployFromTrashPayingCost) também reusa — destino é deploy
  // pagando o custo da carta escolhida, mas a busca/candidatura é a mesma coisa.
  if (choice.op === "searchTrashToHand" || choice.op === "pairFromTrashSearch" || choice.op === "deployFromTrashPayingCost") {
    const chooser = resolvePlayerRef(choice.player, player);
    const legalTrashIds = state.players[chooser].trash
      .filter(
        (c) =>
          (choice.op !== "deployFromTrashPayingCost" || c.def.cardType === "UNIT" || (c.def.cardType === "BASE" && choice.filter.cardType === "BASE")) &&
          matchesCardDefFilter(trashCardDef(state, c), choice.filter),
      )
      .map((c) => c.instanceId);
    return { ...entry, trashSearch: { legalTrashIds, label: spec.sourceText } };
  }

  // GD04-067 — Unit card com alguma das keywords em QUALQUER trash (ruling Q277)
  if (choice.op === "copyKeywordsFromTrashCard") {
    const legalTrashIds = [...state.players.A.trash, ...state.players.B.trash]
      .filter((c) => c.def.cardType === "UNIT" && choice.keywords.some((k) => (c.def.effectKeywords ?? []).includes(k)))
      .map((c) => c.instanceId);
    return { ...entry, trashSearch: { legalTrashIds, label: spec.sourceText } };
  }

  // GD01-039 — a posição em si (top/bottom) é a escolha; reusa enumChoice com opções fixas. "Look at the top
  // card": a carta vista vai junto (antes a tela só mostrava as opções e o jogador escolhia às cegas).
  if (choice.op === "moveTopCardToChosenPosition") {
    const owner = resolvePlayerRef(choice.player, player);
    return {
      ...entry,
      enumChoice: {
        key: choice.optionsKey,
        options: (choice.positions ?? ["top", "bottom"]).map((value) => ({
          value,
          label: value === "top" ? "Topo do deck" : value === "bottom" ? "Fundo do deck" : "Trash",
        })),
        label: spec.sourceText,
        topCards: state.players[owner].deck.slice(0, 1),
      },
    };
  }

  // moveWithinDeck nomeado — ST02-015 tem 2 (topo + fundo) = 1 reordenação.
  const reorderPool =
    activeCalls ?? [...(spec.cost ?? []), ...(spec.condition?.then ?? []), ...(spec.condition?.else ?? []), ...spec.actions];
  const reorderCalls = reorderPool.filter(
    (c): c is Extract<typeof c, { op: "moveWithinDeck" }> => c.op === "moveWithinDeck" && c.target.kind === "named",
  );
  const slots = reorderCalls.map((c) => ({
    name: c.target.kind === "named" ? c.target.name : "",
    position: c.position,
  }));
  const topCards = peekAndReorderDeck(state, player, slots.length);
  return { ...entry, deckReorder: { topCards, slots, label: spec.sourceText } };
}

export interface AbilitySource {
  code: string;
  instanceId: string;
  /**
   * Lote 5 (docs/debates 2026-09-13) — GD01-005: alvo(s) que o motor já resolveu
   * (não o jogador) ANTES de despachar este gatilho — ex. `{ formerPairedPilot: [id] }`,
   * o Pilot que estava pareado com a Unit destruída (ver `DestroyedInBattle.formerPairedPilotId`).
   * Mesclado em `ctx.targets`/`AbilityQueueEntry.implicitTargets` tanto no caminho
   * imediato quanto no caminho de fila (`deferOrDispatchAbilities`).
   */
  implicitTargets?: Record<string, string[]>;
}

export function deferOrDispatchAbilities(
  state: GameState,
  player: PlayerId,
  trigger: string,
  sources: AbilitySource[],
  specs: EffectSpec[],
  opts: {
    targets?: Record<string, string[]>;
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
    /** W7 (C10) — quem toma a decisão (padrão: `player`, o controlador). A fila é montada pelo controlador. */
    decider?: PlayerId;
    /** origem da continuação (ver `DispatchOptions.parentTrigger`) */
    parentTrigger?: string;
  } = {},
): GameState {
  const cascadeDepth = opts.cascadeDepth ?? 0;
  const queueBudget = opts.queueBudget ?? { count: 0 };
  const guarded = checkTriggerLoopGuard(state, cascadeDepth, queueBudget);
  if (guarded) return guarded;

  const entries = sources.flatMap((s) =>
    findTriggerSpecs(specs, s.code, trigger)
      .filter((spec) => specPairGateOpen(state, findCard(state, s.instanceId), spec))
      .map((spec) => ({ spec, sourceInstanceId: s.instanceId, implicitTargets: s.implicitTargets })),
  );
  if (entries.length === 0) return state;

  const dispatchOpts = {
    targets: opts.targets,
    predicateResolver: opts.predicateResolver,
    targetFilterResolver: opts.targetFilterResolver,
    allSpecs: specs,
    cascadeDepth,
    queueBudget,
    parentTrigger: opts.parentTrigger,
  };

  // Avalia as chamadas ativas de cada spec no contexto atual
  const entriesWithCalls = entries.map(({ spec, sourceInstanceId, implicitTargets }) => {
    const ctx: EffectContext = {
      state,
      controller: player,
      sourceInstanceId,
      turnNumber: state.turnNumber,
      targets: { ...(opts.targets ?? {}), ...(implicitTargets ?? {}) },
    };
    const activeCalls = specActiveCalls(spec, ctx, opts.predicateResolver);
    return { spec, sourceInstanceId, activeCalls, implicitTargets };
  });

  // Descarta specs cujo efeito é incondicionalmente vazio no estado atual
  // (ex: condição falhou e não tem `else` nem `actions` fora da condição).
  // W12 — com custo ("Rest this Base: If …", ST12-016) a ativação acontece e o custo é pago; só o "If" falha.
  // Antes a ativação virava um no-op sem custo, sempre legal — o bot repetia sem fim (achado do fuzz).
  const activeEntries = entriesWithCalls.filter(({ spec, activeCalls, sourceInstanceId }) => {
    if (spec.condition && activeCalls.length === 0 && !(spec.cost ?? []).length) return false;
    // Q522: "Choose 1 X and 1 Y" só ativa se os dois alvos existem. Com custo, o 2º alvo é o custo e segue o fluxo dele.
    const second = spec.secondaryTarget;
    if (second && !second.sequential && !(spec.cost ?? []).length) {
      const pool = computeLegalTargets(state, { targetScope: second.targetScope, targetFilter: second.targetFilter }, player, opts.targetFilterResolver, sourceInstanceId);
      if (pool.length === 0) return false;
    }
    return true;
  });
  if (activeEntries.length === 0) return state;

  const interactive = activeEntries.filter(
    ({ spec, activeCalls }) =>
      // W8 — custo "Rest N of your Units" sem alvo próprio (GD05-001) também é escolha do jogador
      (spec.optional ?? false) ||
      callsNeedNamedTarget(activeCalls) ||
      callsNeedChoice(activeCalls) ||
      costRestsSecondaryTarget(spec) ||
      // W9 — escolha das cartas a exilar do trash
      !!trashExileChoice(state, spec, player, activeCalls),
  );

  // alvo já veio pronto (compat com testes/IA) ou nada precisa de interação: resolve tudo na hora.
  if (interactive.length === 0 || opts.targets) {
    let next = state;
    for (const { spec, sourceInstanceId, implicitTargets } of activeEntries) {
      queueBudget.count += 1;
      const guardedIter = checkTriggerLoopGuard(next, cascadeDepth, queueBudget);
      if (guardedIter) return guardedIter;
      next = dispatchTrigger(next, sourceInstanceId, trigger, [spec], {
        ...dispatchOpts,
        targets: { ...(dispatchOpts.targets ?? {}), ...(implicitTargets ?? {}) },
      });
      if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return next; // 【Destroyed】 fora de combate pausou (ou guard estourou)
    }
    return next;
  }

  // CR 10-1-6-5 — com algum efeito que pede escolha, TODOS os simultâneos vão pra fila: o jogador escolhe a ordem
  // (antes os automáticos resolviam sempre primeiro). Command e continuação são um texto só: automáticos na frente.
  // Só há simultaneidade entre cartas diferentes: os specs de uma mesma carta são partes do mesmo texto, em ordem.
  const simultaneous =
    trigger !== "Main" &&
    trigger !== "Action" &&
    trigger !== "Burst" &&
    !trigger.startsWith("Activate") &&
    !isFollowUpTrigger(trigger) &&
    new Set(activeEntries.map((e) => e.sourceInstanceId)).size > 1;
  const queued = simultaneous ? activeEntries : interactive;
  let next = state;
  for (const { spec, sourceInstanceId, implicitTargets } of activeEntries.filter((e) => !queued.includes(e))) {
    queueBudget.count += 1;
    const guardedIter = checkTriggerLoopGuard(next, cascadeDepth, queueBudget);
    if (guardedIter) return guardedIter;
    next = dispatchTrigger(next, sourceInstanceId, trigger, [spec], {
      ...dispatchOpts,
      targets: { ...(dispatchOpts.targets ?? {}), ...(implicitTargets ?? {}) },
    });
    if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return next;
  }
  return applyEvents(next, [
    {
      type: "SET_PENDING_DECISION",
      player: opts.decider ?? player,
      decision: {
        kind: "abilityResolution",
        trigger,
        // V0 (docs/25): candidatos legais (alvo em campo, carta da mão, topo do
        // deck) calculados UMA VEZ aqui, no servidor — a UI só lista,
        // `resolveAbility` valida contra isto (nunca confia no cliente).
        queue: queued.map(({ spec, sourceInstanceId, activeCalls, implicitTargets }) =>
          buildQueueEntry(state, player, spec, sourceInstanceId, opts.targetFilterResolver, activeCalls, implicitTargets, specs),
        ),
      },
    },
  ]);
}

/**
 * Paga o custo de `spec` e só então abre (ou resolve) o efeito, sem cobrar de novo (`costPaid`). Regra do "：": o
 * custo se cumpre antes da escolha do alvo — "Rest this Base：Choose 1…" descansa a Base antes de pedir o alvo.
 * `targets` traz as escolhas do custo já feitas (Unit do custo, cartas a exilar).
 */
export function payCostThenDefer(
  state: GameState,
  player: PlayerId,
  trigger: string,
  spec: EffectSpec,
  sourceInstanceId: string,
  opts: {
    targets?: Record<string, string[]>;
    costResourceIds?: string[];
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
  } = {},
): GameState {
  const ctx: EffectContext = {
    state,
    controller: player,
    sourceInstanceId,
    turnNumber: state.turnNumber,
    targets: opts.targets ?? {},
    costResourceIds: opts.costResourceIds,
  };
  let next = applyEvents(state, compileActions(spec.cost ?? [], ctx));
  // o 2º alvo só sai junto com o custo quando ELE é a escolha do custo ("Rest 1 friendly Unit："); em
  // "①：Choose 1 of your Unit tokens and 1 enemy Unit" (ST13-001) ele é do efeito e fica
  const costless: EffectSpec = { ...spec, cost: undefined, ...(costRestsSecondaryTarget(spec) ? { secondaryTarget: undefined } : {}) };
  const implicitTargets =
    costRestsSecondaryTarget(spec) && spec.secondaryTarget && opts.targets?.[spec.secondaryTarget.name]
      ? { [spec.secondaryTarget.name]: opts.targets[spec.secondaryTarget.name] }
      : undefined;
  next = deferOrDispatchAbilities(next, player, trigger, [{ code: findCard(next, sourceInstanceId).def.code, instanceId: sourceInstanceId, implicitTargets }], [costless], {
    predicateResolver: opts.predicateResolver,
    targetFilterResolver: opts.targetFilterResolver,
  });
  const effectStage = next.pendingDecision[player];
  if (effectStage?.kind !== "abilityResolution") return next;
  return applyEvents(next, [
    {
      type: "SET_PENDING_DECISION",
      player,
      decision: { ...effectStage, queue: effectStage.queue.map((e) => (e.specId === spec.id ? { ...e, costPaid: true } : e)) },
    },
  ]);
}

/**
 * Ativação com custo de escolha ("Rest 1 friendly Unit：Choose 1 enemy Unit…"): primeiro só o custo. A decisão traz a
 * escolha da Unit do custo (`secondaryTarget`), sem o alvo do efeito — ele é escolhido depois do custo pago (ver
 * `resolveAbility`, `costStage`). Pedido do Willen (2026-10-25): o que vem antes do "：" é custo e se cumpre primeiro.
 */
export function openCostStage(
  state: GameState,
  player: PlayerId,
  trigger: string,
  spec: EffectSpec,
  sourceInstanceId: string,
  specs: EffectSpec[],
  opts: { predicateResolver?: PredicateResolver; targetFilterResolver?: TargetFilterResolver } = {},
): GameState {
  const entry = buildQueueEntry(state, player, spec, sourceInstanceId, opts.targetFilterResolver, undefined, undefined, specs);
  return applyEvents(state, [
    {
      type: "SET_PENDING_DECISION",
      player,
      decision: {
        kind: "abilityResolution",
        trigger,
        queue: [{ ...entry, optional: false, needsTarget: false, legalTargets: [], targetCount: undefined, costStage: true }],
      },
    },
  ]);
}

/**
 * Compara o estado imediatamente ANTES de aplicar os eventos do Damage Step
 * com o de DEPOIS e devolve as Units que saíram da Battle Area pro trash neste
 * passo (mortes de batalha, `pairedPilotFollowEvents`, Breach letal,
 * combatTrigger letal). `wasPaired`/`wasLinkUnit`/`formerPairedPilotId` vêm do
 * snapshot de antes — depois do `DESTROY_CARD` a Unit já perdeu `pairedPilotId`.
 * Units devolvidas pra mão/deck (não pro trash) NÃO contam como destruídas.
 */
/** estado de pareamento de uma carta no snapshot `state` — Unit olha o Piloto dela; Piloto olha a Unit (E7) */
function pairingOf(card: CardInstance, state: GameState): { wasPaired: boolean; wasLinkUnit: boolean } {
  if (card.pairedPilotId) {
    const pilot = findCard(state, card.pairedPilotId);
    return { wasPaired: true, wasLinkUnit: satisfiesLinkCondition(effectivePilotDef(pilot), card.def) };
  }
  if (card.pairedUnitId) {
    const unit = findCard(state, card.pairedUnitId);
    return { wasPaired: true, wasLinkUnit: satisfiesLinkCondition(effectivePilotDef(card), unit.def) };
  }
  return { wasPaired: false, wasLinkUnit: false };
}

export function collectDestroyed(before: GameState, after: GameState): DestroyedInBattle[] {
  const out: DestroyedInBattle[] = [];
  for (const pid of ["A", "B"] as PlayerId[]) {
    const stillInPlay = new Set([...after.players[pid].battleArea, ...after.players[pid].baseSection].map((c) => c.instanceId));
    const inTrashNow = new Set(after.players[pid].trash.map((c) => c.instanceId));
    // Base também tem 【Destroyed】 (GD02-126/127) — antes só a Battle Area era vista. Mas a Base
    // que sai porque OUTRA entrou no lugar (CR 11-5-2-1, rules management) não é "destruída".
    const baseReplaced = after.players[pid].baseSection.some(
      (b) => !before.players[pid].baseSection.some((old) => old.instanceId === b.instanceId),
    );
    const candidates = [...before.players[pid].battleArea, ...(baseReplaced ? [] : before.players[pid].baseSection)];
    for (const card of candidates) {
      if (stillInPlay.has(card.instanceId)) continue;
      if (!inTrashNow.has(card.instanceId)) continue;
      const { wasPaired, wasLinkUnit } = pairingOf(card, before);
      out.push({
        instanceId: card.instanceId,
        owner: pid,
        wasPaired,
        wasLinkUnit,
        formerPairedPilotId: card.pairedPilotId,
        ...(card.pairedUnitId ? { formerPairedUnitId: card.pairedUnitId } : {}),
      });
    }
  }
  return out;
}

/** Nome legado (só combate). Alias de `collectDestroyed` — a comparação é a mesma. */
export const collectDestroyedInBattle = collectDestroyed;

/**
 * Compara `before`/`after` e devolve as Units (de QUALQUER lado) que ganharam um
 * `pairedPilotId` novo neste passo (evento `PAIR_CARDS`) — não interessa QUEM
 * pareou, só QUAL Unit passou a estar pareada. Usado por
 * `dispatchAnyPairingFromEffect` (GD01-065 "When you pair a Pilot with this Unit
 * or one of your white Units, ...", Lote 5, docs/debates 2026-09-13).
 */
export function collectNewPairings(before: GameState, after: GameState): { owner: PlayerId; unitInstanceId: string }[] {
  const out: { owner: PlayerId; unitInstanceId: string }[] = [];
  for (const pid of ["A", "B"] as PlayerId[]) {
    const beforePairs = new Map(before.players[pid].battleArea.map((c) => [c.instanceId, c.pairedPilotId]));
    for (const card of after.players[pid].battleArea) {
      if (card.def.cardType !== "UNIT") continue;
      if (card.pairedPilotId && card.pairedPilotId !== beforePairs.get(card.instanceId)) {
        out.push({ owner: pid, unitInstanceId: card.instanceId });
      }
    }
  }
  return out;
}

/**
 * Despacha `EffectSpec.trigger: "AnyPairing"` pra toda Unit do CONTROLLER com
 * `CardDef.onAnyPairing` — reage a QUALQUER `PAIR_CARDS` do próprio controller
 * (não só quando a própria fonte é a Unit pareada), gateado por
 * `requiresPairedUnitColor` (cor da Unit RECÉM-pareada; "this Unit or one of your
 * white Units" colapsa pra isso, já que a própria fonte também tem essa cor).
 * `CardDef.oncePerTurn` (mecanismo já existente, `dispatchTrigger`) cobre o "Once
 * per Turn" — GD01-065. Chamado depois de QUALQUER `PAIR_CARDS` real: `deploy.ts`
 * (Pilot jogado da mão) e `dispatcher.ts` (qualquer EffectSpec cujas primitivas
 * pareiem, ex. `pairFromTrashSearch` de GD01-023).
 */
export function dispatchAnyPairingFromEffect(
  before: GameState,
  after: GameState,
  specs: EffectSpec[],
  opts: {
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
  } = {},
): GameState {
  const newPairings = collectNewPairings(before, after);
  if (newPairings.length === 0) return after;

  let next = after;
  for (const np of newPairings) {
    const pairedUnit = findCard(next, np.unitInstanceId);
    const reactive = next.players[np.owner].battleArea.filter(
      (c) =>
        c.def.cardType === "UNIT" &&
        c.def.onAnyPairing &&
        // `deferOrDispatchAbilities` (ao contrário de `dispatchTrigger`) não checa
        // `oncePerTurn` sozinho — sem isso, uma 2ª ativação no mesmo turno pausaria
        // pra escolha de novo mesmo já tendo sido usada (a marcação só acontece
        // DEPOIS, quando `resolveAbility` finalmente chama `dispatchTrigger`).
        !(c.def.oncePerTurn && c.usedKeywordsThisTurn.includes("AnyPairing")) &&
        (!c.def.onAnyPairing.requiresPairedUnitColor || c.def.onAnyPairing.requiresPairedUnitColor === pairedUnit.def.color),
    );
    if (reactive.length === 0) continue;
    next = deferOrDispatchAbilities(
      next,
      np.owner,
      "AnyPairing",
      reactive.map((c) => ({ code: c.def.code, instanceId: c.instanceId })),
      specs,
      opts,
    );
    if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return next;
  }
  // W2a (C1) — "when you pair a Pilot … with one of your Units" (GD03-124): o Piloto é a carta do evento
  const pairedPilots = newPairings
    .map((np) => ({ np, pilotId: findCard(next, np.unitInstanceId).pairedPilotId }))
    .filter((p): p is { np: (typeof newPairings)[number]; pilotId: string } => !!p.pilotId);
  // W8.5 — "when a friendly … Unit links" (ST06-015): o pareamento formou Link Unit
  const linked = newPairings.filter((np) => {
    const unit = findCard(next, np.unitInstanceId);
    return !!unit.pairedPilotId && satisfiesLinkCondition(effectivePilotDef(findCard(next, unit.pairedPilotId)), unit.def);
  });
  return dispatchReactions(
    next,
    [
      ...pairedPilots.map(({ np, pilotId }) => ({ event: "pilotPaired" as const, subjectId: pilotId, owner: np.owner })),
      ...linked.map((np) => ({ event: "unitLinked" as const, subjectId: np.unitInstanceId, owner: np.owner })),
    ],
    specs,
    opts,
  );
}

/**
 * E6 — pareamento feito por EFEITO (`pairFromHandSearch`/`pairFromTrashSearch`) dispara os
 * mesmos 【When Paired】 (Unit + Pilot) e 【When Linked】 (se formou Link Unit) que o
 * pareamento da jogada normal (`deploy.ts`). Antes só o "AnyPairing" reativo disparava.
 */
export function dispatchPairingTriggersFromEffect(
  before: GameState,
  after: GameState,
  specs: EffectSpec[],
  opts: {
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
  } = {},
): GameState {
  return drainQueuedTriggers(after, pairingTriggerEntries(before, after), specs, opts);
}

/** 【When Paired】 (+ 【When Linked】 se formou Link) de cada pareamento novo entre `before` e `after` */
export function pairingTriggerEntries(before: GameState, after: GameState): QueuedTrigger[] {
  const entries: QueuedTrigger[] = [];
  for (const np of collectNewPairings(before, after)) {
    const unit = findCard(after, np.unitInstanceId);
    if (!unit.pairedPilotId) continue;
    const pilot = findCard(after, unit.pairedPilotId);
    const sources = [
      { code: unit.def.code, instanceId: unit.instanceId },
      { code: pilot.def.code, instanceId: pilot.instanceId },
    ];
    entries.push({ owner: np.owner, trigger: "When Paired", sources });
    if (satisfiesLinkCondition(effectivePilotDef(pilot), unit.def)) entries.push({ owner: np.owner, trigger: "When Linked", sources });
  }
  return entries;
}

/** pendura `entries` na decisão pendente (a que acabou de pausar) — elas disparam quando ela fechar */
export function attachQueuedTriggers(state: GameState, entries: QueuedTrigger[]): GameState {
  if (entries.length === 0) return state;
  for (const p of ["A", "B"] as PlayerId[]) {
    const d = state.pendingDecision[p];
    if (d && (d.kind === "abilityResolution" || d.kind === "triggerOrder")) {
      return { ...state, pendingDecision: { ...state.pendingDecision, [p]: { ...d, queuedTriggers: [...(d.queuedTriggers ?? []), ...entries] } } };
    }
  }
  return state;
}

/** despacha a fila em ordem; se um deles pausar, o resto fica pendurado na nova decisão */
export function drainQueuedTriggers(
  state: GameState,
  entries: QueuedTrigger[],
  specs: EffectSpec[],
  opts: {
    targets?: Record<string, string[]>;
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
  } = {},
): GameState {
  let next = state;
  for (let i = 0; i < entries.length; i++) {
    if (next.gameOver) return next;
    const entry = entries[i];
    next = deferOrDispatchAbilities(next, entry.owner, entry.trigger, entry.sources, specs, { ...opts, decider: entry.decider });
    if (next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, entries.slice(i + 1));
  }
  return next;
}

/**
 * docs/debates/2026-09-12 e 2026-09-13 — incidente real de travamento de ~4h
 * num playtest manual: a guarda `MAX_TRIGGER_CHUNKS` tinha sido consensuada
 * (95%) e nunca chegou a virar código; o único guard existente
 * (`MAX_DESTROYED_CHAIN`, removido nesta mudança) só cobria a cascata
 * 【Destroyed】→【Destroyed】, deixando sem teto o encadeamento 【Burst】→【Deploy】
 * e qualquer par de efeitos que se retrigassem mutuamente. `MAX_CASCADE_DEPTH`
 * e `MAX_QUEUE_BREADTH` generalizam pra QUALQUER cadeia de gatilho, com 2
 * eixos independentes (2º debate, achado do Gemini): um Board Wipe late-game
 * legítimo pode gerar dezenas de gatilhos em LARGURA (sem loop nenhum) — só a
 * PROFUNDIDADE de recursão é sintoma real de loop infinito.
 */
export const MAX_CASCADE_DEPTH = 12;
/** Teto de LARGURA — total de gatilhos processados numa única ação, mesmo sem recursão (ex.: Board Wipe destruindo várias Units pareadas de uma vez). */
export const MAX_QUEUE_BREADTH = 150;

/** Lançada quando o guard anti-loop estoura em ambiente de teste — falha alta e legível em vez de travar o worker/CI. Carrega os últimos eventos do `eventLog` pra facilitar o repro. */
export class TriggerLoopException extends Error {
  readonly recentEvents: GameEvent[];

  constructor(message: string, recentEvents: GameEvent[]) {
    super(message);
    this.name = "TriggerLoopException";
    this.recentEvents = recentEvents;
  }
}

/**
 * Guarda anti-loop-infinito de despacho de gatilhos. Chamado no topo de todo
 * método de despacho recursivo (`dispatchTrigger`, `dispatchDestroyedTriggers`,
 * `deferOrDispatchAbilities`) antes de processar mais um gatilho.
 *
 * - Em teste (`NODE_ENV === "test"`): lança `TriggerLoopException` — o teste
 *   falha com mensagem clara em vez de travar o worker inteiro.
 * - Em partida real: devolve o estado com `GAME_OVER`/`winner: null`/
 *   `reason: "trigger_loop_guard"` — empate determinístico, a mesma resolução
 *   que TCGs físicos usam pra loop sem progresso (nunca crash pro jogador).
 *
 * Devolve `null` quando os dois tetos ainda não estouraram (segue normal).
 */
export function checkTriggerLoopGuard(
  state: GameState,
  cascadeDepth: number,
  queueBudget: TriggerQueueBudget,
): GameState | null {
  if (cascadeDepth <= MAX_CASCADE_DEPTH && queueBudget.count <= MAX_QUEUE_BREADTH) return null;

  const cause =
    cascadeDepth > MAX_CASCADE_DEPTH
      ? `profundidade de cascata (${cascadeDepth}) excedeu MAX_CASCADE_DEPTH (${MAX_CASCADE_DEPTH})`
      : `largura da fila de gatilhos (${queueBudget.count}) excedeu MAX_QUEUE_BREADTH (${MAX_QUEUE_BREADTH})`;
  const recentEvents = state.eventLog.slice(-20);

  const isTestEnv = (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV === "test";

  if (isTestEnv) {
    throw new TriggerLoopException(
      `Loop de gatilhos detectado: ${cause}. Últimos ${recentEvents.length} eventos anexados em .recentEvents.`,
      recentEvents,
    );
  }

  return applyEvents(state, [{ type: "GAME_OVER", winner: null, reason: "trigger_loop_guard" }]);
}

/**
 * docs/45 — 【Destroyed】 disparado FORA do Damage Step: `dispatchTrigger`
 * (dispatcher.ts) chama isto depois de aplicar os eventos de CADA EffectSpec
 * (Close Combat 【Main】, Rewloola 【Deploy】, GD01-044 Kshatriya 【When Paired】…).
 * O Damage Step tem caminho próprio (`actions.ts` → `dispatchDestroyedTriggers`
 * direto) e NUNCA passa por aqui — `resolveDamageStep`/Breach/`combatTriggerEvents`
 * não usam `dispatchTrigger`.
 *
 * `wasPaired`/`wasLinkUnit` vêm do snapshot `before` (a Unit perde `pairedPilotId`
 * ao ir pro trash) — habilitam o gate 【During Pair】【Destroyed】 (ST04-009 Miguel's
 * Ginn) e 【During Link】【Destroyed】 (GD01-005 Unicorn Gundam), respectivamente.
 */
export function dispatchDestroyedFromEffect(
  before: GameState,
  after: GameState,
  specs: EffectSpec[],
  opts: {
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
    /**
     * W7 — o efeito que destruiu (ausente = regra de jogo / custo). `damagedIds`: Units que esse efeito destruiu por
     * DANO — essas não contam como "destroyed by an effect" (FAQ GD05-054: só "destroy it"; CR 13-2-5-1 separa
     * "destroyed by damage or an effect").
     */
    effectSource?: { controller: PlayerId; sourceId: string; damagedIds?: string[] };
  } = {},
): GameState {
  // W7 — todas as destruídas seguem: além do 【Destroyed】 impresso há o concedido (`Delayed:destroyed`, GD05-104) e as
  // reações "destroyed by an effect" (GD05-054), que o filtro antigo (só quem tinha 【Destroyed】 impresso) descartava
  const src = opts.effectSource;
  const destroyed = collectDestroyed(before, after).map((d) =>
    src && !(src.damagedIds ?? []).includes(d.instanceId) ? { ...d, byEffect: { controller: src.controller, sourceId: src.sourceId } } : d,
  );
  if (destroyed.length === 0) return after;
  const next = opts.effectSource ? markOwnUnitDestroyedByOwnEffect(before, after, destroyed) : after;
  return dispatchDestroyedTriggers(next, destroyed, specs, opts);
}

/** W7 — traits de "destroyed by one of your (X) card's effects" que alguma carta consulta (GD05-053/129) */
export const TRACKED_DESTROYER_TRAITS: readonly string[] = ["Neo Zeon"];

function markOwnUnitDestroyedByOwnEffect(before: GameState, state: GameState, destroyed: DestroyedInBattle[]): GameState {
  let next = state;
  for (const d of destroyed) {
    if (!d.byEffect || d.byEffect.controller !== d.owner) continue;
    if (findCard(before, d.instanceId).def.cardType !== "UNIT") continue;
    const destroyer = findCard(before, d.byEffect.sourceId);
    const traits = TRACKED_DESTROYER_TRAITS.filter((t) => hasTrait(destroyer, t, before));
    if (traits.length === 0) continue;
    next = applyEvent(next, { type: "MARK_OWN_UNIT_DESTROYED_BY_OWN_EFFECT", player: d.owner, traits, turn: next.turnNumber });
  }
  return next;
}

/**
 * Dispara 【Destroyed】 das Units destruídas num Damage Step (docs/44). Chamado
 * UMA vez por batalha (ver `actions.ts`), sempre DEPOIS do dano/Breach e da
 * fila de 【Burst】 — Comprehensive Rules: 【Burst】 e 【Destroyed】 do mesmo evento
 * são simultâneos e o jogador ativo os ordena; fixamos 【Burst】→【Destroyed】
 * (decisão documentada, evita interleave de duas pausas).
 *
 * - 【During Pair】【Destroyed】 (`spec.duringPair`): só dispara se `wasPaired`.
 * - 【During Link】【Destroyed】 (`spec.duringLink`): só dispara se `wasLinkUnit`
 *   (GD01-005 — mais estrito, exige o Pilot LINKADO, não qualquer Pilot).
 * - Sem pausa (ST04-009 Miguel's Ginn — `condition` + `draw`): resolve inline
 *   via `dispatchTrigger`.
 * - Com pausa (ST03-006 Char's Zaku Ⅱ — `lookAtTopFilterReveal`, `optional`):
 *   vira `PendingDecision.abilityResolution` com `deckTopReveal` pro dono,
 *   resolvida antes do Battle End Step (ver `resolveAbility` em `actions.ts`).
 *
 * Ordem: Units do jogador ativo primeiro. Se os DOIS lados têm 【Destroyed】 que
 * pausa no mesmo step (extremamente raro — exige 2 Char's Zaku Ⅱ mortas num
 * AoE, uma de cada lado), a do jogador ativo vira `abilityResolution` e a do
 * oponente entra em `queuedDestroyed` (FIFO): `resolveAbility` a dispara quando
 * a primeira fecha (docs/45). Nunca 2 `pendingDecision` simultâneos.
 */
export function dispatchDestroyedTriggers(
  state: GameState,
  destroyed: DestroyedInBattle[],
  specs: EffectSpec[],
  opts: {
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
  } = {},
): GameState {
  const cascadeDepth = opts.cascadeDepth ?? 0;
  const queueBudget = opts.queueBudget ?? { count: 0 };
  const guarded = checkTriggerLoopGuard(state, cascadeDepth, queueBudget);
  if (guarded) return guarded;

  const active = state.activePlayer;
  const ordered = [...destroyed].sort((a, b) => Number(b.owner === active) - Number(a.owner === active));
  const dispatchOpts = {
    predicateResolver: opts.predicateResolver,
    targetFilterResolver: opts.targetFilterResolver,
    allSpecs: specs,
    cascadeDepth,
    queueBudget,
  };

  let next = state;
  const interactiveByOwner: Record<PlayerId, AbilitySource[]> = { A: [], B: [] };
  // W7 (C9) — efeito concedido "■【Destroyed】…" (gatilho atrasado `destroyed`): entra na fila depois dos
  // 【Destroyed】 impressos e espera se algum deles pausar
  const delayed = [...delayedDestroyedEntries(state, ordered, specs), ...destroyedByEffectReactionEntries(state, ordered, specs, opts.targetFilterResolver)];

  for (const d of ordered) {
    const card = findCard(next, d.instanceId);
    const triggerSpecs = findTriggerSpecs(specs, card.def.code, "Destroyed").filter(
      (s) => !((s.duringPair ?? false) && !d.wasPaired) && !((s.duringLink ?? false) && !d.wasLinkUnit),
    );
    if (triggerSpecs.length === 0) continue;

    // Lote 5 (docs/debates 2026-09-13) — GD01-005: o Pilot que estava pareado
    // ANTES da destruição vira alvo implícito "formerPairedPilot", disponível
    // pra `moveZone`/`discardNamed` do spec sem escolha do jogador.
    const implicitTargets: Record<string, string[]> | undefined =
      d.formerPairedPilotId || d.byEffect || d.formerPairedUnitId
        ? {
            ...(d.formerPairedPilotId ? { formerPairedPilot: [d.formerPairedPilotId] } : {}),
            // W14b — GD07-055 【Destroyed】"If this is a Link Unit": vale o estado na destruição (o Piloto já saiu)
            ...(d.wasLinkUnit && triggerSpecs.some((s) => specReads(s, "destroyedWasLinkUnit")) ? { destroyedLinkUnit: [d.instanceId] } : {}),
            // W8.5 — GD03-099 (Piloto): "this Unit" = a Unit com que estava pareado
            ...(d.formerPairedUnitId ? { formerPairedUnit: [d.formerPairedUnitId] } : {}),
            // W7 — GD05-053 "If this Unit is destroyed by one of your (Neo Zeon) card's effects"
            ...(d.byEffect ? { destroyedBy: [d.byEffect.sourceId] } : {}),
          }
        : undefined;

    const interactive = triggerSpecs.filter(
      (s) => (s.optional ?? false) || specNeedsNamedTarget(s) || specNeedsChoice(s),
    );
    for (const spec of triggerSpecs.filter((s) => !interactive.includes(s))) {
      queueBudget.count += 1;
      const guardedIter = checkTriggerLoopGuard(next, cascadeDepth, queueBudget);
      if (guardedIter) return guardedIter;
      next = dispatchTrigger(next, d.instanceId, "Destroyed", [spec], {
        ...dispatchOpts,
        targets: implicitTargets ?? {},
      });
      if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, delayed); // encadeamento pausou (ou guard estourou)
    }
    if (interactive.length > 0) {
      interactiveByOwner[d.owner].push({ code: card.def.code, instanceId: d.instanceId, implicitTargets });
    }
  }

  const opp = otherPlayer(active);
  if (interactiveByOwner[active].length > 0) {
    next = deferOrDispatchAbilities(next, active, "Destroyed", interactiveByOwner[active], specs, {
      ...opts,
      cascadeDepth,
      queueBudget,
    });
  }
  if (interactiveByOwner[opp].length > 0) {
    const activePending = next.pendingDecision[active];
    if (activePending?.kind === "abilityResolution") {
      // FIFO (docs/45): a pausa do oponente entra na decisão do ativo; drenada por `resolveAbility`.
      next = applyEvents(next, [
        {
          type: "SET_PENDING_DECISION",
          player: active,
          decision: { ...activePending, queuedDestroyed: { owner: opp, sources: interactiveByOwner[opp] } },
        },
      ]);
    } else if (!next.pendingDecision.A && !next.pendingDecision.B) {
      next = deferOrDispatchAbilities(next, opp, "Destroyed", interactiveByOwner[opp], specs, {
        ...opts,
        cascadeDepth,
        queueBudget,
      });
    }
  }
  if (delayed.length === 0 || next.gameOver) return next;
  if (next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, delayed);
  return drainQueuedTriggers(next, delayed, specs, { ...opts, cascadeDepth, queueBudget });
}

const specReads = (spec: EffectSpec, predicate: string) =>
  [spec.condition, spec.condition2].some((c) => c?.predicate.split(";").includes(predicate));

/** W7 — "When one of your Units is destroyed by an effect" (GD05-054): reação `destroyedByEffect`, enfileirada como os atrasados */
function destroyedByEffectReactionEntries(
  state: GameState,
  destroyed: DestroyedInBattle[],
  specs: EffectSpec[],
  targetFilterResolver?: TargetFilterResolver,
): QueuedTrigger[] {
  if (!specsListenTo(specs, "destroyedByEffect")) return [];
  const out: QueuedTrigger[] = [];
  for (const d of destroyed) {
    if (!d.byEffect || findCard(state, d.instanceId).def.cardType !== "UNIT") continue;
    const occ: ReactionOccurrence = { event: "destroyedByEffect", subjectId: d.instanceId, owner: d.owner, effectController: d.byEffect.controller };
    const sources = reactionListeners(state, occ, specs, targetFilterResolver);
    if (sources.length > 0) out.push({ owner: d.owner, trigger: "Reaction:destroyedByEffect", sources });
  }
  return out;
}

/** W7 (C9) — gatilhos atrasados `destroyed` armados neste turno sobre as Units destruídas agora */
function delayedDestroyedEntries(state: GameState, destroyed: DestroyedInBattle[], specs: EffectSpec[]): QueuedTrigger[] {
  const out: QueuedTrigger[] = [];
  for (const d of destroyed) {
    for (const entry of state.players[d.owner].delayedReactions ?? []) {
      if (entry.turn !== state.turnNumber || (entry.subjectId && entry.subjectId !== d.instanceId)) continue;
      const spec = specs.find((s) => s.id === entry.specId);
      if (spec?.reaction?.event !== "destroyed") continue;
      if ((spec.duringLink && !d.wasLinkUnit) || (spec.duringPair && !d.wasPaired)) continue;
      out.push({
        owner: d.owner,
        trigger: "Delayed:destroyed",
        sources: [{ code: spec.cardCode, instanceId: entry.sourceId, implicitTargets: { reactionSubject: [d.instanceId] } }],
      });
    }
  }
  return out;
}

/**
 * Pro fluxo DIRETO/síncrono — sem pausa (Command 【Main】/【Action】, 【Burst】,
 * 【Activate·Main】/【Activate·Action】): filtra `specs` ANTES de despachar, pra
 * `dispatchTrigger` nunca tentar resolver um alvo nomeado que não é legal
 * agora (ou que nem foi escolhido). Mesma régua do V0 (docs/25) pro caminho
 * que NÃO passa por `deferOrDispatchAbilities`.
 *
 * - alvo legal existe mas nada foi escolhido, ou o escolhido não é legal ->
 *   lança (o cliente devia ter mostrado só os legais — se chegou aqui errado,
 *   é bug de UI ou tentativa de burlar; não aplica em silêncio).
 * - nenhum alvo legal existe agora -> spec sai do lote a despachar (efeito
 *   não ativa, regra oficial), SEM lançar erro — a carta/ação em si segue.
 * - spec não precisa de alvo nomeado -> passa direto, sem checagem nenhuma.
 */
export function filterDispatchableSpecs(
  state: GameState,
  cardCode: string,
  trigger: string,
  specs: EffectSpec[],
  controller: PlayerId,
  suppliedTargetIds: string[] | undefined,
  targetFilterResolver?: TargetFilterResolver,
  predicateResolver?: PredicateResolver,
  sourceInstanceId?: string,
): EffectSpec[] {
  return findTriggerSpecs(specs, cardCode, trigger).filter((spec) => {
    const ctx: EffectContext = {
      state,
      controller,
      sourceInstanceId: sourceInstanceId ?? "",
      turnNumber: state.turnNumber,
      targets: suppliedTargetIds ? { target: suppliedTargetIds } : {},
    };
    const activeCalls = specActiveCalls(spec, ctx, predicateResolver);
    // W12 — condição falsa: sem custo o spec sai do lote; com custo ("Rest this Base: If …") a ativação paga e nada mais
    if (spec.condition && activeCalls.length === 0) return (spec.cost ?? []).length > 0;
    if (!callsNeedNamedTarget(activeCalls)) return true;
    const legal = computeLegalTargets(state, spec, controller, targetFilterResolver, sourceInstanceId);
    if (legal.length === 0) return false;
    const chosen = suppliedTargetIds?.[0];
    if (!chosen || !legal.includes(chosen)) {
      throw new Error(`Alvo inválido pra ${spec.id} — escolha um dos alvos legais mostrados no tabuleiro.`);
    }
    // W13b — "Choose 1 to N"/"up to N": não passa do máximo de agora (GD06-118, N contado na hora)
    const count = resolveTargetCount(state, spec, controller, sourceInstanceId);
    if (count && (suppliedTargetIds ?? []).length > count.max) {
      throw new Error(`Escolha de alvos inválida pra ${spec.id} — no máximo ${count.max}.`);
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// W2a (C1) — gatilhos reativos ("when this Unit receives effect damage", "when one of your
// Units is rested by an enemy effect", "when you pair a Pilot…", "when one of your Units
// attacks"…). O evento é detectado onde acontece (efeito: `dispatchReactionsFromEffect`, no
// fim de cada spec de `dispatchTrigger`; ataque/pareamento/fim de turno: nos seus pontos), as
// cartas que escutam (`EffectSpec.reaction`) são achadas no lado do dono do evento, e o
// despacho é o MESMO de qualquer gatilho (`deferOrDispatchAbilities`: escolha, "you may",
// pausa). A carta do evento entra como alvo implícito `reactionSubject`.
// ---------------------------------------------------------------------------

export interface ReactionOccurrence {
  event: ReactionEvent;
  /** carta do evento (a Unit que recebeu dano / foi descansada / o Piloto pareado / a Unit que atacou) */
  subjectId: string;
  /** dono da carta do evento — quem escuta são as cartas DESTE lado */
  owner: PlayerId;
  /** quem controla o efeito que causou o evento (ausente = não foi efeito: ataque, pareamento, fim de turno) */
  effectController?: PlayerId;
  /** W2b — Unit inimiga que levou o dano de batalha / foi destruída (alvo implícito `battleVictim`) */
  victimId?: string;
  /** W5 — valor do evento (custo pago em `paidForUnitEffect`), alvo implícito `reactionAmount` */
  amount?: number;
  /** W12 — Piloto pareado com a carta do evento NO momento dele (a Unit pode já ter saído de jogo, Q436) */
  subjectPairedPilotId?: string;
  /** W14b — dano de efeito (o de <Breach> também); `ReactionSpec.battleDamageOnly` não reage */
  effectDamage?: boolean;
}

/**
 * Eventos causados por UM efeito (os `events` que `resolveEffectSpec` compilou pra ele): dano,
 * descanso e ativação de Unit em jogo. Dano/descanso/ativação que não muda nada (Unit já
 * descansada, já ativa) não conta. Limitação: um custo de "rest" do próprio spec entra como
 * "descansada por efeito" (nenhuma carta com reação a descanso paga custo assim hoje).
 */
export function collectEffectReactions(
  before: GameState,
  events: GameEvent[],
  effectController: PlayerId,
  after?: GameState,
  /** W12 — a carta do efeito (pra "this Unit destroys an enemy Unit with damage") */
  sourceInstanceId?: string,
): ReactionOccurrence[] {
  const out: ReactionOccurrence[] = [];
  const seen = new Set<string>();
  const push = (event: ReactionEvent, card: CardInstance) => {
    const key = `${event}:${card.instanceId}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ event, subjectId: card.instanceId, owner: card.owner, effectController });
  };
  // W8.5 — "when you draw with an effect" (ST08-011): 1 ocorrência por jogador que comprou do deck neste efeito
  for (const pid of ["A", "B"] as PlayerId[]) {
    const draw = events.find((e) => e.type === "DRAW_CARD" && e.player === pid && e.from === "deck" && e.instanceId);
    if (draw && draw.type === "DRAW_CARD" && draw.instanceId) {
      const drawn = before.players[pid].deck.find((c) => c.instanceId === draw.instanceId);
      if (drawn) push("drewByEffect", drawn);
    }
  }
  // estado de descanso acompanhado evento a evento (um efeito que descansa e depois ativa a
  // mesma Unit gera as 2 transições)
  const restedNow = new Map<string, boolean>();
  for (const e of events) {
    if (e.type !== "DAMAGE_UNIT" && e.type !== "REST_CARD" && e.type !== "SET_ACTIVE") continue;
    const card = before.players.A.battleArea.find((c) => c.instanceId === e.instanceId) ??
      before.players.B.battleArea.find((c) => c.instanceId === e.instanceId);
    if (!card || card.def.cardType !== "UNIT") continue;
    const wasRested = restedNow.get(card.instanceId) ?? card.rested;
    if (e.type === "DAMAGE_UNIT") {
      if (e.amount > 0) push("effectDamage", card); // W5 — dano reduzido a 0 não é "recebeu dano"
      if (e.amount > 0 && card.owner !== effectController) push("damagedByEnemy", card);
    }
    else if (e.type === "REST_CARD") {
      if (!wasRested) push("restedByEffect", card);
      restedNow.set(card.instanceId, true);
    } else {
      if (wasRested && !card.def.cannotBeSetActive) push("setActiveByEffect", card);
      restedNow.set(card.instanceId, false);
    }
  }
  // W12 — ST13-012 "When an enemy Unit is destroyed with effect damage": a Unit que levou dano neste efeito e foi destruída
  {
    const damagedNow = new Set(events.flatMap((e) => (e.type === "DAMAGE_UNIT" && e.amount > 0 ? [e.instanceId] : [])));
    for (const e of events) {
      if (e.type !== "DESTROY_CARD" || !damagedNow.has(e.instanceId)) continue;
      const victim = before.players.A.battleArea.find((c) => c.instanceId === e.instanceId) ?? before.players.B.battleArea.find((c) => c.instanceId === e.instanceId);
      if (!victim || victim.def.cardType !== "UNIT") continue;
      out.push({ event: "enemyDestroyedByEffectDamage", subjectId: victim.instanceId, owner: otherPlayer(victim.owner), effectController });
    }
  }
  // W12 — "when this Unit destroys an enemy Unit with damage" por EFEITO (Q437/Q439): a fonte é a Unit, ou o Piloto pareado com ela
  if (sourceInstanceId) {
    const source = [...before.players.A.battleArea, ...before.players.B.battleArea].find((c) => c.instanceId === sourceInstanceId);
    const unit = source && (source.def.cardType === "UNIT" ? source : source.pairedUnitId ? findCard(before, source.pairedUnitId) : undefined);
    const damaged = new Set(events.flatMap((e) => ((e.type === "DAMAGE_UNIT" || e.type === "DAMAGE_BASE") && e.amount > 0 ? [e.instanceId] : [])));
    if (unit && unit.def.cardType === "UNIT") {
      const enemySide = before.players[otherPlayer(unit.owner)];
      const paired = unit.pairedPilotId ? { subjectPairedPilotId: unit.pairedPilotId } : {};
      for (const e of events) {
        if (e.type !== "DESTROY_CARD" || !damaged.has(e.instanceId)) continue;
        const victim = enemySide.battleArea.find((c) => c.instanceId === e.instanceId);
        if (victim && victim.def.cardType === "UNIT") {
          const occ = { subjectId: unit.instanceId, owner: unit.owner, effectController, victimId: victim.instanceId, ...paired };
          out.push({ event: "destroyedEnemyWithDamage", ...occ }, { event: "destroyedEnemyCardWithDamage", ...occ });
        } else if (enemySide.baseSection.some((b) => b.instanceId === e.instanceId)) {
          // W13b — Base inimiga destruída por dano de efeito da Unit (GD06-020, Q496/Q497)
          out.push({ event: "destroyedEnemyCardWithDamage", subjectId: unit.instanceId, owner: unit.owner, effectController, ...paired });
        }
      }
      // W13b — escudo inimigo destruído por dano de efeito da Unit ("deal N damage to the first card in … shield area")
      if (events.some((e) => e.type === "DAMAGE_SHIELD" && e.player !== unit.owner) && enemySide.shields.length > 0) {
        out.push({ event: "destroyedEnemyCardWithDamage", subjectId: unit.instanceId, owner: unit.owner, effectController, ...paired });
      }
    }
  }
  // W5 — "when one of your Units is deployed": Unit que entrou na Battle Area por este efeito
  if (after) {
    for (const pid of ["A", "B"] as PlayerId[]) {
      const had = new Set(before.players[pid].battleArea.map((c) => c.instanceId));
      for (const u of after.players[pid].battleArea) {
        if (u.def.cardType === "UNIT" && !had.has(u.instanceId)) push("unitDeployed", u);
      }
    }
  }
  // W5 (C6) — "when you place an EX Resource": o EX novo (só existe no estado depois do efeito)
  if (after && events.some((e) => e.type === "SPAWN_TOKEN" && e.def.code === TOKEN_EX_RESOURCE_CODE)) {
    for (const pid of ["A", "B"] as PlayerId[]) {
      const had = new Set(before.players[pid].resourceArea.map((c) => c.instanceId));
      for (const r of after.players[pid].resourceArea) {
        if (r.def.code === TOKEN_EX_RESOURCE_CODE && !had.has(r.instanceId)) push("exResourcePlaced", r);
      }
    }
  }
  return out;
}

function reactionMatches(
  state: GameState,
  listener: CardInstance,
  spec: EffectSpec,
  occ: ReactionOccurrence,
  targetFilterResolver?: TargetFilterResolver,
): boolean {
  const reaction = spec.reaction;
  if (!reaction || reaction.event !== occ.event) return false;
  // carta que saiu de jogo no próprio evento (CR 10-1-6-4) não tem como provar que estava pareada
  // (`specPairGateOpen` abre pra quem está fora da Battle Area): 【During Pair/Link】 não reage
  // W12 — exceto quando o evento lembra o Piloto pareado no momento (combate: Q436 "even when both Units are destroyed")
  const rememberedPilot = listener.instanceId === occ.subjectId ? occ.subjectPairedPilotId : undefined;
  if ((spec.duringPair || spec.duringLink) && listener.zone !== "battleArea") {
    if (!rememberedPilot) return false;
    if (spec.duringLink && !satisfiesLinkCondition(effectivePilotDef(findCard(state, rememberedPilot)), listener.def)) return false;
  }
  if (reaction.pairedPilotMinLevel !== undefined) {
    const pilotId = rememberedPilot ?? listener.pairedPilotId;
    if (!pilotId || (findCard(state, pilotId).def.level ?? 0) < reaction.pairedPilotMinLevel) return false;
  }
  if (spec.oncePerTurn && listener.usedKeywordsThisTurn.includes(specOncePerTurnMarker(spec))) return false;
  if (listener.def.oncePerTurn && listener.usedKeywordsThisTurn.includes(spec.trigger)) return false;
  // "this Unit" num Piloto é a Unit pareada
  const selfUnitId = isActingAsPilot(listener) ? listener.pairedUnitId : listener.instanceId;
  if (reaction.subject === "self" && occ.subjectId !== selfUnitId && occ.subjectId !== listener.instanceId) return false;
  if (reaction.subject === "friendlyOther" && (occ.subjectId === listener.instanceId || occ.subjectId === selfUnitId)) return false;
  if (reaction.battleDamageOnly && (occ.effectDamage || occ.effectController)) return false;
  if (reaction.byEnemyEffect && (!occ.effectController || occ.effectController === listener.owner)) return false;
  if (reaction.turn === "yours" && state.activePlayer !== listener.owner) return false;
  if (reaction.turn === "opponents" && state.activePlayer === listener.owner) return false;
  if (reaction.subjectFilter) {
    const subject = findCard(state, occ.subjectId);
    const ok = targetFilterResolver?.(reaction.subjectFilter, subject, {
      state,
      sourceInstanceId: listener.instanceId,
      targets: { reactionSubject: [occ.subjectId] },
    });
    if (!ok) return false;
  }
  return true;
}

/** Cartas do lado do dono do evento (Battle Area + Base) com um spec que reage a ele. */
export function reactionListeners(
  state: GameState,
  occ: ReactionOccurrence,
  specs: EffectSpec[],
  targetFilterResolver?: TargetFilterResolver,
): AbilitySource[] {
  const side = state.players[occ.owner];
  const trigger = `Reaction:${occ.event}`;
  const out: AbilitySource[] = [];
  // a própria carta do evento escuta mesmo se já saiu de jogo no mesmo evento (CR 10-1-6-4 — ex.
  // GD03-052 destruída na troca de dano ainda destrói a inimiga)
  const inPlay = [...side.battleArea, ...(side.baseSection ?? [])];
  const subject = findCard(state, occ.subjectId);
  const candidates = inPlay.some((c) => c.instanceId === subject.instanceId) ? inPlay : [...inPlay, subject];
  for (const card of candidates) {
    const cardSpecs = findTriggerSpecs(specs, card.def.code, trigger);
    if (!cardSpecs.some((spec) => reactionMatches(state, card, spec, occ, targetFilterResolver))) continue;
    const implicitTargets: Record<string, string[]> = { reactionSubject: [occ.subjectId] };
    if (occ.victimId) implicitTargets.battleVictim = [occ.victimId];
    if (occ.amount !== undefined) implicitTargets.reactionAmount = [String(occ.amount)];
    out.push({ code: card.def.code, instanceId: card.instanceId, implicitTargets });
  }
  return out;
}

/**
 * Despacha as reações de `occurrences` — jogador ativo primeiro (CR 10-1-6-6). Se uma reação
 * pausa pra decisão, as seguintes do MESMO lote se perdem (mesma dívida de `attachQueuedTriggers`,
 * registrada; na prática um efeito dispara 1 reação por vez).
 */
export function dispatchReactions(
  state: GameState,
  occurrences: ReactionOccurrence[],
  specs: EffectSpec[],
  opts: {
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
  } = {},
): GameState {
  const listened = occurrences.filter((o) => specsListenTo(specs, o.event));
  if (listened.length === 0) return state;
  const active = state.activePlayer;
  const ordered = [...listened].sort((a, b) => Number(b.owner === active) - Number(a.owner === active));
  let next = state;
  for (const occ of ordered) {
    const sources = reactionListeners(next, occ, specs, opts.targetFilterResolver);
    if (sources.length > 0) {
      next = deferOrDispatchAbilities(next, occ.owner, `Reaction:${occ.event}`, sources, specs, opts);
      if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return next;
    }
    const delayed = delayedListeners(next, occ, specs, opts.targetFilterResolver);
    if (delayed.length > 0) {
      next = deferOrDispatchAbilities(next, occ.owner, `Delayed:${occ.event}`, delayed, specs, opts);
      if (next.gameOver || next.pendingDecision.A || next.pendingDecision.B) return next;
    }
  }
  return next;
}

/** W5 — gatilhos atrasados (`grantDelayedReaction`) do lado do dono do evento, armados neste turno */
export function delayedListeners(state: GameState, occ: ReactionOccurrence, specs: EffectSpec[], targetFilterResolver?: TargetFilterResolver): AbilitySource[] {
  const out: AbilitySource[] = [];
  for (const entry of state.players[occ.owner].delayedReactions ?? []) {
    if (entry.turn !== state.turnNumber) continue;
    const spec = specs.find((s) => s.id === entry.specId);
    if (!spec?.reaction || spec.reaction.event !== occ.event) continue;
    if (entry.subjectId && entry.subjectId !== occ.subjectId) continue;
    if (spec.reaction.battleDamageOnly && (occ.effectDamage || occ.effectController)) continue;
    if (spec.reaction.subjectFilter) {
      const ok = targetFilterResolver?.(spec.reaction.subjectFilter, findCard(state, occ.subjectId), {
        state,
        sourceInstanceId: entry.sourceId,
        targets: { reactionSubject: [occ.subjectId] },
      });
      if (!ok) continue;
    }
    const implicitTargets: Record<string, string[]> = { reactionSubject: [occ.subjectId] };
    if (occ.victimId) implicitTargets.battleVictim = [occ.victimId];
    out.push({ code: spec.cardCode, instanceId: entry.sourceId, implicitTargets });
  }
  return out;
}

/**
 * W5 — "when this Unit or one of your Units is deployed" pela jogada da mão (`deployCard`): as reações
 * entram como gatilho enfileirado (`QueuedTrigger`) — se o 【Deploy】 da própria carta pausou pra escolha,
 * esperam na fila da decisão.
 */
export function unitDeployedEntries(state: GameState, unitId: string, specs: EffectSpec[], targetFilterResolver?: TargetFilterResolver): QueuedTrigger[] {
  if (!specsListenTo(specs, "unitDeployed")) return [];
  const unit = findCard(state, unitId);
  if (unit.def.cardType !== "UNIT" || unit.zone !== "battleArea") return [];
  const sources = reactionListeners(state, { event: "unitDeployed", subjectId: unitId, owner: unit.owner }, specs, targetFilterResolver);
  return sources.length ? [{ owner: unit.owner, trigger: "Reaction:unitDeployed", sources }] : [];
}

/**
 * W7 — "After activating this card's 【Main】, you may pair this card from your trash with one of your (MF) Units"
 * (GD05-112/113/121/122): gatilho `AfterMain` da Command depois que ela resolveu e foi pro trash. Se outra decisão
 * pausou no caminho, espera na fila dela.
 */
export function dispatchAfterMain(
  state: GameState,
  commandId: string,
  specs: EffectSpec[],
  opts: { predicateResolver?: PredicateResolver; targetFilterResolver?: TargetFilterResolver } = {},
  /** W13a — GD06-119 "After activating this card's 【Action】…" (gatilho `AfterAction`) */
  played: "Main" | "Action" = "Main",
): GameState {
  if (state.gameOver) return state;
  const card = findCard(state, commandId);
  const trigger = `After${played}`;
  if (card.zone !== "trash" || findTriggerSpecs(specs, card.def.code, trigger).length === 0) return state;
  const sources = [{ code: card.def.code, instanceId: commandId }];
  if (state.pendingDecision.A || state.pendingDecision.B) {
    return attachQueuedTriggers(state, [{ owner: card.owner, trigger, sources }]);
  }
  return deferOrDispatchAbilities(state, card.owner, trigger, sources, specs, opts);
}

/**
 * W7 — traits de Command que alguma carta consulta ("When you activate a (Special Move) Command's 【Main】/【Action】"; W14a: (Shuffle Alliance), GD07-074).
 * Só esses são registrados: um evento a cada Command jogada mudaria o log (e o golden) sem ninguém ler.
 */
export const TRACKED_COMMAND_TRAITS: readonly string[] = ["Special Move", "Shuffle Alliance"];

export function markCommandTraitsActivated(state: GameState, commandId: string): GameState {
  const card = findCard(state, commandId);
  if (card.def.cardType !== "COMMAND") return state;
  const traits = (card.def.traits ?? []).filter((t) => TRACKED_COMMAND_TRAITS.includes(t));
  if (traits.length === 0) return state;
  return applyEvent(state, { type: "MARK_COMMAND_TRAITS_ACTIVATED", player: card.owner, traits, turn: state.turnNumber });
}

/**
 * W5 (C6) — "when you play and activate a Command card": o Command já resolveu e está no trash.
 * Chamado pelos 2 caminhos de `playCommand` (síncrono e pausado pra escolha).
 */
export function dispatchCommandActivated(
  stateIn: GameState,
  commandId: string,
  specs: EffectSpec[],
  opts: { predicateResolver?: PredicateResolver; targetFilterResolver?: TargetFilterResolver; traitsAlreadyMarked?: boolean } = {},
): GameState {
  if (stateIn.gameOver) return stateIn;
  const state = opts.traitsAlreadyMarked ? stateIn : markCommandTraitsActivated(stateIn, commandId);
  const card = findCard(state, commandId);
  const occ: ReactionOccurrence = { event: "commandActivated", subjectId: commandId, owner: card.owner };
  // auditoria A8 — a resolução pausou numa cascata (ex. 【Destroyed】 com escolha): a reação espera na fila da decisão
  if (state.pendingDecision.A || state.pendingDecision.B) {
    if (!specsListenTo(specs, "commandActivated")) return state;
    const sources = reactionListeners(state, occ, specs, opts.targetFilterResolver);
    return sources.length ? attachQueuedTriggers(state, [{ owner: card.owner, trigger: "Reaction:commandActivated", sources }]) : state;
  }
  return dispatchReactions(state, [occ], specs, opts);
}

/**
 * W5 (C6) — "when you pay ① or more for one of your Units' effects": o spec que resolveu tinha
 * `payResourceCost` no custo e é efeito de Unit (a própria, ou o texto do Piloto pareado nela).
 */
/**
 * W5 — quanto o controlador pagou em Recursos neste efeito: Recursos SEUS descansados + EX Resources seus
 * removidos (`payResourceCostEvents`). Vale para custo (`cost`) e para pagamento dentro do efeito
 * ("You may pay ①. If you do…", GD04-074).
 */
export function resourcePaymentAmount(before: GameState, events: GameEvent[], controller: PlayerId): number {
  const own = new Map(before.players[controller].resourceArea.map((r) => [r.instanceId, r]));
  let paid = 0;
  for (const e of events) {
    if (e.type === "REST_CARD" && own.get(e.instanceId) && !own.get(e.instanceId)?.rested) paid += 1;
    else if (e.type === "REMOVE_CARD_FROM_GAME" && own.get(e.instanceId)?.def.code === TOKEN_EX_RESOURCE_CODE) paid += 1;
  }
  return paid;
}

export function paidForUnitEffectOccurrence(state: GameState, sourceInstanceId: string, paid: number): ReactionOccurrence | null {
  if (paid <= 0) return null;
  const source = findCard(state, sourceInstanceId);
  const unitId = source.def.cardType === "UNIT" ? source.instanceId : isActingAsPilot(source) ? source.pairedUnitId : undefined;
  if (!unitId) return null;
  return { event: "paidForUnitEffect", subjectId: unitId, owner: source.owner, amount: paid };
}

/** As reações que UM efeito causou (chamado por `dispatchTrigger` depois de aplicar os eventos do spec). */
export function dispatchReactionsFromEffect(
  before: GameState,
  after: GameState,
  events: GameEvent[],
  effectController: PlayerId,
  specs: EffectSpec[],
  opts: {
    /** W12 — a carta do efeito ("this Unit destroys an enemy Unit with damage") */
    sourceInstanceId?: string;
    predicateResolver?: PredicateResolver;
    targetFilterResolver?: TargetFilterResolver;
    cascadeDepth?: number;
    queueBudget?: TriggerQueueBudget;
  } = {},
): GameState {
  if (!specsHaveReactions(specs)) return after;
  return dispatchReactions(after, collectEffectReactions(before, events, effectController, after, opts.sourceInstanceId), specs, opts);
}

/**
 * W2a (C1) — "At the end of the turn …" (End Step, antes do Repair). Só specs sem escolha
 * (sem alvo, sem "you may", sem escolha de mão/deck): uma pausa aqui travaria a troca de turno.
 * Jogador ativo primeiro (CR 10-1-6-6).
 */
export function runEndOfTurnReactions(
  state: GameState,
  specs: EffectSpec[],
  predicateResolver?: PredicateResolver,
  targetFilterResolver?: TargetFilterResolver,
): GameState {
  const delayedEnd = (["A", "B"] as PlayerId[]).some((p) => (state.players[p].delayedReactions ?? []).length > 0);
  if (!delayedEnd && !specsListenTo(specs, "endOfTurn")) return state;
  let next = state;
  const active = state.activePlayer;
  // W8 — reações com escolha ("you may choose 1 of your … Units", GD05-051): ficam pra uma decisão no fim (o End Step
  // espera e `resolveAbility` retoma o fim de turno — `pausedInEndStep`)
  const interactive: QueuedTrigger[] = [];
  for (const owner of [active, otherPlayer(active)]) {
    for (const unit of next.players[owner].battleArea.filter((c) => c.def.cardType === "UNIT")) {
      const occ: ReactionOccurrence = { event: "endOfTurn", subjectId: unit.instanceId, owner };
      for (const src of reactionListeners(next, occ, specs, targetFilterResolver)) {
        const listener = findCard(next, src.instanceId);
        const all = findTriggerSpecs(specs, listener.def.code, "Reaction:endOfTurn");
        const auto = all.filter((s) => !(s.optional ?? false) && !specNeedsNamedTarget(s) && !specNeedsChoice(s));
        if (auto.length < all.length && !interactive.some((q) => q.sources.some((x) => x.instanceId === src.instanceId))) {
          interactive.push({ owner, trigger: "Reaction:endOfTurn", sources: [src] });
        }
        if (auto.length === 0) continue;
        next = dispatchTrigger(next, src.instanceId, "Reaction:endOfTurn", auto, {
          targets: src.implicitTargets,
          predicateResolver,
          targetFilterResolver,
          allSpecs: specs,
        });
        if (next.gameOver) return next;
      }
    }
    // W5 — gatilhos atrasados de fim de turno (GD04-069); W8.5 — os com escolha vão pra mesma decisão do fim de turno
    for (const entry of next.players[owner].delayedReactions ?? []) {
      if (entry.turn !== next.turnNumber) continue;
      const spec = specs.find((s) => s.id === entry.specId);
      if (!spec || spec.reaction?.event !== "endOfTurn") continue;
      if ((spec.optional ?? false) || specNeedsNamedTarget(spec) || specNeedsChoice(spec)) {
        interactive.push({ owner, trigger: spec.trigger, sources: [{ code: findCard(next, entry.sourceId).def.code, instanceId: entry.sourceId }] });
        continue;
      }
      next = dispatchTrigger(next, entry.sourceId, spec.trigger, [spec], { predicateResolver, targetFilterResolver, allSpecs: specs });
      if (next.gameOver) return next;
    }
  }
  if (interactive.length === 0 || next.gameOver) return next;
  if (next.pendingDecision.A || next.pendingDecision.B) return attachQueuedTriggers(next, interactive);
  return drainQueuedTriggers(next, interactive, specs, { predicateResolver, targetFilterResolver });
}
