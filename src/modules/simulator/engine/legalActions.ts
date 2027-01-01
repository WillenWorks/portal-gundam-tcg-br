import type { AttackTarget, CardInstance, GameState, PlayerId } from "./types";
import { effectiveCost, effectiveDeployCost, effectivePilotDef, hasKeyword, satisfiesLinkCondition, specPairGateOpen } from "./types";
import type { EffectSpec, PredicateResolver, TargetFilterResolver } from "./effectSpec";
import { commandCostUnpayable,
  commandMissingRequiredTarget, commandHasNoAvailableMode, computeLegalTargets, costRestsSecondaryTarget, costTargetShortfall, exileCostChoiceFirst, exileCostShortfall, resolveTargetCount, specNeedsNamedTarget, trashExileChoice } from "./effectSpec";
import { findTriggerSpecs, specOncePerTurnMarker } from "./dispatcher";
import { findCard } from "./events";
import { attackIneligibilityReason, attackTargetError, canActivateBlocker, damagedBlockerBarred } from "./combat";
import { canPayLevel } from "./deploy";
import { costRestsSelf, specResourceCost } from "./costs";
import { applyPlayerAction, type PlayerAction } from "./actions";

/**
 * Enumerador de ações legais (docs/44, Fase 1 — §3.3). Dado `state` + `seat`,
 * devolve TODA `PlayerAction` que `applyPlayerAction` aceitaria agora daquele
 * assento. É a fundação do bot heurístico (Fase 2), do fuzzing de regressão
 * (`scripts/gundam-fuzz.mjs`) e do MCTS (Fase 5) — o desenho é "dado o estado
 * e a lista de ações legais, escolher uma".
 *
 * `LegalAction` É `PlayerAction` (mesmo tipo, 1:1) — o consumidor aplica a
 * escolha direto por `applyPlayerAction`, sem tradução.
 *
 * Estratégia: gera candidatos amplos a partir dos helpers do próprio motor
 * (`canPayLevel`, `canActivateBlocker`, `findTriggerSpecs`, `computeLegalTargets`)
 * e então FILTRA cada um por uma aplicação de teste (`applyPlayerAction` é puro,
 * nunca muta o argumento). Um candidato só entra na lista se a aplicação de
 * teste não lançar. Erros "de legalidade" (o motor lança `Error` com mensagem
 * legível pra jogada ilegal) descartam o candidato em silêncio; qualquer outro
 * throwable (TypeError, RangeError, stack overflow, …) é RE-LANÇADO — é um bug
 * de motor de verdade e quem chama (self-play / fuzzer) precisa vê-lo.
 *
 * Fase de recurso: o motor atual desenha o recurso automaticamente
 * (`advanceToMainPhase` roda start→draw→resource→main sem parar) — não existe
 * um ponto de decisão "comprar recurso / passar". Por isso `enumerateLegalActions`
 * só trata Main Phase, Block Step, Action Step (combate e fim de turno) e
 * `pendingDecision`.
 */

export type LegalAction = PlayerAction;

export interface EnumerateOptions {
  predicateResolver?: PredicateResolver;
  targetFilterResolver?: TargetFilterResolver;
  /** default `true` — valida cada candidato por aplicação de teste. `false` devolve os candidatos crus (útil pra teste em estado sintético mínimo). */
  validate?: boolean;
}

/** Quem precisa agir agora, se algum — mesma prioridade de `matchStore.decisionOwner` (replicada aqui pra não importar o servidor no motor). */
export function actionOwner(state: GameState): PlayerId | null {
  if (state.gameOver) return null;
  for (const p of ["A", "B"] as PlayerId[]) {
    if (state.pendingDecision[p]) return p;
  }
  if (state.combat) {
    if (state.combat.step === "block") return state.combat.defendingPlayer;
    if (state.combat.step === "action") return state.combat.actionPriority;
    return null; // attack/damage/battleEnd avançam sozinhos
  }
  if (state.endPhaseAction) return state.endPhaseAction.priority;
  if (state.phase === "main") return state.activePlayer;
  return null;
}

