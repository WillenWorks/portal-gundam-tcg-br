/**
 * Registro tipado de CLÁUSULAS DEFERIDAS (docs/44 §6.2, docs/48).
 *
 * Cada entrada marca um trecho do texto oficial EN de uma carta que o motor
 * ainda NÃO cobre — de propósito, não por esquecimento. Serve de checkpoint
 * honesto de cobertura: impede que uma carta com cláusula deferida seja
 * marcada como "pronta" só porque tem um EffectSpec parcial (o `catalog:coverage`
 * mostra `implementada*` = tem cobertura mas com deferimento).
 *
 * `deferred.test.ts` valida cada entrada; `scripts/gundam-coverage.mjs` consome.
 *
 * Populado na Lane 1B (revalidação carta a carta de ST01–ST04, docs/47 §4.1B).
 * Toda entrada nasceu de um teste de repro rodado contra o caminho real do
 * motor (`applyPlayerAction` / `deployCard` / `dispatchTrigger`), não de leitura
 * de código — ver o relatório da lane.
 */
export interface DeferredClause {
  /** código da carta (ex. "ST03-001"), ou "*" para um gap de motor transversal (sem carta específica). */
  cardCode: string;
  /** trecho literal do texto EN oficial da carta (deve ser substring do `effect` em data/gcg-official-cards.json). Livre quando `cardCode === "*"`. */
  clause: string;
  /** o que o motor faz hoje em vez do texto. */
  reason: string;
  /** identificador curto do bloqueio, prefixo `engine:` — o que teria de mudar no motor pra fechar. */
  blockedBy: string;
  /** "approximation" = o efeito acontece com uma diferença registrada (não fica sem efeito) */
  kind?: "approximation";
}

