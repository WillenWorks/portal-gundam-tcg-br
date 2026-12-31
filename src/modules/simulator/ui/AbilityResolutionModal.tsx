/* Resolução de gatilho(s) de habilidade NUM MOMENTO SEPARADO da ação que os
 * disparou (【When Paired】 ao parear, 【Attack】 ao declarar ataque, …). A fila
 * pode ter 1+ efeitos simultâneos: o jogador ordena (não é cadeia, é ordenação
 * de eventos), escolhe o alvo de cada um (Unit inimiga / Recurso próprio / Unit
 * amiga) e, pra efeito `optional`, ativa ou pula. "Confirmar" envia
 * `resolveAbility` na ordem montada aqui.
 *
 * docs/56 tarefa 3 — reancorado no topo (era centralizado com `bg-black/85`
 * cobrindo a tela). Listas de alvo usam SCROLL HORIZONTAL compacto (não mais
 * `flex-wrap`, que crescia verticalmente e podia empurrar o painel até cobrir
 * a mão) — a Battle Area, Recursos e mão do jogador continuam visíveis.
 *
 * "Nova leva de correções" (item 4, plano v2) — alvo em UNIT (targetScope
 * "enemyUnit"/"friendlyUnit"/"anyUnit") não usa mais lista de pills aqui: o
 * jogador seleciona clicando direto na Unit no tabuleiro (glow verde =
 * aliado legal, vermelho = inimigo legal — ver `BattleSlot.tsx`
 * `abilityTargetPool`/`abilitySelected`). Por isso `targets`/`secondaryTargets`/
 * `activate` agora são CONTROLADOS pelo pai (`SimulatorMatchPage.tsx`), que
 * também escreve neles a partir do clique no tabuleiro — sem isso, o clique
 * no tabuleiro e o clique aqui dentro do modal escreveriam em cópias
 * diferentes do estado. Alvo em Recurso/Base/mão/deck/lixeira continua
 * exatamente como antes (pills aqui dentro, sem equivalente de glow). */
import { type Dispatch, type ReactNode, type SetStateAction, useState } from "react";
import { ArrowDown, ArrowUp, Sparkles } from "lucide-react";
import type { ArtLookup } from "./cardArt";
import { CardFace } from "./CardFace";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CardInstance, PendingDecision } from "@/modules/simulator/engine/types";
import { useCardLanguage } from "@/i18n/useCardLanguage";
import { getDecisionModalStrings, getTriggerModalLabel, resolveDecisionText } from "@/i18n/decisionText";
import type { CardTextInput } from "@/i18n/types";

type Decision = Extract<PendingDecision, { kind: "abilityResolution" }>;
type QueueItem = Decision["queue"][number];

/** `targetScope`s que representam uma Unit no tabuleiro (têm glow inline em
 *  `BattleSlot`) — o resto (`ownResource`/`friendlyBase`/etc.) não tem
 *  equivalente visual ainda, continua resolvendo via pills no modal. */
const UNIT_TARGET_SCOPES = new Set(["enemyUnit", "friendlyUnit", "anyUnit"]);

export function isUnitTargetScope(scope: string): boolean {
  return UNIT_TARGET_SCOPES.has(scope);
}

/** `true` quando o alvo PRIMÁRIO deste item da fila é resolvido via glow no
 *  tabuleiro (em vez de pills) — usado tanto aqui quanto pelo pai pra decidir
 *  o que desenhar. */
export function usesBoardTargetingForPrimary(q: QueueItem): boolean {
  return q.needsTarget && isUnitTargetScope(q.targetScope);
}

export function usesBoardTargetingForSecondary(q: QueueItem): boolean {
  return Boolean(q.secondaryTarget && isUnitTargetScope(q.secondaryTarget.targetScope));
}

/** alterna um alvo de escolha única (substitui a seleção anterior; clicar de
 *  novo no mesmo desfaz). Pura — usada tanto pelo modal quanto pelo clique
 *  direto no tabuleiro, pra nunca divergir a lógica dos dois caminhos. */
export function pickSingleTarget(
  targets: Record<string, string[]>,
  specId: string,
  instanceId: string,
): Record<string, string[]> {
  return { ...targets, [specId]: targets[specId]?.[0] === instanceId ? [] : [instanceId] };
}

export function pickSecondaryTarget(
  secondaryTargets: Record<string, string[]>,
  specId: string,
  instanceId: string,
  /** W8 — custo "Rest N of your Units" (`secondaryTarget.count`): escolhe até N */
  max = 1,
): Record<string, string[]> {
  if (max > 1) return toggleMultiTarget(secondaryTargets, specId, instanceId, max);
  return { ...secondaryTargets, [specId]: secondaryTargets[specId]?.[0] === instanceId ? [] : [instanceId] };
}

/** alterna um alvo de escolha múltipla (até `max`) — clicar de novo remove;
 *  clicar num novo adiciona até o teto. */
export function toggleMultiTarget(
  targets: Record<string, string[]>,
  specId: string,
  instanceId: string,
  max: number,
): Record<string, string[]> {
  const cur = targets[specId] ?? [];
  if (cur.includes(instanceId)) {
    return { ...targets, [specId]: cur.filter((id) => id !== instanceId) };
  }
  if (cur.length < max) {
    return { ...targets, [specId]: [...cur, instanceId] };
  }
  return targets;
}