/** checagem de ataque sem motivo de recusa; erro comum nela conta como recusa — igual à aplicação de teste */
function attackCheckPasses(check: () => string | null): boolean {
  try {
    return check() === null;
  } catch (err) {
    if (isPlainLegalityError(err)) return false;
    throw err;
  }
}

function isPlainLegalityError(err: unknown): boolean {
  return err instanceof Error && err.name === "Error";
}

function activeResourceCount(state: GameState, seat: PlayerId): number {
  return state.players[seat].resourceArea.filter((r) => !r.rested).length;
}

function canAfford(state: GameState, seat: PlayerId, cost: number): boolean {
  return activeResourceCount(state, seat) >= cost;
}

function friendlyUnits(state: GameState, seat: PlayerId): CardInstance[] {
  return state.players[seat].battleArea.filter((c) => c.def.cardType === "UNIT");
}

function enemyUnits(state: GameState, seat: PlayerId): CardInstance[] {
  const other: PlayerId = seat === "A" ? "B" : "A";
  return state.players[other].battleArea.filter((c) => c.def.cardType === "UNIT");
}

/** ids de alvo "target" exigidos por algum spec do gatilho, já filtrados. `[]` se nada exige alvo. */
export function neededTargetIds(
  state: GameState,
  seat: PlayerId,
  cardCode: string,
  trigger: string,
  specs: EffectSpec[],
  targetFilterResolver?: TargetFilterResolver,
  sourceInstanceId?: string,
): { ids: string[]; someSpecNeeds: boolean; targetCount: { min: number; max: number } } {
  const triggerSpecs = findTriggerSpecs(specs, cardCode, trigger);
  const needing = triggerSpecs.filter((s) => specNeedsNamedTarget(s));
  if (needing.length === 0) return { ids: [], someSpecNeeds: false, targetCount: { min: 1, max: 1 } };
  const ids = new Set<string>();
  for (const spec of needing) {
    try {
      for (const id of computeLegalTargets(state, spec, seat, targetFilterResolver, sourceInstanceId)) ids.add(id);
    } catch {
      // spec com targetFilter sem resolver — ignora, o trial-apply filtra
    }
  }
  // Lote 4 — na prática 1 só spec por (cardCode, trigger) precisa de alvo; usa o
  // targetCount dela (ou o default singular {1,1} se não declarar).
  const targetCount = (needing[0] && resolveTargetCount(state, needing[0], seat, sourceInstanceId)) ?? { min: 1, max: 1 };
  return { ids: [...ids], someSpecNeeds: true, targetCount };
}

/**
 * Jogadas de Command pra um gatilho (【Main】 ou 【Action】) — mesma enumeração nos 2 casos.
 * - Lote 5 (docs/debates 2026-09-13) — GD01-103/112: 2º pool de alvo com escopo PRÓPRIO
 *   (`secondaryTarget`, ex. "1 friendly Unit e 1 enemy Unit"). A Command resolve com
 *   `action.targets` já pronto, então a enumeração entrega os 2 pools de uma vez (guloso:
 *   só o 1º legal de cada). W0 (E11): vale também pro 【Action】 (GD03-116).
 * - Alvo obrigatório sem pool legal (ex. ST05-013 "Choose 1 of your Units" sem Unit própria):
 *   NÃO oferece a jogada — achado no fuzzing da wave ST05 (a resolução travava em
 *   `pendingDecision` com 0 opções). Exceção W0: se OUTRO spec do mesmo gatilho não precisa de
 *   alvo (GD03-101 "Draw 1. Then, if …, choose …"), a jogada sai sem alvo — `playCommand`
 *   tira do lote o spec sem alvo legal e resolve o resto.
 */