export const DEFERRED_CLAUSES: readonly DeferredClause[] = [
  // Classe A — escolha nomeada sem camada de decisão — FECHADA (docs/47 Lane 1D):
  // `discardNamed` (ST04-002), `moveWithinDeck` nomeado (ST02-015) e a nova
  // primitiva `spawnTokenChoice` (ST04-012) entraram em `ChoicePrimitive` /
  // `specNeedsChoice`; `abilityDispatch.ts` monta `handDiscard` / `deckReorder` /
  // `enumChoice` na fila e `resolveAbility` valida + injeta em `ctx.targets`.
  // `playCommand` passou a PAUSAR quando o spec tem escolha (Command vai pro
  // trash em `resolveAbility`, CR 3-4-4). Sub-caso (ST02-015 via Burst) fechado
  // na revalidação (docs/47 Fase 4, ver Classe B abaixo).

  // Classe B — 【Burst】Deploy this card não dispara o 【Deploy】 da Base — FECHADA
  // (docs/47 Lane 1D): primitiva `deployThisCard` (aplica a regra de 1 Base) +
  // `dispatcher.ts` encadeia o 【Deploy】 logo após. Sub-caso fechado na
  // revalidação (docs/47 Fase 4): o encadeamento agora usa
  // `deferOrDispatchAbilities` (mesmo helper de `deployCard`/`playCommand`) em
  // vez de auto-mirar 1 alvo e chamar `dispatchTrigger` direto — Saint Gabriel
  // (ST02-015, reordenação de deck) e Rewloola (ST03-015, escolha real de alvo
  // de dano) agora PAUSAM via Burst igual a uma jogada normal, em vez de
  // pular a cláusula ou auto-mirar. Achado: mesmo sem nenhum alvo legal, o
  // spec ainda entra na fila (`legalTargets: []`) — não é um dead-end,
  // `resolveAbility` já aceitava `targetIds: []` pra esse caso (actions.ts).

  // ─────────────────────────────────────────────────────────────────────────
  // Classe C — ST03-001 Sinanju: aproximações aceitas (docs/43 §4).
  // 【During Pair】"gains <High-Maneuver>" fechada na revalidação (docs/47): já
  // era StaticAbility condicional viável (`hasKeyword`/`keywordValue` recebem
  // `state` em todos os call sites reais) — fixture atualizada em st03Deck.ts.
  // "choose 1 enemy Unit. Deal 2 damage to it." fechada (docs/47 Fase 6):
  // `damageChosenEnemyUnit` deixou de auto-mirar — `combat.pendingTriggerChoices`
  // (populado em `combatTriggerEvents`/`resolveDamageStep`) vira
  // `PendingDecision.abilityResolution` de verdade em `actions.ts`
  // (`finishDamageStep`/`pauseForCombatTriggerChoices`), DEPOIS de Burst e
  // Destroyed resolverem (mesma ordem FIFO já usada pros outros 2).
  // ─────────────────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────────────────
  // Classe D — gap de motor transversal (não amarrado a 1 carta). FECHADA
  // (docs/47 Fase 2): `pairedPilotFollowEvents` movida de `combat.ts` (local,
  // não-exportada) pra `types.ts` (exportada) e chamada também por
  // `compilePrimitive` (`destroy`/`damageUnit` letal em effectSpec.ts) e por
  // `deployCard` (sacrifício de Link Unit em GD01-002, deploy.ts). Achado
  // ADICIONAL ao fechar: os 2 kinds de `CombatTrigger.action` que matam uma
  // Unit (`damageAllEnemyUnits`/`damageChosenEnemyUnit`, combat.ts) também não
  // chamavam `pairedPilotFollowEvents` — mesma causa raiz, mesmo fix, corrigido
  // junto (Sinanju/Heavyarms já produziam esse caso e nunca tinham teste
  // cobrindo alvo pareado).
  // ─────────────────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────────────────
  // Classe E — Wave GD01: Mecânicas avançadas, bounce, auras e custos dinâmicos (Fase 2 Claude).
  // GD01-001 "All your (White Base Team) Units gain <Repair 1>" fechada na
  // revalidação (docs/47): `StaticAbility` já suportava `scope:"allFriendlyUnits"`
  // + `targetCondition:{kind:"traitIs"}` + concessão de keyword — não precisava
  // de nenhuma primitiva nova, só apontar a aura pra esse formato em unitsBlue.ts.
  // GD01-066 "…It may attack on the turn it is deployed." fechada (docs/47 Fase 3):
  // `condition.predicate: "selfIsPaired"` (já existente, mesmo padrão de
  // GD01-073/082 — tempo real, não precisa do `duringPair`/`wasPaired` de
  // Destroyed) + keyword sintética `AttackOnDeployTurn` via `grantKeyword`
  // (endOfTurn), aceita em `combat.ts`/`declareAttack` como equivalente a Link
  // Unit. Filtro `isToken` novo em `predicates.ts`. Nenhuma "nova primitiva de
  // motor genuína" foi necessária, ao contrário do que a entrada antiga dizia.
  // ─────────────────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────────────────
  // Classe F — Wave ST05: retrieve de trash via combate.
  // ST05-011 Akihiro Altland 【During Link】"...choose 1 (Tekkadan) Unit card
  // that is Lv.2 or lower from your trash. Add it to your hand." FECHADA
  // (docs/47 Fase 6): `CombatTrigger.action` ganhou o kind `retrieveFromTrash`
  // (mesmo `CardDefFilter`/`matchesCardDefFilter` já usados por
  // `searchTrashToHand`), resolvido via `combat.pendingTriggerChoices` +
  // `PendingDecision.abilityResolution` (mesmo mecanismo do Sinanju acima,
  // reusando o widget `trashSearch` já existente na UI).
  // ─────────────────────────────────────────────────────────────────────────
  // ST05-010 Mikazuki Augus 【When Paired】"Choose 1 of your Units and 1 enemy
  // Unit. Deal 1 damage to them." FECHADA (docs/47 Fase 5): `AbilityQueueEntry`
  // ganhou `secondaryTarget` (irmão de `legalTargets`), `resolveAbility` ganhou
  // `resolution.secondaryTargetIds`, `legalActions.ts` enumera o produto de
  // pool primário × secundário — mesmo `EffectSpec.secondaryTarget` já usado
  // por Command (GD01-103/112), agora também no caminho de fila.
  // ─────────────────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────────────────
  // Classe G — Sprint 2 GD02: 3 gaps de motor genuínos, achados fechando o backlog
  // de cobertura GD02 (varredura de 2026-09-19). FECHADA (Sprint 2 Lote 11,
  // 2026-09-19, revalidação "engenheiro sênior" a pedido do Willen — a
  // reanálise achou que 2 das 3 razões de bloqueio originais estavam ERRADAS):
  // - GD02-011 Moebius: a razão original ("DESTROY_CARD pularia o Burst") era
  //   INCORRETA — `burstEligibleShieldIds` (dispatcher.ts) é um DIFF puro entre
  //   `before.shields` e `after.trash`, não olha QUAL evento moveu a carta;
  //   `DESTROY_CARD`/`MOVE_CARD` produzem o mesmo efeito de zona, então o Burst
  //   já dispara certinho. Fechada com `targetScope: "battlingBaseOrShield"`
  //   novo (lê `state.combat`) + primitiva `damageBattlingBaseOrShield` (Base
  //   acumula dano normal — `DAMAGE_UNIT`/`DAMAGE_BASE` são o MESMO evento na
  //   prática —, Shield "tem 1 HP" e destrói direto). Custo "Destroy this
  //   Unit:" = `cost: [{op:"destroy", target:{kind:"self"}}]`, já suportado.
  //   ACHADO ADICIONAL ao validar o custo "destroy self": `resolveDamageStep`
  //   (combat.ts) não checava se o ATACANTE ainda estava em `battleArea` antes
  //   de causar dano — um atacante autodestruído no próprio Action Step (via
  //   esta carta, ou qualquer custo futuro parecido) ainda estourava 1 Shield
  //   "de graça" no Damage Step seguinte, porque `shieldDamageEvents` quebra
  //   por CONTAGEM fixa (1, ou 2 com <Suppression>), nunca proporcional ao AP —
  //   nem um atacante com AP efetivo 0 (caso de Moebius) escapava disso. Bug
  //   real, não hipotético — corrigido na causa raiz (guard `attacker.zone !==
  //   "battleArea"` no topo de `resolveDamageStep`, sem atacante = sem dano de
  //   NENHUM lado), não só documentado — cobre também qualquer carta GD03
  //   futura com o mesmo padrão de autodestruição durante o próprio ataque.
  //   ACHADO 2: `onlyDefenderFirstStrike` tinha `allyCombatTriggerEvents(...,
  //   "destroyEnemyInBattle")` DUPLICADO (2 linhas idênticas, artefato de um
  //   `replace_all` de um lote anterior) — disparava GD02-001/002 2x quando o
  //   defensor tem <First Strike> mas ainda morre na troca. Corrigido junto.
  // - GD02-096 Desil Galette / GD02-110 Awakened Power: razão original
  //   ("precisa de pipeline de deploy paralelo") ainda procede — `deployCard`
  //   genuinamente não reusa (exige `card.zone === "hand"`) —, mas a simplificação
  //   ACEITA por `deployFromHandTriggered`/`deployFromTopFilterReveal` (deploy
  //   sem encadear o 【Deploy】 da carta recém-jogada, precedente já em produção
  //   desde ST03-010/GD01-045) também resolve este caso: nova primitiva
  //   `deployFromTrashPayingCost` paga `effectiveCost` da carta ESCOLHIDA (não
  //   um `n` fixo do EffectSpec) via `payResourceCostEvents` (fallback já
  //   auto-seleciona os N primeiros Recursos active), sem checar nível do
  //   jogador (não é a jogada normal da Main Phase, CR 7 só amarra nível à
  //   jogada da mão) e sem reusar `deployCard`.
  // ─────────────────────────────────────────────────────────────────────────

  // W0.5 — ordem de efeitos simultâneos (CR 10-1-6). O motor já segue 10-1-6-8 (【Burst】 antes de
  // todos) e 10-1-6-6 (efeitos do jogador ativo antes dos do standby — `dispatchDestroyedTriggers`);
  // efeitos com escolha (alvo, "you may", mão/deck) já vão pra fila em que o jogador escolhe a ordem.
  {
    cardCode: "*",
    clause: "10-1-6-5. If multiple effects belonging to you trigger, they do so simultaneously, and you resolve them in the order you decide.",
    reason:
      "efeitos AUTOMÁTICOS (sem escolha) de cartas diferentes do mesmo jogador resolvem na ordem em que dispararam, e antes dos que têm escolha — perguntar a ordem pararia a partida a cada coincidência, mesmo quando a ordem não muda o resultado",
    blockedBy: "engine:simultaneous-automatic-trigger-order (aproximação aceita)",
  },
  // W11 — EB01-004: a cura vem do <Repair> no fim do turno, onde o motor não pausa pra escolha
  {
    cardCode: "EB01-004",
    clause: "【Once per Turn】During your turn, when this Unit recovers HP, choose 1 rested enemy Unit. Deal 1 damage to it.",
    reason:
      "o motor escolhe a Unit inimiga descansada (a que o dano destrói; senão a de maior Lv.; senão a de menos HP restante) — a cura acontece no meio do <Repair> do fim do turno, que não pausa pra decisão",
    blockedBy: "engine:heal-reaction-choice (aproximação aceita)",
    kind: "approximation",
  },
  // W14a — GD07 (prévia): cláusulas que pedem motor novo (W14b) ou texto oficial em inglês
  {
    cardCode: "GD07-020",
    clause: "【During Link】【Activate･Main】【Once per Turn】①：Pair the Pilot paired with this Unit with one of your (AGE System) Units without \"Gundam AGE-3 Normal\" in its card name.",
    reason: "o motor ainda não move um Piloto pareado de uma Unit para outra (re-parear sem passar pela mão/trash)",
    blockedBy: "engine:move-paired-pilot",
  },
  {
    cardCode: "GD07-073",
    clause: "When playing this card from your hand, you may exile 1 to 5 Command cards in your trash from the game. If you do, play this card with Lv.-1 and cost-1 for each card exiled.",
    reason: "o custo alternativo de jogar da mão só existe com valor fixo (ST10-014); falta o desconto variável por carta exilada",
    blockedBy: "engine:variable-play-cost-by-exile",
  },
  {
    cardCode: "GD07-074",
    clause: "【Attack】You may choose 1 (Special Move) Command card from your trash. Activate its 【Main】/【Action】. After its activation, exile that card in the trash from the game.",
    reason: "o motor ativa o 【Main】 de Command pareada ou recém-descartada (GD05-097), mas ainda não escolhe uma Command no trash para ativar e exilar depois",
    blockedBy: "engine:activate-command-from-trash",
  },
  {
    cardCode: "GD07-096",
    clause: "【When Linked】During this turn, all of your (Earth Federation)/(AGE System) Units get AP+1 for each of your Lv.4 Units.",
    reason: "carta revelada só em japonês; o texto em inglês veio da tradução automática e a contagem (\"for each of your Lv.4 Units\") precisa ser confirmada no card oficial",
    blockedBy: "engine:aguarda-texto-oficial-em-ingles",
  },
  {
    cardCode: "GD07-125",
    clause: "【Main】/【Action】Choose 1 Unit card from your opponent's trash. Return it to the bottom of its owner's deck.",
    reason: "o motor devolve a carta de Unit mais antiga do trash do oponente; a escolha no trash do oponente ainda não tem tela",
    blockedBy: "engine:choose-card-in-opponent-trash (aproximação aceita)",
    kind: "approximation",
  },
  // W8.5 (2026-10-05) — saíram daqui: ST06-015, ST08-011, GD02-073, GD03-079/097/099 (eram sem efeito) e
  // GD04-033, GD04-069, GD05-049 (eram aproximações). W9 — a escolha no "exilar N do trash" virou regra (`trashExile`); sobra só a ordem dos automáticos simultâneos.
] as const;