interface AbilityResolutionModalProps {
  decision: Decision;
  /**
   * Nome pra mostrar por `instanceId` (o pai monta a partir do `view`, cartas
   * públicas — enemyUnit/friendlyUnit/ownResource sempre são). V0 (docs/25):
   * a LISTA de opções em si já vem pronta e filtrada em
   * `decision.queue[i].legalTargets` (calculada no servidor com o
   * `targetFilter` de cada carta — HP/nível/descansada/etc.) — este
   * componente só resolve o RÓTULO, nunca decide quem é legal.
   */
  resolveLabel: (instanceId: string) => string;
  /**
   * Nome de uma carta da MÃO do jogador por `instanceId` — usado só pelas
   * entradas com `handChoice` (ST03-010 Full Frontal 【When Paired】). O pai
   * monta a partir de `view.players[seat].hand` (a própria mão é sempre
   * visível ao dono).
   */
  resolveHandLabel?: (instanceId: string) => string;
  busy?: boolean;
  /** controlado pelo pai — o clique no tabuleiro (alvo em Unit) escreve aqui direto. */
  targets: Record<string, string[]>;
  setTargets: Dispatch<SetStateAction<Record<string, string[]>>>;
  secondaryTargets: Record<string, string[]>;
  setSecondaryTargets: Dispatch<SetStateAction<Record<string, string[]>>>;
  activate: Record<string, boolean>;
  setActivate: Dispatch<SetStateAction<Record<string, boolean>>>;
  onResolve: (
    resolutions: Array<{ specId: string; activate: boolean; targetIds: string[]; secondaryTargetIds?: string[]; trashExileIds?: string[] }>,
  ) => void;
  /** Opcional: resolvedor de dados da carta para tradução customizada (ou usa o cache global). */
  cardLookup?: (code: string) => CardTextInput | null | undefined;
  /** Quantidade de cartas (G Generation) disponíveis no trash para Development N */
  devTrashCount?: number;
  /** Opcional: lookup de arte das cartas para renderização visual (ex: deckReorder, deckTopReveal) */
  art?: ArtLookup;
}

/**
 * Resolve o título e o cabeçalho tático de gatilho, identificando continuações (Passo 2 de 2)
 * como 'Then:1', 'Mode:<n>' e 'parentTrigger' (Development N, If you do..., etc.).
 */
export function resolveTriggerModalHeader(
  trigger: string,
  parentTrigger?: string,
  lang: "PT_BR" | "EN" = "PT_BR",
): { title: string; isContinuation: boolean; stepBadge?: string } {
  const isContinuation = Boolean(parentTrigger || trigger.startsWith("Then:") || trigger.startsWith("Mode:"));
  if (isContinuation) {
    const parentLabel = parentTrigger ? getTriggerModalLabel(parentTrigger, lang) : undefined;
    if (lang === "EN") {
      return {
        title: parentLabel ? `Step 2 · Continuation of ${parentLabel}` : "Step 2 · Effect continuation",
        isContinuation: true,
        stepBadge: "Step 2 of 2",
      };
    }
    return {
      title: parentLabel ? `Passo 2 · Continuação de ${parentLabel}` : "Passo 2 · Continuação do efeito",
      isContinuation: true,
      stepBadge: "Passo 2 de 2",
    };
  }
  return {
    title: getTriggerModalLabel(trigger, lang),
    isContinuation: false,
  };
}