function commandPlayCandidates(
  state: GameState,
  seat: PlayerId,
  card: CardInstance,
  trigger: "Main" | "Action",
  specs: EffectSpec[],
  opts: EnumerateOptions,
): LegalAction[] {
  const def = card.def;
  // W7 — FAQ GD05-102/106: sem nenhum modo escolhível, não dá pra jogar
  if (commandHasNoAvailableMode(state, seat, def.code, card.instanceId, trigger, specs, opts.targetFilterResolver)) return [];
  if (commandCostUnpayable(state, seat, def.code, trigger, specs)) return [];
  if (commandMissingRequiredTarget(state, seat, def.code, trigger, specs, opts.targetFilterResolver, card.instanceId)) return [];
  // ST13-015 — custo de exilar do trash com escolha: as cartas primeiro, o alvo depois de pagar (mesma regra do menu)
  if (findTriggerSpecs(specs, def.code, trigger).some((s) => exileCostChoiceFirst(state, s, seat))) {
    return [{ kind: "playCommand", cardInstanceId: card.instanceId, trigger }];
  }
  const specWithSecondary = findTriggerSpecs(specs, def.code, trigger).find((s) => s.secondaryTarget);
  if (specWithSecondary?.secondaryTarget) {
    const primaryIds = computeLegalTargets(state, specWithSecondary, seat, opts.targetFilterResolver, card.instanceId);
    const secondaryIds = computeLegalTargets(
      state,
      { targetScope: specWithSecondary.secondaryTarget.targetScope, targetFilter: specWithSecondary.secondaryTarget.targetFilter },
      seat,
      opts.targetFilterResolver,
      card.instanceId,
    );
    const primaryMax = specWithSecondary.targetCount?.max ?? 1;
    const targets: Record<string, string[]> = {};
    if (primaryIds.length > 0) targets.target = primaryIds.slice(0, primaryMax);
    if (secondaryIds.length > 0) targets[specWithSecondary.secondaryTarget.name] = secondaryIds.slice(0, 1);
    return [{ kind: "playCommand", cardInstanceId: card.instanceId, trigger, targets }];
  }
  const { ids, someSpecNeeds, targetCount } = neededTargetIds(state, seat, def.code, trigger, specs, opts.targetFilterResolver, card.instanceId);
  if (!someSpecNeeds) return [{ kind: "playCommand", cardInstanceId: card.instanceId, trigger }];
  if (ids.length === 0) {
    const someSpecTargetless = findTriggerSpecs(specs, def.code, trigger).some((s) => !specNeedsNamedTarget(s));
    return someSpecTargetless ? [{ kind: "playCommand", cardInstanceId: card.instanceId, trigger }] : [];
  }
  if (targetCount.max > 1) {
    // Lote 4 — bot/enumeração não explora combinações: escolhe gulosamente até `max` do pool legal.
    return [{ kind: "playCommand", cardInstanceId: card.instanceId, trigger, targets: { target: ids.slice(0, targetCount.max) } }];
  }
  return ids.map((id): LegalAction => ({ kind: "playCommand", cardInstanceId: card.instanceId, trigger, targets: { target: [id] } }));
}

function commandActionCandidates(state: GameState, seat: PlayerId, specs: EffectSpec[], opts: EnumerateOptions): LegalAction[] {
  const out: LegalAction[] = [];
  for (const card of state.players[seat].hand) {
    if (card.def.cardType !== "COMMAND") continue;
    if (!card.def.triggerKeywords?.includes("Action")) continue;
    if (!canPayLevel(state, seat, card.def)) continue;
    if (!canAfford(state, seat, effectiveCost(card.def, state, seat))) continue;
    out.push(...commandPlayCandidates(state, seat, card, "Action", specs, opts));
  }
  return out;
}

function activateAbilityCandidates(
  state: GameState,
  seat: PlayerId,
  specs: EffectSpec[],
  trigger: "Activate·Main" | "Activate·Action",
  opts: EnumerateOptions,
): LegalAction[] {
  const out: LegalAction[] = [];
  for (const zone of ["battleArea", "baseSection"] as const) {
    for (const card of state.players[seat][zone]) {
      // 【Once per Turn】 sem custo nenhum (ex. GD01-097/GD01-098) fica "sempre
      // legal" pra sempre se a enumeração não checar isso — achado no fuzzing
      // da wave GD01 (heurístico vs heurístico travava indefinidamente no
      // Action Step reativando a mesma habilidade grátis, sem nunca terminar o
      // turno). Cartas com custo real (resto/recurso) já ficavam ilegais na
      // 2ª tentativa por outro motivo; isto cobre o caso sem custo também.
      // Mesmo guard de `playerHasActionStepPlay` (actions.ts).
      if (card.def.oncePerTurn && card.usedKeywordsThisTurn.includes(trigger)) continue;
      const abilitySpecs = findTriggerSpecs(specs, card.def.code, trigger);
      // "Rest this Unit/Base:" já rested não é pagável de novo — ver `costRestsSelf`.
      // W2c — 【Once per Turn】 por spec já usado / custo de exilar do trash sem cartas: não oferecer
      const activeResources = state.players[seat].resourceArea.filter((r) => !r.rested).length;
      const payableAbilitySpecs = abilitySpecs.filter(
        (s) =>
          !(costRestsSelf(s) && card.rested) &&
          // W6 — "②:" sem Recursos ativos não é pagável (mesmo critério do auto-pass, `playerHasActionStepPlay`)
          activeResources >= specResourceCost(s) &&
          !(s.oncePerTurn && card.usedKeywordsThisTurn.includes(specOncePerTurnMarker(s))) &&
          !exileCostShortfall(state, s, seat) &&
          !costTargetShortfall(state, s, seat, opts.targetFilterResolver, card.instanceId) &&
          specPairGateOpen(state, card, s),
      );
      const hasSupport =
        trigger === "Activate·Main" &&
        hasKeyword(card, "Support", state) &&
        card.def.cardType === "UNIT" &&
        !card.rested &&
        !(card.def.oncePerTurn && card.usedKeywordsThisTurn.includes("Support"));
      if (payableAbilitySpecs.length === 0 && !hasSupport) continue;
      // W5 — custo "Rest 1 of your … Units": o motor pergunta alvo + Unit do custo numa decisão só
      if (payableAbilitySpecs.some(costRestsSecondaryTarget)) {
        out.push({ kind: "activateAbility", sourceInstanceId: card.instanceId });
        continue;
      }
      if (payableAbilitySpecs.length > 0) {
        const before = out.length;
        const { ids, someSpecNeeds, targetCount } = neededTargetIds(
          state,
          seat,
          card.def.code,
          trigger,
          specs,
          opts.targetFilterResolver,
          card.instanceId,
        );
        // custo + alvo: o custo se paga antes de escolher o alvo (regra do "：") — a ativação vai sem alvo
        const costFirst = payableAbilitySpecs.some((s) => (s.cost ?? []).length > 0);
        if (costFirst && someSpecNeeds && ids.length > 0) {
          out.push({ kind: "activateAbility", sourceInstanceId: card.instanceId });
          continue;
        }
        if (someSpecNeeds && ids.length > 0) {
          if (targetCount.max > 1) {
            out.push({ kind: "activateAbility", sourceInstanceId: card.instanceId, targets: { target: ids.slice(0, targetCount.max) } });
          } else {
            for (const id of ids) out.push({ kind: "activateAbility", sourceInstanceId: card.instanceId, targets: { target: [id] } });
          }
        } else if (!someSpecNeeds) {
          out.push({ kind: "activateAbility", sourceInstanceId: card.instanceId });
        }
        // `someSpecNeeds && ids.length === 0` — ver comentário equivalente em `mainPhaseCandidates` (wave ST05).
        // W9 — custo de exilar do trash com escolha: o bot manda as N primeiras (o de antes), sem abrir decisão
        const exile = payableAbilitySpecs.map((s) => trashExileChoice(state, s, seat)).find(Boolean);
        if (exile) {
          for (let i = before; i < out.length; i++) {
            const a = out[i];
            if (a.kind === "activateAbility") out[i] = { ...a, targets: { ...(a.targets ?? {}), trashExile: exile.legalTrashIds.slice(0, exile.count) } };
          }
        }
      } else {
        // <Support N> — alvo é outra Unit amiga
        for (const other of friendlyUnits(state, seat)) {
          if (other.instanceId === card.instanceId) continue;
          out.push({ kind: "activateAbility", sourceInstanceId: card.instanceId, targets: { target: [other.instanceId] } });
        }
      }
    }
  }
  return out;
}