export function AbilityResolutionModal({
  decision,
  resolveLabel,
  resolveHandLabel,
  busy,
  targets,
  setTargets,
  secondaryTargets,
  setSecondaryTargets,
  activate,
  setActivate,
  onResolve,
  cardLookup,
  devTrashCount,
  art = {},
}: AbilityResolutionModalProps) {
  const { language } = useCardLanguage();
  const strings = getDecisionModalStrings(language);
  const [order, setOrder] = useState<string[]>(() => decision.queue.map((q) => q.specId));
  /** docs/47 Classe A — atribuição carta→posição pra `deckReorder` (specId → slotName → instanceId). */
  const [reorder, setReorder] = useState<Record<string, Record<string, string>>>({});
  /** W9 — cartas do trash a exilar (specId → instanceIds), exatamente `trashExile.count` */
  const [exiles, setExiles] = useState<Record<string, string[]>>({});
  const toggleExile = (specId: string, instanceId: string, max: number) =>
    setExiles((s) => {
      const cur = s[specId] ?? [];
      if (cur.includes(instanceId)) return { ...s, [specId]: cur.filter((id) => id !== instanceId) };
      return cur.length >= max ? s : { ...s, [specId]: [...cur, instanceId] };
    });
  /** a escolha do exílio vale quando o efeito ativa (obrigatório, ou "you may" ligado) */
  const exileActive = (specId: string) => !itemFor(specId).optional || Boolean(activate[specId]);

  // A página reaproveita este componente entre decisões (sem `key`): quando a fila muda — continuação "Then:", 【Main】
  // ativado pelo efeito —, o estado local ainda apontava os efeitos da decisão anterior e `itemFor` voltava undefined
  // (relato: Domon Kasshu descartando um Special Move → "reading 'trashExile'"). Reinicia antes de desenhar.
  // a etapa entra na chave: custo e efeito da mesma ativação têm o mesmo specId
  const queueKey = decision.queue.map((q) => `${q.specId}${q.costStage ? "#custo" : ""}`).join("|");
  const [stateKey, setStateKey] = useState(queueKey);
  if (stateKey !== queueKey) {
    setStateKey(queueKey);
    setOrder(decision.queue.map((q) => q.specId));
    setReorder({});
    setExiles({});
    return null;
  }

  const itemFor = (specId: string) => decision.queue.find((q) => q.specId === specId)!;
  const optionsFor = (specId: string) => itemFor(specId).legalTargets.map((instanceId) => ({ instanceId, label: resolveLabel(instanceId) }));

  /** atribui `cardId` a `slotName` (specId), tirando-o de qualquer outro slot do mesmo spec. */
  const assignReorder = (specId: string, slotName: string, cardId: string) =>
    setReorder((s) => {
      const cur = { ...(s[specId] ?? {}) };
      for (const k of Object.keys(cur)) if (cur[k] === cardId) delete cur[k];
      cur[slotName] = cur[slotName] === cardId ? "" : cardId;
      if (!cur[slotName]) delete cur[slotName];
      return { ...s, [specId]: cur };
    });

  /** `deckTopReveal`/`deckReorder`/`enumChoice`/`trashSearch` ignoram o toggle Ativar/Pular (mandatórios). O descarte
   *  da mão só é mandatório quando o efeito não é "you may": BUG-1RBJPB — Jamil Neate (GD03-096, "You may discard 1.
   *  If you do, draw 1.") obrigava a descartar, sem como recusar. */
  const showActivateToggle = (specId: string) => {
    const q = itemFor(specId);
    return q.optional && !q.deckTopReveal && !q.deckReorder && !q.enumChoice && !q.trashSearch;
  };
  /** descarte "you may" recusado: nada a escolher */
  const discardDeclined = (specId: string) => itemFor(specId).optional && !activate[specId];

  const pickSingle = (specId: string, instanceId: string) => setTargets((s) => pickSingleTarget(s, specId, instanceId));

  const pickSecondary = (specId: string, instanceId: string) =>
    setSecondaryTargets((s) => pickSecondaryTarget(s, specId, instanceId, decision.queue.find((q) => q.specId === specId)?.secondaryTarget?.count ?? 1));

  const toggleMulti = (specId: string, instanceId: string, max: number) =>
    setTargets((s) => toggleMultiTarget(s, specId, instanceId, max));

  const move = (index: number, dir: -1 | 1) => {
    setOrder((current) => {
      const next = [...current];
      const t = index + dir;
      if (t < 0 || t >= next.length) return current;
      [next[index], next[t]] = [next[t], next[index]];
      return next;
    });
  };

  const canConfirm = order.every((specId) => {
    const q = itemFor(specId);
    const chosen = targets[specId] ?? [];
    if (q.trashExile && exileActive(specId) && (exiles[specId] ?? []).length !== q.trashExile.count) return false;
    if (q.deckTopReveal) return true; // revelar 1 ou nenhuma — sempre válido
    if (q.handDiscard) return discardDeclined(specId) || chosen.length === Math.min(q.handDiscard.n, q.handDiscard.legalHandIds.length);
    if (q.deckReorder) {
      const want = Math.min(q.deckReorder.slots.length, q.deckReorder.topCards.length);
      return Object.keys(reorder[specId] ?? {}).length === want;
    }
    if (q.enumChoice) return chosen.length > 0;
    if (q.trashSearch) return true; // 0 ou 1 id da lixeira — sempre válido
    if (!activate[specId]) return true;
    if (q.handChoice) return q.handChoice.legalHandIds.length === 0 || chosen.length > 0;
    if (q.needsTarget && optionsFor(specId).length > 0) {
      const min = q.targetCount?.min ?? 1;
      if (chosen.length < Math.min(min, optionsFor(specId).length)) return false;
    }
    if (q.secondaryTarget && q.secondaryTarget.legalTargets.length > 0) {
      // W8 — custo "Rest N": exatamente N
      return (secondaryTargets[specId] ?? []).length >= (q.secondaryTarget.count ?? 1);
    }
    return true;
  });

  const confirm = () =>
    onResolve(
      order.map((specId) => {
        const q = itemFor(specId);
        const chosen = targets[specId] ?? [];
        const secondaryChosen = q.secondaryTarget ? (secondaryTargets[specId] ?? []) : undefined;
        if (q.deckTopReveal) return { specId, activate: true, targetIds: chosen };
        if (q.handDiscard) return discardDeclined(specId) ? { specId, activate: false, targetIds: [] } : { specId, activate: true, targetIds: chosen };
        if (q.deckReorder) {
          const map = reorder[specId] ?? {};
          return { specId, activate: true, targetIds: q.deckReorder.slots.map((s) => map[s.name]).filter(Boolean) };
        }
        if (q.enumChoice) return { specId, activate: true, targetIds: chosen };
        if (q.trashSearch) return { specId, activate: true, targetIds: chosen };
        const on = Boolean(activate[specId]);
        if (q.handChoice) return { specId, activate: on, targetIds: on ? chosen : [] };
        return {
          specId,
          activate: on,
          targetIds: q.needsTarget ? chosen : [],
          secondaryTargetIds: q.secondaryTarget ? (on ? secondaryChosen : []) : undefined,
          ...(q.trashExile && exileActive(specId) ? { trashExileIds: exiles[specId] ?? [] } : {}),
        };
      }),
    );

  const isSingle = order.length === 1;
  const { title: triggerTitle, stepBadge } = resolveTriggerModalHeader(
    decision.trigger,
    decision.parentTrigger,
    language,
  );

  // BUG-5AB7HM — escolha que pede clicar no campo (alvo em Unit/Recurso) fica no topo, sem tapar a mesa; o resto
  // (sim/não, opções, mão, lixeira, deck) vem no centro, onde o olho já está
  const usesBoard = decision.queue.some((q) => usesBoardTargetingForPrimary(q) || usesBoardTargetingForSecondary(q));

  return (
    <div
      data-placement={usesBoard ? "top" : "center"}
      className={cn(
        "fixed inset-x-0 z-[75] flex justify-center px-2 animate-in fade-in duration-200 motion-reduce:animate-none",
        usesBoard ? "top-2 pointer-events-none slide-in-from-top-2" : "inset-y-0 items-center bg-black/45 zoom-in-95",
      )}
    >
      <div
        className={cn(
          "pointer-events-auto panel-cut hero-surface mx-auto flex flex-col border border-amber-400/70 bg-slate-950/95 shadow-2xl backdrop-blur-md transition-all duration-200",
          isSingle
            ? "w-[min(96vw,50rem)] max-h-[min(54vh,540px)] p-3"
            : "w-[min(96vw,44rem)] max-h-[min(65vh,620px)] p-3",
        )}
      >
        <div className={cn("flex items-center justify-between gap-2 border-b border-white/10 shrink-0", isSingle ? "pb-1.5" : "pb-2")}>
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.16em] text-amber-300 truncate">
              <Sparkles className="size-3.5 shrink-0" /> {triggerTitle}
            </p>
            {stepBadge ? (
              <span className="shrink-0 rounded border border-cyan-400/60 bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-cyan-200 shadow-[0_0_8px_rgba(34,211,238,0.3)]">
                {stepBadge}
              </span>
            ) : null}
          </div>
          {!isSingle ? (
            <span className="text-[10px] text-muted-portal shrink-0">{strings.orderAndChoose}</span>
          ) : null}
        </div>

        <ol className={cn("overflow-y-auto min-h-0 flex-1 space-y-1.5 pr-0.5", isSingle ? "mt-1.5" : "mt-2")}>
          {order.map((specId, i) => {
            const q = itemFor(specId);
            const on = Boolean(activate[specId]);
            const opts = optionsFor(specId);
            const isDevCard = q.trashExile || q.label.includes("Development") || q.label.includes("G Generation");
            return (
              <li
                key={specId}
                className={cn(
                  isSingle
                    ? "border border-white/10 bg-black/40 px-2 py-1.5"
                    : "border border-white/10 bg-black/40 p-2",
                )}
              >
                <div className="flex items-center gap-2">
                  {!isSingle ? (
                    <span className="flex size-5 shrink-0 items-center justify-center bg-amber-400/20 text-[10px] font-black text-amber-300">
                      {i + 1}
                    </span>
                  ) : null}
                  <span className={cn("min-w-0 flex-1 text-soft", isSingle ? "text-[11px] leading-tight" : "text-xs leading-snug")}>
                    {resolveDecisionText({ label: q.label, specId: q.specId, trigger: decision.trigger }, language, cardLookup)}
                  </span>
                  {!isSingle ? (
                    <span className="flex shrink-0">
                      <button type="button" className="p-1 text-slate-400 hover:text-amber-300 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="size-4" />
                      </button>
                      <button type="button" className="p-1 text-slate-400 hover:text-amber-300 disabled:opacity-30" disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown className="size-4" />
                      </button>
                    </span>
                  ) : null}
                </div>

                {devTrashCount !== undefined && isDevCard ? (
                  <div className="mt-1 inline-flex items-center gap-1.5 rounded border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-300">
                    <Sparkles className="size-3 shrink-0 text-amber-400" />
                    <span>
                      Development · <strong className="font-bold text-amber-200">{devTrashCount}</strong> {language === "EN" ? `(G Generation) card${devTrashCount === 1 ? "" : "s"} in trash` : `carta${devTrashCount === 1 ? "" : "s"} (G Generation) no trash`}
                    </span>
                  </div>
                ) : null}

                {showActivateToggle(specId) ? (
                  <div className={cn("flex gap-1", isSingle ? "mt-1" : "mt-2")}>
                    <Toggle compact={isSingle} active={on} onClick={() => setActivate((s) => ({ ...s, [specId]: true }))}>
                      {strings.activate}
                    </Toggle>
                    <Toggle compact={isSingle} active={!on} onClick={() => setActivate((s) => ({ ...s, [specId]: false }))}>
                      {strings.skip}
                    </Toggle>
                  </div>
                ) : null}

                {on && q.needsTarget ? (
                  opts.length > 0 ? (
                    <div className={cn(isSingle ? "mt-1 flex flex-wrap items-center gap-1.5" : "mt-2 space-y-1")}>
                      {usesBoardTargetingForPrimary(q) ? (
                        <BoardTargetHint
                          side={q.targetScope === "friendlyUnit" ? "ally" : q.targetScope === "enemyUnit" ? "enemy" : "both"}
                          count={(targets[specId] ?? []).length}
                          max={q.targetCount?.max ?? 1}
                          label={strings.boardTargetPrompt}
                          compact={isSingle}
                          allyLabel={strings.ally}
                          enemyLabel={strings.enemy}
                          selectedCountText={strings.multiTargetCount((targets[specId] ?? []).length, q.targetCount?.max ?? 1)}
                        />
                      ) : q.targetCount && q.targetCount.max > 1 ? (
                        <span className="text-[10px] text-amber-300 shrink-0">
                          {strings.multiTargetRange(q.targetCount.min ?? 1, q.targetCount.max, (targets[specId] ?? []).length)}
                        </span>
                      ) : null}
                      <div className="scrollbar-ghost flex flex-wrap items-center gap-1">
                        {opts.map((opt) => {
                          const isSelected = (targets[specId] ?? []).includes(opt.instanceId);
                          const maxTargets = q.targetCount?.max ?? 1;
                          const isAlly = q.targetScope === "friendlyUnit";
                          const isEnemy = q.targetScope === "enemyUnit";
                          return (
                            <Toggle
                              key={opt.instanceId}
                              compact={isSingle}
                              active={isSelected}
                              onClick={() => (maxTargets > 1 ? toggleMulti(specId, opt.instanceId, maxTargets) : pickSingle(specId, opt.instanceId))}
                            >
                              <span className="inline-flex items-center gap-1">
                                {isAlly ? (
                                  <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.8)]" />
                                ) : isEnemy ? (
                                  <span className="size-2 rounded-full bg-rose-500 shadow-[0_0_5px_rgba(244,63,94,0.8)]" />
                                ) : null}
                                {opt.label}
                              </span>
                            </Toggle>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className={cn("text-[10px] text-muted-portal", isSingle ? "mt-1" : "mt-2")}>{strings.noLegalTargets}</p>
                  )
                ) : null}

                {on && q.secondaryTarget ? (
                  q.secondaryTarget.legalTargets.length > 0 ? (
                    <div className={cn(isSingle ? "mt-1 flex flex-wrap items-center gap-1.5" : "mt-2 space-y-1")}>
                      {usesBoardTargetingForSecondary(q) ? (
                        <BoardTargetHint
                          side={q.secondaryTarget.targetScope === "friendlyUnit" ? "ally" : q.secondaryTarget.targetScope === "enemyUnit" ? "enemy" : "both"}
                          count={(secondaryTargets[specId] ?? []).length}
                          max={q.secondaryTarget.count ?? 1}
                          label={q.costStage ? strings.costStagePrompt : strings.boardSecondaryTargetPrompt}
                          compact={isSingle}
                          allyLabel={strings.ally}
                          enemyLabel={strings.enemy}
                        />
                      ) : (
                        <span className="text-[10px] text-amber-300 shrink-0">{strings.also}</span>
                      )}
                      <div className="scrollbar-ghost flex flex-wrap items-center gap-1">
                        {q.secondaryTarget.legalTargets.map((instanceId) => {
                          const isSelected = (secondaryTargets[specId] ?? []).includes(instanceId);
                          const isAlly = q.secondaryTarget!.targetScope === "friendlyUnit";
                          const isEnemy = q.secondaryTarget!.targetScope === "enemyUnit";
                          return (
                            <Toggle
                              key={instanceId}
                              compact={isSingle}
                              active={isSelected}
                              onClick={() => pickSecondary(specId, instanceId)}
                            >
                              <span className="inline-flex items-center gap-1">
                                {isAlly ? (
                                  <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.8)]" />
                                ) : isEnemy ? (
                                  <span className="size-2 rounded-full bg-rose-500 shadow-[0_0_5px_rgba(244,63,94,0.8)]" />
                                ) : null}
                                {resolveLabel(instanceId)}
                              </span>
                            </Toggle>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className={cn("text-[10px] text-muted-portal", isSingle ? "mt-1" : "mt-2")}>{strings.noLegalSecondaryTargets}</p>
                  )
                ) : null}

                {on && q.handChoice ? (
                  q.handChoice.legalHandIds.length > 0 ? (
                    <div className={cn(isSingle ? "mt-1 space-y-0.5" : "mt-2 space-y-1")}>
                      <p className="text-[10px] text-muted-portal">{strings.handChoicePrompt}</p>
                      <div className="scrollbar-ghost flex gap-1 overflow-x-auto pb-1">
                        {q.handChoice.legalHandIds.map((instanceId) => (
                          <Toggle
                            key={instanceId}
                            compact={isSingle}
                            active={(targets[specId] ?? []).includes(instanceId)}
                            onClick={() => pickSingle(specId, instanceId)}
                          >
                            {resolveHandLabel?.(instanceId) ?? strings.unnamedCard}
                          </Toggle>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className={cn("text-[10px] text-muted-portal", isSingle ? "mt-1" : "mt-2")}>{strings.noEligibleHandUnits}</p>
                  )
                ) : null}

                {q.deckTopReveal ? (
                  <div className={cn(isSingle ? "mt-1.5 space-y-1" : "mt-2 space-y-1.5")}>
                    <p className="text-[11px] font-medium text-amber-200/90">
                      {strings.deckTopRevealPrompt(q.deckTopReveal.count, q.deckTopReveal.max)}
                    </p>
                    <div className="scrollbar-ghost flex items-stretch gap-2 overflow-x-auto pb-1">
                      {q.deckTopReveal.topCards.map((card) => {
                        const revealable = q.deckTopReveal!.revealableIds.includes(card.instanceId);
                        const isSelected = (targets[specId] ?? []).includes(card.instanceId);
                        return (
                          <button
                            key={card.instanceId}
                            type="button"
                            disabled={!revealable}
                            aria-label={revealable ? card.def.nameEn : `${card.def.nameEn} ${strings.notRevealable}`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              const max = q.deckTopReveal!.max ?? 1;
                              if (max > 1) toggleMulti(specId, card.instanceId, max);
                              else pickSingle(specId, card.instanceId);
                            }}
                            className={cn(
                              "group relative flex w-24 shrink-0 flex-col items-center rounded-arena border p-1 text-center transition-all",
                              isSelected
                                ? "border-amber-400 bg-amber-400/20 shadow-[0_0_12px_rgba(251,191,36,0.35)] ring-1 ring-amber-400"
                                : "border-white/10 bg-black/50 hover:border-amber-400/60 hover:bg-black/70",
                              !revealable && "cursor-not-allowed opacity-40 hover:border-white/10 hover:bg-black/50",
                            )}
                          >
                            <div className="relative aspect-[63/88] w-full overflow-hidden rounded border border-white/10 bg-black/60 shadow-sm">
                              <CardFace
                                nameEn={card.def.nameEn}
                                code={card.def.code}
                                art={art}
                                size="sm"
                                className="h-full w-full object-cover"
                              />
                              {isSelected ? (
                                <div className="absolute inset-0 flex items-center justify-center bg-amber-400/25 backdrop-blur-[0.5px]">
                                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-black shadow-md">
                                    ✓
                                  </span>
                                </div>
                              ) : null}
                            </div>
                            <span className="mt-1 line-clamp-1 w-full text-[10px] font-bold text-slate-100 group-hover:text-amber-200">
                              {card.def.nameEn}
                            </span>
                            <span className="font-mono text-[9px] text-amber-300/80">
                              {card.def.code}
                            </span>
                            {!revealable ? (
                              <span className="mt-0.5 rounded bg-rose-500/20 px-1 text-[8px] font-semibold text-rose-300">
                                {strings.notRevealable}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={(targets[specId] ?? []).length === 0}
                        onClick={() => setTargets((s) => ({ ...s, [specId]: [] }))}
                        className={cn(
                          "flex w-24 shrink-0 flex-col items-center justify-center rounded-arena border p-2 text-center transition-all",
                          (targets[specId] ?? []).length === 0
                            ? "border-amber-400 bg-amber-400/20 text-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.3)] ring-1 ring-amber-400"
                            : "border-white/10 bg-black/40 text-slate-400 hover:border-amber-400/50 hover:text-slate-200",
                        )}
                      >
                        <span className="text-xs font-bold leading-tight">{strings.doNotReveal}</span>
                      </button>
                    </div>
                  </div>
                ) : null}

                {q.handDiscard && !discardDeclined(specId) ? (
                  q.handDiscard.legalHandIds.length > 0 ? (
                    <div className={cn(isSingle ? "mt-1 space-y-0.5" : "mt-2 space-y-1")}>
                      <p className="text-[10px] text-muted-portal">{strings.handDiscardPrompt}</p>
                      <div className="scrollbar-ghost flex items-stretch gap-2 overflow-x-auto pb-1">
                        {q.handDiscard.legalHandIds.map((instanceId) => {
                          const n = q.handDiscard!.n;
                          const selected = (targets[specId] ?? []).includes(instanceId);
                          const pick = () => (n > 1 ? toggleMulti(specId, instanceId, n) : pickSingle(specId, instanceId));
                          // BUG-HA26D8 — o servidor manda as cartas ao dono (viewState); só o nome não
                          // distingue cópias nem cartas de nome igual (ex. 2 "Banagher Links").
                          const card = q.handDiscard!.cards?.find((c) => c.instanceId === instanceId);
                          return card ? (
                            <CardChoiceTile key={instanceId} card={card} art={art} selected={selected} onClick={pick} />
                          ) : (
                            <Toggle key={instanceId} compact={isSingle} active={selected} onClick={pick}>
                              {resolveHandLabel?.(instanceId) ?? strings.unnamedCard}
                            </Toggle>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <p className={cn("text-[10px] text-muted-portal", isSingle ? "mt-1" : "mt-2")}>{strings.emptyHandPrompt}</p>
                  )
                ) : null}

                {q.deckReorder ? (
                  <div className={cn(isSingle ? "mt-1.5 space-y-1" : "mt-2 space-y-1.5")}>
                    <p className="text-[11px] font-medium text-amber-200/90">
                      {strings.deckReorderPrompt}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {q.deckReorder.topCards.map((card) => {
                        const assignedSlot = q.deckReorder!.slots.find(
                          (slot) => (reorder[specId] ?? {})[slot.name] === card.instanceId,
                        );
                        return (
                          <div
                            key={card.instanceId}
                            className={cn(
                              "flex items-center gap-2.5 rounded-arena border p-1.5 transition-colors",
                              assignedSlot
                                ? "border-amber-400/80 bg-amber-500/10 shadow-[0_0_10px_rgba(251,191,36,0.15)]"
                                : "border-white/10 bg-black/50 hover:border-white/20",
                            )}
                          >
                            <div className="h-16 w-11 shrink-0 overflow-hidden rounded border border-white/15 bg-black/60 shadow-md">
                              <CardFace
                                nameEn={card.def.nameEn}
                                code={card.def.code}
                                art={art}
                                size="sm"
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="rounded bg-white/10 px-1 py-0.2 text-[9px] font-mono font-bold text-amber-300">
                                    {card.def.code}
                                  </span>
                                  {card.def.cardType ? (
                                    <span className="text-[9px] uppercase tracking-wider text-slate-400">
                                      {card.def.cardType}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="truncate text-xs font-bold text-slate-100" title={card.def.nameEn}>
                                  {card.def.nameEn}
                                </p>
                              </div>
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {q.deckReorder!.slots.map((slot) => {
                                  const isActive = (reorder[specId] ?? {})[slot.name] === card.instanceId;
                                  return (
                                    <Toggle
                                      key={slot.name}
                                      compact={isSingle}
                                      active={isActive}
                                      onClick={() => assignReorder(specId, slot.name, card.instanceId)}
                                    >
                                      {slot.position === "top"
                                        ? strings.reorderTop
                                        : slot.position === "trash"
                                        ? strings.reorderTrash
                                        : strings.reorderBottom}
                                    </Toggle>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {q.enumChoice ? (
                  <div className={cn(isSingle ? "mt-1 space-y-0.5" : "mt-2 space-y-1")}>
                    {q.enumChoice.topCards?.length ? (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-amber-200/90">{strings.topCardSeenPrompt}</p>
                        <div className="flex gap-1.5">
                          {q.enumChoice.topCards.map((card) => (
                            <div key={card.instanceId} className="flex w-24 shrink-0 flex-col items-center rounded-arena border border-white/10 bg-black/50 p-1 text-center">
                              <div className="aspect-[63/88] w-full overflow-hidden rounded border border-white/10 bg-black/60 shadow-sm">
                                <CardFace nameEn={card.def.nameEn} code={card.def.code} art={art} size="sm" className="h-full w-full object-cover" />
                              </div>
                              <span className="mt-1 line-clamp-1 w-full text-[10px] font-bold text-slate-100" title={card.def.nameEn}>
                                {card.def.nameEn}
                              </span>
                              <span className="font-mono text-[9px] text-amber-300/80">{card.def.code}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <p className="text-[10px] text-muted-portal">{strings.choosePrompt}</p>
                    <div className="scrollbar-ghost flex gap-1 overflow-x-auto pb-1">
                      {q.enumChoice.options.map((opt) => (
                        <Toggle
                          key={opt.value}
                          compact={isSingle}
                          active={(targets[specId] ?? []).includes(opt.value)}
                          onClick={() => pickSingle(specId, opt.value)}
                        >
                          {opt.label}
                        </Toggle>
                      ))}
                    </div>
                  </div>
                ) : null}

                {q.trashExile && exileActive(specId) ? (
                  <div className={cn(isSingle ? "mt-1 space-y-1" : "mt-2 space-y-1.5")}>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                      <p className="text-muted-portal">
                        {strings.trashExilePrompt(q.trashExile.count, q.trashExile.legalTrashIds.length, (exiles[specId] ?? []).length)}
                      </p>
                      {(exiles[specId] ?? []).length === q.trashExile.count ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-400/60 bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-300">
                          ✓ {language === "EN" ? "Ready" : "Pronto"} ({q.trashExile.count}/{q.trashExile.count})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                          {language === "EN"
                            ? `Choose ${q.trashExile.count - (exiles[specId] ?? []).length} more`
                            : `Falta escolher ${q.trashExile.count - (exiles[specId] ?? []).length}`}
                        </span>
                      )}
                    </div>
                    <div className="scrollbar-ghost flex gap-1 overflow-x-auto pb-1">
                      {q.trashExile.legalTrashIds.map((instanceId) => {
                        const isChosen = (exiles[specId] ?? []).includes(instanceId);
                        return (
                          <Toggle
                            key={instanceId}
                            compact={isSingle}
                            active={isChosen}
                            onClick={() => toggleExile(specId, instanceId, q.trashExile!.count)}
                          >
                            <span className="inline-flex items-center gap-1">
                              {isChosen ? (
                                <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.8)]" />
                              ) : null}
                              {resolveLabel(instanceId)}
                            </span>
                          </Toggle>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {q.trashSearch ? (
                  <div className={cn(isSingle ? "mt-1 space-y-0.5" : "mt-2 space-y-1")}>
                    <p className="text-[10px] text-muted-portal">
                      {strings.trashSearchPrompt(q.trashSearch.legalTrashIds.length)}
                    </p>
                    <div className="scrollbar-ghost flex gap-1 overflow-x-auto pb-1">
                      {q.trashSearch.legalTrashIds.map((instanceId) => (
                        <Toggle
                          key={instanceId}
                          compact={isSingle}
                          active={(targets[specId] ?? []).includes(instanceId)}
                          onClick={() => pickSingle(specId, instanceId)}
                        >
                          {resolveLabel(instanceId)}
                        </Toggle>
                      ))}
                      <Toggle
                        compact={isSingle}
                        active={(targets[specId] ?? []).length === 0}
                        onClick={() => setTargets((s) => ({ ...s, [specId]: [] }))}
                      >
                        {strings.none}
                      </Toggle>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>

        <div className={cn("flex items-center justify-between gap-2 border-t border-white/10 shrink-0", isSingle ? "pt-2 mt-1.5" : "pt-2 mt-2")}>
          <div className="flex items-center gap-2 min-w-0 text-[10px] text-muted-portal truncate">
            {!isSingle ? (
              <span>{order.length} {order.length === 1 ? "efeito" : "efeitos"}</span>
            ) : null}
          </div>
          <Button
            size="sm"
            className="rounded-arena bg-amber-400 font-bold text-black hover:bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.4)] ml-auto transition-all min-h-9 px-4 text-xs font-black"
            disabled={busy || !canConfirm}
            onClick={confirm}
          >
            {strings.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** substitui a lista de pills quando o alvo é Unit no tabuleiro (item 4, plano
 *  v2): só um lembrete de qual glow procurar — a seleção em si acontece
 *  clicando na `BattleSlot` (verde = aliado legal, vermelho = inimigo legal,
 *  ver `abilityTargetPool`/`abilitySelected`). Clicar de novo no mesmo alvo
 *  desfaz; clicar em outro troca (ou soma, até `max`, se `targetCount.max > 1`). */
function BoardTargetHint({
  side,
  count,
  max,
  label = "Selecione no tabuleiro:",
  compact = false,
  allyLabel = "aliado",
  enemyLabel = "inimigo",
  selectedCountText,
}: {
  side: "ally" | "enemy" | "both";
  count: number;
  max: number;
  label?: string;
  compact?: boolean;
  allyLabel?: string;
  enemyLabel?: string;
  selectedCountText?: string;
}) {
  const swatch =
    side === "ally" ? (
      <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
        <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" /> {allyLabel}
      </span>
    ) : side === "enemy" ? (
      <span className="inline-flex items-center gap-1 font-semibold text-rose-400">
        <span className="size-2 rounded-full bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.9)]" /> {enemyLabel}
      </span>
    ) : (
      <span className="inline-flex items-center gap-2">
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
          <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" /> {allyLabel}
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-rose-400">
          <span className="size-2 rounded-full bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.9)]" /> {enemyLabel}
        </span>
      </span>
    );
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[10px] text-muted-portal shrink-0", !compact && "mt-2")}>
      {label} {swatch}
      {max > 1 ? (
        <span className="text-amber-300">
          {selectedCountText ?? `(${count}/${max} selecionado${max === 1 ? "" : "s"})`}
        </span>
      ) : null}
    </span>
  );
}

/** carta escolhível mostrada com arte + nome + código (mesmo visual das cartas do `deckTopReveal`) */
function CardChoiceTile({ card, art, selected, onClick }: { card: CardInstance; art: ArtLookup; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`${card.def.nameEn} ${card.def.code}`}
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "group relative flex w-24 shrink-0 flex-col items-center rounded-arena border p-1 text-center transition-all",
        selected
          ? "border-amber-400 bg-amber-400/20 shadow-[0_0_12px_rgba(251,191,36,0.35)] ring-1 ring-amber-400"
          : "border-white/10 bg-black/50 hover:border-amber-400/60 hover:bg-black/70",
      )}
    >
      <div className="relative aspect-[63/88] w-full overflow-hidden rounded border border-white/10 bg-black/60 shadow-sm">
        <CardFace nameEn={card.def.nameEn} code={card.def.code} art={art} size="sm" className="h-full w-full object-cover" />
        {selected ? (
          <div className="absolute inset-0 flex items-center justify-center bg-amber-400/25 backdrop-blur-[0.5px]">
            <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-black shadow-md">✓</span>
          </div>
        ) : null}
      </div>
      <span className="mt-1 line-clamp-1 w-full text-[10px] font-bold text-slate-100 group-hover:text-amber-200">{card.def.nameEn}</span>
      <span className="font-mono text-[9px] text-amber-300/80">{card.def.code}</span>
    </button>
  );
}

function Toggle({
  active,
  onClick,
  disabled,
  compact = false,
  children,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        compact
          ? "min-h-11 px-2 text-[10px] sm:h-6 sm:min-h-0"
          : "min-h-11 px-2 text-[10px] sm:min-h-8",
        "shrink-0 rounded-arena border font-bold uppercase tracking-wide transition-colors flex items-center justify-center",
        active
          ? "border-amber-400 bg-amber-400/20 text-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.3)]"
          : "border-white/10 bg-black/40 text-slate-300 hover:border-amber-400/50",
        disabled && "cursor-not-allowed opacity-40 hover:border-white/10",
      )}
    >
      {children}
    </button>
  );
}