function mainPhaseCandidates(state: GameState, seat: PlayerId, specs: EffectSpec[], opts: EnumerateOptions): LegalAction[] {
  const out: LegalAction[] = [{ kind: "finishTurn" }];

  // Deploy / jogar carta da mão
  for (const card of state.players[seat].hand) {
    const def = card.def;
    if (def.cardType === "RESOURCE") continue;
    // GD01-002 — deploy por 0 destruindo uma Link Unit com o nome/Lv. exigidos (não depende de recurso)
    const altSac = def.alternateDeploySacrifice;
    if (altSac && def.cardType === "UNIT") {
      for (const sac of friendlyUnits(state, seat)) {
        if ((sac.def.level ?? 0) !== altSac.level || !sac.def.nameEn.includes(altSac.nameContains) || !sac.pairedPilotId) continue;
        const pilot = state.players[seat].battleArea.find((c) => c.instanceId === sac.pairedPilotId);
        if (!pilot || !satisfiesLinkCondition(effectivePilotDef(pilot), sac.def)) continue;
        out.push({ kind: "deployCard", cardInstanceId: card.instanceId, sacrificeInstanceId: sac.instanceId });
      }
    }
    const affordable = canPayLevel(state, seat, def) && canAfford(state, seat, effectiveCost(def, state, seat));
    // GD03-085 — custo 0 ao parear com a Unit certa: sem recurso pro custo cheio, só esse pareamento
    if (!affordable) {
      // W9 — ST10-014: custo alternativo por descarte (só quando o normal não cabe)
      const alt = def.altPlayByDiscard;
      if (alt && def.cardType === "COMMAND" && def.triggerKeywords?.includes("Main")) {
        const altDef = { ...def, level: alt.level, cost: alt.cost };
        const discard = state.players[seat].hand.find(
          (c) => c.instanceId !== card.instanceId && c.def.cardType === alt.cardType && (c.def.traits ?? []).includes(alt.trait),
        );
        if (discard && canPayLevel(state, seat, altDef) && canAfford(state, seat, alt.cost)) {
          out.push(...commandPlayCandidates(state, seat, card, "Main", specs, opts).map((a) => ({ ...a, altCostDiscardId: discard.instanceId })));
        }
      }
      if ((def.zeroCostWhenPairedWithUnitNameContains || def.pairingCostReduction) && canPayLevel(state, seat, def)) {
        for (const unit of friendlyUnits(state, seat)) {
          if (unit.pairedPilotId || unit.def.cannotBePaired) continue;
          if (!canAfford(state, seat, effectiveDeployCost(def, state, seat, unit.instanceId))) continue;
          out.push({ kind: "deployCard", cardInstanceId: card.instanceId, pairWithUnitId: unit.instanceId });
        }
      }
      continue;
    }

    if (def.cardType === "UNIT" || def.cardType === "BASE") {
      out.push({ kind: "deployCard", cardInstanceId: card.instanceId });
      continue;
    }
    const canBePilot = def.cardType === "PILOT" || (def.cardType === "COMMAND" && !!def.pilotMode);
    if (canBePilot) {
      for (const unit of friendlyUnits(state, seat)) {
        if (unit.pairedPilotId || unit.def.cannotBePaired) continue;
        out.push({ kind: "deployCard", cardInstanceId: card.instanceId, pairWithUnitId: unit.instanceId });
      }
    }
    if (def.cardType === "COMMAND" && def.triggerKeywords?.includes("Main")) {
      out.push(...commandPlayCandidates(state, seat, card, "Main", specs, opts));
    }
  }

  // Ataque — já com as checagens do `declareAttack` (puras, sem exceção). Sem elas, os candidatos crus dos
  // rollouts (`validate: false`) traziam ataques de Unit recém-deployada: a policy escolhia, o motor recusava e
  // ela escolhia de novo — 3,7 mi de exceções em 1 min numa partida da matriz GD05 (deck que põe muita Unit em jogo).
  for (const attacker of friendlyUnits(state, seat)) {
    if (attacker.rested || !attackCheckPasses(() => attackIneligibilityReason(state, attacker))) continue;
    const targets: AttackTarget[] = ["player", ...enemyUnits(state, seat).map((u): AttackTarget => ({ unitId: u.instanceId }))];
    for (const target of targets) {
      if (attackCheckPasses(() => attackTargetError(state, attacker, target))) out.push({ kind: "declareAttack", attackerId: attacker.instanceId, target });
    }
  }

  // 【Activate·Main】 / <Support>
  out.push(...activateAbilityCandidates(state, seat, specs, "Activate·Main", opts));

  return out;
}

function pendingDecisionCandidates(state: GameState, seat: PlayerId, specs: EffectSpec[], opts: EnumerateOptions): LegalAction[] {
  const decision = state.pendingDecision[seat];
  if (!decision) return [];

  switch (decision.kind) {
    case "mulligan":
      return [
        { kind: "resolveMulligan", keep: true },
        { kind: "resolveMulligan", keep: false },
      ];

    case "zoneOverflow":
      return decision.legalTargets.map((id): LegalAction => ({ kind: "resolveZoneOverflow", instanceId: id }));

    case "triggerOrder":
      return [{ kind: "resolveTriggerOrder", orderedSpecIds: decision.triggers.map((t) => t.specId) }];

    case "burst": {
      const out: LegalAction[] = [{ kind: "resolveBurstDecision", activate: false }];
      const { ids, someSpecNeeds } = neededTargetIds(
        state,
        seat,
        decision.cardDef.code,
        "Burst",
        specs,
        opts.targetFilterResolver,
        decision.cardInstanceId,
      );
      if (someSpecNeeds && ids.length > 0) {
        for (const id of ids) out.push({ kind: "resolveBurstDecision", activate: true, targets: { target: [id] } });
      } else {
        out.push({ kind: "resolveBurstDecision", activate: true });
      }
      return out;
    }

    case "abilityResolution": {
      // Opções por entrada da fila; produto cartesiano limitado (a fila é
      // ~1 item em ST01-04 — nenhum card dispara 2 gatilhos simultâneos).
      const perEntry = decision.queue.map((q) => {
        const opts2: Array<{ specId: string; activate: boolean; targetIds: string[]; secondaryTargetIds?: string[] }> = [];
        const idChoices: string[][] = [];
        if (q.deckTopReveal) {
          idChoices.push([]); // não revelar
          const revealable = q.deckTopReveal.revealableIds;
          for (const id of revealable) idChoices.push([id]);
          // W14b — "reveal 1 to 2" (GD07-024): também os pares
          if ((q.deckTopReveal.max ?? 1) >= 2) {
            for (let i = 0; i < revealable.length; i++) for (let j = i + 1; j < revealable.length; j++) idChoices.push([revealable[i], revealable[j]]);
          }
        } else if (q.handChoice) {
          idChoices.push([]);
          for (const id of q.handChoice.legalHandIds) idChoices.push([id]);
        } else if (q.handDiscard) {
          // W8 (achado do fuzz do GD05) — "discard 2" exige exatamente min(n, mão) cartas: antes só saíam escolhas de
          // 1 carta (todas inválidas) e o "you may" nunca oferecia recusar → decisão sem nenhuma ação legal
          const legal = q.handDiscard.legalHandIds;
          const want = Math.min(q.handDiscard.n, legal.length);
          if (want === 0) idChoices.push([]);
          else if (want === 1) for (const id of legal) idChoices.push([id]);
          else for (let i = 0; i + want <= legal.length && i < 6; i++) idChoices.push(legal.slice(i, i + want));
          if (q.optional && want > 0) idChoices.push([]);
        } else if (q.deckReorder) {
          const ids = q.deckReorder.topCards.map((c) => c.instanceId).slice(0, q.deckReorder.slots.length);
          if (ids.length < 2) idChoices.push(ids);
          else idChoices.push(ids, [...ids].reverse()); // 2 slots: a→topo b→fundo | b→topo a→fundo
        } else if (q.enumChoice) {
          for (const opt of q.enumChoice.options) idChoices.push([opt.value]);
        } else if (q.trashSearch) {
          // "Choose 1 … from your trash": antes só saía "nenhuma" — o bot nunca pegava a carta (camada 1 de Burst)
          for (const id of q.trashSearch.legalTrashIds) idChoices.push([id]);
          idChoices.push([]);
        } else if (q.needsTarget) {
          for (const id of q.legalTargets) idChoices.push([id]);
          if (q.legalTargets.length === 0 || q.optional) idChoices.push([]);
        } else {
          idChoices.push([]);
        }
        // docs/47 Fase 5 — ST05-010 Mikazuki Augus: 2º pool de alvo com escopo
        // próprio, combinado (produto) com as escolhas do pool primário acima.
        // W8 — com `count` (custo "Rest N"), uma escolha gulosa com as N primeiras (mesma postura do `targetCount`)
        const secondaryChoices: string[][] = q.secondaryTarget
          ? q.secondaryTarget.count && q.secondaryTarget.count > 1
            ? [
                (q.secondaryTarget.uniqueNames
                  ? q.secondaryTarget.legalTargets.filter(
                      (id, i, all) => all.findIndex((other) => findCard(state, other).def.nameEn === findCard(state, id).def.nameEn) === i,
                    )
                  : q.secondaryTarget.legalTargets
                ).slice(0, q.secondaryTarget.count),
              ]
            : q.secondaryTarget.legalTargets.length > 0
              ? q.secondaryTarget.legalTargets.map((id) => [id])
              : [[]]
          : [[]];
        for (const targetIds of idChoices) {
          for (const secondaryTargetIds of secondaryChoices) {
            const secondary = q.secondaryTarget ? secondaryTargetIds : undefined;
            if (q.optional && targetIds.length === 0 && !q.deckTopReveal) {
              opts2.push({ specId: q.specId, activate: false, targetIds: [], secondaryTargetIds: secondary });
            }
            opts2.push({ specId: q.specId, activate: true, targetIds, secondaryTargetIds: secondary });
          }
        }
        return opts2.length > 0 ? opts2 : [{ specId: q.specId, activate: !q.optional, targetIds: [] }];
      });

      type Resolution = { specId: string; activate: boolean; targetIds: string[]; secondaryTargetIds?: string[] };
      const COMBO_CAP = 48;
      let combos: Resolution[][] = [[]];
      let truncated = false;
      for (const entryOpts of perEntry) {
        const next: typeof combos = [];
        for (const combo of combos) {
          for (const opt of entryOpts) {
            next.push([...combo, opt]);
            if (next.length >= COMBO_CAP) break;
          }
          if (next.length >= COMBO_CAP) break;
        }
        if (next.length < combos.length * entryOpts.length) truncated = true;
        combos = next;
      }
      if (truncated) {
        // Produto cortado no teto: as opções do fim de cada entrada (inclusive o "não usar" do opcional) podiam
        // sumir, e se as que sobraram eram todas ilegais a decisão ficava sem ação nenhuma (GD04-050 + ST09-008
        // no ataque com 1 Recurso ativo: as 48 combinações só tinham cartas do trash que não dava para pagar).
        // Garante cada opção de cada entrada ao menos uma vez, com as outras na opção mais segura (recusar, se opcional).
        const safe = perEntry.map((entryOpts) => entryOpts.find((o) => !o.activate) ?? entryOpts[0]);
        const seen = new Set(combos.map((c) => JSON.stringify(c)));
        perEntry.forEach((entryOpts, i) => {
          for (const opt of entryOpts) {
            const combo = safe.map((s, j) => (j === i ? opt : s));
            const key = JSON.stringify(combo);
            if (!seen.has(key)) {
              seen.add(key);
              combos.push(combo);
            }
          }
        });
      }
      // CR 10-1-6-5 — efeitos simultâneos: o jogador escolhe a ORDEM (a ordem do array é a ordem de resolução).
      // Fila de 2–3 efeitos: as outras ordens entram também, até o teto.
      const ORDER_CAP = 96;
      const n = decision.queue.length;
      if (n >= 2 && n <= 3 && !truncated) {
        const perms: number[][] = n === 2 ? [[1, 0]] : [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
        const base = combos;
        combos = [...base];
        for (const perm of perms) {
          for (const combo of base) {
            if (combos.length >= ORDER_CAP) break;
            combos.push(perm.map((i) => combo[i]));
          }
        }
      }
      return combos.map((resolutions): LegalAction => ({ kind: "resolveAbility", resolutions }));
    }
  }
}

function combatCandidates(state: GameState, seat: PlayerId, specs: EffectSpec[], opts: EnumerateOptions): LegalAction[] {
  const combat = state.combat;
  if (!combat) return [];

  if (combat.step === "block") {
    const out: LegalAction[] = [{ kind: "skipBlock" }];
    if (canActivateBlocker(state)) {
      for (const unit of friendlyUnits(state, seat)) {
        if (unit.rested) continue;
        if (!hasKeyword(unit, "Blocker", state)) continue;
        if (hasKeyword(unit, "CannotActivateBlocker", state)) continue;
        if (damagedBlockerBarred(state, unit)) continue;
        out.push({ kind: "activateBlocker", blockerId: unit.instanceId });
      }
    }
    return out;
  }

  if (combat.step === "action") {
    return [
      { kind: "passAction" },
      ...commandActionCandidates(state, seat, specs, opts),
      ...activateAbilityCandidates(state, seat, specs, "Activate·Action", opts),
    ];
  }

  return [];
}

function rawCandidates(state: GameState, seat: PlayerId, specs: EffectSpec[], opts: EnumerateOptions): LegalAction[] {
  if (state.pendingDecision[seat]) return pendingDecisionCandidates(state, seat, specs, opts);
  if (state.combat) return combatCandidates(state, seat, specs, opts);
  if (state.endPhaseAction) {
    return [
      { kind: "passEndPhaseAction" },
      ...commandActionCandidates(state, seat, specs, opts),
      ...activateAbilityCandidates(state, seat, specs, "Activate·Action", opts),
    ];
  }
  if (state.phase === "main") return mainPhaseCandidates(state, seat, specs, opts);
  return [];
}

export function enumerateLegalActions(
  state: GameState,
  seat: PlayerId,
  specs: EffectSpec[] = [],
  opts: EnumerateOptions = {},
): LegalAction[] {
  if (actionOwner(state) !== seat) return [];

  const candidates = rawCandidates(state, seat, specs, opts);
  if (opts.validate === false) return candidates;

  // `applyPlayerAction` nunca muta o `state` recebido — todo caminho passa por
  // `applyEvent`, que faz `cloneState` no topo (`players`, `combat.actionPasses`
  // e `endPhaseAction.passes` clonados a fundo — docs/46 §Achados 1, corrigido).
  // Então dá pra reusar o mesmo `state` como base de cada aplicação de teste.
  const legal: LegalAction[] = [];
  for (const action of candidates) {
    try {
      applyPlayerAction(state, seat, action, specs, opts.predicateResolver, opts.targetFilterResolver);
      legal.push(action);
    } catch (err) {
      if (isPlainLegalityError(err)) continue; // jogada ilegal — descarta em silêncio
      throw err; // bug de motor de verdade — propaga
    }
  }
  return legal;
}
